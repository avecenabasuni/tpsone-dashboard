//! Only compiled into the isolated trial image.
use crate::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use hmac::{Hmac, Mac};
use sha2::Sha256;

const EMAIL: &str = "admin@trial.invalid";
const UID: &str = "trial-admin";
const TTL: u32 = 8 * 3600;

pub fn disabled(req: &Request) -> bool {
    let path = req.uri().path();
    path == "/api/auth/callback/google"
        || (!matches!(req.method().as_str(), "GET" | "HEAD" | "OPTIONS")
            && [
                "/api/auth/sign-in/social",
                "/api/auth/link-social",
                "/api/google",
                "/api/ai-providers",
                "/api/automation",
                "/api/webhooks/",
            ]
            .iter()
            .any(|p| path.starts_with(p)))
}

fn tag() -> Result<Vec<u8>, Error> {
    STANDARD
        .decode(auth::config("RADAR_TRIAL_TAG")?)
        .map_err(|_| Error::forbidden())
}

fn valid_trial_origin(url: &reqwest::Url) -> bool {
    match url.scheme() {
        "http" => url
            .host_str()
            .and_then(|h| h.parse::<std::net::Ipv4Addr>().ok())
            .is_some_and(|ip| ip.is_private() || ip.is_loopback()),
        "https" => {
            url.port().is_none()
                && url.domain().is_some_and(|host| {
                    host.len() <= 253
                        && host.rsplit_once('.').is_some_and(|(_, tld)| {
                            tld.len() >= 2 && tld.bytes().all(|b| b.is_ascii_alphabetic())
                        })
                        && host.split('.').all(|label| {
                            (1..=63).contains(&label.len())
                                && !label.starts_with('-')
                                && !label.ends_with('-')
                                && label
                                    .bytes()
                                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
                        })
                })
        }
        _ => false,
    }
}

pub fn validate() -> Result<(), String> {
    let value = |key: &str| std::env::var(key).unwrap_or_default();
    let url = reqwest::Url::parse(&origin()).map_err(|_| "Invalid trial URL")?;
    if value("RADAR_ENV") != "trial"
        || value("RADAR_JOBS") != "off"
        || value("RADAR_WHATSAPP") != "off"
        || value("BETTER_AUTH_SECRET").len() < 32
        || !matches!(value("RADAR_TRIAL_SEED").as_str(), "demo" | "empty")
        || !tag().is_ok_and(|bytes| bytes.len() == 32)
        || url.origin().ascii_serialization() != origin()
        || !valid_trial_origin(&url)
        || [
            "GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_SECRET",
            "RADAR_INITIAL_ADMIN",
            "RADAR_SMTP_HOST",
            "AI_PROVIDER_SECRET",
            "OPENROUTER_API_KEY",
            "DD_API_KEY",
        ]
        .iter()
        .any(|key| !value(key).is_empty())
    {
        return Err("Refusing unsafe trial configuration. Use ./deploy.sh trial".into());
    }
    Ok(())
}

pub async fn bootstrap(db: &PgPool) -> Result<(), sqlx::Error> {
    let mut tx = db.begin().await?;
    sqlx::query("LOCK TABLE personnel IN SHARE ROW EXCLUSIVE MODE")
        .execute(&mut *tx)
        .await?;
    if sqlx::query_scalar::<_, bool>("SELECT NOT EXISTS (SELECT 1 FROM personnel)")
        .fetch_one(&mut *tx)
        .await?
    {
        sqlx::query(
            r#"INSERT INTO "user"(id,name,email,email_verified) VALUES ($1,'Admin Trial',$2,true)"#,
        )
        .bind(UID)
        .bind(EMAIL)
        .execute(&mut *tx)
        .await?;
        sqlx::query("INSERT INTO personnel(id,user_id,email,full_name,short_name,role,is_admin,active,created_at,updated_at)
            VALUES ($1,$1,$2,'Admin Trial','Admin','admin',true,true,$3,$3)")
            .bind(UID).bind(EMAIL).bind(now()).execute(&mut *tx).await?;
        sqlx::query("INSERT INTO tenant_members(tenant_id,personnel_id,is_tenant_admin,active,created_at,updated_at)
            VALUES ('tnt_tps1',$1,false,true,$2,$2)")
            .bind(UID).bind(now()).execute(&mut *tx).await?;
        if std::env::var("RADAR_TRIAL_SEED").as_deref() == Ok("demo") {
            sqlx::query(include_str!("trial_seed.sql"))
                .execute(&mut *tx)
                .await?;
        }
    }
    tx.commit().await
}

pub async fn login(
    State(db): State<PgPool>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Result<Response, Error> {
    if headers.get("origin").is_none_or(|o| o != origin().as_str()) {
        return Err(Error::forbidden());
    }
    // Only a verifier for a generated 192-bit random credential reaches the API.
    let key = auth::config("BETTER_AUTH_SECRET")?;
    let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes()).map_err(|_| Error::forbidden())?;
    mac.update(body["password"].as_str().unwrap_or_default().as_bytes());
    if mac.verify_slice(&tag()?).is_err() || body["email"].as_str() != Some(EMAIL) {
        return Err(Error::login().fix("Email atau kata sandi salah."));
    }
    let token = format!("{}{}", id(), id());
    let result = sqlx::query("INSERT INTO session(id,token,expires_at,updated_at,user_id)
        SELECT $1,$2,$3,$4,user_id FROM personnel WHERE id=$5 AND user_id=$5 AND email=$6 AND active AND is_admin")
        .bind(id()).bind(&token).bind(now()+i64::from(TTL)*1000).bind(now()).bind(UID).bind(EMAIL)
        .execute(&db).await?;
    if result.rows_affected() != 1 {
        return Err(Error::login());
    }
    Ok((
        [("set-cookie", auth::cookie("radar_session", &token, TTL))],
        Json(json!({"ok":true})),
    )
        .into_response())
}
