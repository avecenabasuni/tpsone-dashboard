//! Decode actual OTLP HTTP batches on loopback. Never use a configured remote collector.
use super::*;
use axum::body::Bytes;
use opentelemetry_otlp::WithExportConfig;
use opentelemetry_proto::tonic::collector::trace::v1::ExportTraceServiceRequest;
use prost::Message;
use std::time::Duration;

#[sqlx::test]
async fn local_otlp(db: PgPool) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let mock = Router::new()
        .route(
            "/v1/traces",
            post(move |headers: HeaderMap, body: Bytes| async move {
                assert_eq!(headers["content-type"], "application/x-protobuf");
                tx.send(body).unwrap();
                ([("content-type", "application/x-protobuf")], Bytes::new())
            }),
        )
        .route(
            "/slow",
            post(|| async { tokio::time::sleep(Duration::from_secs(10)).await }),
        )
        .route("/private-url", get(|| async { StatusCode::BAD_GATEWAY }));
    let server = tokio::spawn(async move { axum::serve(listener, mock).await.unwrap() });
    let exporter = opentelemetry_otlp::SpanExporter::builder()
        .with_http()
        .with_endpoint(format!("http://{addr}/v1/traces"))
        .with_timeout(Duration::from_secs(2))
        .build()
        .unwrap();
    let provider = observability::build_provider(exporter);
    let r = observability::instrument(contextual::start(&db).await, &provider);
    call(
        &r,
        "staff",
        "GET",
        "/activities?type=private-query",
        "tnt_tps1",
        Value::Null,
        200,
    )
    .await;
    call(
        &r,
        "staff",
        "POST",
        "/activities",
        "tnt_tps1",
        json!({
            "project_id":"p", "type_id":"meeting", "date":"2026-01-01", "summary":"private-activity"
        }),
        201,
    )
    .await;
    call(
        &r,
        "private-cookie",
        "DELETE",
        "/activities/private-id",
        "",
        json!({"body":"private-body"}),
        401,
    )
    .await;
    // Reproduce the audited false positive. An invalid activity is not a DB failure.
    call(
        &r,
        "staff",
        "POST",
        "/activities",
        "tnt_tps1",
        json!({"summary":"private-invalid"}),
        400,
    )
    .await;
    contextual::send(
        &r,
        json!([contextual::message(
            "private-message-id",
            "Dependency: private-message",
            now()
        )]),
    )
    .await;
    contextual::advance(&db).await;
    assert!(
        observability::worker(&provider, intelligence::process(&db))
            .await
            .unwrap()
    );
    assert!(
        !observability::worker(&provider, intelligence::process(&db))
            .await
            .unwrap()
    );

    let upstream = Router::new().route(
        "/test",
        get(move || async move {
            let slow = reqwest::Client::new().post(format!("http://{addr}/slow"));
            assert_eq!(
                observability::outbound_until(
                    "anthropic",
                    "POST",
                    slow,
                    Some(Duration::from_millis(50))
                )
                .await
                .unwrap_err(),
                "timeout"
            );
            let req = reqwest::Client::new()
                .get(format!("http://{addr}/private-url"))
                .bearer_auth("private-key");
            tokio::spawn(observability::inherit(async move {
                observability::outbound("google", "GET", req)
                    .await
                    .unwrap()
                    .status()
            }))
            .await
            .unwrap()
        }),
    );
    let response = observability::instrument(upstream, &provider)
        .oneshot(Request::builder().uri("/test").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(response.status(), 502);
    let _ = to_bytes(response.into_body(), 1024).await.unwrap();
    let stream = Router::new().route(
        "/stream",
        get(|| async {
            Body::from_stream(tokio_stream::iter([Ok::<_, std::io::Error>(
                "private-stream",
            )]))
        }),
    );
    let streamed = observability::instrument(stream, &provider)
        .oneshot(
            Request::builder()
                .uri("/stream")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(40)).await;
    assert_eq!(
        to_bytes(streamed.into_body(), 1024).await.unwrap(),
        "private-stream"
    );
    let flush = provider.clone();
    tokio::task::spawn_blocking(move || flush.force_flush())
        .await
        .unwrap()
        .unwrap();
    let mut spans = vec![];
    while let Ok(bytes) = rx.try_recv() {
        assert!(!String::from_utf8_lossy(&bytes).contains("private-"));
        let batch = ExportTraceServiceRequest::decode(bytes).unwrap();
        for resource in batch.resource_spans {
            assert!(
                resource
                    .resource
                    .unwrap()
                    .attributes
                    .iter()
                    .any(|a| a.key == "service.name")
            );
            for scope in resource.scope_spans {
                spans.extend(scope.spans);
            }
        }
    }
    let find = |name: &str| {
        spans
            .iter()
            .find(|s| s.name == name)
            .unwrap_or_else(|| panic!("missing span {name}"))
    };
    let child = |parent: &str, name: &str| {
        let root = find(parent);
        assert!(
            spans.iter().any(|s| s.name == name
                && s.trace_id == root.trace_id
                && s.parent_span_id == root.span_id),
            "missing {parent} -> {name}"
        );
    };
    for name in [
        "SELECT session",
        "SELECT tenant_members",
        "SELECT personnel",
        "SELECT activities",
        "db.connection.acquire",
    ] {
        child("GET /api/activities", name);
    }
    let stream = find("GET /stream");
    assert!(stream.end_time_unix_nano - stream.start_time_unix_nano >= 35_000_000);
    let invalid =
        spans
            .iter()
            .find(|s| {
                s.name == "POST /api/activities"
                    && s.attributes.iter().any(|a| {
                        a.key == "http.response.status_code" && a.value.as_ref().unwrap().value ==
        Some(opentelemetry_proto::tonic::common::v1::any_value::Value::IntValue(400))
                    })
            })
            .unwrap();
    assert!(
        spans
            .iter()
            .filter(|s| s.trace_id == invalid.trace_id)
            .all(|s| s.status.as_ref().is_none_or(|status| status.code == 0)
                && !s.attributes.iter().any(|a| a.key == "error.type"))
    );
    assert!(
        spans
            .iter()
            .any(|s| s.name == "activity.create" && s.trace_id == invalid.trace_id && s.kind == 1)
    );
    child("POST /api/activities", "activity.create");
    child("activity.create", "INSERT audit_log");
    child("activity.create", "COMMIT");
    assert_eq!(find("db.connection.acquire").kind, 1);
    child("intelligence.process_job", "intelligence.extract");
    child("whatsapp.ingest", "intelligence.match_project");
    child("GET /test", "GET");
    assert_eq!(
        spans
            .iter()
            .filter(|s| s.name == "intelligence.process_job")
            .count(),
        1
    );
    child("GET /test", "POST");
    for name in ["GET /test", "GET", "POST"] {
        assert_eq!(find(name).status.as_ref().unwrap().code, 2);
    }
    assert!(
        find("DELETE /api/activities/{key}")
            .status
            .as_ref()
            .is_none_or(|s| s.code == 0)
    );

    // A collector outage must not affect API responses.
    server.abort();
    let _ = server.await;
    call(&r, "", "GET", "/health", "", Value::Null, 200).await;
    tokio::task::spawn_blocking(move || {
        let _ = provider.shutdown();
    })
    .await
    .unwrap();
    call(&r, "", "GET", "/health", "", Value::Null, 200).await;
}
