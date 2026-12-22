//! Backup state on the admin page and in the notification panel.
use super::*;
use crate::backup;

async fn record(db: &PgPool, hours_ago: i64, state: &str) {
    sqlx::query(
        "insert into backup_runs(started_at,finished_at,state,size_bytes,restore_checked,error_code)
         values($1,$1,$2,10,$2='ok',case when $2='failed' then 'dump_failed' end)",
    )
    .bind(now() - hours_ago * 3_600_000)
    .bind(state)
    .execute(db)
    .await
    .unwrap();
}

async fn overview(r: &Router) -> Value {
    call(r, "admin", "GET", "/automation", "", Value::Null, 200).await["backup"].clone()
}

#[sqlx::test]
async fn admins_hear_once_per_problem_until_a_good_run(db: PgPool) {
    let r = seed(&db).await;
    let watch = async || backup::watch(&db).await.unwrap();
    let count = async || -> i64 {
        sqlx::query_scalar("select count(*) from notifications where kind='backup'")
            .fetch_one(&db)
            .await
            .unwrap()
    };
    watch().await;
    assert_eq!(overview(&r).await, json!({"state":"none","last":null}));
    assert_eq!(count().await, 0, "no backup has ever run");

    record(&db, 50, "ok").await;
    assert_eq!(overview(&r).await["state"], "late");
    watch().await;
    watch().await;
    assert_eq!(count().await, 1);
    let list = panel(&r, "admin", "inbox").await;
    assert_eq!(kinds(&list), [("backup", 1)]);
    let item = &of(&list, "backup")["items"][0];
    assert_eq!(item["state"], "late");
    assert!(item["due"].is_string() && item["project"].is_null());
    assert_eq!(unread(&r, "boss").await, 0, "only admins");

    // A failure during the same gap is the same problem, even after it was read.
    call(
        &r,
        "admin",
        "POST",
        "/notifications/read",
        "",
        json!({"all":true}),
        200,
    )
    .await;
    record(&db, 1, "failed").await;
    watch().await;
    assert_eq!(count().await, 1);
    assert_eq!(unread(&r, "admin").await, 0);
    let v = overview(&r).await;
    assert_eq!(
        (&v["state"], &v["last"]["error_code"]),
        (&json!("failed"), &json!("dump_failed"))
    );
    assert_eq!(
        of(&panel(&r, "admin", "inbox").await, "backup")["items"][0]["state"],
        "failed"
    );

    record(&db, 0, "ok").await;
    assert_eq!(overview(&r).await["state"], "ok");
    assert_eq!(
        panel(&r, "admin", "inbox").await["items"],
        json!([]),
        "gone before the next check"
    );
    watch().await;

    record(&db, 0, "failed").await;
    watch().await;
    assert_eq!(unread(&r, "admin").await, 1, "a new problem");
}

#[sqlx::test]
async fn a_muted_backup_notice_stays_away(db: PgPool) {
    let r = seed(&db).await;
    call(
        &r,
        "admin",
        "PUT",
        "/notifications/preferences",
        "",
        json!({"muted":["backup"]}),
        200,
    )
    .await;
    record(&db, 0, "failed").await;
    backup::watch(&db).await.unwrap();
    assert_eq!(unread(&r, "admin").await, 0);
}
