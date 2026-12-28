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
mod logs;

static LAST_EXPORT_FAILURE: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);

pub(crate) fn last_export_failure() -> Option<i64> {
    let time = LAST_EXPORT_FAILURE.load(std::sync::atomic::Ordering::Relaxed);
    (time > 0).then_some(time)
}

#[cfg(test)]
pub(crate) fn test_logger(endpoint: &str) -> opentelemetry_sdk::logs::SdkLoggerProvider {
    logs::init(endpoint, resource()).unwrap()
}

// Only consume SDK health events. Never format their payloads (which may
// include URLs, headers or arbitrary text returned by an upstream receiver).
#[derive(Default)]
struct Diagnostics(std::sync::Mutex<Option<std::time::Instant>>);

// The SDK reports totals at shutdown. Read only its numeric counters.
#[derive(Default)]
struct Dropped(u64);
impl tracing::field::Visit for Dropped {
    fn record_u64(&mut self, field: &tracing::field::Field, value: u64) {
        if matches!(field.name(), "dropped_logs_count" | "dropped_span_count") {
            self.0 = value;
        }
    }
    fn record_debug(&mut self, _: &tracing::field::Field, _: &dyn std::fmt::Debug) {}
}

impl<S: tracing::Subscriber> tracing_subscriber::Layer<S> for Diagnostics {
    fn enabled(
        &self,
        metadata: &tracing::Metadata<'_>,
        _: tracing_subscriber::layer::Context<'_, S>,
    ) -> bool {
        metadata.target() == "opentelemetry_sdk"
            && (metadata.name().starts_with("BatchSpanProcessor.")
                || metadata.name().starts_with("BatchLogProcessor."))
    }

    fn on_event(&self, event: &tracing::Event<'_>, _: tracing_subscriber::layer::Context<'_, S>) {
        match event.metadata().name() {
            "BatchSpanProcessor.ExportError" | "BatchLogProcessor.ExportError" => {
                LAST_EXPORT_FAILURE.store(crate::now(), std::sync::atomic::Ordering::Relaxed);
                if let Ok(mut last) = self.0.lock()
                    && last.is_none_or(|at| at.elapsed() >= Duration::from_secs(60))
                {
                    eprintln!(
                        "RADAR OTLP export failed. Check the local receiver. Telemetry may be lost."
                    );
                    *last = Some(std::time::Instant::now());
                }
            }
            name @ ("BatchSpanProcessor.SpansDropped" | "BatchLogProcessor.LogsDropped") => {
                let mut count = Dropped::default();
                event.record(&mut count);
                eprintln!("RADAR OTLP {name} total={}", count.0);
            }
            "BatchSpanProcessor.SpanDroppingStarted" | "BatchLogProcessor.LogDroppingStarted" => {
                if let Ok(mut last) = self.0.lock()
                    && last.is_none_or(|at| at.elapsed() >= Duration::from_secs(60))
                {
                    eprintln!("RADAR OTLP queue full. Telemetry dropped.");
                    *last = Some(std::time::Instant::now());
                }
            }
            _ => {}
        }
    }
}

pub fn init() -> Result<
    (
        SdkTracerProvider,
        opentelemetry_sdk::logs::SdkLoggerProvider,
    ),
    &'static str,
> {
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
    url.set_path("/v1/logs");
    let logger = logs::init(url.as_str(), resource())?;
    url.set_path("/v1/traces");
    let exporter = opentelemetry_otlp::SpanExporter::builder()
        .with_http()
        .with_endpoint(url.to_string())
        .with_timeout(Duration::from_secs(3))
        .build()
        .map_err(|_| "Cannot construct OTLP exporter")?;
    logs::emit(
        &Context::new(),
        "service.started",
        "Service started",
        opentelemetry::logs::Severity::Info,
        vec![],
    );
    Ok((build_provider(exporter), logger))
}

fn resource() -> Resource {
    Resource::builder()
        .with_service_name(env::var("OTEL_SERVICE_NAME").unwrap_or_else(|_| "radar-backend".into()))
        .build()
}

pub(crate) fn build_provider(exporter: opentelemetry_otlp::SpanExporter) -> SdkTracerProvider {
    SdkTracerProvider::builder()
        .with_resource(resource())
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
    let started = std::time::Instant::now();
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
    let mut attrs = vec![KeyValue::new("http.request.method", method.clone())];
    if let Some(path) = &route {
        attrs.push(KeyValue::new("http.route", path.clone()));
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
    let mut finish = Completion {
        cx,
        method,
        route,
        status: status.as_u16(),
        started,
        done: false,
    };
    if http_body::Body::is_end_stream(response.body()) {
        finish.end(false);
        return response;
    }
    response.map(|body| axum::body::Body::new(TracedBody { body, finish }))
}

struct Completion {
    cx: Context,
    method: String,
    route: Option<String>,
    status: u16,
    started: std::time::Instant,
    done: bool,
}
impl Completion {
    fn end(&mut self, stream_error: bool) {
        if self.done {
            return;
        }
        self.done = true;
        if stream_error || self.status >= 500 {
            let mut attrs = vec![
                ("http.request.method", self.method.clone().into()),
                ("http.response.status_code", i64::from(self.status).into()),
                (
                    "duration_ms",
                    (self.started.elapsed().as_millis().min(i64::MAX as u128) as i64).into(),
                ),
                (
                    "error.type",
                    if stream_error {
                        "stream_error"
                    } else {
                        "internal"
                    }
                    .into(),
                ),
            ];
            if let Some(route) = &self.route {
                attrs.push(("http.route", route.clone().into()));
            }
            let (name, body) = if stream_error {
                ("http.stream.failed", "Response stream failed")
            } else {
                ("http.request.failed", "Request failed")
            };
            logs::emit(
                &self.cx,
                name,
                body,
                opentelemetry::logs::Severity::Error,
                attrs,
            );
        }
        self.cx.span().end();
    }
}

// Preserve frames and trailers. The server span covers streamed output, including
// SSE, and closes on client disconnect even when the producer is still running.
struct TracedBody {
    body: axum::body::Body,
    finish: Completion,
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
            failure(&self.finish.cx, "response_stream_error");
            self.finish.end(true);
        }
        if frame.is_ready()
            && (matches!(frame, std::task::Poll::Ready(None)) || self.body.is_end_stream())
        {
            self.finish.end(false);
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
        self.finish.end(false);
    }
}

fn failure(cx: &Context, class: impl Into<opentelemetry::Value>) {
    cx.span().set_attribute(KeyValue::new("error.type", class));
    cx.span().set_status(Status::error(""));
}

pub fn warn(peer: &'static str, class: &'static str) {
    use std::{
        collections::HashMap,
        sync::{LazyLock, Mutex},
        time::Instant,
    };
    type Last = HashMap<(&'static str, &'static str), Instant>;
    static LAST: LazyLock<Mutex<Last>> = LazyLock::new(Default::default);
    let Ok(mut last) = LAST.lock() else { return };
    if last
        .get(&(peer, class))
        .is_some_and(|t| t.elapsed() < Duration::from_secs(60))
    {
        return;
    }
    last.insert((peer, class), Instant::now());
    drop(last);
    let (event, body) = match class {
        "retry" => ("dependency.retry", "Retrying dependency"),
        "timeout" => ("dependency.timeout", "Dependency timed out"),
        _ => ("dependency.failed", "Dependency failed"),
    };
    logs::emit(
        &Context::current(),
        event,
        body,
        opentelemetry::logs::Severity::Warn,
        vec![("peer.service", peer.into()), ("error.type", class.into())],
    );
}

pub fn job_failed(name: &'static str, class: &'static str) {
    let parent = Context::current();
    let fallback = if parent.has_active_span() {
        None
    } else {
        child(
            "scheduled.job",
            SpanKind::Internal,
            vec![KeyValue::new("job.name", name)],
        )
    };
    let cx = fallback.as_ref().unwrap_or(&parent);
    failure(cx, class);
    logs::emit(
        cx,
        "job.failed",
        "Job failed",
        opentelemetry::logs::Severity::Error,
        vec![("job.name", name.into()), ("error.type", class.into())],
    );
    if fallback.is_some() {
        cx.span().end()
    }
}

pub fn service_stopped() {
    logs::emit(
        &Context::new(),
        "service.stopped",
        "Service stopped",
        opentelemetry::logs::Severity::Info,
        vec![],
    );
}

pub async fn job<T, E>(
    name: &'static str,
    task: impl Future<Output = Result<T, E>>,
) -> Result<T, E> {
    let Some(cx) = child(
        "scheduled.job",
        SpanKind::Internal,
        vec![KeyValue::new("job.name", name)],
    ) else {
        return task.await;
    };
    let result = task.with_context(cx.clone()).await;
    if result.is_err() {
        let _guard = cx.clone().attach();
        job_failed(name, "job_failed");
    }
    cx.span().end();
    result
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
    if result.as_ref().err().is_some_and(|e| match e {
        sqlx::Error::RowNotFound => false,
        sqlx::Error::Database(db)
            if db.is_unique_violation()
                || db.is_foreign_key_violation()
                || db.code().as_deref() == Some("40P01") =>
        {
            false
        }
        _ => true,
    }) {
        failure(&cx, "database_error");
        logs::emit(
            &cx,
            "db.operation.failed",
            "Database operation failed",
            opentelemetry::logs::Severity::Error,
            vec![
                ("db.operation.name", op.to_owned().into()),
                ("error.type", "database_error".into()),
            ],
        );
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
        Err(class) => {
            failure(&cx, *class);
            if *class == "timeout" {
                let _guard = cx.clone().attach();
                warn(peer, "timeout");
            }
        }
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
