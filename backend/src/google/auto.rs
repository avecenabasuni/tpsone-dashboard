//! The same Google scan, run every night for people who switched it on themselves. It reads with the
//! person's own grant and only drafts proposals. Titles, senders and mail text are never logged.
use super::*;
use chrono::{DateTime, Duration, NaiveDate};

/// Days the scan goes back after missed nights.
const MAX_BACK: i64 = 7;
/// Providers that report no cost are limited by the number of classified items per night.
const UNPRICED_LIMIT: usize = 1000;
/// Mails read per person and day. The manual scan reads fewer.
const MAILS: usize = 25;
/// Items per AI call. A full day does not fit the 8192 output tokens of one Anthropic call: an
/// answer takes up to about 300 tokens per item.
const CHUNK: usize = 25;
/// Failed AI calls in a row after which the night ends: the provider is down for everyone.
const AI_FAILURES: u32 = 3;
/// Nights that a day may fail before the scan moves on to the next one.
const DAY_ATTEMPTS: i32 = 3;
/// Marks the nightly use in `ai_usage`. The daily chat allowance counts chat messages, not these.
const THREAD: &str = "autoscan";

fn view_of(row: Option<(Option<i64>, Option<String>)>, connected: bool) -> Value {
    let enabled = row.is_some();
    let (last_run_at, last_state) = row.unwrap_or_default();
    json!({"enabled":enabled,"connected":connected,"last_run_at":last_run_at,"last_state":last_state})
}

async fn view(db: &PgPool, a: &Actor) -> Reply {
    let row =
        sqlx::query_as("select last_run_at,last_state from google_autoscan where personnel_id=$1")
            .bind(&a.id)
            .fetch_optional(db)
            .await?;
    let connected = session::google_status(db, &a.user).await? == "connected";
    Ok(Json(view_of(row, connected)))
}

pub(super) async fn status(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    view(&db, &a).await
}

/// Always for the signed-in person: nobody can switch it on for someone else.
pub(super) async fn switch(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    let enabled = v
        .as_object()
        .filter(|o| o.len() == 1)
        .and_then(|o| o.get("enabled")?.as_bool())
        .ok_or(Error::field("enabled", "Pilih aktif atau nonaktif."))?;
    if enabled {
        match session::google_status(&db, &a.user).await?.as_str() {
            "connected" => {}
            "reconnect_required" => return Err(workspace::RECONNECT),
            _ => return Err(workspace::NOT_CONNECTED),
        }
    }
    let mut tx = db.begin().await?;
    let (query, action) = if enabled {
        (
            "insert into google_autoscan(personnel_id,enabled_at) values($1,(extract(epoch from now())*1000)::bigint)
             on conflict do nothing",
            "create",
        )
    } else {
        (
            "delete from google_autoscan where personnel_id=$1",
            "delete",
        )
    };
    let changed = sqlx::query(query)
        .bind(&a.id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if changed > 0 {
        audit(
            &mut tx,
            &a,
            None,
            "google_autoscan",
            &a.id,
            action,
            json!({}),
        )
        .await?;
    }
    tx.commit().await?;
    view(&db, &a).await
}

/// The days to scan, oldest first: from the day after the last scanned one through yesterday. Before
/// the first scan, from the day it was switched on, which on the first night is yesterday.
fn window(last: Option<NaiveDate>, enabled: NaiveDate, today: NaiveDate) -> Vec<NaiveDate> {
    let yesterday = today - Duration::days(1);
    let from = last
        .map_or(enabled.min(yesterday), |day| day + Duration::days(1))
        .max(today - Duration::days(MAX_BACK));
    from.iter_days()
        .take_while(|day| *day <= yesterday)
        .collect()
}

struct Night {
    today: NaiveDate,
    unpriced: usize,
    ai_failures: u32,
    batches: i64,
}

#[derive(Clone, Copy, PartialEq)]
enum Outcome {
    Ok,
    Reconnect,
    Failed,
    Budget,
}

impl Outcome {
    fn name(self) -> &'static str {
        match self {
            Outcome::Ok => "ok",
            Outcome::Reconnect => "reconnect",
            Outcome::Failed => "failed",
            Outcome::Budget => "budget",
        }
    }
}

/// Scans for everyone who switched it on, those furthest behind first. Nobody new is started once
/// `open` turns false: whoever is left goes first the next night. Returns the number of new batches.
pub(crate) async fn nightly(
    db: &PgPool,
    today: NaiveDate,
    open: &(dyn Fn() -> bool + Sync),
) -> Result<i64, Error> {
    let people: Vec<String> = sqlx::query_scalar(
        "select g.personnel_id from google_autoscan g join personnel p on p.id=g.personnel_id and p.active
         order by g.last_day nulls first,g.last_run_at nulls first,g.personnel_id",
    )
    .fetch_all(db)
    .await?;
    let mut night = Night {
        today,
        unpriced: 0,
        ai_failures: 0,
        batches: 0,
    };
    for person in people {
        if !open() || night.ai_failures >= AI_FAILURES {
            break;
        }
        let outcome = match catch_up(db, &person, &mut night).await {
            Ok(None) => continue,
            Ok(Some(state)) => state,
            Err(e) if needs_grant(&e) => Outcome::Reconnect,
            Err(e) => {
                eprintln!("Nightly Google scan failed for one person: {}", e.1);
                Outcome::Failed
            }
        };
        if let Err(e) = record(db, &person, outcome).await {
            eprintln!("Nightly Google scan could not save its state: {}", e.1);
        }
    }
    Ok(night.batches)
}

fn needs_grant(e: &Error) -> bool {
    e.1 == workspace::RECONNECT.1 || e.2 == workspace::NOT_CONNECTED.2
}

/// Scans one person day by day. `None` when there is nothing to report: no team, no day left, or
/// switched off meanwhile.
async fn catch_up(db: &PgPool, person: &str, night: &mut Night) -> Result<Option<Outcome>, Error> {
    let a = session::acting(db, person).await?;
    if a.access.is_empty() {
        return Ok(None);
    }
    let Some((enabled_at, last_day)) = sqlx::query_as::<_, (i64, Option<String>)>(
        "select enabled_at,last_day from google_autoscan where personnel_id=$1",
    )
    .bind(person)
    .fetch_optional(db)
    .await?
    else {
        return Ok(None);
    };
    let enabled = DateTime::from_timestamp_millis(enabled_at)
        .map(|t| (t + Duration::hours(7)).date_naive())
        .unwrap_or(night.today);
    let last = last_day.as_deref().map(date).transpose()?;
    let days = window(last, enabled, night.today);
    if days.is_empty() {
        return Ok(None);
    }
    for day in days {
        jobs::renew_scan(db, &night.today.to_string()).await?;
        if !switched_on(db, person).await? {
            return Ok(None);
        }
        if over_budget(db, night).await? {
            return Ok(Some(Outcome::Budget));
        }
        match scan_day(db, &a, day, night).await {
            Ok(true) => {}
            Ok(false) => return Ok(None),
            Err(e) => {
                if !needs_grant(&e) {
                    count_failure(db, person, day).await?;
                }
                return Err(e);
            }
        }
    }
    Ok(Some(Outcome::Ok))
}

/// One day that never works must not hold back the days after it.
async fn count_failure(db: &PgPool, person: &str, day: NaiveDate) -> Result<(), Error> {
    sqlx::query(
        "update google_autoscan set failures=case when failures+1>=$3 then 0 else failures+1 end,
           last_day=case when failures+1>=$3 then $2 else last_day end where personnel_id=$1",
    )
    .bind(person)
    .bind(day.to_string())
    .bind(DAY_ATTEMPTS)
    .execute(db)
    .await?;
    Ok(())
}

async fn switched_on(db: &PgPool, person: &str) -> Result<bool, Error> {
    Ok(
        sqlx::query_scalar("select exists(select from google_autoscan where personnel_id=$1)")
            .bind(person)
            .fetch_one(db)
            .await?,
    )
}

async fn over_budget(db: &PgPool, night: &Night) -> Result<bool, Error> {
    let spent: f64 = sqlx::query_scalar(
        "select coalesce(sum(cost_usd),0)::float8 from ai_usage where thread_id=$1
         and (to_timestamp(at/1000.0) at time zone 'Asia/Jakarta')::date=(now() at time zone 'Asia/Jakarta')::date",
    )
    .bind(THREAD)
    .fetch_one(db)
    .await?;
    let mut conn = db.acquire().await?;
    Ok(night.unpriced >= UNPRICED_LIMIT || spent >= jobs::autoscan_daily_usd(&mut conn).await?)
}

/// Returns false when the person switched the scan off before the result could be saved.
async fn scan_day(
    db: &PgPool,
    a: &Actor,
    day: NaiveDate,
    night: &mut Night,
) -> Result<bool, Error> {
    let kinds = ["calendar", "gmail"].map(String::from);
    let mut items = scan::sources(db, a, day, day, &kinds, MAILS).await?;
    scan::clip(&mut items);
    let Some(proposals) = classify(db, &a.id, &items, night).await? else {
        return Ok(false);
    };
    let mut tx = db.begin().await?;
    // The lock makes switching off wait for this save, or stops it.
    let on: Option<String> = sqlx::query_scalar(
        "select personnel_id from google_autoscan where personnel_id=$1 for update",
    )
    .bind(&a.id)
    .fetch_optional(&mut *tx)
    .await?;
    if on.is_none() {
        return Ok(false);
    }
    if !items.is_empty() {
        let input = json!({"from":day.to_string(),"to":day.to_string(),"sources":kinds});
        let mut batch = tx.begin().await?;
        let feature = ProjectIntelligence::configured();
        let (key, count) = scan::insert(&mut batch, a, &input, &items, &proposals, feature).await?;
        if count > 0 {
            batch.commit().await?;
            night.batches += 1;
            announce(&mut tx, &a.id, &key).await?;
        } else {
            batch.rollback().await?;
        }
    }
    sqlx::query("update google_autoscan set last_day=$2,failures=0 where personnel_id=$1")
        .bind(&a.id)
        .bind(day.to_string())
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(true)
}

/// Asks the model in parts. `None` when the person switched the scan off in between.
async fn classify(
    db: &PgPool,
    person: &str,
    items: &[scan::Source],
    night: &mut Night,
) -> Result<Option<Vec<Value>>, Error> {
    let mut proposals = vec![];
    for (part, chunk) in items.chunks(CHUNK).enumerate() {
        jobs::renew_scan(db, &night.today.to_string()).await?;
        if !switched_on(db, person).await? {
            return Ok(None);
        }
        let answer = match scan::ask(db, chunk).await {
            Ok(answer) => answer,
            Err(e) => {
                // An answer that came too late may be billed all the same.
                night.unpriced += chunk.len();
                night.ai_failures += 1;
                return Err(e);
            }
        };
        night.ai_failures = 0;
        // Recorded before the answer is read: an unusable answer was paid for too.
        if record_usage(db, person, &answer).await? == 0.0 {
            night.unpriced += chunk.len();
        }
        // Without a usable answer the items are still listed, just without a suggestion.
        for mut proposal in scan::proposals(&answer, chunk.len()).unwrap_or_default() {
            // The model numbers the items of its own part from zero.
            let index = proposal["index"].as_u64().unwrap_or_default() as usize;
            proposal["index"] = json!(part * CHUNK + index);
            proposals.push(proposal);
        }
    }
    // Also covers a day without items, which makes no call.
    Ok(switched_on(db, person).await?.then_some(proposals))
}

/// Returns the cost, which is zero for providers that report none.
async fn record_usage(db: &PgPool, person: &str, answer: &Value) -> Result<f64, Error> {
    let cost = answer["cost"].as_f64().unwrap_or_default();
    sqlx::query("insert into ai_usage(id,personnel_id,thread_id,model,input_tokens,output_tokens,cost_usd,at) values($1,$2,$3,$4,$5,$6,$7,$8)")
        .bind(id())
        .bind(person)
        .bind(THREAD)
        .bind(answer["model"].as_str().unwrap_or_default())
        .bind(answer["input"].as_i64().unwrap_or_default())
        .bind(answer["output"].as_i64().unwrap_or_default())
        .bind(cost)
        .bind(now())
        .execute(db)
        .await?;
    Ok(cost)
}

/// Tells the person about a batch, unless it holds nothing to act on.
async fn announce(tx: &mut PgConnection, person: &str, batch: &str) -> Result<(), Error> {
    let actionable: bool = sqlx::query_scalar(
        "select exists(select from import_candidates where batch_id=$1 and status='pending' and target<>'ignore')",
    )
    .bind(batch)
    .fetch_one(&mut *tx)
    .await?;
    if actionable {
        notifications::add(tx, person, "google", batch, None).await?;
    }
    Ok(())
}

/// Saves how the night ended and asks once to reconnect when the grant stopped working.
async fn record(db: &PgPool, person: &str, state: Outcome) -> Result<(), Error> {
    let mut tx = db.begin().await?;
    let Some(before) = sqlx::query_scalar::<_, Option<String>>(
        "select last_state from google_autoscan where personnel_id=$1 for update",
    )
    .bind(person)
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(());
    };
    sqlx::query("update google_autoscan set last_state=$2,last_run_at=$3 where personnel_id=$1")
        .bind(person)
        .bind(state.name())
        .bind(now())
        .execute(&mut *tx)
        .await?;
    if state == Outcome::Reconnect && before.as_deref() != Some("reconnect") {
        notifications::add(&mut tx, person, "google", "reconnect", None).await?;
    }
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn days(last: Option<&str>, enabled: &str, today: &str) -> Vec<String> {
        let day = |s| date(s).unwrap();
        window(last.map(day), day(enabled), day(today))
            .iter()
            .map(ToString::to_string)
            .collect()
    }

    #[test]
    fn the_first_night_scans_only_yesterday() {
        assert_eq!(days(None, "2026-03-09", "2026-03-10"), ["2026-03-09"]);
        // Switched on after midnight, scanned the same night.
        assert_eq!(days(None, "2026-03-10", "2026-03-10"), ["2026-03-09"]);
    }

    #[test]
    fn missed_nights_are_caught_up_for_at_most_seven_days() {
        assert_eq!(
            days(Some("2026-02-27"), "2026-01-01", "2026-03-02"),
            ["2026-02-28", "2026-03-01"]
        );
        assert!(days(Some("2026-03-09"), "2026-01-01", "2026-03-10").is_empty());
        let week = days(Some("2026-01-01"), "2026-01-01", "2026-03-10");
        assert_eq!(week.len(), 7);
        assert_eq!(
            (week[0].as_str(), week[6].as_str()),
            ("2026-03-03", "2026-03-09")
        );
        // A first night that failed is not lost.
        assert_eq!(
            days(None, "2026-03-08", "2026-03-10"),
            ["2026-03-08", "2026-03-09"]
        );
    }

    #[sqlx::test]
    async fn unpriced_providers_stop_at_the_item_limit(db: PgPool) {
        let mut night = Night {
            today: date("2026-03-10").unwrap(),
            unpriced: UNPRICED_LIMIT - 1,
            ai_failures: 0,
            batches: 0,
        };
        assert!(!over_budget(&db, &night).await.unwrap());
        night.unpriced += 1;
        assert!(over_budget(&db, &night).await.unwrap());
    }
}
