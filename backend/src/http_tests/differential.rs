//! Only built by cargo test. All external clients use the same loopback fixture as Hono.
use super::*;
async fn completion(Json(body): Json<Value>) -> Response {
    if body["stream"] == true {
        let data = json!({"id":"chatcmpl-test","created":1767225600,"object":"chat.completion.chunk","model":"fixture","choices":[{"index":0,"delta":{"role":"assistant","content":"Fixture reply"},"finish_reason":"stop"}],"usage":{"prompt_tokens":4,"completion_tokens":2,"total_tokens":6}});
        return (
            [("content-type", "text/event-stream")],
            format!("data: {data}\n\ndata: [DONE]\n\n"),
        )
            .into_response();
    }
    let content = json!({"items":[{"index":0,"target":"activity","confidence":95,"summary":"Fixture meeting","activity_type":"Meeting","customer":null,"product":null,"funnel_status":null,"deal_value":null,"currency":null,"cert_name":null,"cert_issuer":null,"cert_kind":null,"cert_passed":null}]});
    Json(json!({"id":"chatcmpl-test","created":1767225600,"model":"fixture","object":"chat.completion","choices":[{"index":0,"message":{"role":"assistant","content":content.to_string()},"finish_reason":"stop"}],"usage":{"prompt_tokens":4,"completion_tokens":2,"total_tokens":6}})).into_response()
}
async fn models() -> Json<Value> {
    Json(
        json!({"data":[{"id":"fixture","name":"Fixture","context_length":8192,"pricing":{"prompt":"0.000001","completion":"0.000002"}}]}),
    )
}
#[tokio::test]
#[ignore = "started explicitly by the differential test runner in an isolated container"]
async fn differential_server() {
    let url = std::env::var("DATABASE_URL").unwrap();
    assert!(url.ends_with("/radar_parity"));
    let db = PgPool::connect(&url).await.unwrap();
    sqlx::migrate!().run(&db).await.unwrap();
    UPSTREAM_MOCK
        .set("http://127.0.0.1:3100/fixtures".into())
        .unwrap();
    let mock=Router::new().route("/models",get(models)).route("/api/v1/models",get(models))
        .route("/chat/completions",post(completion))
        .route("/token",post(||async{Json(json!({"access_token":"fixture","refresh_token":"fixture","scope":"https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/gmail.readonly","expires_in":3600}))}))
        .route("/v1/userinfo",get(||async{Json(json!({"email":"audito@berca.co.id","email_verified":true,"hd":"berca.co.id","sub":"fixture"}))}))
        .route("/gmail/v1/users/me/messages",get(||async{Json(json!({"messages":[{"id":"mail1","threadId":"t1"}]}))}))
        .route("/gmail/v1/users/me/messages/mail1",get(||async{Json(json!({"id":"mail1","threadId":"t1","internalDate":"1767225600000","snippet":"Test","payload":{"headers":[{"name":"Subject","value":"Fixture mail"},{"name":"From","value":"test@example.invalid"}]}}))}))
        .route("/calendar/v3/calendars/primary/events",get(||async{Json(json!({"items":[]}))}));
    let listener = tokio::net::TcpListener::bind("0.0.0.0:3100").await.unwrap();
    axum::serve(listener, app(db).nest("/fixtures", mock))
        .await
        .unwrap()
}

#[sqlx::test]
async fn concurrent_product_changes_keep_last_assignment(db: PgPool) {
    let r = fixture(&db).await;
    sqlx::raw_sql("insert into products(id,name,tenant_id) values ('one','One','tnt_tps1'),('two','Two','tnt_tps1');insert into personnel_products(personnel_id,product_id,tenant_id) values ('staff','one','tnt_tps1'),('staff','two','tnt_tps1')").execute(&db).await.unwrap();
    let disable = |k: &str| {
        r.clone().oneshot(
            Request::builder()
                .uri(format!("/api/products/{k}"))
                .method("PATCH")
                .header("cookie", "radar_session=admin")
                .header("content-type", "application/json")
                .body(Body::from(r#"{"active":false}"#))
                .unwrap(),
        )
    };
    let (a, b) = tokio::join!(disable("one"), disable("two"));
    let mut statuses = [a.unwrap().status().as_u16(), b.unwrap().status().as_u16()];
    statuses.sort();
    assert_eq!(statuses, [200, 409]);
    assert_eq!(sqlx::query_scalar::<_,i64>("select count(*) from personnel_products x join products p on p.id=x.product_id where x.personnel_id='staff' and p.active").fetch_one(&db).await.unwrap(),1);
}
#[sqlx::test]
async fn reject_invalid_filters_and_view_names(db: PgPool) {
    let r = fixture(&db).await;
    for path in [
        "/certifications?kind=bad",
        "/certifications?status=bad",
        "/certifications?expiry=bad",
        "/personnel?include_inactive=true",
        "/personnel?role=bad",
        "/personnel?scope=x",
        "/personnel?scope=all&tenant_id=private",
        "/suggestions?status=bad",
    ] {
        call(&r, "admin", "GET", path, "", Value::Null, 400).await;
    }
    for name in ["a\nb", "a\u{202e}b"] {
        call(
            &r,
            "staff",
            "POST",
            "/saved-views",
            "",
            json!({"page":"funnel","state":{},"name":name}),
            400,
        )
        .await;
    }
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from saved_views")
            .fetch_one(&db)
            .await
            .unwrap(),
        0
    );
}
