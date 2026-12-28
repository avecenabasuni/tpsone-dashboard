//! The queue of emails: what to send to whom, and sending it with retries.
use super::*;
use chrono::NaiveDate;

/// Messages per minute, so a large team does not trip the limits of the mail server.
const BATCH: i64 = 20;
const LEASE: i64 = 10 * 60_000;
const DELAYS: [i64; 2] = [5 * 60_000, 30 * 60_000];
const ATTEMPTS: i32 = 3;
const DAY: i64 = 24 * 3_600_000;
/// A message that could not go out for this long is old news.
const STALE: i64 = 2 * DAY;
const KEEP: i64 = 90 * DAY;

#[derive(sqlx::FromRow)]
struct Queued {
    id: String,
    personnel_id: String,
    kind: String,
    dedupe_key: String,
    attempts: i32,
    created_at: i64,
}

/// One email per person with important items they have not been mailed about. Returns the number queued.
pub(crate) async fn queue_reminders(db: &PgPool, day: NaiveDate) -> Result<i64, Error> {
    let people: Vec<(String, String)> = sqlx::query_as(
        "select p.id,p.email from personnel p
         left join notification_preferences s on s.personnel_id=p.id
         where p.active and coalesce(s.email_reminders,true)
         and exists(select from notifications n where n.personnel_id=p.id and n.kind<>'digest' and n.read_at is null)
         order by p.id",
    )
    .fetch_all(db)
    .await?;
    let mut queued = 0;
    for (person, email) in people {
        if !allowed(&email) {
            continue;
        }
        let a = session::acting(db, &person).await?;
        if a.access.is_empty() || important(db, &a, now()).await?.is_empty() {
            continue;
        }
        queued += sqlx::query(
            "insert into email_outbox(id,personnel_id,kind,dedupe_key,available_at,created_at)
             values($1,$2,'reminders',$3,$4,$4) on conflict(dedupe_key) do nothing",
        )
        .bind(id())
        .bind(&person)
        .bind(format!("reminders:{person}:{day}"))
        .bind(now())
        .execute(db)
        .await?
        .rows_affected() as i64;
    }
    Ok(queued)
}

/// One email for every summary of the week that starts on `monday`.
pub(crate) async fn queue_digest(db: &PgPool, monday: NaiveDate) -> Result<i64, Error> {
    Ok(sqlx::query(
        "insert into email_outbox(id,personnel_id,kind,dedupe_key,available_at,created_at)
         select gen_random_uuid()::text,p.id,'digest','digest:'||p.id||':'||$1,$2,$2
         from notifications n join personnel p on p.id=n.personnel_id
         left join notification_preferences s on s.personnel_id=p.id
         where n.kind='digest' and n.data->>'week'=$1 and p.active and lower(p.email) like '%@'||$3
           and coalesce(s.email_digest,true) and not coalesce('digest'=any(s.muted),false)
         on conflict(dedupe_key) do nothing",
    )
    .bind(monday.to_string())
    .bind(now())
    .bind(auth::WORKSPACE_DOMAIN)
    .execute(db)
    .await?
    .rows_affected() as i64)
}

/// The items for a reminder email, reported since the last one that was not lost.
async fn important(db: &PgPool, a: &Actor, before: i64) -> Result<Vec<Value>, Error> {
    let since: i64 = sqlx::query_scalar(
        "select coalesce(max(created_at),0) from email_outbox
         where personnel_id=$1 and kind='reminders' and state<>'failed' and created_at<$2",
    )
    .bind(&a.id)
    .bind(before)
    .fetch_one(db)
    .await?;
    Ok(sqlx::query_scalar(concat!(
        include_str!("../notifications/live.sql"),
        include_str!("reminders.sql")
    ))
    .bind(&a.id)
    .bind(a.teams())
    .bind(a.scope(None))
    .bind(now())
    .bind(since)
    .fetch_all(db)
    .await?)
}

/// The address and message of a queued row, or `None` when there is nothing left to tell.
async fn compose(db: &PgPool, row: &Queued) -> Result<Option<(String, render::Rendered)>, Error> {
    let wanted: Option<String> = sqlx::query_scalar(
        "select p.email from personnel p left join notification_preferences s on s.personnel_id=p.id
         where p.id=$1 and p.active
         and case $2 when 'digest' then coalesce(s.email_digest,true) and not coalesce('digest'=any(s.muted),false)
             else coalesce(s.email_reminders,true) end",
    )
    .bind(&row.personnel_id)
    .bind(&row.kind)
    .fetch_optional(db)
    .await?;
    let Some(to) = wanted.filter(|email| allowed(email)) else {
        return Ok(None);
    };
    let a = session::acting(db, &row.personnel_id).await?;
    if a.access.is_empty() {
        return Ok(None);
    }
    if row.kind == "reminders" {
        let items = important(db, &a, row.created_at).await?;
        let mail = (!items.is_empty()).then(|| render::reminders(&items, &origin()));
        return Ok(mail.map(|mail| (to, mail)));
    }
    let Some(monday) = row
        .dedupe_key
        .rsplit(':')
        .next()
        .and_then(|week| week.parse::<NaiveDate>().ok())
    else {
        return Ok(None);
    };
    let data = jobs::summary(db, &a, monday).await?;
    Ok(data.map(|data| (to, render::digest(&data, &origin()))))
}

/// Takes the next messages for this server. Rows that used up their attempts or grew old are closed
/// as failed, so their items go into the next reminder email.
async fn claim(db: &PgPool, time: i64) -> Result<Vec<Queued>, Error> {
    sqlx::query(
        "update email_outbox set state='failed'
         where state='queued' and available_at<=$1 and (attempts>=$2 or created_at<$3)",
    )
    .bind(time)
    .bind(ATTEMPTS)
    .bind(time - STALE)
    .execute(db)
    .await?;
    Ok(sqlx::query_as(
        "update email_outbox set attempts=attempts+1,available_at=$2 where id in (
           select id from email_outbox where state='queued' and available_at<=$1
           order by created_at,id limit $3 for update skip locked)
         returning id,personnel_id,kind,dedupe_key,attempts,created_at",
    )
    .bind(time)
    .bind(time + LEASE)
    .bind(BATCH)
    .fetch_all(db)
    .await?)
}

async fn settle(db: &PgPool, row: &Queued, state: &str, available_at: i64) -> Result<(), Error> {
    sqlx::query(
        // Only while this server still holds the row.
        "update email_outbox set state=$2,available_at=$3,sent_at=case when $2='sent' then $3 end
         where id=$1 and attempts=$4",
    )
    .bind(&row.id)
    .bind(state)
    .bind(available_at)
    .bind(row.attempts)
    .execute(db)
    .await?;
    Ok(())
}

async fn attempt(db: &PgPool, mailer: &Mailer<'_>, row: &Queued) -> Result<(), Error> {
    let failure = match compose(db, row).await {
        Ok(None) => return settle(db, row, "skipped", now()).await,
        Ok(Some((to, mail))) => match mailer.send(&row.id, &to, mail).await {
            Ok(()) => return settle(db, row, "sent", now()).await,
            Err(failure) => failure,
        },
        Err(e) => Failure {
            permanent: false,
            reason: e.2,
        },
    };

    let delay = DELAYS.get(row.attempts as usize - 1);
    match delay.filter(|_| !failure.permanent) {
        Some(delay) => {
            crate::observability::warn("smtp", "retry");
            settle(db, row, "queued", now() + delay).await
        }
        None => {
            crate::observability::job_failed("mail.send", "delivery_failed");
            settle(db, row, "failed", now()).await
        }
    }
}

/// Sends what is due, at most one batch.
pub(crate) async fn deliver(db: &PgPool, config: &MailConfig) -> Result<(), Error> {
    let rows = claim(db, now()).await?;
    if rows.is_empty() {
        return Ok(());
    }
    let mailer = Mailer::new(config).map_err(|f| Error(500, "mail_failed", f.reason, None))?;
    for row in rows {
        attempt(db, &mailer, &row).await?;
    }
    Ok(())
}

pub(crate) async fn worker(db: PgPool, mail: Mail) {
    loop {
        let result = match mail.active(&db).await {
            Ok(Some(config)) => deliver(&db, &config).await,
            Ok(None) => Ok(()),
            Err(error) => Err(error),
        };
        if result.is_err() {
            crate::observability::job_failed("mail.outbox", "outbox_failed");
        }
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
}

pub(crate) async fn prune(conn: &mut sqlx::PgConnection, time: i64) -> Result<(), Error> {
    sqlx::query("delete from email_outbox where created_at<$1")
        .bind(time - KEEP)
        .execute(conn)
        .await?;
    Ok(())
}

/// Figures for the admin page. Failures of the last week only, so an old problem does not stay visible.
pub(crate) async fn stats(db: &PgPool, mail: &Mail) -> Result<Value, Error> {
    let (queued, failed, last_sent_at): (i64, i64, Option<i64>) = sqlx::query_as(
        "select count(*) filter (where state='queued'),
                count(*) filter (where state='failed' and created_at>$1), max(sent_at)
         from email_outbox",
    )
    .bind(now() - 7 * DAY)
    .fetch_one(db)
    .await?;
    Ok(
        json!({"configured": mail.is_on(db).await?, "queued": queued, "failed": failed, "last_sent_at": last_sent_at}),
    )
}
