//! Scheduled work. Every run is claimed in `job_runs`, so restarts and a second server are safe.
use crate::*;
use chrono::{Datelike, Duration, NaiveDateTime, Timelike, Weekday};

mod digest;
pub(crate) use digest::compose as summary;

const LEASE: i64 = 10 * 60_000;
const RETRY: i64 = 5 * 60_000;
const ATTEMPTS: i32 = 3;
const KEEP: i64 = 90 * 24 * 3_600_000;
const ESCALATE_DAYS: i64 = 7;
const AUTOSCAN_DAILY_USD: f64 = 1.0;

pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/automation", get(overview).patch(configure))
        .route("/automation/run", post(run_now))
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Job {
    Reminders,
    Digest,
    ReminderMail,
    Scan,
}
/// In the order they run: the reminder email needs the outcome of the daily check.
const MORNING: [Job; 3] = [Job::Reminders, Job::Digest, Job::ReminderMail];
/// The jobs an admin sees. Email has its own figures.
const LISTED: [Job; 3] = [Job::Reminders, Job::Digest, Job::Scan];

impl Job {
    fn name(self) -> &'static str {
        match self {
            Job::Reminders => "reminders",
            Job::Digest => "digest",
            Job::ReminderMail => "reminder_mail",
            Job::Scan => "scan",
        }
    }
    /// The run that should have started by `now` (Jakarta time), if any. A server that was down at the
    /// planned time catches up later the same day, and the Monday summary until Tuesday night.
    fn due(self, now: NaiveDateTime) -> Option<String> {
        let day = now.date();
        match self {
            Job::Reminders => (now.hour() >= 7).then(|| day.to_string()),
            Job::Digest => {
                let monday = day.week(Weekday::Mon).first_day();
                let started = day > monday || now.hour() * 60 + now.minute() >= 7 * 60 + 30;
                (started && day <= monday + Duration::days(1)).then(|| monday.to_string())
            }
            Job::ReminderMail => {
                let weekend = matches!(day.weekday(), Weekday::Sat | Weekday::Sun);
                (!weekend && now.hour() * 60 + now.minute() >= 7 * 60 + 10).then(|| day.to_string())
            }
            // Only at night: a day that was missed is caught up by the next night's scan.
            Job::Scan => scan_hours(now).then(|| day.to_string()),
        }
    }
    async fn run(self, db: &PgPool, mail: &mail::Mail, now: NaiveDateTime) -> Result<i64, Error> {
        match self {
            Job::Reminders => remind(db).await,
            Job::Digest => {
                let sent = digest::send(db, now.date()).await?;
                if mail.is_on(db).await? {
                    mail::queue_digest(db, now.date().week(Weekday::Mon).first_day()).await?;
                }
                Ok(sent)
            }
            Job::ReminderMail if mail.is_on(db).await? => {
                mail::queue_reminders(db, now.date()).await
            }
            Job::ReminderMail => Ok(0),
            Job::Scan => google::nightly(db, now.date(), &|| scan_hours(jakarta())).await,
        }
    }
}

/// Runs started by an admin share one row per job, apart from the scheduled ones.
const MANUAL: &str = "manual";

pub fn enabled() -> bool {
    std::env::var("RADAR_JOBS").as_deref() != Ok("off")
}

fn jakarta() -> NaiveDateTime {
    (chrono::Utc::now() + Duration::hours(7)).naive_utc()
}

fn scan_hours(now: NaiveDateTime) -> bool {
    (2 * 60..6 * 60 + 30).contains(&(now.hour() * 60 + now.minute()))
}

/// The Google scan has its own task: a long night must not delay the morning reminders.
pub fn start(
    db: PgPool,
    mail: mail::Mail,
    provider: &opentelemetry_sdk::trace::SdkTracerProvider,
) -> Vec<tokio::task::JoinHandle<()>> {
    vec![
        tokio::spawn(observability::worker(provider, backup::worker(db.clone()))),
        tokio::spawn(observability::worker(
            provider,
            mail::worker(db.clone(), mail.clone()),
        )),
        tokio::spawn(observability::worker(
            provider,
            worker(db.clone(), mail.clone(), &MORNING),
        )),
        tokio::spawn(observability::worker(
            provider,
            worker(db, mail, &[Job::Scan]),
        )),
    ]
}

async fn worker(db: PgPool, mail: mail::Mail, jobs: &'static [Job]) {
    loop {
        tick(&db, &mail, jakarta(), jobs).await;
        tokio::time::sleep(std::time::Duration::from_secs(30)).await;
    }
}

async fn tick(db: &PgPool, mail: &mail::Mail, now: NaiveDateTime, jobs: &[Job]) {
    for &job in jobs {
        // Not claimed while email is off, so it still runs on the day email is switched on.
        let Some(key) = job.due(now) else { continue };
        if job == Job::ReminderMail && !matches!(mail.is_on(db).await, Ok(true)) {
            continue;
        }
        match claim(db, job, &key).await {
            Ok(false) => continue,
            Err(_) => observability::job_failed(job.name(), "claim_failed"),
            Ok(true) => {
                let _ = observability::job(job.name(), async {
                    let result = job.run(db, mail, now).await;
                    finish(db, job, &key, result.is_ok()).await?;
                    result
                })
                .await;
            }
        }
    }
}

/// True for the one caller that may run the job now.
async fn claim(db: &PgPool, job: Job, key: &str) -> Result<bool, Error> {
    let time = now();
    Ok(sqlx::query_scalar::<_, i32>(
        "insert into job_runs(job,run_key,state,lease_until,started_at) values($1,$2,'running',$3,$4)
         on conflict(job,run_key) do update set state='running',attempts=job_runs.attempts+1,
           lease_until=excluded.lease_until,started_at=excluded.started_at,finished_at=null
         where job_runs.state<>'done' and job_runs.lease_until<$4 and job_runs.attempts<$5
         returning attempts",
    )
    .bind(job.name())
    .bind(key)
    .bind(time + LEASE)
    .bind(time)
    .bind(ATTEMPTS)
    .fetch_optional(db)
    .await?
    .is_some())
}

/// Keeps a long nightly scan from being taken over by another server.
pub(crate) async fn renew_scan(db: &PgPool, key: &str) -> Result<(), Error> {
    sqlx::query(
        "update job_runs set lease_until=$3 where job=$1 and run_key=$2 and state='running'",
    )
    .bind(Job::Scan.name())
    .bind(key)
    .bind(now() + LEASE)
    .execute(db)
    .await?;
    Ok(())
}

async fn finish(db: &PgPool, job: Job, key: &str, ok: bool) -> Result<(), Error> {
    let time = now();
    sqlx::query(
        "update job_runs set state=$3,finished_at=$4,lease_until=$5 where job=$1 and run_key=$2",
    )
    .bind(job.name())
    .bind(key)
    .bind(if ok { "done" } else { "failed" })
    .bind(time)
    .bind(time + RETRY)
    .execute(db)
    .await?;
    Ok(())
}

const SAME: &str =
    "(r.personnel_id,r.kind,r.subject,r.milestone)=(d.personnel_id,d.kind,d.subject,d.milestone)";

/// Compares what needs action now with what was reported before. Returns the number of new items.
async fn remind(db: &PgPool) -> Result<i64, Error> {
    let mut tx = db.begin().await?;
    sqlx::query("select pg_advisory_xact_lock(hashtextextended('radar:reminders',0))")
        .execute(&mut *tx)
        .await?;
    let time = now();
    // Keep contract scans out of unrelated Funnel suggestion queries.
    sqlx::query("create temp table due on commit drop as
        select * from radar_due(null)
        union all
        select personnel_id,'contract',service_id,milestone,days::text,ends_on::text from renewal_alerts")
        .execute(&mut *tx)
        .await?;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "update reminders r set resolved_at=$1 where r.resolved_at is null and r.kind=any($2)
         and not exists(select from due d where {SAME})"
    )))
    .bind(time)
    .bind(notifications::RULES)
    .execute(&mut *tx)
    .await?;
    // What is left in the table is new, or came back after it was resolved.
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "delete from due d using reminders r where {SAME} and r.resolved_at is null"
    )))
    .execute(&mut *tx)
    .await?;
    // One inbox entry per occurrence. Keep muted reminders for the escalation check.
    let added: i64 = sqlx::query_scalar(
        "with fresh as materialized (
            select d.*, case when not (d.kind = any(coalesce(p.muted,'{}')))
                             then gen_random_uuid()::text end as nid
            from due d left join notification_preferences p using (personnel_id)
         ), sent as (
            insert into notifications(id,personnel_id,kind,created_at)
            select nid,personnel_id,kind,$1 from fresh where nid is not null returning id
         ), saved as (
            insert into reminders(id,personnel_id,kind,subject,milestone,notification_id,created_at)
            select gen_random_uuid()::text,f.personnel_id,f.kind,f.subject,f.milestone,s.id,$1
            from fresh f left join sent s on f.nid=s.id
            on conflict(personnel_id,kind,subject,milestone) do update set resolved_at=null,
                notification_id=excluded.notification_id,created_at=excluded.created_at,
                escalation_id=null,escalated_at=null
            returning kind,subject,milestone,notification_id,personnel_id
         ), logged as (
            insert into renewal_alert_log(id,service_id,milestone,happened_at,escalation,recipient_id)
            select notification_id,subject,milestone,$1,false,personnel_id from saved
            where kind='contract' and notification_id is not null
         ) select count(*) from saved",
    )
    .bind(time)
    .fetch_one(&mut *tx)
    .await?;
    escalate(&mut tx, time).await?;
    sqlx::query("delete from reminders where resolved_at<$1")
        .bind(time - KEEP)
        .execute(&mut *tx)
        .await?;
    sqlx::query("delete from notifications where greatest(created_at,snoozed_until)<$1")
        .bind(time - KEEP)
        .execute(&mut *tx)
        .await?;
    mail::prune(&mut tx, time).await?;
    tx.commit().await?;
    Ok(added)
}

async fn escalate_days(conn: &mut sqlx::PgConnection) -> Result<i64, Error> {
    let saved: Option<String> =
        sqlx::query_scalar("select value_json from app_settings where key='escalate_days'")
            .fetch_optional(conn)
            .await?;
    Ok(saved.and_then(|v| v.parse().ok()).unwrap_or(ESCALATE_DAYS))
}

/// Reports items nobody acted on to the direct supervisor, once per occurrence. Licences, renewals and
/// certificates count only in their last 30 days: before that there is nothing to be late with.
async fn escalate(tx: &mut sqlx::PgConnection, time: i64) -> Result<(), Error> {
    let days = escalate_days(&mut *tx).await?;
    sqlx::query(
        "with late as materialized (
            select r.id, s.id as supervisor,
                   case when not ('escalation' = any(coalesce(pref.muted,'{}')))
                        then gen_random_uuid()::text end as nid
            from reminders r
            join personnel p on p.id=r.personnel_id
            join personnel s on s.id=p.supervisor_id and s.active
            left join notification_preferences pref on pref.personnel_id=s.id
            where r.resolved_at is null and r.escalated_at is null and r.created_at<=$1 and r.kind=any($2)
            and r.kind not in ('next_stage','dq','follow_up')
            and (r.kind<>'contract' or exists (
                select from renewal_alerts a where a.service_id=r.subject and a.personnel_id=r.personnel_id
                and a.division='ps' and a.days=30 and a.milestone=r.milestone
                and s.id<>p.id and not exists (
                    select from renewal_alerts other where other.service_id=a.service_id and other.personnel_id=s.id)))
            and (r.kind not in ('license','renewal','certification') or r.milestone !~ '^(60|90):')
         ), sent as (
            insert into notifications(id,personnel_id,kind,created_at)
            select nid,supervisor,'escalation',$3 from late where nid is not null returning id
         ), updated as (
            update reminders r set escalation_id=s.id,escalated_at=$3
            from late l left join sent s on l.nid=s.id where r.id=l.id
            returning r.kind,r.subject,r.milestone,r.escalation_id,l.supervisor
         )
         insert into renewal_alert_log(id,service_id,milestone,happened_at,escalation,recipient_id)
         select escalation_id,subject,milestone,$3,true,supervisor from updated
         where kind='contract' and escalation_id is not null",
    )
    .bind(time - days * 24 * 3_600_000)
    .bind(notifications::RULES)
    .bind(time)
    .execute(tx)
    .await?;
    Ok(())
}

/// What the nightly Google scan may spend on AI per day, for everyone together.
pub(crate) async fn autoscan_daily_usd(conn: &mut sqlx::PgConnection) -> Result<f64, Error> {
    let saved: Option<String> =
        sqlx::query_scalar("select value_json from app_settings where key='autoscan_daily_usd'")
            .fetch_optional(conn)
            .await?;
    Ok(saved
        .and_then(|v| v.parse().ok())
        .unwrap_or(AUTOSCAN_DAILY_USD))
}

async fn view(db: &PgPool, mail: &mail::Mail) -> Reply {
    let runs: Vec<Value> = sqlx::query_scalar(
        "select distinct on (job) to_jsonb(r)-'lease_until' from job_runs r order by job,started_at desc",
    )
    .fetch_all(db)
    .await?;
    let mut conn = db.acquire().await?;
    let days = escalate_days(&mut conn).await?;
    let usd = autoscan_daily_usd(&mut conn).await?;
    let renewal_days: Vec<i32> = sqlx::query_scalar("select radar_renewal_days()")
        .fetch_one(&mut *conn)
        .await?;
    let preview: Value = sqlx::query_scalar(
        "select jsonb_build_object('services',count(distinct a.service_id),
           'new',count(*) filter (where r.id is null and not ('contract'=any(coalesce(p.muted,'{}')))))
         from renewal_alerts a left join notification_preferences p using(personnel_id)
         left join reminders r on r.kind='contract' and r.subject=a.service_id and r.personnel_id=a.personnel_id
           and r.milestone=a.milestone and r.resolved_at is null"
    ).fetch_one(&mut *conn).await?;
    drop(conn);
    Ok(Json(json!({
        "enabled": enabled(),
        "escalate_days": days,
        "renewal_days": renewal_days,
        "renewal_preview": preview,
        "autoscan_daily_usd": usd,
        "email": mail::stats(db, mail).await?,
        "backup": backup::view(db).await?,
        "jobs": LISTED.iter().map(|job| json!({
            "name": job.name(),
            "last": runs.iter().find(|r| r["job"] == job.name()),
        })).collect::<Vec<_>>(),
    })))
}

fn admin(a: &Actor) -> Result<(), Error> {
    if a.admin {
        Ok(())
    } else {
        Err(Error::forbidden())
    }
}

async fn overview(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Extension(mail): Extension<mail::Mail>,
) -> Reply {
    admin(&a)?;
    view(&db, &mail).await
}

async fn configure(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Extension(mail): Extension<mail::Mail>,
    Json(v): Json<Value>,
) -> Reply {
    admin(&a)?;
    nonempty(&v)?;
    let usd = v
        .get("autoscan_daily_usd")
        .map(|x| {
            x.as_f64()
                .filter(|n| (0.0..=100.0).contains(n))
                .ok_or(Error::field("autoscan_daily_usd", "Isi 0 sampai 100 USD."))
        })
        .transpose()?;
    let days = v
        .get("escalate_days")
        .map(|x| {
            x.as_i64()
                .filter(|d| (1..=90).contains(d))
                .ok_or(Error::field("escalate_days", "Isi 1 sampai 90 hari."))
        })
        .transpose()?;
    let schedule = v
        .get("renewal_days")
        .map(|value| {
            let invalid = || Error::field("renewal_days", "Pilih jadwal pengingat yang tersedia.");
            let mut values: Vec<i32> =
                serde_json::from_value(value.clone()).map_err(|_| invalid())?;
            if values.len() > 4 || values.iter().any(|n| !matches!(n, 30 | 60 | 90 | 120)) {
                return Err(invalid());
            }
            values.sort_unstable_by(|a, b| b.cmp(a));
            values.dedup();
            Ok(values)
        })
        .transpose()?;
    if usd.is_none() && days.is_none() && schedule.is_none() {
        return Err(Error::field("escalate_days", "Isi 1 sampai 90 hari."));
    }
    let mut tx = db.begin().await?;
    if let Some(schedule) = schedule {
        sqlx::query("select pg_advisory_xact_lock(hashtextextended('radar:reminders',0))")
            .execute(&mut *tx)
            .await?;
        let before: Vec<i32> = sqlx::query_scalar("select radar_renewal_days()")
            .fetch_one(&mut *tx)
            .await?;
        if schedule != before {
            save_setting(&mut tx, &a, "renewal_days", json!(before), json!(schedule)).await?;
        }
    }
    if let Some(days) = days {
        let before = escalate_days(&mut tx).await?;
        if before != days {
            save_setting(&mut tx, &a, "escalate_days", json!(before), json!(days)).await?;
        }
    }
    if let Some(usd) = usd {
        let before = autoscan_daily_usd(&mut tx).await?;
        if before != usd {
            save_setting(&mut tx, &a, "autoscan_daily_usd", json!(before), json!(usd)).await?;
        }
    }
    tx.commit().await?;
    view(&db, &mail).await
}

async fn save_setting(
    tx: &mut sqlx::PgConnection,
    a: &Actor,
    key: &str,
    before: Value,
    after: Value,
) -> Result<(), Error> {
    sqlx::query(
        "insert into app_settings(key,value_json,updated_at,updated_by) values($1,$2,$3,$4)
         on conflict(key) do update set value_json=excluded.value_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by",
    )
    .bind(key)
    .bind(after.to_string())
    .bind(now())
    .bind(&a.id)
    .execute(&mut *tx)
    .await?;
    audit(
        tx,
        a,
        None,
        "app_settings",
        key,
        "update",
        json!({"before":{"value":before},"after":{"value":after}}),
    )
    .await
}

/// Lets an admin start a job without waiting for its time. Running twice adds nothing.
/// The Google scan is left out: it reads people's mail and only runs at night.
async fn run_now(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Extension(mail): Extension<mail::Mail>,
    Json(v): Json<Value>,
) -> Reply {
    admin(&a)?;
    let job = LISTED
        .into_iter()
        .find(|job| *job != Job::Scan && v["job"] == job.name())
        .ok_or(Error::field("job", "Jadwal tidak dikenal."))?;
    let created = job.run(&db, &mail, jakarta()).await?;
    let time = now();
    sqlx::query(
        "insert into job_runs(job,run_key,state,lease_until,started_at,finished_at) values($1,$2,'done',$3,$3,$3)
         on conflict(job,run_key) do update set started_at=excluded.started_at,finished_at=excluded.finished_at",
    )
    .bind(job.name())
    .bind(MANUAL)
    .bind(time)
    .execute(&db)
    .await?;
    Ok(Json(json!({ "job": job.name(), "created": created })))
}

#[cfg(test)]
mod tests;
