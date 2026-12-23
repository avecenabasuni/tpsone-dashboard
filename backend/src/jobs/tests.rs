use super::*;

fn at(s: &str) -> NaiveDateTime {
    NaiveDateTime::parse_from_str(s, "%Y-%m-%d %H:%M").unwrap()
}

#[test]
fn jobs_start_on_time_and_catch_up() {
    let reminders = |s| Job::Reminders.due(at(s));
    assert_eq!(reminders("2026-12-22 06:59"), None);
    assert_eq!(reminders("2026-12-22 07:00").as_deref(), Some("2026-12-22"));
    assert_eq!(reminders("2026-12-22 23:59").as_deref(), Some("2026-12-22"));
    let scan = |s| Job::Scan.due(at(s));
    assert_eq!(scan("2026-12-22 01:59"), None);
    assert_eq!(scan("2026-12-22 02:00").as_deref(), Some("2026-12-22"));
    assert_eq!(scan("2026-12-22 06:29").as_deref(), Some("2026-12-22"));
    assert_eq!(scan("2026-12-22 06:30"), None);
    let digest = |s| Job::Digest.due(at(s));
    assert_eq!(digest("2026-12-21 07:29"), None);
    assert_eq!(digest("2026-12-21 07:30").as_deref(), Some("2026-12-21"));
    // Tuesday still catches up with Monday; from Wednesday on the summary is old news.
    assert_eq!(digest("2026-12-22 00:05").as_deref(), Some("2026-12-21"));
    assert_eq!(digest("2026-12-23 09:00"), None);
    assert_eq!(digest("2026-12-27 09:00"), None);
}

#[sqlx::test]
async fn a_run_is_claimed_once(db: PgPool) {
    let claim = async || {
        super::claim(&db, Job::Reminders, "2026-12-22")
            .await
            .unwrap()
    };
    let (one, two) = tokio::join!(claim(), claim());
    assert!(one ^ two, "exactly one server runs the job");
    finish(&db, Job::Reminders, "2026-12-22", true)
        .await
        .unwrap();
    assert!(!claim().await, "a finished run is never repeated");
    assert!(
        super::claim(&db, Job::Reminders, "2026-12-23")
            .await
            .unwrap()
    );
}

#[sqlx::test]
async fn a_failed_or_abandoned_run_is_retried_three_times(db: PgPool) {
    let claim = async || super::claim(&db, Job::Digest, "k").await.unwrap();
    let expire = async || {
        sqlx::query("update job_runs set lease_until=0")
            .execute(&db)
            .await
            .unwrap();
    };
    assert!(claim().await);
    finish(&db, Job::Digest, "k", false).await.unwrap();
    assert!(!claim().await, "not right after the failure");
    expire().await;
    assert!(claim().await);
    // The server stopped in the middle: nobody finished the run.
    expire().await;
    assert!(claim().await);
    expire().await;
    assert!(!claim().await, "three attempts are enough");
}
