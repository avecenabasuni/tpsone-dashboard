//! Notification panel: reminders found by the daily check, events between colleagues, and weekly summaries.
use crate::*;

/// Kinds the daily check finds with `radar_due`. They disappear when the deal is updated.
pub(crate) const RULES: &[&str] = &[
    "overdue",
    "license",
    "deal_reg",
    "poc",
    "stale",
    "certification",
    "renewal",
    "next_stage",
    "dq",
    "follow_up",
];
/// Everything a person can switch off.
const KINDS: &[&str] = &[
    "overdue",
    "license",
    "deal_reg",
    "poc",
    "stale",
    "certification",
    "renewal",
    "next_stage",
    "dq",
    "follow_up",
    "assigned",
    "mention",
    "escalation",
    "digest",
    "google",
    "backup",
];
const PAGE: i64 = 30;
const HOUR: i64 = 3_600_000;
const DAY: i64 = 24 * HOUR;

pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/notifications", get(list))
        .route("/notifications/count", get(count))
        .route("/notifications/read", post(read))
        .route(
            "/notifications/preferences",
            get(preferences).put(save_preferences),
        )
        .route("/notifications/{key}/snooze", post(snooze))
}

async fn list(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    query_enum(&q, "tab", &["inbox", "unread", "snoozed"])?;
    let before = q
        .get("before")
        .map(|v| {
            v.split_once('_')
                .and_then(|(at, id)| Some((at.parse::<i64>().ok()?, id)))
                .ok_or(Error::field("before", "Nilai tidak valid."))
        })
        .transpose()?;
    let mut data: Value = sqlx::query_scalar(concat!(
        include_str!("notifications/live.sql"),
        include_str!("notifications/list.sql")
    ))
    .bind(&a.id)
    .bind(a.teams())
    .bind(a.scope(None))
    .bind(now())
    .bind(q.get("tab").map_or("inbox", String::as_str))
    .bind(before.map(|(at, _)| at))
    .bind(before.map(|(_, id)| id))
    .bind(PAGE)
    .fetch_one(&db)
    .await?;
    let items = data["items"].as_array().map_or(&[][..], Vec::as_slice);
    data["next"] = match items.last() {
        Some(last) if items.len() as i64 == PAGE => json!(format!(
            "{}_{}",
            last["at"],
            last["id"].as_str().unwrap_or_default()
        )),
        _ => Value::Null,
    };
    Ok(Json(data))
}

async fn count(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    let unread: i64 = sqlx::query_scalar(concat!(
        include_str!("notifications/live.sql"),
        "SELECT count(*) FROM visible WHERE NOT snoozed AND read_at IS NULL"
    ))
    .bind(&a.id)
    .bind(a.teams())
    .bind(a.scope(None))
    .bind(now())
    .fetch_one(&db)
    .await?;
    Ok(Json(json!({ "unread": unread })))
}

/// Marks the given notifications as read, or everything up to now.
async fn read(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let ids: Option<Vec<&str>> = if v["all"] == true {
        None
    } else {
        Some(
            v["ids"]
                .as_array()
                .filter(|ids| (1..=100).contains(&ids.len()))
                .and_then(|ids| ids.iter().map(Value::as_str).collect())
                .ok_or(Error::field("ids", "Pilih 1 sampai 100 notifikasi."))?,
        )
    };
    let time = now();
    let updated = sqlx::query(
        "update notifications set read_at=$3 where personnel_id=$1 and read_at is null
         and ($2::text[] is null or id=any($2)) and (snoozed_until is null or snoozed_until<=$3)",
    )
    .bind(&a.id)
    .bind(ids)
    .bind(time)
    .execute(&db)
    .await?
    .rows_affected();
    Ok(Json(json!({ "updated": updated })))
}

/// Hides a notification until 07:00 in Jakarta some days from now. Zero days brings it back.
async fn snooze(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    let days = v["days"]
        .as_i64()
        .filter(|d| matches!(d, 0 | 1 | 3 | 7))
        .ok_or(Error::field("days", "Pilih 1, 3, atau 7 hari."))?;
    let until = (days > 0).then(|| ((now() + 7 * HOUR) / DAY + days) * DAY);
    sqlx::query_scalar::<_, String>(
        "update notifications set snoozed_until=$3,read_at=null where id=$1 and personnel_id=$2 returning id",
    )
    .bind(key)
    .bind(&a.id)
    .bind(until)
    .fetch_one(&db)
    .await?;
    Ok(Json(json!({ "snoozed_until": until })))
}

async fn preferences(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Extension(mail): Extension<mail::Mail>,
) -> Reply {
    preference_view(&db, &a, &mail).await
}

async fn preference_view(db: &PgPool, a: &Actor, mail: &mail::Mail) -> Reply {
    let saved: Option<(Vec<String>, bool, bool)> = sqlx::query_as(
        "select muted,email_digest,email_reminders from notification_preferences where personnel_id=$1",
    )
    .bind(&a.id)
    .fetch_optional(db)
    .await?;
    let (muted, digest, reminders) = saved.unwrap_or((vec![], true, true));
    Ok(Json(json!({
        "muted": muted,
        "email_digest": digest,
        "email_reminders": reminders,
        "email_available": mail.is_on(db).await?,
    })))
}

/// `None` when the field is not sent, so the saved choice stays.
fn switch(v: &Value, key: &str) -> Result<Option<bool>, Error> {
    v.get(key)
        .map(|value| {
            value
                .as_bool()
                .ok_or(Error::field(key, "Isi true atau false."))
        })
        .transpose()
}

async fn save_preferences(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Extension(mail): Extension<mail::Mail>,
    Json(v): Json<Value>,
) -> Reply {
    let chosen: Vec<&str> = v["muted"]
        .as_array()
        .and_then(|kinds| kinds.iter().map(Value::as_str).collect())
        .filter(|kinds: &Vec<&str>| kinds.iter().all(|k| KINDS.contains(k)))
        .ok_or(Error::field("muted", "Jenis notifikasi tidak dikenal."))?;
    let muted: Vec<&str> = KINDS
        .iter()
        .copied()
        .filter(|k| chosen.contains(k))
        .collect();
    sqlx::query(
        "insert into notification_preferences(personnel_id,muted,updated_at,email_digest,email_reminders)
         values($1,$2,$3,coalesce($4,true),coalesce($5,true))
         on conflict(personnel_id) do update set muted=excluded.muted,updated_at=excluded.updated_at,
           email_digest=coalesce($4,notification_preferences.email_digest),
           email_reminders=coalesce($5,notification_preferences.email_reminders)",
    )
    .bind(&a.id)
    .bind(&muted)
    .bind(now())
    .bind(switch(&v, "email_digest")?)
    .bind(switch(&v, "email_reminders")?)
    .execute(&db)
    .await?;
    preference_view(&db, &a, &mail).await
}

/// The notification that new items of a kind go to: the unread one if there is any, so a person never
/// collects several rows of the same kind. `None` when the person muted the kind.
pub(crate) async fn open(
    conn: &mut sqlx::PgConnection,
    person: &str,
    kind: &str,
) -> Result<Option<String>, Error> {
    let muted: bool = sqlx::query_scalar(
        "select exists(select from notification_preferences where personnel_id=$1 and $2=any(muted))",
    )
    .bind(person)
    .bind(kind)
    .fetch_one(&mut *conn)
    .await?;
    if muted {
        return Ok(None);
    }
    let time = now();
    let current: Option<String> = sqlx::query_scalar(
        "update notifications set created_at=$3,snoozed_until=null where id=(
           select id from notifications where personnel_id=$1 and kind=$2 and read_at is null
           and (snoozed_until is null or snoozed_until<=$3) order by created_at desc limit 1 for update)
         returning id",
    )
    .bind(person)
    .bind(kind)
    .bind(time)
    .fetch_optional(&mut *conn)
    .await?;
    if current.is_some() {
        return Ok(current);
    }
    let key = id();
    sqlx::query("insert into notifications(id,personnel_id,kind,created_at) values($1,$2,$3,$4)")
        .bind(&key)
        .bind(person)
        .bind(kind)
        .bind(time)
        .execute(conn)
        .await?;
    Ok(Some(key))
}

/// Tells a colleague about something another person did, in the same transaction. Nobody is told about
/// their own actions.
pub(crate) async fn tell(
    conn: &mut sqlx::PgConnection,
    a: &Actor,
    person: &str,
    kind: &str,
    subject: &str,
) -> Result<(), Error> {
    if person == a.id {
        return Ok(());
    }
    add(conn, person, kind, subject, Some(&a.id)).await
}

/// Puts an event into the person's panel, unless the person muted the kind.
pub(crate) async fn add(
    conn: &mut sqlx::PgConnection,
    person: &str,
    kind: &str,
    subject: &str,
    actor: Option<&str>,
) -> Result<(), Error> {
    let Some(target) = open(conn, person, kind).await? else {
        return Ok(());
    };
    sqlx::query(
        "insert into reminders(id,personnel_id,kind,subject,milestone,actor_id,notification_id,created_at)
         values($1,$2,$3,$4,'',$5,$6,$7)
         on conflict(personnel_id,kind,subject,milestone) do update set actor_id=excluded.actor_id,
           notification_id=excluded.notification_id,created_at=excluded.created_at,resolved_at=null",
    )
    .bind(id())
    .bind(person)
    .bind(kind)
    .bind(subject)
    .bind(actor)
    .bind(target)
    .bind(now())
    .execute(conn)
    .await?;
    Ok(())
}
