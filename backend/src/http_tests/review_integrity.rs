use super::intelligence_flow::{POST_EVENTS, TEAM, WA, setup};
use super::*;

async fn staff(r: &Router, method: &str, url: &str, v: Value) -> Value {
    call(r, "staff", method, url, TEAM, v, 200).await
}
async fn mock(db: &PgPool) -> Router {
    let r = setup(db).await;
    for v in [
        json!({"action":"enable"}),
        json!({"action":"map","group_id":"123@g.us","project_id":"p"}),
    ] {
        call(&r, "admin", "POST", WA, TEAM, v, 200).await;
    }
    r
}
async fn send(db: &PgPool, r: &Router, items: Value) -> Value {
    let out = call(
        r,
        "admin",
        "POST",
        POST_EVENTS,
        TEAM,
        json!({"group_id":"123@g.us","approved":true,"messages":items}),
        200,
    )
    .await;
    if out["accepted"] != 0 {
        super::contextual::advance(db).await;
        intelligence::process(db).await.unwrap();
    }
    out
}
fn msg(id: &str, text: &str, revision: i64) -> Value {
    json!({"id":id,"sender":"Test","body":text,"revision":revision,"occurred_at":1767268800000_i64})
}
async fn pending(r: &Router, kind: &str) -> Value {
    let result = staff(
        r,
        "GET",
        &format!("/intelligence?status=active&project_id=p&kind={kind}&limit=1"),
        Value::Null,
    )
    .await;
    let item = &result["items"][0];
    assert_eq!(item["kind"], kind, "{result}");
    item.clone()
}
fn url(p: &Value) -> String {
    format!("/intelligence/{}/review", p["id"].as_str().unwrap())
}
async fn approve(r: &Router, p: &Value, expected: &str) {
    let out = staff(
        r,
        "POST",
        &url(p),
        json!({"action":"approve","version":p["version"],"confirmed":true}),
    )
    .await;
    assert_eq!(out["status"], expected, "{out}");
}
async fn extract(db: &PgPool, r: &Router, version: i64) {
    staff(
        r,
        "POST",
        "/intelligence/google/g",
        json!({"version":version}),
    )
    .await;
    assert!(intelligence::process(db).await.unwrap())
}

#[sqlx::test]
async fn rematch_withdraws_old_proposals(db: PgPool) {
    let r = setup(&db).await;
    sqlx::raw_sql("insert into projects(id,customer_id,owner_id,tenant_id,created_by,created_at,updated_at) values('q','c','staff','tnt_tps1','staff',0,0);
       update import_candidates set source_title='Funnel: won' where id='g'").execute(&db).await.unwrap();
    extract(&db, &r, 1).await;
    let old = pending(&r, "funnel_status").await;
    approve(&r, &pending(&r, "update").await, "applied").await;
    let changed = staff(
        &r,
        "PATCH",
        "/google-import/candidates/g",
        json!({"match_project_id":"q","version":1}),
    )
    .await;
    assert_eq!(changed["association_revision"], 2);
    call(
        &r,
        "staff",
        "POST",
        &url(&old),
        TEAM,
        json!({"version":1,"action":"approve","confirmed":true}),
        409,
    )
    .await;
    extract(&db, &r, 2).await;
    let v = staff(
        &r,
        "GET",
        "/intelligence?source=gmail&status=active&kind=funnel_status",
        Value::Null,
    )
    .await;
    assert_eq!(v["items"].as_array().unwrap().len(), 1);
    assert_eq!(v["items"][0]["project_id"], "q");
    let history = staff(
        &r,
        "GET",
        "/intelligence?project_id=p&status=applied",
        Value::Null,
    )
    .await;
    assert_eq!(history["items"][0]["reconciliation"], true);
    assert_eq!(
        sqlx::query_scalar::<_, String>("select funnel_status from projects where id='p'")
            .fetch_one(&db)
            .await
            .unwrap(),
        "above_funnel"
    );
}

#[sqlx::test]
async fn one_activity_across_inbox_batch_and_manual(db: PgPool) {
    let r = setup(&db).await;
    sqlx::query(r#"update import_candidates set target='activity',source_title='Done: Demo',fields_json='{"summary":"Product demonstration"}'"#).execute(&db).await.unwrap();
    extract(&db, &r, 2).await;
    approve(&r, &pending(&r, "activity").await, "applied").await;
    let saved = staff(
        &r,
        "POST",
        "/google-import/commit",
        json!({"ids":["g"],"versions":{"g":2}}),
    )
    .await;
    assert_eq!(saved["items"][0]["status"], "imported", "{saved}");
    let id = saved["items"][0]["result_id"].as_str().unwrap();
    staff(
        &r,
        "PATCH",
        &format!("/activities/{id}"),
        json!({"summary":"Corrected"}),
    )
    .await;
    let mut manual =
        json!({"type_id":"meeting","summary":"Demo","date":"2026-01-01","project_id":"p"});
    call(
        &r,
        "staff",
        "POST",
        "/activities",
        TEAM,
        manual.clone(),
        409,
    )
    .await;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from activities")
            .fetch_one(&db)
            .await
            .unwrap(),
        1
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from activity_evidence")
            .fetch_one(&db)
            .await
            .unwrap(),
        1
    );
    manual["allow_duplicate"] = json!(true);
    call(&r, "staff", "POST", "/activities", TEAM, manual, 201).await;
}

#[sqlx::test]
async fn historical_funnel_needs_explicit_review(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = mock(&db).await;
    staff(&r, "PATCH", "/projects/p", json!({"funnel_status":"won"})).await;
    send(&db, &r, json!([msg("1", "Funnel: commit", 0)])).await;
    approve(&r, &pending(&r, "funnel_status").await, "conflict").await;
    let conflict = pending(&r, "funnel_status").await;
    assert_eq!(conflict["current"]["current_stage"], "close_won");
    call(&r,"staff","POST",&url(&conflict),TEAM,json!({"action":"rebase","version":conflict["version"],"funnel_revision":conflict["current"]["funnel_revision"]}),409).await;
    staff(&r,"POST",&url(&conflict),json!({"action":"rebase","change_closed":true,"version":conflict["version"],"funnel_revision":conflict["current"]["funnel_revision"]})).await;
    approve(&r, &pending(&r, "funnel_status").await, "applied").await;
    let project = staff(&r, "GET", "/projects/p", Value::Null).await;
    assert_eq!(project["funnel_status"], "commit");
    assert_eq!(project["is_closed"], false);
}

#[sqlx::test]
async fn corrected_resolved_blocker_requires_choice(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = mock(&db).await;
    send(&db, &r, json!([msg("1", "Blocker: Missing device", 0)])).await;
    approve(&r, &pending(&r, "blocker").await, "applied").await;
    let id = sqlx::query_scalar::<_, String>("select id from project_records")
        .fetch_one(&db)
        .await
        .unwrap();
    staff(
        &r,
        "POST",
        &format!("/intelligence/records/{id}"),
        json!({"version":1,"status":"resolved","summary":"Equipment arrived","assignee":"Test"}),
    )
    .await;
    send(&db, &r, json!([msg("2", "Blocker: Missing device", 0)])).await;
    approve(&r, &pending(&r, "blocker").await, "conflict").await;
    let p = pending(&r, "blocker").await;
    assert_eq!(p["related"][0]["id"], id);
    staff(&r,"POST",&url(&p),json!({"action":"approve","version":p["version"],"decision":"attach","related_id":id,"related_version":2})).await;
    assert_eq!(
        sqlx::query_scalar::<_, String>("select status from project_records")
            .fetch_all(&db)
            .await
            .unwrap(),
        vec!["resolved"]
    );
    send(&db, &r, json!([msg("3", "Blocker: Missing device", 0)])).await;
    approve(&r, &pending(&r, "blocker").await, "conflict").await;
    let p = pending(&r, "blocker").await;
    staff(&r,"POST",&url(&p),json!({"action":"approve","version":p["version"],"decision":"reopen","related_id":id,"related_version":2})).await;
    assert_eq!(
        sqlx::query_scalar::<_, String>("select status from project_records")
            .fetch_all(&db)
            .await
            .unwrap(),
        vec!["open"]
    );
}

#[sqlx::test]
async fn corrected_and_withdrawn_mock(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = mock(&db).await;
    send(&db, &r, json!([msg("1", "Action: old", 0)])).await;
    let old = pending(&r, "action").await;
    let revised = json!([msg("1", "Action: revised", 1)]);
    assert_eq!(send(&db, &r, revised.clone()).await["corrected"], 1);
    assert_eq!(send(&db, &r, revised).await["replayed"], 1);
    call(
        &r,
        "staff",
        "POST",
        &url(&old),
        TEAM,
        json!({"action":"approve","version":1}),
        409,
    )
    .await;
    approve(&r, &pending(&r, "action").await, "applied").await;
    let out = send(
        &db,
        &r,
        json!([{"id":"1","withdrawn":true,"revision":2,"occurred_at":1767268800000_i64}]),
    )
    .await;
    assert_eq!(out["withdrawn"], 1);
    let result = staff(&r, "GET", "/intelligence?status=applied", Value::Null).await;
    assert_eq!(result["items"][0]["reconciliation"], true);
    assert_eq!(result["records"][0]["summary"], "revised");
}

#[sqlx::test]
async fn frozen_confirmation_and_filtered_pages(db: PgPool) {
    let r = setup(&db).await;
    let batch = staff(&r, "GET", "/google-import/batches/b", Value::Null).await;
    let candidate = &batch["candidates"][0];
    let mut snapshot = json!({"version":candidate["version"],"association_revision":candidate["association_revision"],
        "target":candidate["target"],"fields":candidate["fields"],"match":candidate["match"]});
    snapshot["fields"]["funnel_status"] = json!("lost");
    let stale = staff(
        &r,
        "POST",
        "/google-import/commit",
        json!({"ids":["g"],"versions":{"g":1},"confirmed":true,"snapshots":{"g":snapshot}}),
    )
    .await;
    assert_eq!(stale["items"][0]["status"], "failed");
    assert_eq!(
        sqlx::query_scalar::<_, String>("select funnel_status from projects where id='p'")
            .fetch_one(&db)
            .await
            .unwrap(),
        "above_funnel"
    );
    for kind in ["action", "blocker", "action"] {
        staff(
            &r,
            "POST",
            "/intelligence/manual",
            json!({"project_id":"p","kind":kind,"summary":id()}),
        )
        .await;
    }
    sqlx::query("insert into project_records(id,tenant_id,project_id,kind,summary,source,status,created_at,updated_at)
       select i::text,'tnt_tps1','p','blocker','Work','manual',case when i=1 then 'open' else 'resolved' end,i,i from generate_series(1,52) i")
        .execute(&db).await.unwrap();
    let path = "/intelligence?project_id=p&status=active&kind=action&source=manual&limit=1";
    let first = staff(&r, "GET", path, Value::Null).await;
    let second = staff(
        &r,
        "GET",
        &format!("{path}&offset=1&record_offset=50"),
        Value::Null,
    )
    .await;
    assert_eq!(first["has_more"], true);
    assert_eq!(second["has_more"], false);
    assert_eq!(second["items"][0]["kind"], "action");
    assert_ne!(first["items"][0]["id"], second["items"][0]["id"]);
    assert_eq!(first["pending_count"], 3);
    assert_eq!(first["open_records"][0]["id"], "1");
    assert_eq!(second["timeline_records"].as_array().unwrap().len(), 2);
}
