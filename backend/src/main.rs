use axum::{
    Extension, Json, Router,
    extract::{Path, Query, Request, State},
    http::{HeaderMap, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, patch, post, put},
};
use serde_json::{Value, json};
use sqlx::PgPool;
use std::collections::HashMap;
mod admin;
mod ai;
mod auth;
mod backup;
mod catalog;
mod certifications;
mod google;
mod intelligence;
mod jobs;
mod kpis;
mod mail;
mod notifications;
mod observability;
mod preferences;
mod production;
mod projects;
mod reports;
mod session;
mod system;
mod targets;
#[cfg(feature = "trial")]
mod trial;
use session::Actor;
type Params = HashMap<String, String>;
type Reply = Result<Json<Value>, Error>;
fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}
fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
fn origin() -> String {
    std::env::var("RADAR_ORIGIN").unwrap_or_else(|_| "http://localhost:5173".into())
}

#[derive(Debug)]
struct Error(u16, &'static str, &'static str, Option<Value>);
impl Error {
    fn bad(msg: &'static str) -> Self {
        Self(400, "validation", msg, None)
    }
    fn field(k: &str, msg: &str) -> Self {
        Self(
            400,
            "validation",
            "Input tidak valid",
            Some(json!({(k):msg})),
        )
    }
    fn forbidden() -> Self {
        Self(403, "forbidden", "Permintaan ditolak", None)
    }
    fn missing() -> Self {
        Self(404, "not_found", "Data tidak ditemukan", None)
    }
    fn login() -> Self {
        Self(401, "unauthorized", "Silakan masuk terlebih dahulu.", None)
    }
    fn fix(mut self, msg: &'static str) -> Self {
        self.2 = msg;
        self
    }
}
impl From<sqlx::Error> for Error {
    fn from(e: sqlx::Error) -> Self {
        match &e {
            sqlx::Error::RowNotFound => Self::missing(),
            sqlx::Error::Database(err) if err.is_unique_violation() => {
                Self(409, "conflict", "Terjadi konflik data", None)
            }
            sqlx::Error::Database(err) if err.is_foreign_key_violation() => {
                Self::bad("Referensi tidak valid")
            }
            // Deadlock: PostgreSQL cancelled this one so that the other could finish.
            sqlx::Error::Database(err) if err.code().as_deref() == Some("40P01") => Self(
                409,
                "conflict",
                "Data sedang diubah bersamaan. Coba lagi.",
                None,
            ),
            _ => Self(500, "internal", "Terjadi kesalahan internal", None),
        }
    }
}
tokio::task_local! {static REQUEST_ID:String;}
// Set while the AI assistant executes a write so the shared audit helper records source "ai".
tokio::task_local! {static AI_THREAD:String;}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let mut body = json!({"code":self.1,"message":self.2,"requestId":REQUEST_ID.try_with(Clone::clone).unwrap_or_else(|_|id())});
        if let Some(fields) = self.3 {
            body["fields"] = fields;
        }
        (
            StatusCode::from_u16(self.0).unwrap(),
            Json(json!({"error":body})),
        )
            .into_response()
    }
}
fn invalid_source(headers: &HeaderMap, strict: bool) -> bool {
    let source = headers.get("origin");
    let site = headers.get("sec-fetch-site");
    headers.get_all("origin").iter().count() > 1
        || source.is_some_and(|o| o != origin().as_str())
        || site.is_some_and(|s| s != "same-origin" && s != "none")
        || (strict && source.is_none() && site.is_none_or(|s| s != "same-origin"))
}

async fn boundary(req: Request, next: Next) -> Response {
    let headers = req.headers();
    let rid = headers
        .get("cf-ray")
        .or_else(|| headers.get("x-request-id"))
        .filter(|h| {
            (1..=96).contains(&h.as_bytes().len())
                && h.as_bytes()
                    .iter()
                    .all(|c| c.is_ascii_alphanumeric() || b"._:-".contains(c))
        })
        .cloned()
        .unwrap_or_else(|| id().parse().unwrap());
    let rejected = !matches!(req.method().as_str(), "GET" | "HEAD" | "OPTIONS")
        && invalid_source(
            headers,
            (cfg!(feature = "trial") || std::env::var("RADAR_ENV").as_deref() == Ok("production"))
                && req.uri().path() != "/api/webhooks/waha",
        );
    let mut res = REQUEST_ID
        .scope(rid.to_str().unwrap_or_default().to_owned(), async move {
            if rejected {
                return Error::forbidden().into_response();
            }
            #[cfg(feature = "trial")]
            if trial::disabled(&req) {
                return Error::forbidden()
                    .fix("Integrasi eksternal dinonaktifkan selama uji coba.")
                    .into_response();
            }
            let res = next.run(req).await;
            if matches!(res.status().as_u16(), 400 | 413 | 415 | 422)
                && res
                    .headers()
                    .get("content-type")
                    .is_some_and(|h| h.as_bytes().starts_with(b"text/plain"))
            {
                return Error::bad("Input tidak valid").into_response();
            }
            res
        })
        .await;
    res.headers_mut()
        .entry("cache-control")
        .or_insert(axum::http::HeaderValue::from_static("no-store"));
    res.headers_mut().insert("x-request-id", rid);
    res
}
async fn audit(
    tx: &mut sqlx::PgConnection,
    a: &Actor,
    tenant: Option<&str>,
    entity: &str,
    key: &str,
    action: &str,
    mut changes: Value,
) -> Result<(), Error> {
    let thread = AI_THREAD.try_with(Clone::clone).ok();
    if let (Some(t), Some(o)) = (&thread, changes.as_object_mut()) {
        o.insert("ai_thread".into(), json!(t));
    }
    // AI chat writes are always "ai"; other writes keep the session source (e.g. intelligence).
    let source = thread.as_ref().map(|_| "ai");
    observability::database("INSERT audit_log", sqlx::query("insert into audit_log(id,actor_personnel_id,tenant_id,entity,entity_id,action,changes_json,at,source) values($1,$2,$3,$4,$5,$6,$7,$8,coalesce($9,nullif(current_setting('radar.source',true),''),'manual'))").bind(id()).bind(&a.id).bind(tenant).bind(entity).bind(key).bind(action).bind(changes.to_string()).bind(now()).bind(source).execute(tx)).await?;
    Ok(())
}
#[cfg(test)]
fn app(db: PgPool) -> Router {
    app_with_mail(db, mail::Mail::default())
}

fn app_with_mail(db: PgPool, mail: mail::Mail) -> Router {
    let secured = session::routes()
        .merge(admin::routes())
        .merge(system::routes())
        .merge(google::routes())
        .merge(intelligence::routes())
        .merge(reports::routes())
        .merge(projects::routes())
        .merge(ai::routes())
        .merge(preferences::routes())
        .merge(notifications::routes())
        .merge(jobs::routes())
        .merge(mail::routes())
        .merge(targets::routes())
        .merge(kpis::routes())
        .merge(certifications::routes())
        .merge(catalog::routes())
        .merge(activities::routes())
        .fallback(|| async { Error::missing().fix("Endpoint tidak ditemukan") })
        .layer(middleware::from_fn_with_state(
            db.clone(),
            session::authorize,
        ));
    let api = Router::new()
        .route("/health", get(production::ready))
        .route("/ready", get(production::ready))
        .route("/live", get(|| async { StatusCode::OK }))
        .merge(auth::routes())
        .merge(intelligence::webhook())
        .merge(secured);
    Router::new()
        .nest("/api", api)
        .layer(Extension(mail))
        .layer(middleware::from_fn(boundary))
        .with_state(db)
}
#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    if std::env::args().nth(1).as_deref() == Some("healthcheck") {
        reqwest::Client::new()
            .get("http://127.0.0.1:3100/api/ready")
            .timeout(std::time::Duration::from_secs(4))
            .send()
            .await?
            .error_for_status()?;
        return Ok(());
    }
    #[cfg(feature = "trial")]
    trial::validate()?;
    #[cfg(not(feature = "trial"))]
    if std::env::var("RADAR_ENV").as_deref() == Ok("trial")
        || std::env::var_os("RADAR_TRIAL_TAG").is_some()
    {
        return Err("Trial requires the dedicated trial image".into());
    }
    production::validate()?;
    // Before anything else, so a half finished setup is noticed at once.
    let mail = mail::Mail::new(mail::MailConfig::from_env()?);
    // Validate the candidate image and its real environment before touching PostgreSQL.
    if std::env::args().nth(1).as_deref() == Some("check-config") {
        println!("RADAR configuration accepted");
        return Ok(());
    }
    let db = PgPool::connect(&std::env::var("DATABASE_URL")?).await?;
    // The trial-only schema is created by postgres on a fresh, separate volume.
    // Check before migrating, even if the operator points an image at the wrong database.
    let trial_db: bool = sqlx::query_scalar("SELECT to_regnamespace('radar_trial') IS NOT NULL")
        .fetch_one(&db)
        .await?;
    if trial_db != cfg!(feature = "trial") {
        return Err("Database and image deployment modes differ".into());
    }
    if std::env::args().nth(1).as_deref() == Some("check-integrations") {
        return production::integrations(&db, &mail).await;
    }
    sqlx::migrate!().run(&db).await?;
    production::bootstrap(&db).await?;
    #[cfg(feature = "trial")]
    trial::bootstrap(&db).await?;
    let listener = tokio::net::TcpListener::bind("0.0.0.0:3100").await?;
    if cfg!(feature = "trial") {
        axum::serve(listener, app_with_mail(db, mail))
            .with_graceful_shutdown(observability::shutdown_signal())
            .await?;
        return Ok(());
    }
    serve(listener, db, mail).await
}

async fn serve(
    listener: tokio::net::TcpListener,
    db: PgPool,
    mail: mail::Mail,
) -> Result<(), Box<dyn std::error::Error>> {
    let (provider, logger) = observability::init()?;
    let worker = tokio::spawn(observability::worker(
        &provider,
        intelligence::worker(db.clone()),
    ));
    let jobs = if jobs::enabled() {
        jobs::start(db.clone(), mail.clone(), &provider)
    } else {
        vec![]
    };
    let router = observability::instrument(app_with_mail(db, mail), &provider);
    let result = axum::serve(listener, router)
        .with_graceful_shutdown(observability::shutdown_signal())
        .await;
    worker.abort();
    let _ = worker.await;
    for task in jobs {
        task.abort();
        let _ = task.await;
    }
    observability::service_stopped();
    if !matches!(
        tokio::task::spawn_blocking(move || {
            let traces = provider.shutdown();
            let logs = logger.shutdown();
            traces.and(logs)
        })
        .await,
        Ok(Ok(()))
    ) {
        eprintln!("RADAR OTLP shutdown failed. Pending telemetry records may have been lost.");
    }
    Ok(result?)
}
mod activities;
fn nonempty(v: &Value) -> Result<(), Error> {
    if v.as_object().is_some_and(|o| !o.is_empty()) {
        Ok(())
    } else {
        Err(Error::bad("Input tidak valid"))
    }
}
fn list_search(q: &Params) -> Result<(Option<&str>, usize), Error> {
    let term = q.get("q").map(|s| s.trim()).filter(|s| !s.is_empty());
    if term.is_some_and(|s| s.encode_utf16().count() > 200) {
        return Err(Error::field("q", "Pencarian terlalu panjang."));
    }
    let limit = match q.get("limit") {
        None => 200,
        Some(s) => s
            .parse::<usize>()
            .ok()
            .filter(|n| (1..=200).contains(n) && s.bytes().all(|b| b.is_ascii_digit()))
            .ok_or(Error::field("limit", "Nilai tidak valid."))?,
    };
    Ok((term, limit))
}
fn query_enum(q: &Params, key: &'static str, allowed: &[&str]) -> Result<(), Error> {
    if q.get(key).is_some_and(|s| !allowed.contains(&s.as_str())) {
        return Err(Error::field(key, "Pilihan tidak valid."));
    }
    Ok(())
}
fn required<'a>(v: &'a Value, k: &str, max: usize) -> Result<&'a str, Error> {
    v[k].as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= max)
        .ok_or(Error::field(k, "Input tidak valid"))
}

#[cfg(test)]
mod http_tests;
