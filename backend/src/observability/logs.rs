//! Explicit, allowlisted application events; never accepts arbitrary payloads.
use opentelemetry::{
    Context,
    logs::{LogRecord, Logger, LoggerProvider, Severity},
    trace::TraceContextExt,
};
use opentelemetry_otlp::WithExportConfig;
use opentelemetry_sdk::{
    Resource,
    logs::{SdkLogger, SdkLoggerProvider},
};
use std::{
    sync::OnceLock,
    time::{Duration, SystemTime},
};

static LOGGER: OnceLock<SdkLogger> = OnceLock::new();

pub(super) fn init(endpoint: &str, resource: Resource) -> Result<SdkLoggerProvider, &'static str> {
    let exporter = opentelemetry_otlp::LogExporter::builder()
        .with_http()
        .with_endpoint(endpoint.to_owned())
        .with_timeout(Duration::from_secs(3))
        .build()
        .map_err(|_| "Cannot construct OTLP log exporter")?;
    let provider = SdkLoggerProvider::builder()
        .with_resource(resource)
        .with_batch_exporter(exporter)
        .build();
    LOGGER
        .set(provider.logger("radar"))
        .map_err(|_| "Cannot initialize OTLP logger")?;
    Ok(provider)
}

pub(super) fn emit(
    cx: &Context,
    name: &'static str,
    body: &'static str,
    severity: Severity,
    attrs: Vec<(&'static str, opentelemetry::logs::AnyValue)>,
) {
    #[cfg(test)]
    if cx.get::<opentelemetry_sdk::trace::SdkTracer>().is_none() {
        return;
    }
    let Some(logger) = LOGGER.get() else { return };
    let mut record = logger.create_log_record();
    record.set_event_name(name);
    record.set_timestamp(SystemTime::now());
    record.set_severity_number(severity);
    record.set_severity_text(match severity {
        Severity::Error => "ERROR",
        Severity::Warn => "WARN",
        _ => "INFO",
    });
    record.set_body(body.into());
    for (key, value) in attrs {
        record.add_attribute(key, value);
    }
    let span = cx.span();
    let sc = span.span_context();
    if sc.is_valid() {
        record.set_trace_context(sc.trace_id(), sc.span_id(), Some(sc.trace_flags()));
    }
    logger.emit(record);
}
