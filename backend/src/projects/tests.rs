use super::*;

pub(crate) async fn setup(db: &PgPool) -> Actor {
    sqlx::raw_sql("
 insert into tenants(id,name,division,created_at,updated_at) values('a','Team A','tps',0,0),('b','Team B','ps',0,0);
 insert into personnel(id,email,full_name,short_name,role) values('o','owner@example.org','Owner','Owner','staff'),('x','partner@example.org','Partner','Partner','staff');
 insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values('a','o',0,0),('b','x',0,0);
 insert into customers(id,name,normalized_name,created_by,created_at,updated_at) values('c','ABC','abc','o',0,0);
 insert into sales_people(id,name,normalized_name,division_id,created_by,created_at,updated_at) values('s','Sales','sales','div_ci','o',0,0);
 insert into products(id,name,tenant_id) values('pa','Demo','a'),('pb','Demo','b');
 insert into personnel_products(personnel_id,product_id,tenant_id) values('o','pa','a'),('x','pb','b');").execute(db).await.unwrap();
    actor("a", "o")
}
pub(crate) fn actor(t: &str, s: &str) -> Actor {
    Actor {
        id: s.into(),
        user: "u".into(),
        admin: false,
        selected: vec![t.into()],
        reach: vec![s.into()],
        subs: vec![],
        access: vec![json!({"id":t})],
        person: json!({"role":"staff"}),
    }
}
pub(crate) async fn deal(db: &PgPool, a: &Actor) -> Value {
    write::create(State(db.clone()),Extension(a.clone()),Json(json!({"customer_id":"c","sales_person_id":"s","product_ids":["pa"],"stage_keys":["poc","presentation"],"bant_budget":25,"bant_need":25,"bant_authority":25,"target_close_month":"2026-04"}))).await.unwrap().1.0
}

#[sqlx::test]
async fn project_name_search_history_and_shared_access(db: PgPool) {
    let a = setup(&db).await;
    let created = write::create(State(db.clone()), Extension(a.clone()), Json(json!({
        "customer_id":"c", "sales_person_id":"s", "product_ids":["pa"], "project_name":"  Upgrade ERP  "
    }))).await.unwrap().1.0;
    assert_eq!(created["project_name"], "Upgrade ERP");
    let key = created["id"].as_str().unwrap().to_owned();
    let found = list(
        State(db.clone()),
        Extension(a.clone()),
        Query(Params::from([("q".into(), "ERP".into())])),
    )
    .await
    .unwrap()
    .0;
    assert_eq!(found["total"], 1);
    let changed = write::update(
        State(db.clone()),
        Extension(a.clone()),
        Path(key.clone()),
        Json(json!({"project_name":"ERP baru"})),
    )
    .await
    .unwrap()
    .0;
    assert_eq!(changed["project_name"], "ERP baru");
    let history = comments::history(State(db.clone()), Extension(a.clone()), Path(key.clone()))
        .await
        .unwrap()
        .0;
    assert!(history["items"].as_array().unwrap().iter().any(|e| {
        e["changes"].as_array().is_some_and(|changes| {
            changes.iter().any(|c| {
                c["field"] == "project_name"
                    && c["before"] == "Upgrade ERP"
                    && c["after"] == "ERP baru"
            })
        })
    }));
    let partner = actor("b", "x");
    let joined = write::create(
        State(db.clone()),
        Extension(partner.clone()),
        Json(json!({"customer_id":"c", "product_ids":["pb"], "project_name":"Ignored on join"})),
    )
    .await
    .unwrap()
    .1
    .0;
    assert_eq!(joined["project_name"], "ERP baru");
    assert_eq!(joined["id"], key);
    let cleared = write::update(
        State(db),
        Extension(a),
        Path(key),
        Json(json!({"project_name":"  "})),
    )
    .await
    .unwrap()
    .0;
    assert!(cleared["project_name"].is_null());
}

#[sqlx::test]
async fn lifecycle(db: PgPool) {
    let a = setup(&db).await;
    let p = deal(&db, &a).await;
    let key = p["id"].as_str().unwrap().to_owned();
    assert_eq!(p["priority"], "high");
    assert_eq!(p["funnel_status"], "in_funnel");
    assert_eq!(p["current_stage"], "poc");
    assert_eq!(p["sales_division"]["code"], "CI");
    let v = list(
        State(db.clone()),
        Extension(a.clone()),
        Query(Params::from([
            ("target_quarter".into(), "2026-Q2".into()),
            ("q".into(), "PT. ABC".into()),
        ])),
    )
    .await
    .unwrap()
    .0;
    assert_eq!(v["total"], 1);
    assert_eq!(v["items"][0]["product_ids"], json!(["pa"]));
    let saved = write::update(
        State(db.clone()),
        Extension(a.clone()),
        Path(key.clone()),
        Json(json!({"funnel_status":"won","notes":" ok "})),
    )
    .await
    .unwrap()
    .0;
    assert_eq!(saved["current_stage"], "close_won");
    assert_eq!(saved["notes"], "ok");
    assert_eq!(saved["is_closed"], true);
    let bad = stages::create(
        State(db.clone()),
        Extension(a.clone()),
        Path(key.clone()),
        Json(json!({"stage":"sizing"})),
    )
    .await
    .unwrap_err();
    assert_eq!(bad.0, 409);
    let bad_form = write::update(
        State(db.clone()),
        Extension(a.clone()),
        Path(key.clone()),
        Json(json!({"stage_keys":["close_won","poc","sizing","presentation"]})),
    )
    .await
    .unwrap_err();
    assert_eq!(bad_form.0, 409);
    let saved = write::update(
        State(db.clone()),
        Extension(a.clone()),
        Path(key.clone()),
        Json(json!({"funnel_status":"commit"})),
    )
    .await
    .unwrap()
    .0;
    assert_eq!(saved["current_stage"], "poc");
    assert_eq!(saved["is_closed"], false);
    let c = comments::create(
        State(db.clone()),
        Extension(a.clone()),
        Path(key.clone()),
        Json(json!({"body":"Hi @{o}"})),
    )
    .await
    .unwrap()
    .1
    .0;
    assert_eq!(c["mentions"][0]["full_name"], "Owner");
    let history = comments::history(State(db.clone()), Extension(a.clone()), Path(key.clone()))
        .await
        .unwrap()
        .0;
    assert!(history["items"].as_array().unwrap().len() >= 6);
    assert!(
        history["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|item| item["kind"] == "stage_added"
                && item["detail"] == "POC"
                && item["changes"][0]["after"].is_string())
    );
    let _ = write::remove(State(db.clone()), Extension(a.clone()), Path(key.clone()))
        .await
        .unwrap();
    assert_eq!(
        detail(State(db), Extension(a), Path(key))
            .await
            .unwrap_err()
            .0,
        404
    );
}

#[sqlx::test]
async fn require_distinct_active_product_owners_and_repair_legacy(db: PgPool) {
    let a = setup(&db).await;
    sqlx::raw_sql("update tenant_members set active=false where tenant_id='b';
        insert into projects(id,tenant_id,customer_id,owner_id,created_by,created_at,updated_at) values('old','a','c','o','o',1,1);
        insert into project_products(project_id,product_id,tenant_id) values('old','pa','a');").execute(&db).await.unwrap();
    assert_eq!(create(&db, &a, new_deal("pa")).await.unwrap_err().0, 400);
    sqlx::raw_sql("update tenant_members set active=true where tenant_id='b';
        insert into personnel(id,email,full_name,short_name,role) values ('y','y@example.org','Second','Y','staff');
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values('b','y',0,0),('b','o',0,0);
        insert into personnel_products(personnel_id,product_id,tenant_id) values ('y','pb','b'),('o','pb','b');").execute(&db).await.unwrap();
    let options = write::partner_options(
        State(db.clone()),
        Extension(a.clone()),
        Query(Params::from([
            ("owner_id".into(), "o".into()),
            ("product_ids".into(), "pa".into()),
        ])),
    )
    .await
    .unwrap()
    .0;
    assert_eq!(options.as_array().unwrap().len(), 2);
    let mut v = new_deal("pa");
    assert_eq!(create(&db, &a, v.clone()).await.unwrap_err().0, 400);
    v["partner"] = json!({"tenant_id":"b","owner_id":"o"});
    assert_eq!(create(&db, &a, v.clone()).await.unwrap_err().0, 400);
    v["partner"]["owner_id"] = json!("y");
    let made = create(&db, &a, v.clone()).await.unwrap();
    assert_eq!(made["divisions"].as_array().unwrap().len(), 2);
    assert_eq!(made["divisions"][1]["owner"]["id"], "y");
    let fix = json!({"partner":{"tenant_id":"b","owner_id":"x"}});
    let fixed = patch_deal(&db, &a, "old", fix.clone()).await.unwrap();
    assert_eq!(fixed["divisions"].as_array().unwrap().len(), 2);
    assert_eq!(patch_deal(&db, &a, "old", fix).await.unwrap_err().0, 409);
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from projects")
            .fetch_one(&db)
            .await
            .unwrap(),
        2
    );
}

#[sqlx::test]
async fn shared_funnel_roles_and_totals(db: PgPool) {
    let tps = setup(&db).await;
    let ps = actor("b", "x");
    let mut both = tps.clone();
    both.selected.push("b".into());
    both.reach.push("x".into());
    let people = async |a: &Actor| {
        participants(State(db.clone()), Extension(a.clone()))
            .await
            .unwrap()
            .0
    };
    let p = create(&db, &ps, new_deal("pb")).await.unwrap();
    assert_eq!(people(&tps).await.as_array().unwrap().len(), 2);
    assert_eq!(people(&ps).await.as_array().unwrap().len(), 2);
    let key = p["id"].as_str().unwrap();
    let mut quick = new_deal("pa");
    quick["link"] = json!("none");
    assert_eq!(create(&db, &tps, quick).await.unwrap_err().0, 409);
    assert_eq!(create(&db, &tps, new_deal("pa")).await.unwrap()["id"], key);
    patch_deal(&db, &tps, key, json!({"stage_keys":["poc"]}))
        .await
        .unwrap();
    patch_deal(
        &db,
        &ps,
        key,
        json!({"deal_value":1000,"funnel_status":"commit"}),
    )
    .await
    .unwrap();
    let filters = Params::from([
        ("tps_owner".into(), "o".into()),
        ("ps_owner".into(), "x".into()),
        ("product".into(), "pa".into()),
    ]);
    for a in [&tps, &ps, &both] {
        let options = people(a).await;
        assert_eq!(options.as_array().unwrap().len(), 2);
        assert_eq!(options[0]["division"], "tps");
        assert_eq!(options[1]["division"], "ps");
        let rows = list(
            State(db.clone()),
            Extension(a.clone()),
            Query(filters.clone()),
        )
        .await
        .unwrap()
        .0;
        assert_eq!(rows["total"], 1);
        assert_eq!(rows["items"][0]["id"], key);
        assert_eq!(rows["items"][0]["current_stage"], "poc");
        assert_eq!(rows["items"][0]["funnel_status"], "commit");
        let totals = summary(
            State(db.clone()),
            Extension(a.clone()),
            Query(filters.clone()),
        )
        .await
        .unwrap()
        .0;
        assert_eq!(totals["total"], 1);
        assert_eq!(totals["statuses"][2]["value"]["idr"], 1000);
    }
    for (role, wrong) in [("ps_owner", "o"), ("tps_owner", "x")] {
        let rows = list(
            State(db.clone()),
            Extension(both.clone()),
            Query(Params::from([(role.into(), wrong.into())])),
        )
        .await
        .unwrap()
        .0;
        assert_eq!(rows["total"], 0);
    }
}

#[sqlx::test]
async fn concurrent_divisions_join_one_opportunity(db: PgPool) {
    let tps = setup(&db).await;
    let ps = actor("b", "x");
    let (a, b) = tokio::join!(
        create(&db, &tps, new_deal("pa")),
        create(&db, &ps, new_deal("pb"))
    );
    let (a, b) = (a.unwrap(), b.unwrap());
    assert_eq!(a["id"], b["id"]);
    assert_ne!(a["joined"], b["joined"]);
}

#[sqlx::test]
async fn shared_access_and_no_split(db: PgPool) {
    let a = setup(&db).await;
    let p = deal(&db, &a).await;
    let k = p["id"].as_str().unwrap().to_owned();
    let partner = actor("b", "x");
    assert_eq!(p["divisions"].as_array().unwrap().len(), 2);
    let (code, Json(joined)) = write::create(
        State(db.clone()),
        Extension(partner.clone()),
        Json(json!({"customer_id":"c","product_ids":["pb"]})),
    )
    .await
    .unwrap();
    assert_eq!(code, StatusCode::OK);
    assert_eq!(joined["id"], k);
    assert_eq!(joined["can_edit"], true);
    assert_eq!(joined["can_delete"], false);
    assert_eq!(
        write::remove(
            State(db.clone()),
            Extension(partner.clone()),
            Path(k.clone())
        )
        .await
        .unwrap_err()
        .0,
        403
    );
    assert_eq!(write::leave().await.unwrap_err().0, 409);
    let history = comments::history(State(db.clone()), Extension(a), Path(k.clone()))
        .await
        .unwrap()
        .0;
    {
        let kind = "division_joined";
        assert_eq!(
            history["items"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|item| item["kind"] == kind && item["detail"] == "Team B")
                .count(),
            1
        );
    }
    assert_eq!(
        detail(State(db), Extension(partner), Path(k))
            .await
            .unwrap()
            .0["divisions"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
}

#[sqlx::test]
async fn import_preview_and_commit(db: PgPool) {
    let a = setup(&db).await;
    let row = json!({"customer":"PT New Example","products":"Demo","owner_email":"owner@example.org","sales":"New Sales","sales_division":"CI","deal_value":"Rp1.234.500,00","bant_need":"Ya","target_close":"DEC-Q4-FY26","stages":"Sizing,POC","poc_start":"27/01/2026"});
    let preview = import::preview(
        State(db.clone()),
        Extension(a.clone()),
        Json(json!({"rows":[row,{}]})),
    )
    .await
    .unwrap()
    .0;
    assert_eq!(preview["counts"], json!({"error":1,"new":1,"match":0}));
    assert_eq!(preview["rows"][0]["summary"]["deal"], "Rp\u{a0}1.234.500");
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from customers")
            .fetch_one(&db)
            .await
            .unwrap(),
        1
    );
    let result=import::commit(State(db.clone()),Extension(a.clone()),Json(json!({"rows":[{"index":3,"action":"create","row":row},{"index":4,"action":"skip","row":{}},{"index":5,"action":"create","row":{}}]}))).await.unwrap().0;
    assert_eq!(result["results"][0]["status"], "created", "{result}");
    assert_eq!(result["results"][1]["status"], "skipped");
    assert_eq!(result["results"][2]["status"], "error");
    let key = result["results"][0]["project_id"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut update = row.clone();
    update["stages"] = json!("Tech Proposal");
    update["deal_value"] = json!("350");
    let result = import::commit(
        State(db.clone()),
        Extension(a.clone()),
        Json(json!({"rows":[{"index":3,"action":"update","row":update}]})),
    )
    .await
    .unwrap()
    .0;
    assert_eq!(result["results"][0]["status"], "updated", "{result}");
    let detail = detail(State(db), Extension(a), Path(key)).await.unwrap().0;
    assert_eq!(detail["deal_value"], 350);
    assert_eq!(detail["bant_need"], 25);
    assert_eq!(detail["target_close_month"], "2026-12");
    assert_eq!(detail["stages"].as_array().unwrap().len(), 3);
    assert_eq!(detail["poc_start"], "2026-01-27");
}

#[sqlx::test]
async fn upload_roundtrip_and_scope(db: PgPool) {
    use axum::body::{Body, to_bytes};
    use tower::ServiceExt;
    let a = setup(&db).await;
    let p = deal(&db, &a).await;
    let url = format!("/projects/{}/attachments", p["id"].as_str().unwrap());
    let app = routes().layer(Extension(a.clone())).with_state(db.clone());
    let response=app.clone().oneshot(axum::http::Request::builder().uri(&url).method("POST").header("content-type","multipart/form-data; boundary=boundary").body(Body::from("--boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"demo.pdf\"\r\nContent-Type: application/pdf\r\n\r\n%PDF-local\r\n--boundary--\r\n")).unwrap()).await.unwrap();
    assert_eq!(response.status(), StatusCode::CREATED);
    let f: Value =
        serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
    assert_eq!(f["file_name"], "demo.pdf");
    let path = format!("{url}/{}", f["id"].as_str().unwrap());
    let get_file = || {
        axum::http::Request::builder()
            .uri(format!("{path}/download"))
            .body(Body::empty())
            .unwrap()
    };
    let partner = routes()
        .layer(Extension(actor("b", "unassigned")))
        .with_state(db.clone());
    assert_eq!(
        partner.oneshot(get_file()).await.unwrap().status(),
        StatusCode::NOT_FOUND
    );
    let res = app.clone().oneshot(get_file()).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers()["x-content-type-options"], "nosniff");
    assert_eq!(
        res.headers()["content-disposition"],
        "attachment; filename=\"demo.pdf\"; filename*=UTF-8''demo.pdf"
    );
    assert_eq!(
        to_bytes(res.into_body(), 1000).await.unwrap().as_ref(),
        b"%PDF-local"
    );
    // Rehearse a metadata-only import followed by restoration from a verified object.
    let file = f["id"].as_str().unwrap();
    let original: Vec<u8> = sqlx::query_scalar(
        "delete from project_attachment_bytes where attachment_id=$1 returning content",
    )
    .bind(file)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(app.clone().oneshot(get_file()).await.unwrap().status(), 404);
    sqlx::query("insert into project_attachment_bytes(attachment_id,content) select id,$2 from project_attachments where id=$1 and uploader_personnel_id='o' and size=octet_length($2::bytea)").bind(file).bind(&original).execute(&db).await.unwrap();
    let restored = app.clone().oneshot(get_file()).await.unwrap();
    assert_eq!(restored.status(), 200);
    assert_eq!(
        to_bytes(restored.into_body(), 1000).await.unwrap().as_ref(),
        original.as_slice()
    );
    let res = app
        .clone()
        .oneshot(
            axum::http::Request::builder()
                .method("DELETE")
                .uri(path.clone())
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        app.oneshot(get_file()).await.unwrap().status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from project_attachment_bytes")
            .fetch_one(&db)
            .await
            .unwrap(),
        0
    );
}

async fn create(db: &PgPool, a: &Actor, body: Value) -> Result<Value, Error> {
    write::create(State(db.clone()), Extension(a.clone()), Json(body))
        .await
        .map(|(_, Json(v))| v)
}
async fn patch_deal(db: &PgPool, a: &Actor, key: &str, body: Value) -> Result<Value, Error> {
    write::update(
        State(db.clone()),
        Extension(a.clone()),
        Path(key.to_owned()),
        Json(body),
    )
    .await
    .map(|Json(v)| v)
}
fn new_deal(product: &str) -> Value {
    json!({"customer_id":"c","sales_person_id":"s","product_ids":[product]})
}

#[sqlx::test]
async fn stale_project_edit_preserves_the_first_save(db: PgPool) {
    let tps = setup(&db).await;
    let ps = actor("b", "x");
    let initial = deal(&db, &tps).await;
    let key = initial["id"].as_str().unwrap();
    let edit = |p: &Value, notes: &str| json!({"revision":p["revision"],"notes":notes});
    let saved = patch_deal(&db, &ps, key, edit(&initial, "PS"))
        .await
        .unwrap();
    let stale = patch_deal(&db, &tps, key, edit(&initial, "TPS"))
        .await
        .unwrap_err();
    assert_eq!(stale.0, 409);
    assert_eq!(stale.1, "project_revision_conflict");
    let latest = one(&mut db.acquire().await.unwrap(), &tps, key)
        .await
        .unwrap();
    assert_eq!(latest["notes"], "PS");
    assert_eq!(latest["revision"], saved["revision"]);
    let retry = patch_deal(&db, &tps, key, edit(&latest, "PS + TPS"))
        .await
        .unwrap();
    assert_eq!(retry["notes"], "PS + TPS");
}

async fn held(db: &PgPool, person: &str) -> Vec<String> {
    sqlx::query_scalar("select product_id from personnel_products where personnel_id=$1 order by 1")
        .bind(person)
        .fetch_all(db)
        .await
        .unwrap()
}
/// Team A sells "Acme ISG", team B calls the same brand "Acme Storage".
pub(crate) async fn two_spellings(db: &PgPool) {
    sqlx::raw_sql("
 insert into product_targets(id,product_key,product_name,year,currency,months,aliases,updated_at) values('t','acme isg','Acme ISG',2027,'USD','{0,0,0,0,0,0,0,0,0,0,0,0}','{Acme Storage}',0);
 insert into products(id,name,tenant_id) values('a1','Acme ISG','a'),('b1','Acme Storage','b'); insert into personnel_products(personnel_id,product_id,tenant_id) values('x','b1','b');")
        .execute(db).await.unwrap();
}

#[sqlx::test]
async fn unheld_team_product_is_assigned_and_audited(db: PgPool) {
    let a = setup(&db).await;
    sqlx::raw_sql("insert into products(id,name,tenant_id,active) values('p2','Globex','a',true),('off','Initech','a',false),('p2b','Globex','b',true); insert into personnel_products(personnel_id,product_id,tenant_id) values('x','p2b','b')")
        .execute(&db).await.unwrap();
    for refused in ["pb", "off", "missing"] {
        let e = create(&db, &a, new_deal(refused)).await.unwrap_err();
        assert_eq!(e.0, 400, "{refused}");
    }
    assert_eq!(held(&db, "o").await, ["pa"]);
    let p = create(&db, &a, new_deal("p2")).await.unwrap();
    assert_eq!(p["product_ids"], json!(["p2"]));
    assert_eq!(held(&db, "o").await, ["p2", "pa"]);
    let audited: String = sqlx::query_scalar("select changes_json from audit_log where entity='personnel' and entity_id='o' and action='update' and tenant_id='a'")
        .fetch_one(&db).await.unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(&audited).unwrap(),
        json!({"product_ids":{"added":["p2"],"removed":[]}})
    );
}

#[sqlx::test]
async fn partner_cannot_assign_products_to_the_owner(db: PgPool) {
    let a = setup(&db).await;
    sqlx::raw_sql("insert into products(id,name,tenant_id) values('p2','Globex','a')")
        .execute(&db)
        .await
        .unwrap();
    let p = deal(&db, &a).await;
    let key = p["id"].as_str().unwrap();
    let partner = actor("b", "x");
    create(
        &db,
        &partner,
        json!({"customer_id":"c","product_ids":["pb"]}),
    )
    .await
    .unwrap();
    let body = json!({"product_ids":["pa","p2"]});
    let e = patch_deal(&db, &partner, key, body.clone())
        .await
        .unwrap_err();
    assert_eq!(e.0, 400);
    assert_eq!(held(&db, "o").await, ["pa"]);
    // A new brand must be covered on both sides.
    assert_eq!(
        patch_deal(&db, &a, key, body.clone()).await.unwrap_err().0,
        400
    );
    sqlx::raw_sql(
        "insert into products(id,name,tenant_id) values('p2b','Globex','b');
        insert into personnel_products(personnel_id,product_id,tenant_id) values('x','p2b','b');",
    )
    .execute(&db)
    .await
    .unwrap();
    patch_deal(&db, &a, key, body.clone()).await.unwrap();
    assert_eq!(held(&db, "o").await, ["p2", "pa"]);
    patch_deal(&db, &a, key, json!({"product_ids":["pa"]}))
        .await
        .unwrap();
    let p = patch_deal(&db, &partner, key, body).await.unwrap();
    assert_eq!(p["product_ids"].as_array().unwrap().len(), 2);
}

#[sqlx::test]
async fn dates_outside_the_calendar_are_refused(db: PgPool) {
    let a = setup(&db).await;
    let p = deal(&db, &a).await;
    let key = p["id"].as_str().unwrap();
    for body in [
        json!({"license_end":"0000-01-01"}),
        json!({"target_close_month":"0000-01"}),
        json!({"license_end":"9999-01-01"}),
    ] {
        let e = patch_deal(&db, &a, key, body.clone()).await.unwrap_err();
        assert_eq!(e.0, 400, "{body}");
    }
}

#[sqlx::test]
async fn assignment_keeps_the_product_limit(db: PgPool) {
    let a = setup(&db).await;
    sqlx::raw_sql("insert into products(id,name,tenant_id) select 'x'||n,'Extra '||n,'a' from generate_series(1,50) n;
        insert into personnel_products(personnel_id,product_id,tenant_id) select 'o','x'||n,'a' from generate_series(1,49) n;")
        .execute(&db).await.unwrap();
    let p = create(&db, &a, new_deal("pa")).await.unwrap();
    let key = p["id"].as_str().unwrap();
    let e = patch_deal(&db, &a, key, json!({"product_ids":["pa","x50"]}))
        .await
        .unwrap_err();
    assert_eq!(e.0, 400);
    assert!(e.3.unwrap()["product_ids"].as_str().unwrap().contains("50"));
    assert_eq!(held(&db, "o").await.len(), 50);
}

#[sqlx::test]
async fn spellings_pair_filter_and_share(db: PgPool) {
    let a = setup(&db).await;
    two_spellings(&db).await;
    let p = create(&db, &a, new_deal("a1")).await.unwrap();
    let k = p["id"].as_str().unwrap().to_owned();
    for product in ["a1", "b1"] {
        let v = list(
            State(db.clone()),
            Extension(a.clone()),
            Query(Params::from([("product".into(), product.into())])),
        )
        .await
        .unwrap()
        .0;
        assert_eq!(v["total"], 1, "{product}");
    }
    let partner = actor("b", "x");
    let joined = create(
        &db,
        &partner,
        json!({"customer_id":"c","product_ids":["b1"]}),
    )
    .await
    .unwrap();
    assert_eq!(joined["id"], k);
    assert_eq!(joined["divisions"].as_array().unwrap().len(), 2);
    assert_eq!(held(&db, "x").await, ["b1", "pb"]);
}

#[sqlx::test]
async fn license_end_round_trip(db: PgPool) {
    let a = setup(&db).await;
    let mut body = new_deal("pa");
    body["license_end"] = json!("2027-03-31");
    let p = create(&db, &a, body).await.unwrap();
    assert_eq!(p["license_end"], "2027-03-31");
    let key = p["id"].as_str().unwrap().to_owned();
    for bad in ["2027-02-30", "31-03-2027", ""] {
        let e = patch_deal(&db, &a, &key, json!({"license_end":bad}))
            .await
            .unwrap_err();
        assert!(e.3.unwrap()["license_end"].is_string(), "{bad}");
    }
    let partner = actor("b", "x");
    create(
        &db,
        &partner,
        json!({"customer_id":"c","product_ids":["pb"]}),
    )
    .await
    .unwrap();
    let partner_view = detail(State(db.clone()), Extension(partner), Path(key.clone()))
        .await
        .unwrap()
        .0;
    assert_eq!(partner_view["license_end"], "2027-03-31");
    let cleared = patch_deal(&db, &a, &key, json!({"license_end":null}))
        .await
        .unwrap();
    assert!(cleared["license_end"].is_null());
}

#[sqlx::test]
async fn summary_covers_every_filtered_deal(db: PgPool) {
    let a = setup(&db).await;
    sqlx::raw_sql("
 insert into products(id,name,tenant_id) values('acme','Acme ISG','a'),('globex','Globex','a');
 insert into product_targets(id,product_key,product_name,year,currency,months,aliases,updated_at)
 values('t','acme','ACME',extract(year from now())::int,'USD',array_fill(1::bigint,array[12]),'{acme-isg}',0);
 insert into projects(id,tenant_id,customer_id,owner_id,deal_value,deal_currency,funnel_status,is_closed,created_by,created_at,updated_at) values
  ('one','a','c','o',300,'IDR','commit',false,'o',0,0),('two','a','c','o',50,'USD','won',true,'o',0,0),
  ('partner','b','c','x',999,'IDR','commit',false,'x',0,0),('gone','a','c','o',999,'IDR','commit',false,'o',0,0);
 update projects set deleted_at=1 where id='gone';
 insert into project_products(project_id,product_id) values('one','acme'),('one','globex'),('two','acme');").execute(&db).await.unwrap();
    let get = async |filter: &[(&str, &str)]| {
        let query = filter.iter().map(|(k, v)| ((*k).into(), (*v).into()));
        summary(
            State(db.clone()),
            Extension(a.clone()),
            Query(query.collect()),
        )
        .await
        .unwrap()
        .0
    };
    let all = get(&[]).await;
    assert_eq!(all["total"], 2);
    assert_eq!(all["usd_idr_rate"], Value::Null);
    assert_eq!(
        all["statuses"][2],
        json!({"status":"commit","count":1,"value":{"idr":300,"usd":0}})
    );
    assert_eq!(all["statuses"].as_array().unwrap().len(), 6);
    assert_eq!(
        all["products"][0],
        json!({"product_id":"acme","name":"ACME","count":2,"value":{"idr":150,"usd":50}})
    );
    assert_eq!(all["products"][1]["value"]["idr"], 150);

    let won = get(&[("funnel_status", "won")]).await;
    assert_eq!(won["total"], 1);
    assert_eq!(won["statuses"][2]["count"], 0);
    assert_eq!(won["products"].as_array().unwrap().len(), 1);

    let empty = get(&[("q", "nobody")]).await;
    assert_eq!(empty["total"], 0);
    assert_eq!(empty["products"], json!([]));

    let bad = summary(
        State(db.clone()),
        Extension(a.clone()),
        Query(Params::from([("stage".into(), "x".into())])),
    );
    assert_eq!(bad.await.unwrap_err().0, 400);
}

#[sqlx::test]
async fn owner_and_follow_up_filters(db: PgPool) {
    let a = setup(&db).await;
    let mut both = a.clone();
    both.selected = vec!["a".into(), "b".into()];
    both.reach = vec!["o".into(), "x".into()];
    sqlx::raw_sql("
 insert into projects(id,tenant_id,customer_id,owner_id,funnel_status,is_closed,target_close_month,deal_reg,license_end,created_by,created_at,updated_at) values
  ('late','a','c','o','commit',false,to_char(now()-interval '2 months','YYYY-MM'),'REG-1',null,'o',0,0),
  ('closed','a','c','o','won',true,to_char(now()-interval '2 months','YYYY-MM'),null,to_char(now()+interval '30 days','YYYY-MM-DD'),'o',0,0),
  ('early','a','c','o','above_funnel',false,to_char(now()+interval '2 months','YYYY-MM'),null,null,'o',0,0),
  ('noreg','a','c','o','in_funnel',false,null,' ',to_char(now()+interval '200 days','YYYY-MM-DD'),'o',0,0);
 insert into project_divisions(project_id,tenant_id,owner_id,joined_at) values('early','b','x',0);").execute(&db).await.unwrap();
    for (key, value, expected) in [
        ("focus", "overdue", "late"),
        ("focus", "no_deal_reg", "noreg"),
        ("focus", "license", "closed"),
        ("tps", "x", "early"),
    ] {
        let query = Query(Params::from([(key.into(), value.into())]));
        let v = list(State(db.clone()), Extension(both.clone()), query)
            .await
            .unwrap()
            .0;
        assert_eq!(v["total"], 1, "{value}");
        assert_eq!(v["items"][0]["id"], expected);
    }
}
