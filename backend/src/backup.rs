//! State of the database backups that `backup/backup.sh` records, and telling the admins when
//! they stop working.
use crate::*;

/// One run a day, with two hours of slack.
const LATE_AFTER: i64 = 26 * 3_600_000;

/// `latest_failed` is `None` when no backup has ever run.
fn state(latest_failed: Option<bool>, last_ok: Option<i64>, time: i64) -> &'static str {
    match latest_failed {
        None => "none",
        Some(true) => "failed",
        Some(false) if last_ok.is_none_or(|at| time - at > LATE_AFTER) => "late",
        Some(false) => "ok",
    }
}

struct Status {
    state: &'static str,
    last: Option<Value>,
    last_ok: Option<i64>,
}

async fn status(db: &PgPool, time: i64) -> Result<Status, Error> {
    let last: Option<Value> = sqlx::query_scalar(
        "select to_jsonb(b)-'id' from backup_runs b order by started_at desc,id desc limit 1",
    )
    .fetch_optional(db)
    .await?;
    let last_ok: Option<i64> =
        sqlx::query_scalar("select max(started_at) from backup_runs where state='ok'")
            .fetch_one(db)
            .await?;
    let failed = last.as_ref().map(|run| run["state"] == "failed");
    Ok(Status {
        state: state(failed, last_ok, time),
        last,
        last_ok,
    })
}

pub(crate) async fn view(db: &PgPool) -> Result<Value, Error> {
    let status = status(db, now()).await?;
    Ok(json!({"state": status.state, "last": status.last}))
}

pub(crate) async fn worker(db: PgPool) {
    loop {
        if watch(&db).await.is_err() {
            crate::observability::job_failed("backup", "backup_failed");
        }
        tokio::time::sleep(std::time::Duration::from_secs(60)).await;
    }
}

/// Notifies the admins once per occurrence. An occurrence lasts until the next good run, so its
/// milestone is the start of the last good one.
pub(crate) async fn watch(db: &PgPool) -> Result<(), Error> {
    let time = now();
    let status = status(db, time).await?;
    let broken = matches!(status.state, "failed" | "late");
    let milestone = status.last_ok.unwrap_or(0).to_string();
    let mut tx = db.begin().await?;
    sqlx::query("select pg_advisory_xact_lock(hashtextextended('radar:backup',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "update reminders set resolved_at=$1 where kind='backup' and resolved_at is null
         and not ($2 and milestone=$3)",
    )
    .bind(time)
    .bind(broken)
    .bind(&milestone)
    .execute(&mut *tx)
    .await?;
    let admins: Vec<String> = if broken {
        sqlx::query_scalar(
            "select id from personnel p where active and role='admin' and not exists(
               select from reminders r where r.personnel_id=p.id and r.kind='backup' and r.milestone=$1)
             order by id",
        )
        .bind(&milestone)
        .fetch_all(&mut *tx)
        .await?
    } else {
        vec![]
    };
    for admin in admins {
        let target = notifications::open(&mut tx, &admin, "backup").await?;
        sqlx::query(
            "insert into reminders(id,personnel_id,kind,subject,milestone,notification_id,created_at)
             values($1,$2,'backup','database',$3,$4,$5)",
        )
        .bind(id())
        .bind(&admin)
        .bind(&milestone)
        .bind(target)
        .bind(time)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

#[cfg(test)]
mod tests;
