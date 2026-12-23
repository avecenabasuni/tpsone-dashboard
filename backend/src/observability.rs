//! Only explicitly selected, bounded attributes leave RADAR. Never export arbitrary
//! tracing events, raw errors, URLs, SQL, request headers or message content.
use crate::{Next, Request, Response, Router, State, middleware};
use axum::extract::MatchedPath;
use opentelemetry::{
    Context, KeyValue,
    context::FutureExt,
    trace::{SpanKind, Status, TraceContextExt, Tracer, TracerProvider},
};
use opentelemetry_otlp::WithExportConfig;
use opentelemetry_sdk::{
    Resource,
    trace::{SdkTracer, SdkTracerProvider},
};
use std::{env, time::Duration};

// Only consume SDK health events. Never format their payloads (which may
// include URLs, headers or arbitrary text returned by an upstream receiver).
#[derive(Default)]
struct Diagnostics(std::sync::Mutex<Option<std::time::Instant>>);

impl<S: tracing::Subscriber> tracing_subscriber::Layer<S> for Diagnostics {
    fn enabled(
        &self,
        metadata: &tracing::Metadata<'_>,
        _: tracing_subscriber::layer::Context<'_, S>,
    ) -> bool {
        metadata.target() == "opentelemetry_sdk"
            && metadata.name().starts_with("BatchSpanProcessor.")
    }

    fn on_event(&self, event: &tracing::Event<'_>, _: tracing_subscriber::layer::Context<'_, S>) {
        match event.metadata().name() {
            "BatchSpanProcessor.ExportError" => {
                if let Ok(mut last) = self.0.lock()
                    && last.is_none_or(|at| at.elapsed() >= Duration::from_secs(60))
                {
                    eprintln!(
                        "RADAR OTLP export failed. Check the local receiver. Trace data may be lost."
                    );
                    *last = Some(std::time::Instant::now());
                }
            }
            "BatchSpanProcessor.SpanDroppingStarted" | "BatchSpanProcessor.SpansDropped" => {
                eprintln!("RADAR OTLP queue full. Spans dropped.");
            }
            _ => {}
        }
    }
}

pub fn init() -> Result<SdkTracerProvider, &'static str> {
    use tracing_subscriber::layer::SubscriberExt;
    tracing::subscriber::set_global_default(
        tracing_subscriber::registry().with(Diagnostics::default()),
    )
    .map_err(|_| "Cannot initialize OpenTelemetry diagnostics")?;
    let endpoint =
        env::var("OTEL_EXPORTER_OTLP_ENDPOINT").unwrap_or_else(|_| "http://127.0.0.1:4318".into());
    let mut url = reqwest::Url::parse(&endpoint).map_err(|_| "Invalid OTLP receiver URL")?;
    if url.scheme() != "http"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
    {
        return Err("Expected an HTTP origin for the local OTLP Agent");
    }
    url.set_path("/v1/traces");
    let exporter = opentelemetry_otlp::SpanExporter::builder()
        .with_http()
        .with_endpoint(url.to_string())
        .with_timeout(Duration::from_secs(3))
        .build()
        .map_err(|_| "Cannot construct OTLP exporter")?;
    Ok(build_provider(exporter))
}

pub(crate) fn build_provider(exporter: opentelemetry_otlp::SpanExporter) -> SdkTracerProvider {
    let resource = Resource::builder()
        .with_service_name(env::var("OTEL_SERVICE_NAME").unwrap_or_else(|_| "radar-backend".into()))
        .build();
    SdkTracerProvider::builder()
        .with_resource(resource)
        .with_sampler(opentelemetry_sdk::trace::Sampler::AlwaysOn)
        .with_batch_exporter(exporter)
        .build()
}

pub fn instrument(app: Router, provider: &SdkTracerProvider) -> Router {
    app.layer(middleware::from_fn_with_state(
        provider.tracer("radar"),
        http,
    ))
}

async fn http(State(tracer): State<SdkTracer>, req: Request, next: Next) -> Response {
    // Public ingress starts a fresh trace. Do not trust client sampling or baggage.
    let method = match req.method().as_str() {
        "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS" => {
            req.method().to_string()
        }
        _ => "_OTHER".to_owned(),
    };
    let route = req
        .extensions()
        .get::<MatchedPath>()
        .map(|p| p.as_str().to_owned());
    let name = route
        .as_ref()
        .map_or_else(|| method.clone(), |p| format!("{method} {p}"));
    let mut attrs = vec![KeyValue::new("http.request.method", method)];
    if let Some(path) = route {
        attrs.push(KeyValue::new("http.route", path));
    }
    let parent = Context::new();
    let span = tracer
        .span_builder(name)
        .with_kind(SpanKind::Server)
        .with_attributes(attrs)
        .start_with_context(&tracer, &parent);
    let cx = parent.with_value(tracer).with_span(span);
    let response = next.run(req).with_context(cx.clone()).await;
    let status = response.status();
    cx.span().set_attribute(KeyValue::new(
        "http.response.status_code",
        i64::from(status.as_u16()),
    ));
    if status.is_server_error() {
        failure(&cx, status.as_str().to_owned());
    }
    if http_body::Body::is_end_stream(response.body()) {
        cx.span().end();
        return response;
    }
    response.map(|body| axum::body::Body::new(TracedBody { body, cx }))
}

// Preserve frames and trailers. The server span covers streamed output, including
// SSE, and closes on client disconnect even when the producer is still running.
struct TracedBody {
    body: axum::body::Body,
    cx: Context,
}

impl http_body::Body for TracedBody {
    type Data = axum::body::Bytes;
    type Error = axum::Error;
    fn poll_frame(
        mut self: std::pin::Pin<&mut Self>,
        task: &mut std::task::Context<'_>,
    ) -> std::task::Poll<Option<Result<http_body::Frame<Self::Data>, Self::Error>>> {
        let frame = std::pin::Pin::new(&mut self.body).poll_frame(task);
        if matches!(frame, std::task::Poll::Ready(Some(Err(_)))) {
            failure(&self.cx, "response_stream_error");
        }
        if frame.is_ready()
            && (matches!(frame, std::task::Poll::Ready(None)) || self.body.is_end_stream())
        {
            self.cx.span().end();
        }
        frame
    }
    fn is_end_stream(&self) -> bool {
        self.body.is_end_stream()
    }
    fn size_hint(&self) -> http_body::SizeHint {
        self.body.size_hint()
    }
}
impl Drop for TracedBody {
    fn drop(&mut self) {
        self.cx.span().end();
    }
}

fn failure(cx: &Context, class: impl Into<opentelemetry::Value>) {
    cx.span().set_attribute(KeyValue::new("error.type", class));
    cx.span().set_status(Status::error(""));
}

pub fn job_failed() {
    // The queue may successfully persist a retry even though extraction failed.
    failure(&Context::current(), "extraction_failed");
}

pub fn worker<F: Future>(
    provider: &SdkTracerProvider,
    task: F,
) -> impl Future<Output = F::Output> + use<F> {
    let cx = Context::new().with_value(provider.tracer("radar"));
    task.with_context(cx)
}

pub fn inherit<F: Future>(task: F) -> impl Future<Output = F::Output> {
    task.with_context(Context::current())
}

fn child(name: &'static str, kind: SpanKind, attrs: Vec<KeyValue>) -> Option<Context> {
    let parent = Context::current();
    let tracer = parent.get::<SdkTracer>()?;
    let span = tracer
        .span_builder(name)
        .with_kind(kind)
        .with_attributes(attrs)
        .start_with_context(tracer, &parent);
    Some(parent.with_span(span))
}

// Business rejections (4xx) are expected, not PostgreSQL failures.
pub async fn activity<T>(
    task: impl Future<Output = Result<T, crate::Error>>,
) -> Result<T, crate::Error> {
    let Some(cx) = child("activity.create", SpanKind::Internal, vec![]) else {
        return task.await;
    };
    let result = task.with_context(cx.clone()).await;
    if let Err(err) = &result
        && err.0 >= 500
    {
        failure(&cx, "activity_failed");
    }
    result
}

pub async fn operation<T, E>(
    name: &'static str,
    task: impl Future<Output = Result<T, E>>,
) -> Result<T, E> {
    let Some(cx) = child(name, SpanKind::Internal, vec![]) else {
        return task.await;
    };
    let result = task.with_context(cx.clone()).await;
    if result.is_err() {
        failure(&cx, "operation_failed");
    }
    result
}

pub async fn database<T>(
    summary: &'static str,
    task: impl Future<Output = Result<T, sqlx::Error>>,
) -> Result<T, sqlx::Error> {
    let op = summary.split_ascii_whitespace().next().unwrap_or("SQL");
    let Some(cx) = child(
        summary,
        SpanKind::Client,
        vec![
            KeyValue::new("db.system.name", "postgresql"),
            KeyValue::new("db.operation.name", op),
            KeyValue::new("db.query.summary", summary),
        ],
    ) else {
        return task.await;
    };
    let result = task.with_context(cx.clone()).await;
    if result.is_err() {
        failure(&cx, "database_error");
    }
    result
}

pub fn provider(kind: &str) -> &'static str {
    match kind {
        "builtin" => "openrouter",
        "anthropic" => "anthropic",
        _ => "openai_compatible",
    }
}

// Keep the caller's original timeout and response streaming semantics.
pub async fn outbound(
    peer: &'static str,
    method: &'static str,
    req: reqwest::RequestBuilder,
) -> Result<reqwest::Response, &'static str> {
    outbound_until(peer, method, req, None).await
}

pub async fn outbound_until(
    peer: &'static str,
    method: &'static str,
    req: reqwest::RequestBuilder,
    header_timeout: Option<Duration>,
) -> Result<reqwest::Response, &'static str> {
    let send = async {
        let response = match header_timeout {
            Some(limit) => tokio::time::timeout(limit, req.send())
                .await
                .map_err(|_| "timeout")?,
            None => req.send().await,
        };
        response.map_err(|e| {
            if e.is_timeout() {
                "timeout"
            } else {
                "transport_error"
            }
        })
    };
    let Some(cx) = child(
        method,
        SpanKind::Client,
        vec![
            KeyValue::new("peer.service", peer),
            KeyValue::new("http.request.method", method),
        ],
    ) else {
        return send.await;
    };
    let result = send.with_context(cx.clone()).await;
    match &result {
        Ok(response) => {
            let status = response.status();
            cx.span().set_attribute(KeyValue::new(
                "http.response.status_code",
                i64::from(status.as_u16()),
            ));
            if status.is_client_error() || status.is_server_error() {
                failure(&cx, status.as_str().to_owned());
            }
        }
        Err(class) => failure(&cx, *class),
    }
    result
}

pub async fn shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        if let Ok(mut term) = signal(SignalKind::terminate()) {
            tokio::select! {
                _ = term.recv() => {},
                _ = tokio::signal::ctrl_c() => {},
            }
            return;
        }
    }
    let _ = tokio::signal::ctrl_c().await;
}
