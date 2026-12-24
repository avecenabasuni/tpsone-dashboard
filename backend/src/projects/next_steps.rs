//! Next steps: AI proposes what a person can do for a deal. The person decides. Nothing is sent or
//! changed here; saving turns a suggestion into an ordinary follow-up with a reminder.
use super::*;
use chrono::{Datelike, Duration, NaiveDate, NaiveTime, Weekday};

/// Suggestions per deal in its own panel, and on a board, which covers several deals.
const PER_DEAL: usize = 3;
const BOARD_PER_DEAL: usize = 1;
const BOARD_DEALS: i64 = 5;
/// Steps further away than this are not a next step.
const MAX_DAYS: i64 = 60;
const DAY: i64 = 24 * 3_600_000;
/// Older suggestions are not shown any more. Dismissed ones are kept to tell the AI.
const SHOWN: i64 = 14 * DAY;
const KEEP: i64 = 90 * DAY;
const UNUSABLE: Error = Error(
    502,
    "upstream_error",
    "AI belum memberi saran yang bisa dipakai. Coba lagi.",
    None,
);

pub(super) fn routes() -> Router<PgPool> {
    Router::new()
        .route("/projects/{key}/next-steps", get(list).post(generate))
        .route("/next-steps", get(board).post(generate_board))
        .route("/next-steps/{key}", put(dismiss))
        .route("/next-steps/{key}/save", post(save))
}

async fn view(
    conn: &mut PgConnection,
    a: &Actor,
    key: Option<&str>,
    query: Value,
) -> Result<Value, Error> {
    let mut editable = a.subs.clone();
    editable.push(a.id.clone());
    Ok(sqlx::query_scalar(concat!(
        include_str!("filter.sql"),
        include_str!("next_steps/list.sql")
    ))
    .bind(&a.selected)
    .bind(a.scope(None))
    .bind(query)
    .bind(key)
    .bind(&a.id)
    .bind(a.admin)
    .bind(editable)
    .bind(now() - SHOWN)
    .fetch_one(conn)
    .await?)
}

async fn list(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut conn = db.acquire().await?;
    one(&mut conn, &a, &key).await?;
    Ok(Json(view(&mut conn, &a, Some(&key), json!({})).await?))
}

/// Suggestions and saved steps on the deals that match the Funnel filters.
async fn board(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let query = filters(&q)?;
    let mut conn = db.acquire().await?;
    Ok(Json(view(&mut conn, &a, None, query).await?))
}

async fn generate(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    one(&mut *db.acquire().await?, &a, &key).await?;
    propose(&db, &a, std::slice::from_ref(&key), PER_DEAL).await?;
    list(State(db), Extension(a), Path(key)).await
}

async fn generate_board(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(q): Json<Params>,
) -> Reply {
    let query = filters(&q)?;
    let keys: Vec<String> = sqlx::query_scalar(concat!(
        include_str!("filter.sql"),
        include_str!("next_steps/pick.sql")
    ))
    .bind(&a.selected)
    .bind(a.scope(None))
    .bind(query)
    .bind(None::<String>)
    .bind(BOARD_DEALS)
    .fetch_all(&db)
    .await?;
    if !keys.is_empty() {
        propose(&db, &a, &keys, BOARD_PER_DEAL).await?;
    }
    let Json(mut res) = board(State(db), Extension(a), Query(q)).await?;
    res["checked"] = json!(keys.len());
    Ok(Json(res))
}

/// Asks the AI about these deals and replaces the person's open suggestions for them.
async fn propose(db: &PgPool, a: &Actor, keys: &[String], per_deal: usize) -> Result<(), Error> {
    // Read first, so no connection is held while the AI answers.
    let deals: Vec<Value> = sqlx::query_scalar::<_, Value>(include_str!("next_steps/context.sql"))
        .bind(keys)
        .bind(&a.selected)
        .bind(a.scope(None))
        .bind(&a.id)
        .fetch_one(db)
        .await?
        .as_array()
        .cloned()
        .unwrap_or_default();
    if deals.is_empty() {
        return Err(Error::missing());
    }
    let today = (chrono::Utc::now() + Duration::hours(7)).date_naive();
    // One call per deal: text that others wrote on one deal can never reach a draft for another.
    let inputs: Vec<Value> = deals
        .iter()
        .map(|d| {
            json!({
                "today": today.to_string(),
                "weekday": weekday(today),
                "you": {"name": a.person["full_name"], "role": a.person["role"], "divisions": divisions(a)},
                "max_steps": per_deal,
                "deal": d["deal"],
            })
        })
        .collect();
    let answers = crate::ai::limited(
        db,
        a,
        include_str!("next_steps/prompt.txt"),
        &inputs,
        &schema(),
    )
    .await?;
    let (mut made, mut failure) = (vec![], None);
    for (rank, (deal, answer)) in deals.iter().zip(answers).enumerate() {
        match answer.and_then(|v| parse(v["text"].as_str().unwrap_or(""), deal, per_deal, today)) {
            Ok(steps) => made.push((rank, deal, steps)),
            Err(e) => failure = Some(e),
        }
    }
    // Deals without a usable answer keep what they had.
    if let (true, Some(e)) = (made.is_empty(), failure) {
        return Err(e);
    }
    store(db, a, &made).await
}

fn weekday(day: NaiveDate) -> &'static str {
    [
        "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu",
    ][day.weekday().num_days_from_monday() as usize]
}

/// The divisions of the selected teams, which tell the AI whose work this is.
fn divisions(a: &Actor) -> Vec<&str> {
    let mut found: Vec<&str> = a
        .access
        .iter()
        .filter(|t| a.selected.iter().any(|s| t["id"] == s.as_str()))
        .filter_map(|t| t["division"].as_str())
        .collect();
    found.sort_unstable();
    found.dedup();
    found
}

fn schema() -> Value {
    let text = |max: usize| json!({"type":"string","maxLength":max});
    let optional = |max: usize| json!({"type":["string","null"],"maxLength":max});
    json!({"type":"object","additionalProperties":false,"required":["items"],"properties":{
        "items":{"type":"array","items":{"type":"object","additionalProperties":false,
            "required":["kind","contact","title","reason","date","time","subject","message"],
            "properties":{
                "kind":{"type":"string","enum":["meeting","message","task"]},
                "contact":{"type":"string","enum":["sales","customer","ps","tps","none"]},
                "title":text(160),"reason":text(300),"date":text(10),
                "time":optional(5),"subject":optional(150),"message":optional(2000)
            }}}
    }})
}

#[derive(Debug, PartialEq)]
struct Step {
    kind: &'static str,
    /// `sales`, `customer`, or the division whose owner is meant.
    contact: Option<&'static str>,
    title: String,
    reason: String,
    due: String,
    time: Option<String>,
    subject: Option<String>,
    message: Option<String>,
}

fn known(v: &Value, allowed: &[&'static str]) -> Option<&'static str> {
    allowed.iter().copied().find(|s| v == s)
}

/// Text from a model that has read customer mail and comments: no control or direction characters,
/// no addresses or links, which a hidden instruction could have planted in a draft, and no mentions.
/// `names` are the names on the deal, which may look like an address themselves.
fn clean(v: &Value, max: usize, names: &str) -> Option<String> {
    let visible: String = v
        .as_str()?
        .chars()
        .filter(|c| {
            (*c == '\n' || *c == '\t' || !c.is_control())
                && !matches!(c, '\u{ad}' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}')
        })
        .collect();
    let lines: Vec<String> = visible
        .lines()
        .map(|line| {
            line.split_whitespace()
                .filter(|word| !linked(word, names))
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect();
    let text: String = lines.join("\n").trim().chars().take(max).collect();
    (!text.is_empty()).then_some(text)
}

/// A URL, a bare host name, an email address or a mention token.
fn linked(word: &str, names: &str) -> bool {
    let word = word.to_lowercase();
    let host = |part: &str| {
        part.parse::<std::net::Ipv4Addr>().is_ok()
            || part.rsplit_once('.').is_some_and(|(name, top)| {
                !name.is_empty() && top.len() > 1 && top.chars().all(char::is_alphabetic)
            })
    };
    let parts = word.split(|c: char| !c.is_alphanumeric() && c != '.' && c != '-');
    word.contains("://")
        || word.contains("@{")
        || parts
            .map(|part| part.trim_matches('.'))
            .any(|part| host(part) && !names.contains(part))
}

/// National holidays that fall on the same date every year. Those that move are left to the person.
const HOLIDAYS: [(u32, u32); 5] = [(1, 1), (5, 1), (6, 1), (8, 17), (12, 25)];

/// A working day from today on, at most two months ahead.
fn working_day(v: &Value, today: NaiveDate) -> NaiveDate {
    let mut day = v
        .as_str()
        .and_then(|s| crate::activities::date(s).ok())
        .filter(|d| (today..=today + Duration::days(MAX_DAYS)).contains(d))
        .unwrap_or(today + Duration::days(1));
    while matches!(day.weekday(), Weekday::Sat | Weekday::Sun)
        || HOLIDAYS.contains(&(day.month(), day.day()))
    {
        day += Duration::days(1);
    }
    day
}

fn meeting_time(v: &Value) -> String {
    v.as_str()
        .and_then(|s| NaiveTime::parse_from_str(s, "%H:%M").ok())
        .map(|t| t.format("%H:%M").to_string())
        .filter(|t| ("07:00".."20:00").contains(&t.as_str()))
        .unwrap_or_else(|| "10:00".into())
}

/// Reads what the AI proposed for one deal. Items that make no sense are left out; with nothing left
/// the whole answer is refused, so earlier suggestions stay.
fn parse(raw: &str, deal: &Value, limit: usize, today: NaiveDate) -> Result<Vec<Step>, Error> {
    let text = raw
        .trim()
        .trim_start_matches("```json")
        .trim_matches('`')
        .trim();
    let answer: Value = serde_json::from_str(text).map_err(|_| UNUSABLE)?;
    let items = answer["items"].as_array().ok_or(UNUSABLE)?;
    let data = &deal["deal"];
    let names = ["customer", "products", "sales", "ps", "tps"]
        .map(|key| data[key].to_string())
        .join(" ")
        .to_lowercase();
    let steps: Vec<Step> = items
        .iter()
        .filter_map(|item| read(item, data, &names, today))
        .take(limit)
        .collect();
    // An empty list is an answer too: nothing needs doing on a healthy deal.
    if steps.is_empty() && !items.is_empty() {
        return Err(UNUSABLE);
    }
    Ok(steps)
}

fn read(item: &Value, data: &Value, names: &str, today: NaiveDate) -> Option<Step> {
    let title = clean(&item["title"], 160, names)?.replace('\n', " ");
    let reason = clean(&item["reason"], 300, names)?.replace('\n', " ");
    // Only people this deal has, and never the person who asked.
    let contact =
        known(&item["contact"], &["sales", "customer", "ps", "tps"]).filter(|c| match *c {
            "sales" => data["sales"].is_string(),
            "customer" => true,
            team => data[team].is_object() && data[team]["is_you"] != true,
        });
    let mut kind = known(&item["kind"], &["meeting", "message", "task"])?;
    let mut message = clean(&item["message"], 1500, names).filter(|_| contact.is_some());
    if kind == "message" && message.is_none() {
        kind = "task";
    }
    if kind == "task" {
        message = None;
    }
    Some(Step {
        kind,
        contact,
        title,
        reason,
        due: working_day(&item["date"], today).to_string(),
        time: (kind == "meeting").then(|| meeting_time(&item["time"])),
        subject: clean(&item["subject"], 150, names)
            .map(|s| s.replace('\n', " "))
            .filter(|_| message.is_some() || kind == "meeting"),
        message,
    })
}

async fn store(db: &PgPool, a: &Actor, made: &[(usize, &Value, Vec<Step>)]) -> Result<(), Error> {
    let keys: Vec<&str> = made
        .iter()
        .filter_map(|(_, d, _)| d["id"].as_str())
        .collect();
    let time = now();
    let mut tx = db.begin().await?;
    // Two requests at the same time would otherwise both add their suggestions. Not `for update`:
    // that also blocks other writes on these deals that refer to this person.
    sqlx::query("select id from personnel where id=$1 for no key update")
        .bind(&a.id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "delete from next_steps where personnel_id=$1
         and ((project_id=any($2) and dismissed_at is null) or created_at<$3)",
    )
    .bind(&a.id)
    .bind(&keys)
    .bind(time - KEEP)
    .execute(&mut *tx)
    .await?;
    // The most urgent deal first, also next to suggestions that were not replaced.
    let mut steps = vec![];
    for (rank, deal, own) in made {
        steps.extend(
            (rank * PER_DEAL..)
                .zip(own)
                .map(|(n, step)| (n, *deal, step)),
        );
    }
    for (position, deal, step) in steps {
        let team = step.contact.filter(|c| matches!(*c, "ps" | "tps"));
        // A deal that was deleted meanwhile, or a colleague who left it, adds nothing.
        sqlx::query(
            "insert into next_steps(id,personnel_id,project_id,position,kind,title,reason,due,due_time,contact,
               colleague_id,subject,message,revision,created_at)
             select $1,$2,p.id,$4,$5,$6,$7,$8,$9,case when $10::text is null then $11 when o.id is not null then 'colleague' end,
               o.id,$12,$13,$14,$15
             from projects p left join lateral (
               select d.owner_id as id from project_divisions d join tenants t on t.id=d.tenant_id
               where d.project_id=p.id and t.division=$10 and d.owner_id<>$2 order by d.joined_at,d.owner_id limit 1
             ) o on true
             where p.id=$3 and p.deleted_at is null",
        )
        .bind(id())
        .bind(&a.id)
        .bind(deal["id"].as_str())
        .bind(position as i32)
        .bind(step.kind)
        .bind(&step.title)
        .bind(&step.reason)
        .bind(&step.due)
        .bind(&step.time)
        .bind(team)
        .bind(step.contact.filter(|_| team.is_none()))
        .bind(&step.subject)
        .bind(&step.message)
        .bind(deal["revision"].as_i64())
        .bind(time)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// Hides one of the person's own suggestions, or brings it back. The AI is told not to repeat it.
async fn dismiss(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    let dismissed = v["dismissed"]
        .as_bool()
        .ok_or(Error::field("dismissed", "Nilai tidak valid."))?;
    sqlx::query_scalar::<_, String>(
        "update next_steps set dismissed_at=$3 where id=$1 and personnel_id=$2 returning id",
    )
    .bind(key)
    .bind(&a.id)
    .bind(dismissed.then(now))
    .fetch_one(&db)
    .await?;
    Ok(Json(json!({ "dismissed": dismissed })))
}

/// Turns a suggestion into a follow-up on the deal. The person is reminded when its date arrives.
async fn save(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    let mut tx = db.begin().await?;
    let project: String = sqlx::query_scalar(
        "select project_id from next_steps where id=$1 and personnel_id=$2 for update",
    )
    .bind(&key)
    .bind(&a.id)
    .fetch_one(&mut *tx)
    .await?;
    lock(&mut tx, &a, &project, true).await?;
    // The team whose part of the deal this person may change, their own first.
    let team: String = sqlx::query_scalar(
        "select tenant_id from project_divisions where project_id=$1 and tenant_id=any($2)
         and ($3 or owner_id=$4 or owner_id=any($5)) order by owner_id=$4 desc,joined_at,tenant_id limit 1",
    )
    .bind(&project)
    .bind(&a.selected)
    .bind(a.admin)
    .bind(&a.id)
    .bind(&a.subs)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(Error::forbidden())?;
    let record = intelligence::follow_up(&mut tx, &a, &team, &project, &v).await?;
    sqlx::query("delete from next_steps where id=$1")
        .bind(&key)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(record)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(s: &str) -> NaiveDate {
        crate::activities::date(s).unwrap()
    }

    fn deal() -> Value {
        json!({"id":"a","revision":1,"deal":{"customer":"PT.Contoh Toko.com","products":["Node.js"],"sales":"Andi",
            "ps":{"name":"P","is_you":false},"tps":{"name":"T","is_you":true}}})
    }

    fn item(changes: Value) -> Value {
        let mut v = json!({"kind":"message","contact":"sales","title":"Hubungi Andi","reason":"Deal diam 40 hari",
            "date":"2026-03-10","time":null,"subject":"Tindak lanjut","message":"Halo Andi,\n\nboleh dibantu?"});
        for (k, x) in changes.as_object().unwrap() {
            v[k] = x.clone();
        }
        v
    }

    fn parsed(items: Value) -> Result<Vec<Step>, Error> {
        parse(
            &json!({ "items": items }).to_string(),
            &deal(),
            2,
            day("2026-03-10"),
        )
    }

    fn single(changes: Value) -> Step {
        parsed(json!([item(changes)])).unwrap().pop().unwrap()
    }

    #[test]
    fn a_step_keeps_its_text_and_line_breaks() {
        let step = single(json!({}));
        assert_eq!((step.kind, step.contact), ("message", Some("sales")));
        assert_eq!(
            step.message.as_deref(),
            Some("Halo Andi,\n\nboleh dibantu?")
        );
        assert_eq!((step.due.as_str(), step.time), ("2026-03-10", None));
    }

    #[test]
    fn dates_are_working_days_in_the_near_future() {
        for (given, expected) in [
            (json!("2026-03-14"), "2026-03-16"),
            (json!("2026-03-15"), "2026-03-16"),
            (json!("2026-03-01"), "2026-03-11"),
            (json!("2027-03-10"), "2026-03-11"),
            (json!("besok"), "2026-03-11"),
            (Value::Null, "2026-03-11"),
        ] {
            assert_eq!(single(json!({ "date": given })).due, expected);
        }
        // Without a usable date it is the next working day, past weekends and fixed holidays.
        for (today, expected) in [("2026-03-13", "2026-03-16"), ("2026-12-24", "2026-12-28")] {
            assert_eq!(working_day(&Value::Null, day(today)), day(expected));
        }
    }

    #[test]
    fn meetings_get_an_office_hour() {
        for (given, expected) in [
            (json!("14:30"), "14:30"),
            (json!("9:00"), "09:00"),
            (json!("23:00"), "10:00"),
            (json!("99:99"), "10:00"),
            (Value::Null, "10:00"),
        ] {
            let step = single(json!({"kind":"meeting","time":given}));
            assert_eq!(step.time.as_deref(), Some(expected));
        }
    }

    #[test]
    fn contacts_must_belong_to_the_deal_and_not_be_the_reader() {
        assert_eq!(single(json!({"contact":"ps"})).contact, Some("ps"));
        let mut lonely = deal();
        lonely["deal"]["sales"] = Value::Null;
        for (deal, contact) in [
            (deal(), "tps"),
            (deal(), "boss@example.invalid"),
            (lonely, "sales"),
        ] {
            let raw = json!({"items":[item(json!({ "contact": contact }))]}).to_string();
            let step = parse(&raw, &deal, 1, day("2026-03-10")).unwrap().remove(0);
            assert_eq!(
                (step.contact, step.kind, step.message),
                (None, "task", None)
            );
        }
    }

    #[test]
    fn links_addresses_and_hidden_characters_are_removed() {
        let step = single(json!({
            "title":"Kirim\u{202e} surat\u{0}",
            "message":"Buka https://evil.example/x lalu\nWWW.evil.example dan evil.example/login ya. Terima kasih"}));
        assert_eq!(step.title, "Kirim surat");
        assert_eq!(
            step.message.as_deref(),
            Some("Buka lalu\ndan ya. Terima kasih")
        );
        for hidden in [
            "https:\u{200b}//3232235777/login",
            "www\u{200b}.evil.example",
            "evil.example",
            "(evil.example),",
            "data@evil.example",
            "10.0.0.1/login",
            "@{someone}",
        ] {
            let message = format!("Kirim ke {hidden} hari ini");
            let step = single(json!({ "message": message }));
            assert_eq!(
                step.message.as_deref(),
                Some("Kirim ke hari ini"),
                "{hidden}"
            );
        }
        // Ordinary text, and names on the deal that look like an address.
        let text = "PT.Contoh Toko.com butuh Node.js, versi 7.4.1, Rp1.500.000/bulan, jam 10.00, a.n. Andi dll.";
        assert_eq!(
            single(json!({ "message": text })).message.as_deref(),
            Some(text)
        );
    }

    #[test]
    fn unusable_answers_are_refused_and_extra_steps_dropped() {
        for raw in ["maaf", "{}", ""] {
            assert!(parse(raw, &deal(), 2, day("2026-03-10")).is_err());
        }
        assert!(parsed(json!([item(json!({"title":""}))])).is_err());
        assert_eq!(parsed(json!([])).unwrap(), []);
        let many = json!([
            item(json!({"title":""})),
            item(json!({})),
            item(json!({})),
            item(json!({}))
        ]);
        assert_eq!(parsed(many).unwrap().len(), 2);
        let fenced = format!("```json\n{}\n```", json!({"items":[item(json!({}))]}));
        assert_eq!(
            parse(&fenced, &deal(), 2, day("2026-03-10")).unwrap().len(),
            1
        );
    }
}
