use super::*;

#[sqlx::test]
async fn admin_status_provider_recovery_and_safe_audit(db: PgPool) {
    let r = fixture(&db).await;
    for path in ["/settings/system", "/settings/integration-audit"] {
        call(&r, "", "GET", path, "", Value::Null, 401).await;
        call(&r, "staff", "GET", path, "", Value::Null, 403).await;
    }
    let status = call(&r, "admin", "GET", "/settings/system", "", Value::Null, 200).await;
    assert_eq!(status["backup"]["state"], "none");
    assert_eq!(status["postgres"], true);
    assert!(!status.to_string().contains("fixture-only"));
    let item = call(
        &r,
        "admin",
        "POST",
        "/ai-providers",
        "",
        json!({
            "name":"Local","model":"chat","kind":"openai_compatible",
            "base_url":"https://first.invalid","api_key":"provider-fixture-1234"
        }),
        201,
    )
    .await;
    let key = item["id"].as_str().unwrap();
    let path = format!("/ai-providers/{key}");
    let test = format!("{path}/test");
    call(&r, "staff", "POST", &test, "", json!({}), 403).await;
    call(
        &r,
        "admin",
        "PATCH",
        &path,
        "",
        json!({"base_url":"https://second.invalid"}),
        400,
    )
    .await;
    let (url, sealed): (String, String) =
        sqlx::query_as("select base_url,api_key_sealed from ai_providers where id=$1")
            .bind(key)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(url, "https://first.invalid");
    assert!(!sealed.contains("provider-fixture"));
    let mock = serve(
        Router::new()
            .route(
                "/broken/models",
                get(|| async { "<html>provider-fixture-1234</html>" }),
            )
            .route(
                "/denied/models",
                get(|| async { (StatusCode::UNAUTHORIZED, "provider-fixture-1234") }),
            )
            .route(
                "/redirect/models",
                get(|| async { axum::response::Redirect::temporary("/ok/models") }),
            )
            .route(
                "/ok/models",
                get(|h: HeaderMap| async move {
                    assert_eq!(h["authorization"], "Bearer provider-fixture-1234");
                    Json(json!({"data":[{"id":"chat"}]}))
                }),
            ),
    )
    .await;
    for mode in ["broken", "denied", "redirect", "ok"] {
        sqlx::query("update ai_providers set base_url=$1 where id=$2")
            .bind(format!("{mock}/{mode}"))
            .bind(key)
            .execute(&db)
            .await
            .unwrap();
        let res = call(&r, "admin", "POST", &test, "", json!({}), 200).await;
        assert_eq!(res["ok"], mode == "ok");
        assert!(!res.to_string().contains("provider-fixture"));
        call(&r, "staff", "GET", "/me", "", Value::Null, 200).await;
    }
    let log = call(
        &r,
        "admin",
        "GET",
        "/settings/integration-audit?service=ai",
        "",
        Value::Null,
        200,
    )
    .await;
    let rows = log["entries"].as_array().unwrap();
    assert_eq!(rows.len(), 5);
    assert_eq!(rows.iter().filter(|r| r["ok"] == true).count(), 1);
    assert_eq!(rows.iter().filter(|r| r["ok"] == false).count(), 3);
    for private in [
        "provider-fixture",
        "…1234",
        "base_url",
        "api_key",
        "changes_json",
    ] {
        assert!(!log.to_string().contains(private));
    }
    let other = call(
        &r,
        "admin",
        "GET",
        "/settings/integration-audit?service=smtp",
        "",
        Value::Null,
        200,
    )
    .await;
    assert_eq!(other["entries"], json!([]));
    call(
        &r,
        "admin",
        "GET",
        "/settings/integration-audit?page=0",
        "",
        Value::Null,
        400,
    )
    .await;
}

pub(super) async fn serve(r: Router) -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, r).await.unwrap() });
    url
}

// Run only on an isolated Docker network with this test container aliased as "api".
#[sqlx::test]
#[ignore = "requires the VM Nginx config on an isolated network"]
async fn vm_stream_and_gateway(db: PgPool) {
    use axum::response::sse::{Event, Sse};
    use std::{sync::Arc, time::Duration};
    let app = fixture(&db).await;
    let release = Arc::new(tokio::sync::Notify::new());
    let wait = release.clone();
    let provider = serve(Router::new().route(
        "/chat/completions",
        post(move || async move {
            let (tx, rx) = tokio::sync::mpsc::channel::<Result<Event, std::convert::Infallible>>(2);
            tokio::spawn(async move {
                tx.send(Ok(
                    Event::default().data(r#"{"choices":[{"delta":{"content":"first-token"}}]}"#)
                ))
                .await
                .unwrap();
                wait.notified().await;
                tx.send(Ok(Event::default().data("[DONE]"))).await.unwrap();
            });
            Sse::new(tokio_stream::wrappers::ReceiverStream::new(rx))
        }),
    ))
    .await;
    let p = call(&app,"admin","POST","/ai-providers","",json!({"name":"Stream","model":"m",
        "api_key":"local-fixture-only","kind":"openai_compatible","base_url":"https://example.invalid"}),201).await;
    sqlx::query("update ai_providers set base_url=$1")
        .bind(provider)
        .execute(&db)
        .await
        .unwrap();
    call(
        &app,
        "admin",
        "PUT",
        "/ai-providers/chain",
        "",
        json!({"order":[p["id"]],"builtin_fallback":false}),
        200,
    )
    .await;
    let listener = tokio::net::TcpListener::bind("0.0.0.0:3100").await.unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .unwrap();
    let mut res = client.post("http://web:8080/api/chat").header("cookie","radar_session=staff")
        .header("origin",origin())
        .json(&json!({"thread_id":id(),"message":{"id":"msg","role":"user","parts":[{"type":"text","text":"hello"}]}}))
        .send().await.unwrap();
    assert_eq!(res.status(), 200);
    assert_eq!(res.headers()["cache-control"], "no-store");
    assert_eq!(res.headers()["x-frame-options"], "DENY");
    assert!(res.headers().contains_key("content-security-policy"));
    let mut stream = String::new();
    while !stream.contains("first-token") {
        let chunk = res
            .chunk()
            .await
            .unwrap()
            .expect("SSE closed before first token");
        stream.push_str(&String::from_utf8_lossy(&chunk));
    }
    // The provider cannot finish before the browser-side client sees the first token.
    release.notify_one();
    while let Some(chunk) = res.chunk().await.unwrap() {
        stream.push_str(&String::from_utf8_lossy(&chunk));
    }
    assert!(
        stream.contains("[DONE]") && !stream.contains("errorText"),
        "{stream}"
    );
    let probes = (0..48).map(|_| {
        client
            .post("http://web:8080/api/automation/smtp/test")
            .send()
    });
    let replies = futures_util::future::join_all(probes).await;
    assert!(
        replies
            .iter()
            .any(|r| r.as_ref().is_ok_and(|r| r.status() == 429))
    );
    assert_eq!(
        client
            .get("http://web:8080/api/ready")
            .send()
            .await
            .unwrap()
            .status(),
        200
    );
    assert_eq!(
        client
            .post("http://web:8080/api/webhooks/waha")
            .send()
            .await
            .unwrap()
            .status(),
        404
    );
    server.abort();
}
async fn oauth_round_trip(r: &Router, session: Option<&str>) -> Response {
    let (action, code, target) = if session.is_some() {
        ("link-social", "consent", "/settings?tab=profile")
    } else {
        ("sign-in/social", "signin", "//example.invalid")
    };
    let session_cookie = session
        .map(|token| format!("radar_session={token}; "))
        .unwrap_or_default();
    let req = Request::builder()
        .uri(format!("/api/auth/{action}"))
        .method("POST")
        .header("content-type", "application/json")
        .header("cookie", &session_cookie)
        .body(Body::from(
            json!({"provider":"google","callbackURL":target}).to_string(),
        ))
        .unwrap();
    let res = r.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status(), 200);
    let nonce = res.headers()["set-cookie"]
        .to_str()
        .unwrap()
        .split(';')
        .next()
        .unwrap()
        .to_owned();
    let data: Value =
        serde_json::from_slice(&to_bytes(res.into_body(), 10000).await.unwrap()).unwrap();
    let url = reqwest::Url::parse(data["url"].as_str().unwrap()).unwrap();
    assert_eq!(url.host_str(), Some("accounts.google.com"));
    let params: Params = url.query_pairs().into_owned().collect();
    assert_eq!(params["hd"], "berca.co.id");
    assert_eq!(params["code_challenge_method"], "S256");
    assert_eq!(params["code_challenge"].len(), 43);
    assert!(!params.contains_key("code_verifier"));
    let code = format!("{code}.{}", params["code_challenge"]);
    if session.is_some() {
        assert_eq!(params["access_type"], "offline");
        assert_eq!(params["include_granted_scopes"], "true");
        assert_eq!(params["prompt"], "consent");
        assert!(params["scope"].contains("calendar.readonly"));
        assert!(params["scope"].contains("gmail.readonly"));
    } else {
        assert_eq!(params["scope"], "openid email profile");
        assert_eq!(params["prompt"], "select_account");
    }
    let cb = |cookie: &str| {
        Request::builder()
            .uri(format!(
                "/api/auth/callback/google?code={code}&state={}",
                params["state"]
            ))
            .header("cookie", format!("{session_cookie}{cookie}"))
            .body(Body::empty())
            .unwrap()
    };
    assert_eq!(
        r.clone()
            .oneshot(cb("radar_oauth=wrong"))
            .await
            .unwrap()
            .status(),
        403
    );
    let res = r.clone().oneshot(cb(&nonce)).await.unwrap();
    assert_eq!(res.status(), 303);
    assert_eq!(
        res.headers()["location"],
        if session.is_some() { target } else { "/" }
    );
    assert_eq!(r.clone().oneshot(cb(&nonce)).await.unwrap().status(), 403);
    res
}

async fn google_token(axum::Form(form): axum::Form<Params>) -> Json<Value> {
    if let Some(code) = form.get("code") {
        use base64::Engine;
        use sha2::Digest;
        let (_, challenge) = code.split_once('.').unwrap();
        assert_eq!(
            challenge,
            base64::engine::general_purpose::URL_SAFE_NO_PAD
                .encode(sha2::Sha256::digest(form["code_verifier"].as_bytes()))
        );
    }
    if form
        .get("code")
        .is_some_and(|code| code.starts_with("signin."))
    {
        return Json(
            json!({"access_token":"signin-only","expires_in":3600,"scope":"openid email profile"}),
        );
    }
    if form["grant_type"] == "refresh_token" {
        assert_eq!(form["refresh_token"], "fixture-grant");
    } else {
        assert!(form["code"].starts_with("consent."));
    }
    Json(
        json!({"access_token":"fixture-credential","refresh_token":"fixture-grant","expires_in":3600,
        "scope":"openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly"}),
    )
}

#[sqlx::test]
async fn google_redirect_session_and_workspace(db: PgPool) {
    let r = fixture(&db).await;
    sqlx::query("insert into personnel(id,email,role,full_name,short_name) values('local','test@berca.co.id','staff','Test','Test')").execute(&db).await.unwrap();
    let stub = Router::new()
        .route("/token", post(google_token))
        .route("/v1/userinfo", get(|| async {
            Json(json!({"hd":"berca.co.id","email":"test@berca.co.id","email_verified":true,"name":"Example","sub":"fixture"}))
        }))
        .route("/gmail/v1/users/me/messages",get(||async{
            Json(json!({"messages":[{"id":"m1"}]}))
        }))
        .route("/gmail/v1/users/me/messages/m1",get(||async{
            Json(json!({"id":"m1","threadId":"t1","internalDate":"1700000000000","payload":{"headers":[{"name":"Subject","value":"Local mail"}]}}))
        }))
        .route("/calendar/v3/calendars/primary/events",get(||async{
            Json(json!({"items":[{"id":"e1","start":{"date":"2026-01-01"},"end":{"date":"2026-01-02"},"summary":"Local event","htmlLink":"https://calendar.google.com/event?eid=e1"}]}))
        }));
    auth::GOOGLE_FIXTURE.scope(serve(stub).await, async {
        let res = oauth_round_trip(&r,None).await;
        let token = res.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().strip_prefix("radar_session=").unwrap();
        let me = call(&r,token,"GET","/me","",Value::Null,200).await;
        assert_eq!(me["actor"]["personnelId"],"local");
        let status = call(&r,token,"GET","/google/status","",Value::Null,200).await;
        assert_eq!(status["status"],"not_connected");
        sqlx::query("insert into google_autoscan(personnel_id,enabled_at,last_state) values('local',0,'reconnect')").execute(&db).await.unwrap();
        oauth_round_trip(&r,Some(token)).await;
        let asks_again: Option<String> = sqlx::query_scalar("select last_state from google_autoscan").fetch_one(&db).await.unwrap();
        assert_eq!(asks_again, None, "a new grant ends the request to reconnect");
        let status = call(&r,token,"GET","/google/status","",Value::Null,200).await;
        assert_eq!(status["status"],"connected");
        for path in ["/auth/refresh-token","/auth/get-access-token"] {
            call(&r,token,"POST",path,"",json!({}),404).await;
        }
        let ciphertext:String = sqlx::query_scalar(
            "update account set access_token_expires_at=0 where account_id='fixture' returning refresh_token"
        ).fetch_one(&db).await.unwrap();
        assert_ne!(ciphertext,"fixture-grant");
        assert_eq!(auth::open(&ciphertext,false).unwrap(),"fixture-grant");
        let result = call(&r,token,"POST","/google/test","",json!({}),200).await;
        assert_eq!(result["emails"][0]["subject"],"Local mail");
        assert_eq!(result["events"][0]["summary"],"Local event");
    }).await
}
#[sqlx::test]
async fn google_state_without_a_valid_verifier_never_creates_a_session(db: PgPool) {
    let r = fixture(&db).await;
    let stub = Router::new().route(
        "/token",
        post(|axum::Form(f): axum::Form<Params>| async move {
            assert_ne!(f["code_verifier"], "expected-verifier");
            (
                StatusCode::BAD_REQUEST,
                Json(json!({"error":"invalid_grant"})),
            )
        }),
    );
    auth::GOOGLE_FIXTURE.scope(serve(stub).await,async{
      for (data,status) in [(json!({}),403),(json!({"verifier":"X".repeat(64)}),409)]{
        sqlx::query("insert into verification(id,identifier,value,expires_at) values('attempt','nonce',$1,$2)").bind(data.to_string()).bind(now()+30000).execute(&db).await.unwrap();
        let cb=Request::builder().uri("/api/auth/callback/google?code=fixture&state=attempt").header("cookie","radar_oauth=nonce").body(Body::empty()).unwrap();
        let res=r.clone().oneshot(cb).await.unwrap();
        assert_eq!(res.status(),status);
        assert!(!res.headers().contains_key("set-cookie"));
      }
      assert_eq!(sqlx::query_scalar::<_,i64>("select count(*) from session").fetch_one(&db).await.unwrap(),2);
    }).await;
}

async fn stream(r: &Router, v: Value) -> String {
    let req = Request::builder()
        .uri("/api/chat")
        .method("POST")
        .header("cookie", "radar_session=staff")
        .header("content-type", "application/json")
        .body(Body::from(v.to_string()))
        .unwrap();
    let resp = r.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), 200);
    assert_eq!(resp.headers()["x-vercel-ai-ui-message-stream"], "v1");
    String::from_utf8(
        to_bytes(resp.into_body(), 1_000_000)
            .await
            .unwrap()
            .to_vec(),
    )
    .unwrap()
}
#[sqlx::test]
async fn chat_failover_approval_and_replay(db: PgPool) {
    let r = fixture(&db).await;
    let a = projects::tests::setup(&db).await;
    let p = projects::tests::deal(&db, &a).await;
    sqlx::raw_sql("update personnel set user_id=null where id='staff'; update personnel set user_id='u' where id='o';update app_settings set value_json='1' where key='ai_daily_limit';").execute(&db).await.unwrap();
    let day = (chrono::Utc::now() + chrono::Duration::hours(7))
        .date_naive()
        .to_string();
    let args = json!({"project_id":p["id"],"date":day,"stage":"tech_proposal"}).to_string();
    let provider=Router::new().route("/chat/completions",post(move|Json(v):Json<Value>|async move{
 assert_eq!(v["stream"],true);assert_eq!(v["tools"].as_array().unwrap().len(),17);
 let chunk=if v["messages"].as_array().unwrap().last().unwrap()["role"]=="tool"{json!({"content":"Saved locally"})}else{json!({"tool_calls":[{"id":"call-demo","index":0,"function":{"name":"add_stage","arguments":args}}]})};
 let data=json!({"choices":[{"delta":chunk,"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":2}});
 ([("content-type","text/event-stream")],format!("data: {data}\n\ndata: [DONE]\n\n"))
 }));
    let base = serve(provider).await;
    let mut order = vec![];
    for name in ["First", "Second"] {
        let item=call(&r,"admin","POST","/ai-providers","",json!({"kind":"openai_compatible","model":"fixture","name":name,"base_url":"https://example.invalid","api_key":"local-fixture-secret"}),201).await;
        assert!(!item.to_string().contains("local-fixture-secret"));
        assert!(item.get("api_key_sealed").is_none());
        sqlx::query("update ai_providers set base_url=$2 where id=$1")
            .bind(item["id"].as_str())
            .bind(if name == "First" {
                format!("{base}/missing")
            } else {
                base.clone()
            })
            .execute(&db)
            .await
            .unwrap();
        order.push(item["id"].clone());
    }
    call(
        &r,
        "admin",
        "PUT",
        "/ai-providers/chain",
        "",
        json!({"order":order,"builtin_fallback":false}),
        200,
    )
    .await;
    let key = id();
    let path = format!("/chat/threads/{key}");
    let message = json!({"thread_id":key,"message":{"id":"x","role":"user","parts":[{"type":"text","text":"test"}]}});
    let result = stream(&r, message.clone()).await;
    assert!(
        result.contains("tool-approval-request")
            && result.contains("Second")
            && result.contains("[DONE]"),
        "{result}"
    );
    call(&r, "admin", "GET", &path, "", Value::Null, 403).await;
    let detail = call(&r, "staff", "GET", &path, "", Value::Null, 200).await;
    let proposal = &detail["messages"][1]["parts"][0];
    assert_eq!(proposal["state"], "approval-requested");
    let count = || {
        sqlx::query_scalar::<_, i64>(
            "select count(*) from audit_log where source='ai' and entity='project_stage'",
        )
        .fetch_one(&db)
    };
    assert_eq!(count().await.unwrap(), 0);
    let approval = json!({"thread_id":key,"approvals":[{"approval_id":proposal["approval"]["id"],"approved":true}]});
    let result = stream(&r, approval.clone()).await;
    assert!(
        result.contains("Saved locally") && result.contains("tool-output-available"),
        "{result}"
    );
    assert_eq!(count().await.unwrap(), 1);
    call(&r, "staff", "POST", "/chat", "", approval, 409).await;
    call(&r, "staff", "POST", "/chat", "", message, 429).await;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select sum(input_tokens)::bigint from ai_usage")
            .fetch_one(&db)
            .await
            .unwrap(),
        10
    );
    call(&r, "staff", "DELETE", &path, "", Value::Null, 200).await;
}

#[sqlx::test]
async fn chat_update_project_card_preview_context_and_audit(db: PgPool) {
    let r = fixture(&db).await;
    let a = projects::tests::setup(&db).await;
    let p = projects::tests::deal(&db, &a).await;
    sqlx::raw_sql("update personnel set user_id=null where id='staff'; update personnel set user_id='u' where id='o';").execute(&db).await.unwrap();
    let args = json!({"project_id":p["id"],"changes":{"notes":"Kirim proposal"},"preview":{"title":"spoofed"}}).to_string();
    let saw_context = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let seen = saw_context.clone();
    let provider = Router::new().route("/chat/completions", post(move |Json(v): Json<Value>| {
        let (args, seen) = (args.clone(), seen.clone());
        async move {
            if v.to_string().contains("## Konteks halaman") && v.to_string().contains("/funnel") {
                seen.store(true, std::sync::atomic::Ordering::SeqCst);
            }
            let chunk = if v["messages"].as_array().unwrap().last().unwrap()["role"] == "tool" {
                json!({"content":"Selesai"})
            } else {
                json!({"tool_calls":[{"id":"call-up","index":0,"function":{"name":"update_project","arguments":args}}]})
            };
            let data = json!({"choices":[{"delta":chunk,"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":2}});
            ([("content-type","text/event-stream")], format!("data: {data}\n\ndata: [DONE]\n\n"))
        }
    }));
    let base = serve(provider).await;
    let item = call(&r,"admin","POST","/ai-providers","",json!({"kind":"openai_compatible","model":"fixture","name":"Only","base_url":"https://example.invalid","api_key":"local-fixture-secret"}),201).await;
    sqlx::query("update ai_providers set base_url=$2 where id=$1")
        .bind(item["id"].as_str())
        .bind(&base)
        .execute(&db)
        .await
        .unwrap();
    call(
        &r,
        "admin",
        "PUT",
        "/ai-providers/chain",
        "",
        json!({"order":[item["id"]],"builtin_fallback":false}),
        200,
    )
    .await;
    let key = id();
    let message = json!({"thread_id":key,"message":{"id":"x","role":"user","parts":[{"type":"text","text":"ubah catatan"}]},
        "context":{"path":"/funnel","project_id":p["id"],"month":"2026-12"}});
    let result = stream(&r, message).await;
    assert!(result.contains("tool-approval-request"), "{result}");
    assert!(saw_context.load(std::sync::atomic::Ordering::SeqCst));
    let detail = call(
        &r,
        "staff",
        "GET",
        &format!("/chat/threads/{key}"),
        "",
        Value::Null,
        200,
    )
    .await;
    let part = &detail["messages"][1]["parts"][0];
    assert_eq!(part["type"], "tool-update_project");
    assert_eq!(part["state"], "approval-requested");
    assert_eq!(part["input"]["preview"]["customer"], "ABC");
    assert_eq!(part["input"]["preview"]["changes"][0]["field"], "notes");
    assert_eq!(
        part["input"]["preview"]["changes"][0]["after"],
        "Kirim proposal"
    );
    let notes =
        || sqlx::query_scalar::<_, Option<String>>("select notes from projects").fetch_one(&db);
    assert_eq!(notes().await.unwrap(), None);
    let approval = json!({"thread_id":key,"approvals":[{"approval_id":part["approval"]["id"],"approved":true}]});
    let result = stream(&r, approval).await;
    assert!(
        result.contains("\"ok\":true") && result.contains("receipt"),
        "{result}"
    );
    assert_eq!(notes().await.unwrap().as_deref(), Some("Kirim proposal"));
    let ai: i64 = sqlx::query_scalar("select count(*) from audit_log where source='ai' and entity='project' and action='update' and changes_json::jsonb->>'ai_thread'=$1").bind(&key).fetch_one(&db).await.unwrap();
    assert_eq!(ai, 1);
}
