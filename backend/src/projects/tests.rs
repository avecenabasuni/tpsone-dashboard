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
async fn shared_access_and_leave(db: PgPool) {
    let a = setup(&db).await;
    let p = deal(&db, &a).await;
    let k = p["id"].as_str().unwrap().to_owned();
    let partner = actor("b", "x");
    assert_eq!(
        detail(
            State(db.clone()),
            Extension(partner.clone()),
            Path(k.clone())
        )
        .await
        .unwrap_err()
        .0,
        404
    );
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
    let copy = write::leave(
        State(db.clone()),
        Extension(partner.clone()),
        Path(k.clone()),
        Json(json!({"tenant_id":"b"})),
    )
    .await
    .unwrap()
    .1
    .0;
    assert_ne!(copy["id"], k);
    assert_eq!(copy["product_ids"], json!(["pb"]));
    let history = comments::history(State(db.clone()), Extension(a), Path(k.clone()))
        .await
        .unwrap()
        .0;
    for kind in ["division_joined", "division_left"] {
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
            .unwrap_err()
            .0,
        404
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
        .layer(Extension(actor("b", "x")))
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
