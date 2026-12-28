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
pub(super) async fn start(db: &PgPool) -> Router {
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
pub(super) fn message(id: &str, body: &str, at: i64) -> Value {
    json!({"id":id,"body":body,"sender":"Local","occurred_at":at})
}
pub(super) async fn send(r: &Router, messages: Value) -> Value {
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

#[sqlx::test]
async fn informal_retractions_guard_routines_and_preserve_history(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = start(&db).await;
    assisted(&r, &db).await;
    let t = now() - 10000;
    send(
        &r,
        json!([
            message("1", "Gue udah Demo", t),
            message("2", "eh ralat, blm selesai ternyata", t + 1),
            message("3", "Update: Testing", t + 2)
        ]),
    )
    .await;
    drain(&db).await;
    let data = inbox(&r).await;
    let demo = data["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["summary"] == "Demo")
        .unwrap();
    assert_eq!(demo["status"], "pending");
    assert_eq!(demo["evidence"].as_array().unwrap().len(), 2);
    assert_eq!(data["daily"]["activities"], 0);
    send(
        &r,
        json!([message("4", "eh ralat, blm bener hasilnya", t + 3)]),
    )
    .await;
    drain(&db).await;
    let result = inbox(&r).await;
    let old = result["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["summary"] == "Testing")
        .unwrap();
    assert_eq!(old["status"], "applied");
    assert_eq!(old["reconciliation"], true);
    assert_eq!(old["evidence"].as_array().unwrap().len(), 2);
}

#[sqlx::test]
async fn whatsapp_phone_directory(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = start(&db).await;
    sqlx::raw_sql("update personnel set short_name='Andi' where id='staff';
        update tenants set division='ps' where id='private';
        insert into personnel(id,email,full_name,short_name,role) values
            ('bud','bud@example.invalid','Budi Test','Budi','staff'),
            ('cit','cit@example.invalid','Citra Test','Citra','staff');
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values
            ('private','bud',0,0),('private','cit',0,0);
        insert into project_divisions(project_id,tenant_id,owner_id,joined_at) values('p','private','bud',0);")
        .execute(&db).await.unwrap();
    let both = "tnt_tps1,private";
    for (id, number, expected) in [
        ("staff", "0800-0000-0001", "+6280000000001"),
        ("bud", "6280000000002", "+6280000000002"),
        ("cit", "+62 800 0000 0003", "+6280000000003"),
    ] {
        let res = call(
            &r,
            "admin",
            "PATCH",
            &format!("/personnel/{id}"),
            both,
            json!({"whatsapp_number":number}),
            200,
        )
        .await;
        assert_eq!(res["whatsapp_number"], expected);
    }
    for invalid in ["+6280000000001", "6280000000001@lid", "123"] {
        call(
            &r,
            "admin",
            "PATCH",
            "/personnel/bud",
            both,
            json!({"whatsapp_number":invalid}),
            400,
        )
        .await;
    }
    call(
        &r,
        "staff",
        "PATCH",
        "/personnel/staff",
        TEAM,
        json!({"whatsapp_number":null}),
        403,
    )
    .await;
    let list = call(&r, "staff", "GET", "/personnel", TEAM, Value::Null, 200).await;
    assert!(!list.to_string().contains("whatsapp_number"));
    let chats = [
        (
            "6280000000001@c.us",
            "titip update ya, Budi udah deploy collector ke staging",
        ),
        (
            "6280000000003@c.us",
            "Budi dan Dani sudah selesai smoke test",
        ),
        (
            "6280000000002:7@s.whatsapp.net",
            "eh bentar, yg ngetes tadi gue sama Citra, Dani cuma join call",
        ),
        (
            "6280000000002@s.whatsapp.net",
            "Gue udah pasang agent di app01 sama app02",
        ),
        ("6280000000002@lid", "Gue udah kirim dokumen"),
        ("6280000000099@c.us", "Gue udah kirim quotation"),
    ];
    let stamp = now() - 60000;
    let messages: Vec<_> = chats.iter().enumerate().map(|(i,(from,body))|
        json!({"id":format!("phone{i}"),"sender":from,"body":body,"occurred_at":stamp+i as i64*1000})
    ).collect();
    send(&r, json!(messages)).await;
    drain(&db).await;
    let data = call(&r, "admin", "GET", "/intelligence", both, Value::Null, 200).await;
    let items = data["items"].as_array().unwrap();
    for i in items {
        println!(
            "{} | speaker {} | contributor {} | assignee {}",
            i["summary"],
            i["speaker"]["personnel_id"],
            i["suggested"]["personnel_id"],
            i["assignee"]
        );
    }
    let find = |term: &str| {
        items
            .iter()
            .find(|i| i["summary"].as_str().unwrap().contains(term))
            .unwrap()
    };
    assert_eq!(find("staging")["speaker"]["personnel_id"], "staff");
    assert_eq!(find("staging")["suggested"]["personnel_id"], "bud");
    assert_eq!(find("app01")["suggested"]["tenant_id"], "private");
    assert_eq!(find("app01")["remember_allowed"], false);
    for term in ["dokumen", "quotation"] {
        assert!(find(term)["suggested"].is_null());
    }
    let mut contributors: Vec<_> = items
        .iter()
        .filter(|i| i["summary"].as_str().unwrap().contains("smoke test"))
        .map(|i| i["suggested"]["personnel_id"].as_str().unwrap())
        .collect();
    contributors.sort();
    assert_eq!(contributors, ["bud", "cit"]);
    assert!(!inbox(&r).await.to_string().contains("6280000000"));
    call(
        &r,
        "admin",
        "PATCH",
        "/personnel/bud",
        both,
        json!({"whatsapp_number":""}),
        200,
    )
    .await;
    call(
        &r,
        "admin",
        "PATCH",
        "/personnel/cit",
        both,
        json!({"whatsapp_number":"080000000002"}),
        200,
    )
    .await;
    let again = call(&r, "admin", "GET", "/intelligence", both, Value::Null, 200).await;
    let old = again["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|i| i["summary"].as_str().unwrap().contains("app01"))
        .unwrap();
    assert!(old["suggested"].is_null());
    assert_eq!(old["sender_conflict"], true);
    assert_eq!(old["remember_allowed"], false);
}

#[sqlx::test]
async fn whatsapp_lid_and_deadline(db: PgPool) {
    if std::env::var("RADAR_WHATSAPP").as_deref() != Ok("mock") {
        return;
    }
    let r = start(&db).await;
    call(
        &r,
        "admin",
        "PATCH",
        "/personnel/staff",
        TEAM,
        json!({"whatsapp_number":"080000000001"}),
        200,
    )
    .await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let stub = Router::new()
        .route(
            "/api/trial/lids/42",
            axum::routing::get(|h: HeaderMap| async move {
                assert_eq!(h["x-api-key"], "dummy");
                Json(json!({"lid":"42@lid","pn":"6280000000001@c.us"}))
            }),
        )
        .route(
            "/api/trial/lids/43",
            axum::routing::get(|| async {
                Json(json!({"lid":"999@lid","pn":"6280000000001@c.us"}))
            }),
        );
    let server = tokio::spawn(async move { axum::serve(listener, stub).await.unwrap() });
    send(&r,json!([
        {"id":"a","sender":"42@lid","body":"Gue udah cek dashboard","occurred_at":now()-3000},
        {"id":"b","sender":"43@lid","body":"Gue udah kirim laporan","occurred_at":now()-2000},
        {"id":"c","sender":"42@lid","body":"@Citra tolong bukain port 443 paling lambat besok jam 10","occurred_at":now()-1000}
    ])).await;
    let mut events:Vec<Value>=sqlx::query_scalar("update source_events set lease='trial',state='processing'
        where source='whatsapp' returning jsonb_build_object('id',id,'sender',sender,'new',true,'verifiable',sender_verifiable)")
        .fetch_all(&db).await.unwrap();
    intelligence::resolve_batch(&db, &mut events, "trial", &base, "trial", "dummy")
        .await
        .unwrap();
    server.abort();
    for e in events {
        if e["sender"] == "42@lid" {
            assert_eq!(e["identity"], "staff");
        } else {
            assert!(e["identity"].is_null());
        }
    }
    sqlx::query("update source_events set state='queued',lease=null where lease='trial'")
        .execute(&db)
        .await
        .unwrap();
    drain(&db).await;
    let data = inbox(&r).await;
    let list = data["items"].as_array().unwrap();
    let item = list.iter().find(|i| i["kind"] == "action").unwrap();
    assert_eq!(item["deadline_time"], "10:00", "{item}");
    assert_eq!(item["speaker"]["personnel_id"], "staff");
    let path = format!("/intelligence/{}/review", item["id"].as_str().unwrap());
    call(
        &r,
        "admin",
        "POST",
        &path,
        TEAM,
        json!({"action":"approve","version":1}),
        200,
    )
    .await;
    let record: Value =
        sqlx::query_scalar("select to_jsonb(r) from project_records r where kind='action'")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(record["deadline_time"], "10:00");
    let path = format!("/intelligence/records/{}", record["id"].as_str().unwrap());
    call(
        &r,
        "admin",
        "POST",
        &path,
        TEAM,
        json!({"deadline_time":"25:00","version":record["version"]}),
        400,
    )
    .await;
    call(
        &r,
        "admin",
        "POST",
        &path,
        TEAM,
        json!({"deadline_time":"14:30","version":record["version"]}),
        200,
    )
    .await;
    let updated = inbox(&r).await;
    assert_eq!(
        updated["daily"]["deadlines"][0]["deadline_time"], "14:30",
        "{updated}"
    );
    call(
        &r,
        "admin",
        "PATCH",
        "/personnel/staff",
        TEAM,
        json!({"whatsapp_number":"080000000002"}),
        200,
    )
    .await;
    let count: i64 = sqlx::query_scalar("select count(*) from whatsapp_lid_links")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(count, 0);
}

#[sqlx::test]
async fn managed_whatsapp_pairing(db: PgPool) {
    use hmac::{Hmac, Mac};
    use sha2::Sha512;
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };
    let r = setup(&db).await;
    let stage = Arc::new(AtomicUsize::new(0));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let mock = Router::new().fallback({
        let stage = stage.clone();
        move |req: Request| async move {
            assert_eq!(req.headers()["x-api-key"],"synthetic-test-key-00000000000000");
            match (req.method().as_str(),req.uri().path()) {
                ("GET","/api/sessions/default") => match stage.load(Ordering::SeqCst) {
                    0 => StatusCode::NOT_FOUND.into_response(),
                    1 => Json(json!({"status":"SCAN_QR_CODE"})).into_response(),
                    4 => Json(json!({"status":"STOPPED"})).into_response(),
                    5 => Json(json!({"status":"FAILED"})).into_response(),
                    n => Json(json!({"status":"WORKING","me":{"id":format!("62800000000{n}@c.us")},"config":{"key":"private"}})).into_response(),
                },
                ("POST","/api/sessions/default/start") if stage.load(Ordering::SeqCst)==4 => {
                    stage.store(2,Ordering::SeqCst);
                    StatusCode::OK.into_response()
                },
                ("POST","/api/sessions/default/restart") if stage.load(Ordering::SeqCst)==5 => {
                    stage.store(2,Ordering::SeqCst);
                    StatusCode::OK.into_response()
                },
                ("POST","/api/sessions") => {
                    assert_eq!(stage.load(Ordering::SeqCst),0);
                    stage.store(1,Ordering::SeqCst);
                    StatusCode::CREATED.into_response()
                },
                ("GET","/api/default/auth/qr") => b"\x89PNG\r\n\x1a\nDummy".to_vec().into_response(),
                ("GET","/api/default/groups") => {
                    assert!(req.uri().query().unwrap().contains("exclude=participants"));
                    Json(json!({"123@g.us":{"id":"123@g.us","subject":"Pilot","participants":["private"]},
                        "private":{"id":"123@c.us"}})).into_response()
                },
                ("DELETE","/api/sessions/default") => {
                    stage.store(0,Ordering::SeqCst);
                    StatusCode::NO_CONTENT.into_response()
                },
                _ => StatusCode::BAD_REQUEST.into_response()
            }
        }
    });
    let server = tokio::spawn(async move { axum::serve(listener, mock).await.unwrap() });
    intelligence::TEST_GATEWAY.scope(base,async {
        let path="/intelligence/whatsapp/gateway";
        call(&r,"staff","POST",path,TEAM,json!({"action":"connect"}),403).await;
        let qr=call(&r,"admin","POST",path,TEAM,json!({"action":"connect"}),200).await;
        assert!(qr["qr"].as_str().unwrap().starts_with("data:image/png;base64,"));
        stage.store(2,Ordering::SeqCst);
        let state=call(&r,"admin","POST",path,TEAM,json!({"action":"status"}),200).await;
        assert!(!state.to_string().contains("private"));
        let key = &state["account"];
        let enable=json!({"action":"enable","account":key});
        configure(&r,enable.clone()).await;
        for stopped in [4,5] {
            stage.store(stopped,Ordering::SeqCst);
            let resumed=call(&r,"admin","POST",path,TEAM,json!({"action":"connect"}),200).await;
            assert_eq!(resumed["linked"],true);
        }
        let list=call(&r,"admin","POST",path,TEAM,json!({"action":"groups","account":key}),200).await;
        assert_eq!(list["groups"],json!([{"id":"123@g.us","name":"Pilot"}]));
        let mut map=json!({"action":"map","account":key,"group_id":"other@g.us","project_id":"p"});
        call(&r,"admin","POST",WA,TEAM,map.clone(),409).await;
        map["group_id"]=json!("123@g.us");
        configure(&r,map).await;
        call(&r,"admin","PATCH","/personnel/staff",TEAM,json!({"whatsapp_number":"080000000001"}),200).await;
        let webhook = |acct:&str,group:&str,secret:&[u8]| {
            let text=json!({"timestamp":now(),"event":"message","session":"default","me":{"id":acct},
                "payload":{"id":format!("false_{group}_test_42@lid"),"body":"Gue udah cek dashboard",
                    "_data":{"key":{"participant":"42@lid","remoteJid":group,"fromMe":false,"participantAlt":"6280000000001@s.whatsapp.net"}}}}).to_string();
            let mut mac=Hmac::<Sha512>::new_from_slice(secret).unwrap();
            mac.update(text.as_bytes());
            let sig = format!("{:x}",mac.finalize().into_bytes());
            r.clone().oneshot(Request::builder().method("POST").uri("/api/webhooks/waha")
                .header("x-webhook-hmac",sig).header("x-webhook-hmac-algorithm","sha512")
                .header("content-type","application/json").body(Body::from(text)).unwrap())
        };
        let hmac=b"synthetic-test-mac-00000000000000";
        let api_key=b"synthetic-test-key-00000000000000";
        assert_eq!(webhook("628000000002@c.us","123@g.us",api_key).await.unwrap().status(),403);
        assert_eq!(webhook("628000000002@c.us","other@g.us",hmac).await.unwrap().status(),403);
        assert_eq!(webhook("628000000002@c.us","123@g.us",hmac).await.unwrap().status(),200);
        drain(&db).await;
        let view=inbox(&r).await;
        assert_eq!(view["items"][0]["processing_mode"],"shadow");
        assert_eq!(view["items"][0]["speaker"]["personnel_id"],"staff");
        assert!(!view.to_string().contains("6280000000001"));
        assert_eq!(view["items"][0]["automatic"],false);
        stage.store(3,Ordering::SeqCst);
        assert_eq!(webhook("628000000003@c.us","123@g.us",hmac).await.unwrap().status(),403);
        let other=call(&r,"admin","POST",path,TEAM,json!({"action":"status"}),200).await;
        assert_eq!(other["mismatch"],true);
        call(&r,"admin","POST",WA,TEAM,json!({"action":"enable","account":other["account"]}),409).await;
        configure(&r,json!({"action":"disconnect"})).await;
        assert_eq!(stage.load(Ordering::SeqCst),0);
        let health=call(&r,"admin","GET",WA,TEAM,Value::Null,200).await;
        assert_eq!(health["connections"][0]["groups"][0]["enabled"],false);
    }).await;
    server.abort();
}
