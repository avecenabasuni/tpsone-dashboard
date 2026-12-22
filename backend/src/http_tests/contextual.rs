use super::intelligence_flow::{POST_EVENTS, TEAM, WA, setup};
use super::*;

pub(super) async fn advance(db: &PgPool) {
    // Only advance the fixture's scheduling boundary, never change evidence time.
    sqlx::query(
        "update source_events set available_at=0 where source='whatsapp' and state='queued'",
    )
    .execute(db)
    .await
    .unwrap();
}
async fn configure(r: &Router, v: Value) {
    call(r, "admin", "POST", WA, TEAM, v, 200).await;
}
async fn start(db: &PgPool) -> Router {
    assert!(
        std::env::var("RADAR_INTELLIGENCE_PROVIDER")
            .unwrap_or_default()
            .is_empty()
    );
    let r = setup(db).await;
    configure(&r, json!({"action":"enable"})).await;
    configure(
        &r,
        json!({"action":"map","project_id":"p","group_id":"123@g.us"}),
    )
    .await;
    r
}
async fn assisted(r: &Router, db: &PgPool) {
    call(r,"admin","POST",WA,TEAM,json!({"action":"configure","mode":"assisted","confirmed":true,"interval_minutes":15,"window_minutes":30}),409).await;
    send(
        r,
        json!([message("validation", "Dependency: Sample", now())]),
    )
    .await;
    drain(db).await;
    let data = inbox(r).await;
    let sample = data["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["kind"] == "dependency")
        .unwrap();
    call(
        r,
        "staff",
        "POST",
        &format!("/intelligence/{}/review", sample["id"].as_str().unwrap()),
        TEAM,
        json!({"action":"approve","version":sample["version"]}),
        200,
    )
    .await;
    configure(r,json!({"action":"routines","project_id":"p","group_id":"123@g.us","sender":"Local","owner_id":"staff",
        "routines":[{"kind":"activity","summary":"Demo"},{"kind":"blocker","summary":"Access"},{"kind":"update","summary":"Testing"}]})).await;
    configure(r,json!({"action":"configure","mode":"assisted","confirmed":true,"interval_minutes":15,"window_minutes":30})).await;
}
fn message(id: &str, body: &str, at: i64) -> Value {
    json!({"id":id,"body":body,"sender":"Local","occurred_at":at})
}
async fn send(r: &Router, messages: Value) -> Value {
    call(
        r,
        "admin",
        "POST",
        POST_EVENTS,
        TEAM,
        json!({"group_id":"123@g.us","approved":true,"messages":messages}),
        200,
    )
    .await
}
async fn inbox(r: &Router) -> Value {
    call(
        r,
        "staff",
        "GET",
        "/intelligence?project_id=p",
        TEAM,
        Value::Null,
        200,
    )
    .await
}
async fn drain(db: &PgPool) {
    advance(db).await;
    for _ in 0..10 {
        if !intelligence::process(db).await.unwrap() {
            return;
        }
    }
    panic!("queue failed to drain")
}

#[sqlx::test]
async fn chronological_shadow_context_and_late_overlap(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = start(&db).await;
    let t = now() - 100_000;
    send(
        &r,
        json!([
            message("b", "Missing cable", t + 1000),
            message("a", "Blocker:", t)
        ]),
    )
    .await;
    let due: i64 = sqlx::query_scalar("select min(available_at) from source_events")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(due % 1_200_000, 0);
    drain(&db).await;
    let list = inbox(&r).await;
    assert_eq!(list["items"][0]["summary"], "Missing cable", "{list}");
    assert_eq!(list["items"][0]["processing_mode"], "shadow");
    assert_eq!(list["items"][0]["evidence"][0]["body"], "Blocker:");
    assert_eq!(list["items"][0]["evidence"].as_array().unwrap().len(), 2);
    assert_eq!(list["records"], json!([]));
    send(&r, json!([message("d", "Send agenda", t + 4000)])).await;
    drain(&db).await;
    send(&r, json!([message("c", "Action:", t + 3000)])).await;
    drain(&db).await;
    let list = inbox(&r).await;
    assert_eq!(list["items"].as_array().unwrap().len(), 2, "{list}");
    assert!(
        list["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|p| p["kind"] == "action" && p["summary"] == "Send agenda")
    );
    assert_eq!(
        send(&r, json!([message("c", "Action:", t + 3000)])).await["accepted"],
        0
    );
    assert!(!intelligence::process(&db).await.unwrap());
}

#[sqlx::test]
async fn assisted_allowlist_and_duplicates(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = start(&db).await;
    assisted(&r, &db).await;
    let t = now();
    let mut unknown = message("4", "Update: Testing", t);
    unknown["sender"] = json!("Other");
    send(
        &r,
        json!([
            message("1", "I completed Demo", t),
            message("2", "Blocker: Access", t),
            message("3", "Funnel: won", t),
            unknown,
            message("5", "Update: Testing", t),
            message("6", "Action: Change deadline", t),
            message("7", "Done: Demo", t - 86400000)
        ]),
    )
    .await;
    drain(&db).await;
    let first = inbox(&r).await;
    assert_eq!(first["daily"]["activities"], 1, "{first}");
    assert_eq!(first["daily"]["new_blockers"], 1, "{first}");
    assert_eq!(first["daily"]["progress"], 2, "{first}");
    assert_eq!(first["daily"]["pending_reviews"], 4, "{first}");
    assert_eq!(
        first["items"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|p| p["automatic"] == true)
            .count(),
        3
    );
    assert_eq!(
        sqlx::query_scalar::<_, String>("select funnel_status from projects where id='p'")
            .fetch_one(&db)
            .await
            .unwrap(),
        "above_funnel"
    );
    send(
        &r,
        json!([
            message("8", "I completed Demo", t),
            message("9", "Blocker: Access", t)
        ]),
    )
    .await;
    drain(&db).await;
    let again = inbox(&r).await;
    assert_eq!(again["daily"]["activities"], 1);
    assert_eq!(again["daily"]["pending_reviews"], 4, "{again}");
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from activity_evidence")
            .fetch_one(&db)
            .await
            .unwrap(),
        2
    );
    assert_eq!(again["daily"]["new_blockers"], 1);
    assert_eq!(again["open_records"].as_array().unwrap().len(), 1);
}

#[sqlx::test]
async fn disabled_pauses_and_shadow_backlog_cannot_auto_apply(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = start(&db).await;
    send(&r, json!([message("1", "Done: Demo", now())])).await;
    configure(&r, json!({"action":"disable"})).await;
    advance(&db).await;
    assert!(!intelligence::process(&db).await.unwrap());
    configure(&r, json!({"action":"enable"})).await;
    call(
        &r,
        "admin",
        "POST",
        WA,
        TEAM,
        json!({"action":"configure","mode":"assisted","interval_minutes":15,"window_minutes":30}),
        400,
    )
    .await;
    assisted(&r, &db).await;
    drain(&db).await;
    let data = inbox(&r).await;
    assert_eq!(data["items"][0]["processing_mode"], "shadow");
    assert_eq!(data["daily"]["activities"], 0);
    send(&r, json!([message("2", "Blocker: Access", now())])).await;
    configure(
        &r,
        json!({"action":"configure","mode":"shadow","interval_minutes":20,"window_minutes":10}),
    )
    .await;
    drain(&db).await;
    assert_eq!(inbox(&r).await["daily"]["new_blockers"], 0);
}

#[sqlx::test]
async fn slice_boundary_preserves_context_and_pending_rows(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = start(&db).await;
    let t = now() - 100_000;
    let mut rows: Vec<_> = (0..11)
        .map(|i| message(&format!("f{i}"), "Thanks", t + i))
        .collect();
    rows.push(message("head", "Action:", t + 12));
    rows.push(message("tail", "Check pins", t + 13));
    send(&r, Value::Array(rows)).await;
    advance(&db).await;
    assert!(intelligence::process(&db).await.unwrap());
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from source_events where state='queued'")
            .fetch_one(&db)
            .await
            .unwrap(),
        1
    );
    drain(&db).await;
    let list = inbox(&r).await;
    assert_eq!(list["items"].as_array().unwrap().len(), 1);
    assert_eq!(list["items"][0]["summary"], "Check pins");
    assert_eq!(list["items"][0]["evidence"].as_array().unwrap().len(), 2);
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "select count(distinct batch_id) from source_events where state='processed'"
        )
        .fetch_one(&db)
        .await
        .unwrap(),
        2
    );
}

#[sqlx::test]
async fn central_cross_team_contributions(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = start(&db).await;
    sqlx::raw_sql("update tenants set division='ps' where id='private';
        insert into personnel(id,email,full_name,short_name,role) values('engineer','ps@example.invalid','Budi Test','Budi','staff');
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values('private','engineer',0,0);
        insert into project_divisions(project_id,tenant_id,owner_id,joined_at) values('p','private','engineer',0);")
        .execute(&db).await.unwrap();
    let both = "tnt_tps1,private";
    let health = call(&r, "admin", "GET", WA, both, Value::Null, 200).await;
    assert_eq!(health["connections"].as_array().unwrap().len(), 1);
    assert_eq!(health["connections"][0]["mode"], "shadow");
    call(&r,"admin","POST",POST_EVENTS,TEAM,json!({"group_id":"other@g.us","approved":true,"messages":[message("no","Done: No",now())]}),403).await;
    send(
        &r,
        json!([message("report","Budi sudah instalasi agent",now()),
        message("plan","Budi akan verifikasi 2027-01-20",now()),
        {"id":"self","sender":"opaque","body":"I completed handover","occurred_at":now()}]),
    )
    .await;
    drain(&db).await;
    let data = call(&r, "admin", "GET", "/intelligence", both, Value::Null, 200).await;
    let find = |id: &str| {
        data["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|i| i["summary"].as_str().unwrap().contains(id))
            .unwrap()
    };
    let report = find("instalasi");
    assert_eq!(report["suggested"]["personnel_id"], "engineer", "{data}");
    assert_eq!(report["speaker"]["personnel_id"], "staff");
    assert_eq!(report["remember_allowed"], false);
    assert_eq!(find("verifikasi")["kind"], "action");
    assert_eq!(find("verifikasi")["deadline"], "2027-01-20");
    let path = |i: &Value| format!("/intelligence/{}/review", i["id"].as_str().unwrap());
    let approve = json!({"action":"approve","version":1,"contribution_team":"private","personnel_id":"engineer"});
    call(
        &r,
        "staff",
        "POST",
        &path(report),
        TEAM,
        approve.clone(),
        403,
    )
    .await;
    call(
        &r,
        "admin",
        "POST",
        &path(report),
        both,
        approve.clone(),
        200,
    )
    .await;
    let mut remember = approve.clone();
    remember["remember_sender"] = json!(true);
    call(
        &r,
        "admin",
        "POST",
        &path(find("handover")),
        both,
        remember,
        200,
    )
    .await;
    assert_eq!(sqlx::query_scalar::<_,i64>("select count(*) from activities where personnel_id='engineer' and tenant_id='private' and project_id='p'").fetch_one(&db).await.unwrap(),2);
    send(&r,json!([{"id":"next","sender":"opaque","body":"I completed documentation","occurred_at":now()}])).await;
    drain(&db).await;
    let next = call(
        &r,
        "admin",
        "GET",
        "/intelligence?kind=activity&status=active",
        both,
        Value::Null,
        200,
    )
    .await;
    assert_eq!(next["items"][0]["suggested"]["personnel_id"], "engineer");
    send(
        &r,
        json!([
            message("joint", "Budi dan Local sudah selesai pengujian", now()),
            message("ambiguous", "Done: belum selesai instalasi", now())
        ]),
    )
    .await;
    drain(&db).await;
    let data = call(
        &r,
        "admin",
        "GET",
        "/intelligence?kind=activity&status=active",
        both,
        Value::Null,
        200,
    )
    .await;
    let mut people = data["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|i| i["summary"].as_str().unwrap().contains("pengujian"))
        .map(|i| i["suggested"]["personnel_id"].as_str().unwrap())
        .collect::<Vec<_>>();
    people.sort_unstable();
    assert_eq!(people, ["engineer", "staff"]);
    assert_eq!(data["items"].as_array().unwrap().len(), 3);
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from projects")
            .fetch_one(&db)
            .await
            .unwrap(),
        1
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from project_divisions")
            .fetch_one(&db)
            .await
            .unwrap(),
        2
    );
}

#[sqlx::test]
async fn correction_only_holds_related_work(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = start(&db).await;
    assisted(&r, &db).await;
    let t = now() - 10000;
    send(
        &r,
        json!([
            message("a", "I completed Demo", t),
            message("b", "Blocker: Access", t + 1),
            message("c", "Done: belum selesai dokumentasi", t + 2),
            message("d", "Update: Testing", t + 3),
            message("e", "Koreksi: demo belum selesai", t + 4),
            message("f", "Budi sudah instalasi agent", t + 5),
            message("g", "Budi belum selesai dokumentasi", t + 6)
        ]),
    )
    .await;
    drain(&db).await;
    let result = inbox(&r).await;
    let find = |summary: &str| {
        result["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|v| v["summary"] == summary)
            .unwrap()
    };
    assert_eq!(find("Demo")["classification"], "contradiction");
    assert_eq!(find("Demo")["status"], "pending");
    assert_eq!(find("Access")["automatic"], true);
    assert_eq!(find("Testing")["automatic"], true);
    assert_eq!(
        find("Done: belum selesai dokumentasi")["classification"],
        "contradiction"
    );
    assert_ne!(
        find("Budi sudah instalasi agent")["classification"],
        "contradiction"
    );
    assert_eq!(result["daily"]["activities"], 0);
}
