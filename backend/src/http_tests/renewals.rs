use super::*;
async fn setup(db: &PgPool) -> Router {
    projects::tests::setup(db).await;
    sqlx::raw_sql(r#"
        insert into tenants(id,name,division,created_at,updated_at) values('m','Marketing','marketing',0,0);
        insert into personnel(id,email,full_name,short_name,role) values
        ('m','m@example.org','Marketing','M','staff'),('y','y@example.org','Other','Y','staff');
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values('m','m',0,0),('b','y',0,0);
        insert into "user"(id,email,name) select id,email,full_name from personnel where id in ('m','o','x','y');
        update personnel set user_id=id where id in ('m','o','x','y');
        insert into session(id,user_id,token,expires_at,updated_at)
          select id,id,id,4102444800000,0 from personnel where id in ('m','o','x','y');
    "#).execute(db).await.unwrap();
    app(db.clone())
}
fn day(days: i64) -> String {
    ((chrono::Utc::now() + chrono::Duration::hours(7)).date_naive() + chrono::Duration::days(days))
        .to_string()
}
async fn ps(r: &Router, method: &str, url: &str, v: Value, code: u16) -> Value {
    call(r, "x", method, url, "b", v, code).await
}
fn manual() -> Value {
    json!({"customer_id":"c","product_id":"pb","owner_id":"x","kind":"jsl","ends_on":day(90)})
}
fn project() -> Value {
    json!({"customer_id":"c","sales_person_id":"s","product_ids":["pb"],"deal_value":1400,
      "funnel_status":"won","license_end":day(30),"renewal_services":[
        {"kind":"principal","amount":1200,"ends_on":day(30)},{"kind":"jsl","amount":200,"ends_on":day(140)}]})
}
async fn list(r: &Router) -> Value {
    ps(r, "GET", "/renewals", Value::Null, 200).await
}
fn url(item: &Value) -> String {
    format!("/renewals/{}", item["id"].as_str().unwrap())
}
fn deal(p: &Value) -> String {
    format!("/projects/{}", p["id"].as_str().unwrap())
}

#[sqlx::test]
async fn import_is_atomic_and_report_respects_manual_assignment(db: PgPool) {
    let r = setup(&db).await;
    let end = day(90);
    let row = json!({
        "owner":"Partner","technical":"Owner","product":"Demo","customer":"ABC",
        "kind":"Principal Support","ends_on":end,"amount":"1200","currency":"USD",
        "contract_number":"0007","notes":"Internal"
    });
    let import = "/renewals/import";
    let preview = ps(
        &r,
        "POST",
        import,
        json!({"rows":[row],"commit":false}),
        200,
    )
    .await;
    assert_eq!(preview["rows"][0]["error"], Value::Null, "{preview}");
    assert_eq!(preview["saved"], false);
    let duplicate = ps(
        &r,
        "POST",
        import,
        json!({"rows":[row,row],"commit":true}),
        200,
    )
    .await;
    assert_eq!(duplicate["saved"], false);
    assert!(duplicate["rows"][1]["error"].is_string());
    assert_eq!(list(&r).await["total"], 0);
    let saved = ps(&r, "POST", import, json!({"rows":[row],"commit":true}), 200).await;
    assert_eq!(saved["saved"], true, "{saved}");
    let report = format!("/renewals/report?year={}", &end[..4]);
    let commercial = ps(&r, "GET", &report, Value::Null, 200).await;
    let item = &commercial["items"][0];
    assert_eq!(item["amount"], 1200);
    assert_eq!(item["currency"], "USD");
    assert_eq!(item["contract_number"], "0007");
    for path in [url(item), report] {
        let data = call(&r, "o", "GET", &path, "a", Value::Null, 200).await;
        let view = data.get("items").map_or(&data, |rows| &rows[0]);
        assert_eq!(view["id"], item["id"]);
        for key in [
            "amount",
            "currency",
            "contract_number",
            "notes",
            "quotation_sent_on",
        ] {
            assert!(view.get(key).is_none(), "{key}");
        }
    }
    sqlx::query("update tenant_members set active=false where personnel_id='o'")
        .execute(&db)
        .await
        .unwrap();
    let active: i64 =
        sqlx::query_scalar("select count(*) from renewal_alerts where personnel_id='o'")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(active, 0);
}

#[sqlx::test]
async fn contract_reminders_and_escalation_are_idempotent(db: PgPool) {
    let r = setup(&db).await;
    sqlx::raw_sql(
        "update personnel set role='admin',is_admin=true where id='y';
        update personnel set supervisor_id='y' where id='x';",
    )
    .execute(&db)
    .await
    .unwrap();
    for days in [120, 90, 60, 30] {
        let mut v = manual();
        v["ends_on"] = json!(day(days));
        v["technical_team_id"] = json!("a");
        v["technical_owner_id"] = json!("o");
        let service = ps(&r, "POST", "/renewals", v, 201).await;
        ps(
            &r,
            "PATCH",
            &url(&service),
            json!({"revision":1,"action":"assign_marketing",
            "marketing_team_id":"m","marketing_owner_id":"m"}),
            200,
        )
        .await;
    }
    let preview = call(&r, "y", "GET", "/automation", "b", Value::Null, 200).await;
    assert_eq!(preview["renewal_preview"], json!({"services":4,"new":9}));
    for run in 0..3 {
        call(
            &r,
            "y",
            "POST",
            "/automation/run",
            "b",
            json!({"job":"reminders"}),
            200,
        )
        .await;
        let counts: Vec<(String,i64)> = sqlx::query_as(
            "select recipient_id,count(*) from renewal_alert_log where not escalation group by recipient_id order by recipient_id")
            .fetch_all(&db).await.unwrap();
        assert_eq!(
            counts,
            vec![("m".into(), 2), ("o".into(), 3), ("x".into(), 4)]
        );
        let escalated: Vec<String> =
            sqlx::query_scalar("select recipient_id from renewal_alert_log where escalation")
                .fetch_all(&db)
                .await
                .unwrap();
        if run == 0 {
            assert!(escalated.is_empty());
            sqlx::query("update reminders set created_at=created_at-8*86400000::bigint where kind='contract'")
                .execute(&db).await.unwrap();
        } else {
            assert_eq!(escalated, ["y"]);
        }
    }
}

#[sqlx::test]
async fn manual_scope_amounts_and_revisions(db: PgPool) {
    let r = setup(&db).await;
    let mut v = manual();
    v["notes"] = json!("Catatan komersial");
    call(&r, "", "GET", "/renewals", "", Value::Null, 401).await;
    let s = ps(&r, "POST", "/renewals", v.clone(), 201).await;
    ps(&r, "POST", "/renewals", v, 409).await;
    assert_eq!(s["revision"], 1);
    assert_eq!(s["notes"], "Catatan komersial");
    assert_eq!(s["updated_at"], s["history"][0]["at"]);
    assert!(s["updated_at"].as_i64().unwrap() > 1_000_000_000_000);
    assert!(s["amount"].is_null());
    let path = url(&s);
    let summary = list(&r).await;
    assert_eq!(summary["summary"]["upcoming"], 1);
    assert_eq!(summary["summary"]["amounts"][0]["unknown"], 1);
    for actor in ["o", "m", "y"] {
        call(&r, actor, "GET", &path, "", Value::Null, 404).await;
        let result = call(&r, actor, "GET", "/renewals", "", Value::Null, 200).await;
        assert_eq!(result["summary"]["active"], 0);
    }
    let edit = json!({"revision":1,"action":"edit","amount":0,"currency":"USD","contract_number":"hidden123"});
    let edited = ps(&r, "PATCH", &path, edit.clone(), 200).await;
    assert_eq!(edited["amount"], 0);
    ps(&r, "PATCH", &path, edit, 409).await;
    ps(&r,"PATCH",&path,json!({"revision":2,"action":"assign_marketing","marketing_team_id":"m","marketing_owner_id":"m"}),200).await;
    let visible = call(&r, "m", "GET", &path, "", Value::Null, 200).await;
    for key in [
        "amount",
        "currency",
        "contract_number",
        "source_id",
        "quotation_sent_on",
        "history",
        "periods",
        "candidates",
        "has_candidates",
        "technical_owner",
        "notes",
        "team",
        "sales_division",
        "distributor",
        "project_name",
        "target_close_month",
    ] {
        assert!(visible.get(key).is_none(), "{key}");
    }
    assert_eq!(visible["can_edit"], false);
    let found = call(
        &r,
        "m",
        "GET",
        "/renewals?q=hidden123",
        "",
        Value::Null,
        200,
    )
    .await;
    assert_eq!(found["total"], 0);
    assert_eq!(found["summary"]["amounts"], json!([]));
    call(
        &r,
        "m",
        "PATCH",
        &path,
        "",
        json!({"revision":3,"action":"stop","reason":"test"}),
        404,
    )
    .await;
    sqlx::query("update tenant_members set active=false where personnel_id='m'")
        .execute(&db)
        .await
        .unwrap();
    call(&r, "m", "GET", &path, "", Value::Null, 403).await;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from projects")
            .fetch_one(&db)
            .await
            .unwrap(),
        0
    );
}

#[sqlx::test]
async fn renewal_kinds_dates_and_private_notes(db: PgPool) {
    let r = setup(&db).await;
    let mut v = manual();
    v["sales_person_id"] = json!("s");
    v["starts_on"] = json!(day(1));
    v["notes"] = json!("  Periksa harga\nsebelum mengirim quotation.  ");
    for kind in [
        "principal",
        "jsl",
        "license",
        "subscription",
        "managed_services",
        "other",
    ] {
        v["kind"] = json!(kind);
        let item = ps(&r, "POST", "/renewals", v.clone(), 201).await;
        assert_eq!(item["kind"], kind);
        assert_eq!(item["starts_on"], day(1));
        assert_eq!(item["active"], false);
        assert_eq!(item["notes"], "Periksa harga\nsebelum mengirim quotation.");
        assert_eq!(item["sales_division"], "CI");
        assert_eq!(item["team"], "Team B");
        assert_eq!(item["product_active"], true);
        assert!(item["product_color"].is_string());
        let filter = format!("/renewals?kind={kind}");
        let page = ps(&r, "GET", &filter, Value::Null, 200).await;
        assert_eq!(page["total"], 1);
        let row = &page["items"][0];
        assert_eq!(row["id"], item["id"]);
        assert!(row.get("notes").is_none());
        assert!(row.get("project_name").is_none());
    }
    let rows = list(&r).await;
    assert_eq!(rows["summary"]["active"], 0);
    let path = url(&rows["items"][0]);
    ps(
        &r,
        "PATCH",
        &path,
        json!({"action":"edit","revision":1,"ends_on":day(0)}),
        400,
    )
    .await;
    ps(&r, "GET", "/renewals?kind=unknown", Value::Null, 400).await;
    v["ends_on"] = json!(day(30));
    for (field, invalid) in [
        ("kind", json!("unknown")),
        ("starts_on", json!("2026-02-29")),
        ("starts_on", json!(day(31))),
        ("notes", json!("a".repeat(2001))),
        ("notes", json!(true)),
    ] {
        let mut bad = v.clone();
        bad[field] = invalid;
        ps(&r, "POST", "/renewals", bad, 400).await;
    }
    assert_eq!(list(&r).await["total"], 6);
}

#[sqlx::test]
async fn close_won_renewal_metadata_and_project_search(db: PgPool) {
    let r = setup(&db).await;
    let mut v = project();
    v["project_name"] = json!("Modernisasi ERP");
    v["distributor"] = json!("Distributor ABC");
    v["renewal_services"] = json!([
        {"kind":"license","starts_on":day(0),"ends_on":day(30),"contract_number":"LIC-01","notes":"Internal PS"},
        {"kind":"subscription","starts_on":day(61),"ends_on":day(60)},
        {"kind":"managed_services","ends_on":day(90)},
        {"kind":"other","ends_on":day(120)}
    ]);
    ps(&r, "POST", "/projects", v.clone(), 400).await;
    assert_eq!(list(&r).await["total"], 0);
    v["renewal_services"][1]["starts_on"] = json!(day(60));
    let project = ps(&r, "POST", "/projects", v, 201).await;
    assert_eq!(project["renewal_entries"].as_array().unwrap().len(), 4);
    let page = ps(&r, "GET", "/renewals?q=erp", Value::Null, 200).await;
    assert_eq!(page["total"], 4);
    let row = &page["items"][0];
    assert_eq!(row["project_name"], "Modernisasi ERP");
    assert_eq!(row["sales_division"], "CI");
    assert_eq!(row["distributor"], "Distributor ABC");
    assert_eq!(row["contract_number"], "LIC-01");
    assert_eq!(row["starts_on"], day(0));
    assert!(row.get("notes").is_none());
    let path = url(row);
    let detail = ps(&r, "GET", &path, Value::Null, 200).await;
    assert_eq!(detail["notes"], "Internal PS");
    let tps = call(&r, "o", "GET", &path, "", Value::Null, 200).await;
    assert_eq!(tps["project_name"], "Modernisasi ERP");
    for field in ["notes", "sales_division", "distributor", "team"] {
        assert!(tps.get(field).is_none(), "{field}");
    }
    ps(
        &r,
        "PATCH",
        &path,
        json!({"action":"assign_marketing","revision":1,"marketing_team_id":"m","marketing_owner_id":"m"}),
        200,
    )
    .await;
    let marketing = call(&r, "m", "GET", &path, "", Value::Null, 200).await;
    assert!(marketing.get("project_name").is_none());
    let hidden = call(&r, "m", "GET", "/renewals?q=erp", "", Value::Null, 200).await;
    assert_eq!(hidden["total"], 0);
}

#[sqlx::test]
async fn split_early_renewal_and_quotation(db: PgPool) {
    let r = setup(&db).await;
    let mut bad = project();
    bad["renewal_services"][0]["amount"] = json!(1400);
    ps(&r, "POST", "/projects", bad, 409).await;
    assert_eq!(list(&r).await["total"], 0);
    let source = ps(&r, "POST", "/projects", project(), 201).await;
    assert_eq!(source["renewal_entries"].as_array().unwrap().len(), 2);
    let technical = call(&r, "o", "GET", &deal(&source), "", Value::Null, 200).await;
    assert!(technical.get("renewal_entries").is_none());
    let other = ps(&r, "GET", "/renewals?customer_id=other", Value::Null, 200).await;
    assert_eq!(other["total"], 0);
    let all = list(&r).await;
    assert_eq!(all["total"], 2);
    assert_eq!(all["summary"]["upcoming"], 1);
    let first = &all["items"][0];
    let path = url(first);
    let tps = call(&r, "o", "GET", &path, "", Value::Null, 200).await;
    assert!(tps.get("amount").is_none());
    assert_eq!(tps["source_id"], source["id"]);
    assert_eq!(tps["technical_owner"], "Owner");
    call(
        &r,
        "o",
        "PATCH",
        &deal(&source),
        "",
        json!({"renewal_services":[{"kind":"principal"}]}),
        403,
    )
    .await;
    let mut legacy = project();
    legacy.as_object_mut().unwrap().remove("renewal_services");
    legacy["renewal_of"] = source["id"].clone();
    ps(&r, "POST", "/projects", legacy, 409).await;
    let next = ps(
        &r,
        "POST",
        &format!("{path}/deal"),
        json!({"revision":1,"deal_value":1350}),
        201,
    )
    .await;
    let target = deal(&next);
    assert!(next["target_close_month"].is_string());
    assert_eq!(
        list(&r).await["items"][0]["target_close_month"],
        next["target_close_month"]
    );
    let pending = ps(&r, "GET", &target, Value::Null, 200).await;
    assert_eq!(pending["renewal_entries"][0]["pending"], true);
    ps(
        &r,
        "PATCH",
        &target,
        json!({"quotation_sent_on":day(1)}),
        400,
    )
    .await;
    ps(
        &r,
        "PATCH",
        &target,
        json!({"quotation_sent_on":day(0)}),
        200,
    )
    .await;
    let detail = ps(&r, "GET", &path, Value::Null, 200).await;
    assert_eq!(detail["quotation_sent_on"], day(0));
    ps(&r, "PATCH", &target, json!({"funnel_status":"won"}), 200).await;
    assert_eq!(list(&r).await["items"][0]["status"], "awaiting_date");
    ps(&r, "PATCH", &target, json!({"license_end":day(20)}), 400).await;
    let won = ps(&r, "PATCH", &target, json!({"license_end":day(395)}), 200).await;
    assert_eq!(won["renewal_entries"].as_array().unwrap().len(), 1);
    assert_eq!(won["renewal_entries"][0]["pending"], false);
    assert_eq!(won["renewal_entries"][0]["ends_on"], day(395));
    let detail = ps(&r, "GET", &path, Value::Null, 200).await;
    assert_eq!(detail["amount"], 1200);
    assert_eq!(detail["next_amount"], 1350);
    assert_eq!(detail["next_start"], day(31));
    assert_eq!(detail["periods"].as_array().unwrap().len(), 2);
    assert_eq!(detail["status"], "renewed");
    assert_eq!(list(&r).await["items"][1]["status"], "pending");
    ps(
        &r,
        "PATCH",
        &path,
        json!({"action":"unlink","revision":detail["revision"]}),
        409,
    )
    .await;
    ps(&r, "DELETE", &target, Value::Null, 409).await;
    ps(&r, "PATCH", &target, json!({"funnel_status":"lost"}), 409).await;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select sum(deal_value)::bigint from projects")
            .fetch_one(&db)
            .await
            .unwrap(),
        2750
    );
}
#[sqlx::test]
async fn concurrent_creation_and_failed_deals(db: PgPool) {
    let r = setup(&db).await;
    let s = ps(&r, "POST", "/renewals", manual(), 201).await;
    let path = url(&s);
    let send = || {
        let req = Request::builder()
            .method("POST")
            .uri(format!("/api{path}/deal"))
            .header("content-type", "application/json")
            .header("cookie", "radar_session=x")
            .body(Body::from(
                json!({"revision":1,"deal_value":500,"sales_person_id":"s"}).to_string(),
            ))
            .unwrap();
        r.clone().oneshot(req)
    };
    let (a, b) = tokio::join!(send(), send());
    let mut codes = [a.unwrap().status().as_u16(), b.unwrap().status().as_u16()];
    codes.sort();
    assert_eq!(codes, [201, 409]);
    let deal_id = sqlx::query_scalar::<_, String>("select id from projects")
        .fetch_all(&db)
        .await
        .unwrap();
    assert_eq!(deal_id.len(), 1);
    ps(
        &r,
        "POST",
        &format!("/projects/{}/stages", deal_id[0]),
        json!({"stage":"close_lost","date":day(0)}),
        201,
    )
    .await;
    let active = ps(&r, "GET", &path, Value::Null, 200).await;
    assert_eq!(active["status"], "pending");
    assert!(active.get("successor_id").is_none());
    let stopped = ps(
        &r,
        "PATCH",
        &path,
        json!({"action":"stop","reason":"Tidak dilanjutkan","revision":active["revision"]}),
        200,
    )
    .await;
    assert_eq!(stopped["status"], "stopped");
    ps(
        &r,
        "PATCH",
        &path,
        json!({"action":"resume","revision":stopped["revision"]}),
        200,
    )
    .await;
    assert_eq!(list(&r).await["summary"]["active"], 1);
}

#[sqlx::test]
async fn combined_deal_candidates_and_partial_completion(db: PgPool) {
    let r = setup(&db).await;
    ps(&r, "POST", "/projects", project(), 201).await;
    let all = list(&r).await;
    let first = &all["items"][0];
    let second = &all["items"][1];
    let project=ps(&r,"POST","/projects",json!({"customer_id":"c","sales_person_id":"s","product_ids":["pb"],"deal_type":"renewal","deal_value":1600,
        "renewal_links":[{"id":first["id"],"revision":1}]}),201).await;
    let target = deal(&project);
    let path = url(second);
    let open = ps(&r, "GET", &path, Value::Null, 200).await;
    assert_eq!(open["candidates"][0]["id"], project["id"]);
    assert_eq!(open["candidates"][0]["deal_value"], 1600);
    let rows = list(&r).await;
    assert_eq!(rows["items"][1]["has_candidates"], true);
    assert!(rows["items"][1].get("candidates").is_none());
    assert_eq!(rows["owners"], json!([{"id":"x","name":"Partner"}]));
    assert_eq!(open["status"], "pending");
    ps(
        &r,
        "PATCH",
        &path,
        json!({"action":"link","revision":1,"project_id":project["id"]}),
        200,
    )
    .await;
    ps(
        &r,
        "PATCH",
        &path,
        json!({"action":"unlink","revision":2}),
        200,
    )
    .await;
    ps(
        &r,
        "PATCH",
        &path,
        json!({"action":"link","revision":3,"project_id":project["id"]}),
        200,
    )
    .await;
    let mut won = json!({"funnel_status":"won","renewal_periods":[
        {"id":first["id"],"revision":2,"amount":1350,"ends_on":day(400)},
        {"id":second["id"],"revision":4,"amount":300,"ends_on":day(500)}]});
    ps(&r, "PATCH", &target, won.clone(), 409).await;
    assert_eq!(list(&r).await["summary"]["in_progress"], 2);
    won["renewal_periods"].as_array_mut().unwrap().pop();
    ps(&r, "PATCH", &target, won, 200).await;
    let result = list(&r).await;
    assert_eq!(result["items"][0]["status"], "renewed");
    assert_eq!(result["items"][1]["status"], "awaiting_date");
    ps(&r,"PATCH",&target,json!({"renewal_periods":[{"id":second["id"],"revision":4,"amount":250,"starts_on":day(150),"ends_on":day(500)}]}),200).await;
    assert_eq!(list(&r).await["summary"]["renewed"], 2);
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from projects")
            .fetch_one(&db)
            .await
            .unwrap(),
        2
    );
}

#[sqlx::test]
async fn turnover_filters_and_assignment(db: PgPool) {
    let r = setup(&db).await;
    let mut v = project();
    v["renewal_services"] = json!([{"kind":"principal","full_value":true}]);
    v["license_end"] = json!(day(-1));
    let src = ps(&r, "POST", "/projects", v, 201).await;
    let result = list(&r).await;
    let item = &result["items"][0];
    assert_eq!(item["ends_on"], day(-1));
    assert_eq!(result["summary"]["active"], 0);
    let path = url(item);
    let renewal = ps(
        &r,
        "POST",
        &format!("{path}/deal"),
        json!({"revision":1}),
        201,
    )
    .await;
    let target = deal(&renewal);
    let expired = ps(
        &r,
        "GET",
        "/renewals?status=expired&kind=principal&q=ABC",
        Value::Null,
        200,
    )
    .await;
    assert_eq!(expired["summary"]["in_progress"], 1);
    assert_eq!(expired["total"], 1);
    let won = ps(
        &r,
        "PATCH",
        &target,
        json!({"funnel_status":"won","quotation_sent_on":day(0),
        "renewal_periods":[{"id":item["id"],"revision":2,"amount":1250,"ends_on":day(365)}]}),
        200,
    )
    .await;
    assert_eq!(
        ps(&r, "GET", &target, Value::Null, 200).await["quotation_sent_on"],
        day(0)
    );
    assert!(
        call(&r, "o", "GET", &target, "", Value::Null, 200)
            .await
            .get("quotation_sent_on")
            .is_none()
    );
    let detail = ps(&r, "GET", &path, Value::Null, 200).await;
    assert_eq!(detail["seq"], 2);
    assert_eq!(detail["starts_on"], day(0));
    assert_eq!(detail["amount"], 1250);
    assert_eq!(detail["source_id"], won["id"]);
    assert_eq!(detail["periods"][0]["source_id"], src["id"]);
    assert_eq!(detail["periods"][0]["amount"], 1400);
    assert_eq!(detail["status"], "pending");
    let corrected=ps(&r,"PATCH",&target,json!({"renewal_periods":[{"id":item["id"],"revision":detail["revision"],"ends_on":day(370),"reason":"Adendum"}]}),200).await;
    assert_eq!(corrected["id"], won["id"]);
    assert_eq!(ps(&r, "GET", &path, Value::Null, 200).await["amount"], 1250);
    sqlx::query("update projects set owner_id='y' where id=$1")
        .bind(won["id"].as_str().unwrap())
        .execute(&db)
        .await
        .unwrap();
    ps(&r, "GET", &path, Value::Null, 404).await;
    let new_owner = call(&r, "y", "GET", &path, "", Value::Null, 200).await;
    assert_eq!(new_owner["owner_id"], "y");
    assert!(new_owner["periods"][0]["source_id"].is_null());
}

#[sqlx::test]
async fn independent_service_dates(db: PgPool) {
    let r = setup(&db).await;
    let mut v = project();
    v["renewal_services"] = json!([{"kind":"managed_services"}]);
    ps(&r, "POST", "/projects", v.clone(), 400).await;
    v["renewal_services"][0]["ends_on"] = json!(day(30));
    let p = ps(&r, "POST", "/projects", v, 201).await;
    ps(&r, "PATCH", &deal(&p), json!({"license_end":day(65)}), 200).await;
    let row = &list(&r).await["items"][0];
    assert_eq!(row["ends_on"], day(30));
    assert_eq!(row["revision"], 1);
}

#[sqlx::test]
async fn single_license_and_project_filters(db: PgPool) {
    let r = setup(&db).await;
    let mut v = project();
    v["renewal_services"] = json!([{"kind":"principal","full_value":true}]);
    let p = ps(&r, "POST", "/projects", v, 201).await;
    let filter = format!("/renewals?project_id={}", p["id"].as_str().unwrap());
    call(
        &r,
        "o",
        "PATCH",
        &deal(&p),
        "",
        json!({"license_end":day(61)}),
        403,
    )
    .await;
    ps(&r, "PATCH", &deal(&p), json!({"license_end":day(65)}), 200).await;
    let found = ps(&r, "GET", &filter, Value::Null, 200).await;
    assert_eq!(found["items"][0]["ends_on"], day(65));
    assert_eq!(found["items"][0]["amount"], 1400);
    assert_eq!(found["items"][0]["revision"], 2);
    let mut ordinary = project();
    ordinary.as_object_mut().unwrap().remove("renewal_services");
    ordinary.as_object_mut().unwrap().remove("license_end");
    ps(&r, "POST", "/projects", ordinary, 201).await;
    assert_eq!(list(&r).await["total"], 1);
    let existing=ps(&r,"POST","/projects",json!({"customer_id":"c","sales_person_id":"s","product_ids":["pb"],"deal_type":"renewal","deal_value":1000}),201).await;
    let path = url(&found["items"][0]);
    ps(
        &r,
        "POST",
        &format!("{path}/deal"),
        json!({"revision":2}),
        409,
    )
    .await;
    ps(
        &r,
        "PATCH",
        &path,
        json!({"action":"link","project_id":existing["id"],"revision":2}),
        200,
    )
    .await;
    ps(
        &r,
        "PATCH",
        &deal(&existing),
        json!({"funnel_status":"dropped"}),
        200,
    )
    .await;
    assert_eq!(list(&r).await["items"][0]["status"], "pending");
}
