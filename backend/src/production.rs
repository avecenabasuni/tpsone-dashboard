use super::*;
use axum::extract::State;
use std::time::Duration;

pub async fn ready(State(db): State<PgPool>) -> Response {
    let ping = sqlx::query("SELECT 1").execute(&db);
    if !matches!(
        tokio::time::timeout(Duration::from_secs(2), ping).await,
        Ok(Ok(_))
    ) {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({"status":"unavailable"})),
        )
            .into_response();
    }
    let package: Value = serde_json::from_str(include_str!("../../package.json")).unwrap();
    Json(json!({"status":"ok","version":package["version"]})).into_response()
}

fn setting(key: &str) -> String {
    std::env::var(key).unwrap_or_default()
}

// Explicit operator command only. Never run migrations, jobs, model inference or message delivery.
pub async fn integrations(
    db: &PgPool,
    mail: &mail::Mail,
) -> Result<(), Box<dyn std::error::Error>> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .build()?;
    let google = async {
        let response = client
            .get("https://accounts.google.com/.well-known/openid-configuration")
            .send()
            .await;
        response.map(|r| r.status().is_success()).unwrap_or(false)
    };
    let gateway = async {
        if setting("RADAR_WHATSAPP") != "managed" {
            return Ok(false);
        }
        let response = client
            .get("http://waha:3000/api/sessions/default")
            .header("X-Api-Key", setting("RADAR_WAHA_API_KEY"))
            .send()
            .await;
        if response.is_ok_and(|r| r.status().is_success() || r.status() == StatusCode::NOT_FOUND) {
            Ok(true)
        } else {
            Err(Error::bad("WAHA tidak dapat dijangkau."))
        }
    };
    let (google, wa, smtp, ai) = tokio::join!(
        google,
        gateway,
        mail::connectivity(mail, db),
        ai::connectivity(db)
    );
    println!(
        "Google discovery: {}",
        if google { "reachable" } else { "failed" }
    );
    let mut failed = !google;
    for (name, result) in [("WAHA API", wa), ("SMTP", smtp), ("AI model catalogue", ai)] {
        failed |= result.is_err();
        let status = match result {
            Ok(true) => "reachable",
            Ok(false) => "disabled",
            Err(_) => "failed",
        };
        println!("{name}: {status}");
    }
    if failed {
        return Err("Check failed integrations in RADAR settings".into());
    }
    Ok(())
}

pub fn validate() -> Result<(), String> {
    if setting("RADAR_ENV") != "production" {
        return Ok(());
    }
    let public = origin();
    if !reqwest::Url::parse(&public)
        .is_ok_and(|u| u.scheme() == "https" && u.origin().ascii_serialization() == public)
    {
        return Err("RADAR_ORIGIN must be an HTTPS origin without a trailing slash".into());
    }
    for key in ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "DATABASE_URL"] {
        if setting(key).trim().is_empty() {
            return Err(format!("Missing {key}"));
        }
    }
    let secret = setting("BETTER_AUTH_SECRET");
    let ai = setting("AI_PROVIDER_SECRET");
    if secret.trim().len() < 32 || (!ai.is_empty() && (ai.trim().len() < 32 || ai == secret)) {
        return Err(
            "Use independent secrets of at least 32 bytes for authentication and AI".into(),
        );
    }
    if !matches!(setting("RADAR_JOBS").as_str(), "on" | "off") {
        return Err("RADAR_JOBS must be on or off".into());
    }
    let email = setting("RADAR_INITIAL_ADMIN");
    if !email.is_empty()
        && !email.split_once('@').is_some_and(|(name, domain)| {
            domain == auth::WORKSPACE_DOMAIN
                && !name.is_empty()
                && name
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"._+-".contains(&b))
        })
    {
        return Err("Invalid RADAR_INITIAL_ADMIN Workspace address".into());
    }
    Ok(())
}

pub async fn bootstrap(db: &PgPool) -> Result<(), Box<dyn std::error::Error>> {
    if setting("RADAR_ENV") != "production" {
        return Ok(());
    }
    let mut tx = db.begin().await?;
    sqlx::query("LOCK TABLE personnel IN SHARE ROW EXCLUSIVE MODE")
        .execute(&mut *tx)
        .await?;
    let empty: bool = sqlx::query_scalar("SELECT NOT EXISTS (SELECT 1 FROM personnel)")
        .fetch_one(&mut *tx)
        .await?;
    if empty {
        let email = setting("RADAR_INITIAL_ADMIN");
        if email.is_empty() {
            return Err("Empty database: set RADAR_INITIAL_ADMIN for the first boot".into());
        }
        let key = id();
        sqlx::query("INSERT INTO personnel (id,email,full_name,short_name,role,is_admin,active,created_at,updated_at)
            VALUES ($1,$2,split_part($2,'@',1),split_part($2,'@',1),'admin',true,true,$3,$3)")
            .bind(&key).bind(email).bind(now()).execute(&mut *tx).await?;
        sqlx::query("INSERT INTO tenant_members (tenant_id,personnel_id,is_tenant_admin,active,created_at,updated_at)
            VALUES ('tnt_tps1',$1,false,true,$2,$2)")
            .bind(key).bind(now()).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(())
}
