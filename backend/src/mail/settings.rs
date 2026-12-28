//! Global SMTP configuration. Only a validated candidate can replace the active row.
use super::*;

const STALE: Error = Error(
    409,
    "smtp_changed",
    "Pengaturan email sudah berubah. Muat ulang halaman.",
    None,
);
const LOCKED: Error = Error(
    409,
    "smtp_locked",
    "Server mengelola pengaturan email.",
    None,
);
const INVALID: Error = Error(
    400,
    "validation",
    "Periksa server, port, keamanan, dan alamat pengirim.",
    None,
);

#[derive(serde::Serialize, serde::Deserialize)]
struct Settings {
    host: String,
    port: u16,
    security: String,
    username: String,
    password: Option<String>,
    from: String,
}

impl Settings {
    fn config(&self) -> Result<MailConfig, Error> {
        let host = self.host.as_str();
        let valid_host = host.len() <= 253
            && host.contains('.')
            && host.split('.').all(|label| {
                !label.is_empty()
                    && label.len() <= 63
                    && !label.starts_with('-')
                    && !label.ends_with('-')
                    && label
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-')
            });
        let fixture = cfg!(test) && host == "127.0.0.1" && self.security == "none";
        if !fixture
            && (!valid_host
                || host.parse::<std::net::IpAddr>().is_ok()
                || !matches!(self.security.as_str(), "tls" | "starttls"))
        {
            return Err(INVALID);
        }
        if self.username.len() > 320
            || self.from.len() > 512
            || self.from.contains(['\r', '\n'])
            || self.username.chars().any(char::is_control)
            || self
                .password
                .as_ref()
                .is_some_and(|s| s.len() > 4096 || s.trim().is_empty())
        {
            return Err(INVALID);
        }
        MailConfig::parse(|key| match key {
            "RADAR_SMTP_HOST" => Some(self.host.clone()),
            "RADAR_SMTP_PORT" => Some(self.port.to_string()),
            "RADAR_SMTP_SECURITY" => Some(self.security.clone()),
            "RADAR_SMTP_USER" => Some(self.username.clone()),
            "RADAR_SMTP_PASSWORD" => self.password.clone(),
            "RADAR_MAIL_FROM" => Some(self.from.clone()),
            "RADAR_ORIGIN" => Some(origin()),
            _ => None,
        })
        .map_err(|_| INVALID)?
        .ok_or(INVALID)
    }

    fn candidate(body: &Value, previous: Option<&Self>) -> Result<Self, Error> {
        let mut s: Self = serde_json::from_value(body.clone()).map_err(|_| INVALID)?;
        s.host = s.host.trim().to_ascii_lowercase();
        s.username = s.username.trim().to_owned();
        s.from = s.from.trim().to_owned();
        if !s.username.is_empty() && s.password.is_none() {
            // A saved password must never be replayed to a different destination.
            let old = previous
                .filter(|p| {
                    p.host == s.host
                        && p.port == s.port
                        && p.security == s.security
                        && p.username == s.username
                        && p.password.is_some()
                })
                .ok_or(Error::bad(
                    "Masukkan kembali kata sandi untuk server atau akun ini.",
                ))?;
            s.password.clone_from(&old.password);
        }
        Ok(s)
    }
}

async fn load(db: &PgPool) -> Result<(i64, bool, Option<Settings>), Error> {
    let row: Option<(i64, bool, String)> = sqlx::query_as(
        "select revision,enabled,encrypted_config from smtp_settings where singleton",
    )
    .fetch_optional(db)
    .await?;
    let Some((revision, enabled, secret)) = row else {
        return Ok((0, false, None));
    };
    let settings = serde_json::from_str(&auth::open_smtp(&secret)?).map_err(|_| INVALID)?;
    Ok((revision, enabled, Some(settings)))
}

impl Mail {
    pub(crate) async fn is_on(&self, db: &PgPool) -> Result<bool, Error> {
        if self.config().is_some() {
            return Ok(true);
        }
        Ok(
            sqlx::query_scalar("select exists(select 1 from smtp_settings where enabled)")
                .fetch_one(db)
                .await?,
        )
    }

    pub(super) async fn active(&self, db: &PgPool) -> Result<Option<Arc<MailConfig>>, Error> {
        if self.0.is_some() {
            return Ok(self.0.clone());
        }
        let (_, enabled, settings) = load(db).await?;
        settings
            .filter(|_| enabled)
            .map(|s| s.config().map(Arc::new))
            .transpose()
    }
}

fn admin(a: &Actor) -> Result<(), Error> {
    if !a.admin {
        return Err(Error::forbidden());
    }
    Ok(())
}

fn response(source: &str, enabled: bool, revision: i64, s: Option<&MailConfig>) -> Reply {
    let login = s.and_then(|c| c.login.as_ref());
    let security = match s.map(|c| c.security) {
        Some(config::Security::Tls) => "tls",
        Some(config::Security::None) => "none",
        _ => "starttls",
    };
    Ok(Json(
        json!({"source":source,"enabled":enabled,"revision":revision,
        "host":s.map_or("",|c| c.host.as_str()),"port":s.map_or(587,|c| c.port),
        "security":security,"username":login.map_or("",|pair| pair.0.as_str()),
        "hasPassword":login.is_some(),"from":s.map(|c| c.from.to_string()).unwrap_or_default()}),
    ))
}

pub(super) async fn view(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Extension(mail): Extension<Mail>,
) -> Reply {
    admin(&a)?;
    if mail.config().is_some() {
        return response("server", true, 0, mail.config());
    }
    let (revision, enabled, s) = load(&db).await?;
    let config = s.map(|s| s.config()).transpose()?;
    response(
        if config.is_some() { "database" } else { "none" },
        enabled,
        revision,
        config.as_ref(),
    )
}

pub(super) async fn bounded(f: impl Future<Output = Result<(), Failure>>) -> Result<(), Error> {
    tokio::time::timeout(TIMEOUT, f)
        .await
        .map_err(|_| {
            Error(
                504,
                "smtp_timeout",
                "Server email tidak merespons. Coba lagi.",
                None,
            )
        })?
        .map_err(|f| Error(502, "mail_failed", f.reason, None))
}

pub(super) async fn probe(config: &MailConfig) -> Result<(), Error> {
    bounded(async {
        if Mailer::new(config)?.transport.test_connection().await? {
            Ok(())
        } else {
            Err(Failure {
                permanent: false,
                reason: "Server email tidak menerima koneksi.",
            })
        }
    })
    .await
}

pub(super) async fn record(db: &PgPool, a: &Actor, action: &str, ok: bool) -> Result<(), Error> {
    let mut conn = db.acquire().await?;
    audit(
        &mut conn,
        a,
        None,
        "smtp_settings",
        "smtp",
        action,
        json!({"ok":ok}),
    )
    .await
}

pub(super) async fn test(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Extension(mail): Extension<Mail>,
    Json(body): Json<Value>,
) -> Reply {
    admin(&a)?;
    let result = if let Some(config) = mail.config() {
        if body != json!({}) {
            return Err(LOCKED);
        }
        probe(config).await
    } else {
        let (revision, _, old) = load(&db).await?;
        if body["revision"] != revision {
            return Err(STALE);
        }
        let config = Settings::candidate(&body, old.as_ref())?.config()?;
        probe(&config).await
    };
    record(&db, &a, "test_connection", result.is_ok()).await?;
    result?;
    Ok(Json(json!({"ok":true})))
}

pub(super) async fn save(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Extension(mail): Extension<Mail>,
    Json(body): Json<Value>,
) -> Reply {
    admin(&a)?;
    if mail.config().is_some() {
        return Err(LOCKED);
    }
    let (revision, was_enabled, old) = load(&db).await?;
    if body["revision"] != revision {
        return Err(STALE);
    }
    let enabled = body["enabled"].as_bool().ok_or(INVALID)?;
    let settings = if enabled {
        Settings::candidate(&body, old.as_ref())?
    } else {
        old.ok_or(Error::bad("Email belum dikonfigurasi."))?
    };
    let config = settings.config()?;
    if enabled && let Err(e) = probe(&config).await {
        record(&db, &a, "test_connection", false).await?;
        return Err(e);
    }
    let secret = auth::seal_smtp(&serde_json::to_string(&settings).map_err(|_| INVALID)?)?;
    let mut tx = db.begin().await?;
    let result = sqlx::query(
        "insert into smtp_settings(enabled,encrypted_config,revision) values($1,$2,1)
         on conflict(singleton) do update set enabled=$1,encrypted_config=$2,revision=smtp_settings.revision+1
         where smtp_settings.revision=$3")
        .bind(enabled).bind(secret).bind(revision).execute(&mut *tx).await?;
    if result.rows_affected() != 1 {
        return Err(STALE);
    }
    audit(
        &mut tx,
        &a,
        None,
        "smtp_settings",
        "smtp",
        "update",
        json!({
            "before":{"enabled":was_enabled,"revision":revision},
            "after":{"enabled":enabled,"revision":revision+1}
        }),
    )
    .await?;
    tx.commit().await?;
    response("database", enabled, revision + 1, Some(&config))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn smtp_password_is_bound_to_destination_and_account() {
        let mut body = json!({"host":"smtp.example.org","port":587,"security":"starttls",
            "username":"alice","password":"fixture-only-password","from":"radar@example.org"});
        let old = Settings::candidate(&body, None).unwrap();
        let encrypted = auth::seal_smtp(&serde_json::to_string(&old).unwrap()).unwrap();
        assert!(!encrypted.contains("fixture-only-password"));
        let stored: Settings = serde_json::from_str(&auth::open_smtp(&encrypted).unwrap()).unwrap();
        body.as_object_mut().unwrap().remove("password");
        assert_eq!(
            Settings::candidate(&body, Some(&stored)).unwrap().password,
            old.password
        );
        for (key, value) in [
            ("host", json!("other.example.org")),
            ("port", json!(465)),
            ("username", json!("bob")),
            ("security", json!("tls")),
        ] {
            let mut changed = body.clone();
            changed[key] = value;
            assert!(Settings::candidate(&changed, Some(&stored)).is_err());
        }
        body["username"] = json!("");
        assert!(
            Settings::candidate(&body, Some(&stored))
                .unwrap()
                .password
                .is_none()
        );
    }
}
