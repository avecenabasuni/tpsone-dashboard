use super::*;
pub(super) const TEAM: &str = "tnt_tps1";
pub(super) const WA: &str = "/intelligence/whatsapp";
pub(super) const POST_EVENTS: &str = "/intelligence/whatsapp/import";
pub(super) async fn setup(db: &PgPool) -> Router {
    let r = fixture(db).await;
    sqlx::raw_sql("insert into customers(id,name,normalized_name,created_by,created_at,updated_at) values('c','Example','example','staff',0,0);
    insert into projects(id,customer_id,owner_id,tenant_id,created_by,created_at,updated_at,notes) values('p','c','staff','tnt_tps1','staff',0,0,'Keep');
    insert into import_batches values('b','staff','2026-01-01','2026-01-01','gmail',1,0);
    insert into import_candidates(id,batch_id,personnel_id,source_kind,source_id,source_title,source_date,target,fields_json,match_kind,match_id,created_at,updated_at)
    values('g','b','staff','gmail','1','Update','2026-01-01','project','{\"funnel_status\":\"won\",\"summary\":\"Update\"}','project','p',0,0);").execute(db).await.unwrap();
    r
}
#[sqlx::test]
async fn core_updates_work_without_whatsapp_activation(db: PgPool) {
    let r = setup(&db).await;
    let health = call(&r, "admin", "GET", WA, TEAM, Value::Null, 200).await;
    assert_eq!(health["connections"][0]["status"], "disabled");
    call(
        &r,
        "staff",
        "POST",
        "/intelligence/manual",
        TEAM,
        json!({"project_id":"p","kind":"blocker","summary":"Manual blocker"}),
        200,
    )
    .await;
    call(&r,"staff","POST","/activities",TEAM,
        json!({"project_id":"p","type_id":"meeting","date":"2026-01-01","summary":"Manual activity"}),201).await;
    sqlx::query("update import_candidates set fields_json='{}' where id='g'")
        .execute(&db)
        .await
        .unwrap();
    let res = call(
        &r,
        "staff",
        "POST",
        "/google-import/commit",
        TEAM,
        json!({"ids":["g"]}),
        200,
    )
    .await;
    assert_eq!(res["items"][0]["status"], "imported");
    let (notes, events, proposals): (String,i64,i64) = sqlx::query_as("select notes,(select count(*) from source_events),(select count(*) from change_proposals) from projects where id='p'").fetch_one(&db).await.unwrap();
    assert_eq!(notes, "Keep");
    assert_eq!((events, proposals), (2, 2));
    let inbox = call(
        &r,
        "staff",
        "GET",
        "/intelligence?project_id=p",
        TEAM,
        Value::Null,
        200,
    )
    .await;
    assert_eq!(inbox["records"][0]["source"], "gmail");
    assert!(
        inbox["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|i| i["source"] == "manual" && i["status"] == "pending")
    );
}

#[sqlx::test]
async fn stale_google_and_manual(db: PgPool) {
    let r = setup(&db).await;
    sqlx::query("update import_candidates set source_title='Funnel: won' where id='g'")
        .execute(&db)
        .await
        .unwrap();
    call(
        &r,
        "staff",
        "POST",
        "/intelligence/manual",
        TEAM,
        json!({"project_id":"p","kind":"stage","summary":"POC","value":"poc"}),
        200,
    )
    .await;
    let list = call(&r, "staff", "GET", "/intelligence", TEAM, json!(null), 200).await;
    let url = format!(
        "/intelligence/{}/review",
        list["items"][0]["id"].as_str().unwrap()
    );
    call(
        &r,
        "staff",
        "POST",
        &url,
        TEAM,
        json!({"action":"approve","version":1}),
        400,
    )
    .await;
    for status in ["in_funnel", "above_funnel"] {
        call(
            &r,
            "staff",
            "PATCH",
            "/projects/p",
            TEAM,
            json!({"funnel_status":status}),
            200,
        )
        .await;
    }
    let review = json!({"action":"approve","confirmed":true,"version":1});
    assert_eq!(
        call(&r, "staff", "POST", &url, TEAM, review.clone(), 200).await["status"],
        "conflict"
    );
    call(&r, "staff", "POST", &url, TEAM, review, 409).await;
    let input = json!({"ids":["g"],"confirmed":true,"versions":{"g":1}});
    let failed = call(
        &r,
        "staff",
        "POST",
        "/google-import/commit",
        TEAM,
        input.clone(),
        200,
    )
    .await;
    assert_eq!(failed["items"][0]["status"], "failed", "{failed}");
    assert_eq!(failed["items"][0]["conflict_code"], "funnel_conflict");
    // Additional extraction must retain the scan baseline after a failed commit.
    call(
        &r,
        "staff",
        "POST",
        "/intelligence/google/g",
        TEAM,
        json!({"version":2}),
        200,
    )
    .await;
    assert!(intelligence::process(&db).await.unwrap());
    let proposals = call(
        &r,
        "staff",
        "GET",
        "/intelligence?source=gmail&kind=funnel_status",
        TEAM,
        Value::Null,
        200,
    )
    .await;
    let draft = &proposals["items"][0];
    let path = format!("/intelligence/{}/review", draft["id"].as_str().unwrap());
    assert_eq!(
        call(
            &r,
            "staff",
            "POST",
            &path,
            TEAM,
            json!({"version":draft["version"],"action":"approve","confirmed":true}),
            200
        )
        .await["status"],
        "conflict"
    );
    call(
        &r,
        "staff",
        "PATCH",
        "/google-import/candidates/g",
        TEAM,
        json!({"match_project_id":"p","rebase":true,"version":2,"funnel_revision":failed["items"][0]["review_state"]["funnel_revision"]}),
        200,
    )
    .await;
    let input = json!({"ids":["g"],"confirmed":true,"versions":{"g":3}});
    let result = call(
        &r,
        "staff",
        "POST",
        "/google-import/commit",
        TEAM,
        input,
        200,
    )
    .await;
    assert_eq!(result["items"][0]["status"], "imported", "{result}");
    let state = call(&r, "staff", "GET", "/projects/p", TEAM, json!(null), 200).await;
    assert_eq!(state["notes"], "Keep");
    assert_eq!(state["funnel_status"], "won");
    assert_eq!(state["current_stage"], "close_won");
    let sources: Vec<String> =
        sqlx::query_scalar("select source from audit_log where entity='project_stage'")
            .fetch_all(&db)
            .await
            .unwrap();
    assert_eq!(sources, vec!["gmail"]);
}
#[sqlx::test]
async fn controls_and_mock(db: PgPool) {
    let r = setup(&db).await;
    let enable = json!({"action":"enable"});
    call(&r, "staff", "POST", WA, TEAM, enable.clone(), 403).await;
    call(&r, "staff", "GET", WA, TEAM, json!(null), 403).await;
    call(&r, "", "POST", "/webhooks/waha", "", json!({}), 404).await;
    let messages = json!({"group_id":"123@g.us","approved":true,"messages":[
       {"id":"1","sender":"Test","body":"Blocker: Missing device","occurred_at":now()},
       {"id":"2","sender":"Test","body":"Blocker: Missing device","occurred_at":now()},
       {"id":"3","sender":"Test","body":"Done: Demo","occurred_at":now()},
       {"id":"4","sender":"Test","body":"Done: Is this done?","occurred_at":now()}]});
    call(
        &r,
        "admin",
        "POST",
        POST_EVENTS,
        TEAM,
        messages.clone(),
        403,
    )
    .await;
    let mode = std::env::var("RADAR_WHATSAPP").unwrap_or_else(|_| "manual".into());
    if mode != "mock" && mode != "manual" {
        call(&r, "admin", "POST", WA, TEAM, enable, 403).await;
        return;
    }
    assert!(
        std::env::var("RADAR_INTELLIGENCE_PROVIDER")
            .unwrap_or_default()
            .is_empty()
    );
    call(&r, "admin", "POST", WA, TEAM, enable, 200).await;
    call(
        &r,
        "admin",
        "POST",
        WA,
        TEAM,
        json!({"action":"map","project_id":"p","group_id":"123@g.us"}),
        200,
    )
    .await;
    if mode == "manual" {
        let health = call(&r, "admin", "GET", WA, TEAM, Value::Null, 200).await;
        assert_eq!(health["available"], true);
        assert_eq!(health["live"], false);
        call(
            &r,
            "admin",
            "POST",
            POST_EVENTS,
            TEAM,
            messages.clone(),
            200,
        )
        .await;
        call(
            &r,
            "admin",
            "POST",
            WA,
            TEAM,
            json!({"action":"disable"}),
            200,
        )
        .await;
        call(&r, "admin", "POST", POST_EVENTS, TEAM, messages, 403).await;
        return;
    }
    for count in [4, 0] {
        assert_eq!(
            call(
                &r,
                "admin",
                "POST",
                POST_EVENTS,
                TEAM,
                messages.clone(),
                200
            )
            .await["accepted"],
            count
        );
    }
    super::contextual::advance(&db).await;
    assert!(intelligence::process(&db).await.unwrap());
    assert!(!intelligence::process(&db).await.unwrap());
    let list = call(
        &r,
        "staff",
        "GET",
        "/intelligence?project_id=p",
        TEAM,
        json!(null),
        200,
    )
    .await;
    assert_eq!(list["items"].as_array().unwrap().len(), 2, "{list}");
    assert_eq!(
        call(
            &r,
            "admin",
            "GET",
            "/intelligence",
            "private",
            json!(null),
            200
        )
        .await["items"],
        json!([])
    );
    for item in list["items"].as_array().unwrap() {
        if item["kind"] == "blocker" {
            assert_eq!(item["evidence"].as_array().unwrap().len(), 2)
        }
        let url = format!("/intelligence/{}/review", item["id"].as_str().unwrap());
        let review = json!({"action":"approve","version":item["version"],"personnel_id":"staff","contribution_team":TEAM});
        call(&r, "admin", "POST", &url, "private", review.clone(), 404).await;
        assert_eq!(
            call(&r, "staff", "POST", &url, TEAM, review, 200).await["status"],
            "applied"
        );
    }
    let timeline = call(
        &r,
        "staff",
        "GET",
        "/activities?project_id=p",
        TEAM,
        json!(null),
        200,
    )
    .await;
    assert_eq!(timeline["items"][0]["source"], "whatsapp");
    let data = call(&r, "staff", "GET", "/intelligence", TEAM, json!(null), 200).await;
    let work = &data["records"][0];
    assert_eq!(work["status"], "open");
    let url = format!("/intelligence/records/{}", work["id"].as_str().unwrap());
    for status in [200, 409] {
        call(
            &r,
            "staff",
            "POST",
            &url,
            TEAM,
            json!({"status":"resolved","version":1}),
            status,
        )
        .await;
    }
    call(
        &r,
        "admin",
        "POST",
        WA,
        TEAM,
        json!({"action":"disconnect"}),
        200,
    )
    .await;
    call(&r, "admin", "POST", POST_EVENTS, TEAM, messages, 403).await;
    let health = call(&r, "admin", "GET", WA, TEAM, json!(null), 200).await;
    assert!(health["connections"][0]["gap_since"].is_number());
    call(
        &r,
        "admin",
        "POST",
        WA,
        TEAM,
        json!({"action":"purge"}),
        200,
    )
    .await;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from source_events where body is not null")
            .fetch_one(&db)
            .await
            .unwrap(),
        0
    );
}
