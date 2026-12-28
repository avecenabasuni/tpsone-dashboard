use crate::*;
use aes_gcm::{
    AeadCore, Aes256Gcm, KeyInit, Nonce,
    aead::{Aead, OsRng},
};
use axum::response::Redirect;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use sha2::{Digest, Sha256};

/// The Google Workspace domain that may sign in, and the only one that gets email.
pub const WORKSPACE_DOMAIN: &str = "berca.co.id";

pub const UPSTREAM: Error = Error(
    502,
    "upstream_error",
    "Google tidak bisa dihubungi. Coba lagi sebentar lagi.",
    None,
);
const CONFIG: Error = Error(500, "internal", "Konfigurasi server belum lengkap.", None);
#[cfg(test)]
tokio::task_local! {pub static GOOGLE_FIXTURE: String;}
pub fn endpoint(url: &str) -> String {
    #[cfg(test)]
    {
        let path = reqwest::Url::parse(url).unwrap();
        let base = GOOGLE_FIXTURE.try_with(Clone::clone).unwrap_or_else(|_| {
            crate::http_tests::UPSTREAM_MOCK
                .get()
                .expect("external requests disabled")
                .to_string()
        });
        format!("{base}{}", path.path())
    }
    #[cfg(not(test))]
    url.to_owned()
}
#[cfg(test)]
pub fn config(k: &str) -> Result<String, Error> {
    Ok(format!("fixture-only-00000000000000000000-{k}"))
}
#[cfg(not(test))]
pub fn config(k: &str) -> Result<String, Error> {
    std::env::var(k)
        .ok()
        .filter(|v| !v.is_empty())
        .ok_or(CONFIG)
}
fn cipher(ai: bool) -> Result<Aes256Gcm, Error> {
    let (name, context) = if ai {
        ("AI_PROVIDER_SECRET", "radar/ai-provider-key/v1")
    } else {
        ("BETTER_AUTH_SECRET", "radar/google-token/v1")
    };
    derive_cipher(name, context)
}
fn derive_cipher(name: &str, context: &str) -> Result<Aes256Gcm, Error> {
    let s = config(name)?;
    if s.len() < 32 {
        return Err(CONFIG);
    }
    let mut key = [0; 32];
    hkdf::Hkdf::<sha2::Sha256>::new(None, s.as_bytes())
        .expand(context.as_bytes(), &mut key)
        .map_err(|_| CONFIG)?;
    Ok(Aes256Gcm::new((&key).into()))
}
pub fn seal(s: &str, ai: bool) -> Result<String, Error> {
    encrypt(s, cipher(ai)?)
}
pub(crate) fn seal_smtp(s: &str) -> Result<String, Error> {
    encrypt(s, derive_cipher("BETTER_AUTH_SECRET", "radar/smtp/v1")?)
}
fn encrypt(s: &str, key: Aes256Gcm) -> Result<String, Error> {
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let bytes = key.encrypt(&nonce, s.as_bytes()).map_err(|_| CONFIG)?;
    Ok(format!("v1.{}.{}", B64.encode(nonce), B64.encode(bytes)))
}
pub fn open(s: &str, ai: bool) -> Result<String, Error> {
    decrypt(s, cipher(ai)?)
}
pub(crate) fn open_smtp(s: &str) -> Result<String, Error> {
    decrypt(s, derive_cipher("BETTER_AUTH_SECRET", "radar/smtp/v1")?)
}
fn decrypt(s: &str, key: Aes256Gcm) -> Result<String, Error> {
    let (n, data) = s
        .strip_prefix("v1.")
        .and_then(|v| v.split_once('.'))
        .ok_or(CONFIG)?;
    let n = B64.decode(n).map_err(|_| CONFIG)?;
    if n.len() != 12 {
        return Err(CONFIG);
    }
    let bytes = key
        .decrypt(
            Nonce::from_slice(&n),
            B64.decode(data).map_err(|_| CONFIG)?.as_ref(),
        )
        .map_err(|_| CONFIG)?;
    String::from_utf8(bytes).map_err(|_| CONFIG)
}
pub fn routes() -> Router<PgPool> {
    let routes = Router::new();
    #[cfg(feature = "trial")]
    let routes = routes.route("/auth/sign-in/trial", post(trial::login));
    routes
        .route("/auth/sign-in/social", post(begin))
        .route("/auth/link-social", post(link))
        .route("/auth/callback/google", get(callback))
        .route("/auth/get-session", get(current))
        .route("/auth/sign-out", post(logout))
        .route(
            "/auth/get-access-token",
            post(|| async { Error::missing() }),
        )
        .route("/auth/refresh-token", post(|| async { Error::missing() }))
}
fn callback_url() -> String {
    format!("{}/api/auth/callback/google", origin())
}
pub(crate) fn cookie(name: &str, value: &str, seconds: u32) -> String {
    format!(
        "{name}={value}; HttpOnly; Path=/; SameSite=Lax; Max-Age={seconds}{}",
        if origin().starts_with("https://") {
            "; Secure"
        } else {
            ""
        }
    )
}
async fn current(State(db): State<PgPool>, h: HeaderMap) -> Reply {
    let v:Option<Value>=sqlx::query_scalar(r#"select jsonb_build_object('user',jsonb_build_object('id',u.id,'name',u.name,'email',u.email,'emailVerified',u.email_verified,'image',u.image,'createdAt',to_timestamp(u.created_at/1000.0),'updatedAt',to_timestamp(u.updated_at/1000.0)),'session',jsonb_build_object('id',s.id,'userId',u.id,'expiresAt',to_timestamp(s.expires_at/1000.0),'createdAt',to_timestamp(s.created_at/1000.0),'updatedAt',to_timestamp(s.updated_at/1000.0))) from session s join "user" u on u.id=s.user_id where s.token=$1 and s.expires_at>$2"#).bind(session::cookie(&h,"radar_session")).bind(now()).fetch_optional(&db).await?;
    Ok(Json(v.unwrap_or(Value::Null)))
}
async fn logout(State(db): State<PgPool>, h: HeaderMap) -> Result<Response, Error> {
    sqlx::query("delete from session where token=$1")
        .bind(session::cookie(&h, "radar_session"))
        .execute(&db)
        .await?;
    Ok((
        [("set-cookie", cookie("radar_session", "", 0))],
        Json(json!({"success":true})),
    )
        .into_response())
}
async fn begin(State(db): State<PgPool>, Json(v): Json<Value>) -> Result<Response, Error> {
    start(db, v, None).await
}
async fn link(
    State(db): State<PgPool>,
    h: HeaderMap,
    Json(v): Json<Value>,
) -> Result<Response, Error> {
    let a = session::load(&db, &h, true).await?;
    start(db, v, Some(a.user)).await
}
fn local_path(v: &Value, default: &str) -> String {
    v.as_str()
        .filter(|s| {
            s.starts_with('/')
                && !s.starts_with("//")
                && !s.contains('\\')
                && !s.chars().any(char::is_control)
                && s.is_ascii()
        })
        .unwrap_or(default)
        .to_owned()
}
async fn start(db: PgPool, v: Value, user: Option<String>) -> Result<Response, Error> {
    if v["provider"] != "google" {
        return Err(Error::bad("Provider tidak valid."));
    }
    let client = config("GOOGLE_CLIENT_ID")?;
    config("GOOGLE_CLIENT_SECRET")?;
    cipher(false)?;
    let state = id();
    let nonce = id();
    // RFC 7636: keep the verifier in the one-time, cookie-bound state record.
    let verifier = format!("{}{}", id(), id());
    let challenge = B64.encode(Sha256::digest(verifier.as_bytes()));
    let mut url = reqwest::Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
    let scope = if user.is_some() {
        "openid email profile https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly"
    } else {
        "openid email profile"
    };
    url.query_pairs_mut()
        .append_pair("client_id", &client)
        .append_pair("redirect_uri", &callback_url())
        .append_pair("response_type", "code")
        .append_pair("hd", WORKSPACE_DOMAIN)
        .append_pair("state", &state)
        .append_pair("code_challenge_method", "S256")
        .append_pair("code_challenge", &challenge)
        .append_pair("scope", scope)
        .append_pair(
            "prompt",
            if user.is_some() {
                "consent"
            } else {
                "select_account"
            },
        );
    if user.is_some() {
        url.query_pairs_mut()
            .append_pair("access_type", "offline")
            .append_pair("include_granted_scopes", "true");
    }
    let data = json!({"verifier":verifier,"user":user,"next":local_path(&v["callbackURL"],"/"),"error":local_path(&v["errorCallbackURL"],"/login")});
    sqlx::query("insert into verification(id,identifier,value,expires_at) values($1,$2,$3,$4)")
        .bind(&state)
        .bind(&nonce)
        .bind(data.to_string())
        .bind(now() + 600000)
        .execute(&db)
        .await?;
    Ok((
        [("set-cookie", cookie("radar_oauth", &nonce, 600))],
        Json(json!({"url":url.as_str(),"redirect":true})),
    )
        .into_response())
}
pub async fn google_json(req: reqwest::RequestBuilder) -> Result<Value, Error> {
    observability::outbound(
        "google",
        "GET",
        req.timeout(std::time::Duration::from_secs(20)),
    )
    .await
    .map_err(|_| UPSTREAM)?
    .error_for_status()
    .map_err(|_| UPSTREAM)?
    .json()
    .await
    .map_err(|_| UPSTREAM)
}
fn oauth_client() -> Result<reqwest::Client, Error> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(std::time::Duration::from_secs(5))
        .build()
        .map_err(|_| UPSTREAM)
}

pub async fn exchange(params: &[(&str, &str)]) -> Result<Value, Error> {
    let client = config("GOOGLE_CLIENT_ID")?;
    let secret = config("GOOGLE_CLIENT_SECRET")?;
    let mut fields = params.to_vec();
    fields.extend([
        ("client_id", client.as_str()),
        ("client_secret", secret.as_str()),
    ]);
    let req = oauth_client()?
        .post(endpoint("https://oauth2.googleapis.com/token"))
        .form(&fields)
        .timeout(std::time::Duration::from_secs(20));
    let response = observability::outbound("google", "POST", req)
        .await
        .map_err(|_| UPSTREAM)?;
    let success = response.status().is_success();
    let body: Value = response.json().await.map_err(|_| UPSTREAM)?;
    if !success && body["error"] == "invalid_grant" {
        return Err(Error(
            409,
            "google_reconnect_required",
            "Koneksi Google kedaluwarsa, hubungkan ulang.",
            None,
        ));
    }
    if !success {
        return Err(UPSTREAM);
    }
    Ok(body)
}
async fn callback(
    State(db): State<PgPool>,
    h: HeaderMap,
    Query(q): Query<Params>,
) -> Result<Response, Error> {
    if q.get("state").is_none_or(|s| s.is_empty())
        || session::cookie(&h, "radar_oauth").is_none_or(str::is_empty)
    {
        return Err(Error::forbidden());
    }
    let data:Value=sqlx::query_scalar("delete from verification where id=$1 and identifier=$2 and expires_at>$3 returning value::jsonb").bind(q.get("state")).bind(session::cookie(&h,"radar_oauth")).bind(now()).fetch_optional(&db).await?.ok_or(Error::forbidden())?;
    let fail = |reason: &str| {
        let path = local_path(&data["error"], "/login");
        let sep = if path.contains('?') { "&" } else { "?" };
        Redirect::to(&format!("{path}{sep}error={reason}")).into_response()
    };
    let Some(code) = q.get("code") else {
        return Ok(fail("access_denied"));
    };
    let tokens = exchange(&[
        ("code", code),
        (
            "code_verifier",
            data["verifier"]
                .as_str()
                .filter(|s| (43..=128).contains(&s.len()))
                .ok_or(Error::forbidden())?,
        ),
        ("redirect_uri", &callback_url()),
        ("grant_type", "authorization_code"),
    ])
    .await?;
    let token = tokens["access_token"].as_str().ok_or(UPSTREAM)?;
    let info = google_json(
        oauth_client()?
            .get(endpoint("https://openidconnect.googleapis.com/v1/userinfo"))
            .bearer_auth(token),
    )
    .await?;
    let email = info["email"].as_str().unwrap_or("").to_lowercase();
    if !email.ends_with(&format!("@{WORKSPACE_DOMAIN}"))
        || info["hd"].as_str().unwrap_or("").to_lowercase() != WORKSPACE_DOMAIN
        || info["email_verified"] != true
    {
        return Ok(fail("domain_not_allowed"));
    }
    let sub = info["sub"]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or(UPSTREAM)?;
    let linking = data["user"].as_str();
    if let Some(expected) = linking
        && session::load(&db, &h, true).await?.user != expected
    {
        return Ok(fail("email_does_not_match"));
    }
    let mut tx = db.begin().await?;
    let Some((pid, active, linked)) = sqlx::query_as::<_, (String, bool, Option<String>)>(
        "select id,active,user_id from personnel where email=$1 for update",
    )
    .bind(&email)
    .fetch_optional(&mut *tx)
    .await?
    else {
        return Ok(fail("not_registered"));
    };
    if !active {
        return Ok(fail("inactive"));
    }
    if linking.is_some() && linked.as_deref() != linking {
        return Ok(fail("email_does_not_match"));
    }
    let uid:String=sqlx::query_scalar(r#"insert into "user"(id,name,email,email_verified,image) values($1,$2,$3,true,$4) on conflict(email) do update set email_verified=true returning id"#).bind(id()).bind(info["name"].as_str().unwrap_or("")).bind(&email).bind(info["picture"].as_str()).fetch_one(&mut *tx).await?;
    if linked.as_ref().is_some_and(|s| s != &uid) {
        return Ok(fail("email_does_not_match"));
    }
    sqlx::query("update personnel set user_id=$1 where id=$2")
        .bind(&uid)
        .bind(&pid)
        .execute(&mut *tx)
        .await?;
    let existing:Option<(String,String,String)>=sqlx::query_as("select id,account_id,user_id from account where provider_id='google' and (user_id=$1 or account_id=$2) for update").bind(&uid).bind(sub).fetch_optional(&mut *tx).await?;
    if existing
        .as_ref()
        .is_some_and(|(_, account, user)| account != sub || *user != uid)
    {
        return Ok(fail("email_does_not_match"));
    }
    if existing.is_none() || linking.is_some() {
        sqlx::query("insert into account(id,account_id,provider_id,user_id,access_token,refresh_token,access_token_expires_at,scope,updated_at) values($1,$2,'google',$3,$4,$5,$6,$7,$8) on conflict(id) do update set access_token=excluded.access_token,refresh_token=coalesce(excluded.refresh_token,account.refresh_token),access_token_expires_at=excluded.access_token_expires_at,scope=excluded.scope,updated_at=excluded.updated_at")
 .bind(existing.map(|r|r.0).unwrap_or_else(id)).bind(sub).bind(&uid).bind(seal(token,false)?).bind(tokens["refresh_token"].as_str().map(|t|seal(t,false)).transpose()?).bind(now()+tokens["expires_in"].as_i64().unwrap_or(3600)*1000).bind(tokens["scope"].as_str()).bind(now()).execute(&mut *tx).await?;
    }
    if linking.is_some() {
        // A new grant ends the nightly scan's request to reconnect.
        sqlx::query("update google_autoscan set last_state=null where personnel_id=$1 and last_state='reconnect'")
            .bind(pid)
            .execute(&mut *tx)
            .await?;
    }
    let mut res = Redirect::to(&local_path(&data["next"], "/")).into_response();
    if linking.is_none() {
        let secret = format!("{}{}", id(), id());
        sqlx::query(
            "insert into session(id,token,expires_at,updated_at,user_id) values($1,$2,$3,$4,$5)",
        )
        .bind(id())
        .bind(&secret)
        .bind(now() + 604800000)
        .bind(now())
        .bind(uid)
        .execute(&mut *tx)
        .await?;
        res.headers_mut().append(
            "set-cookie",
            cookie("radar_session", &secret, 604800).parse().unwrap(),
        );
    }
    tx.commit().await?;
    res.headers_mut()
        .append("set-cookie", cookie("radar_oauth", "", 0).parse().unwrap());
    Ok(res)
}
