//! SMTP settings from the environment. A half finished setup stops the server at startup.
use lettre::message::Mailbox;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Security {
    StartTls,
    Tls,
    None,
}

/// No `Debug`: it holds the password.
pub struct MailConfig {
    pub(super) host: String,
    pub(super) port: u16,
    pub(super) security: Security,
    pub(super) login: Option<(String, String)>,
    pub(super) from: Mailbox,
}

/// Hosts that may be used without encryption: this machine and a local test server.
const TEST_HOSTS: [&str; 5] = ["localhost", "127.0.0.1", "::1", "mail", "mailpit"];

impl MailConfig {
    pub fn from_env() -> Result<Option<Self>, String> {
        Self::parse(|name| std::env::var(name).ok())
    }

    /// `Ok(None)` when `RADAR_SMTP_HOST` is empty: no server override.
    pub fn parse(get: impl Fn(&str) -> Option<String>) -> Result<Option<Self>, String> {
        let value = |name: &str| get(name).filter(|v| !v.trim().is_empty());
        let Some(host) = value("RADAR_SMTP_HOST") else {
            return Ok(None);
        };
        let host = host.trim().to_owned();
        let port = match value("RADAR_SMTP_PORT") {
            None => 587,
            Some(v) => v
                .trim()
                .parse()
                .ok()
                .filter(|p| *p > 0)
                .ok_or("RADAR_SMTP_PORT must be a number from 1 to 65535.")?,
        };
        let security = match value("RADAR_SMTP_SECURITY").as_deref().map(str::trim) {
            None | Some("starttls") => Security::StartTls,
            Some("tls") => Security::Tls,
            Some("none") if TEST_HOSTS.contains(&host.as_str()) => Security::None,
            Some("none") => {
                return Err(
                    "RADAR_SMTP_SECURITY=none is only for a local test server. Use starttls or tls."
                        .into(),
                );
            }
            Some(_) => return Err("RADAR_SMTP_SECURITY must be starttls, tls or none.".into()),
        };
        let login = match (value("RADAR_SMTP_USER"), value("RADAR_SMTP_PASSWORD")) {
            (Some(user), Some(password)) => Some((user, password)),
            (None, None) => None,
            _ => {
                return Err("Set both RADAR_SMTP_USER and RADAR_SMTP_PASSWORD, or neither.".into());
            }
        };
        if security == Security::None && login.is_some() {
            return Err("RADAR_SMTP_SECURITY=none cannot be used with a login.".into());
        }
        let local =
            |origin: String| origin.contains("//localhost") || origin.contains("//127.0.0.1");
        if !TEST_HOSTS.contains(&host.as_str()) && value("RADAR_ORIGIN").is_none_or(local) {
            return Err("RADAR_ORIGIN must be the public address: the emails link to it.".into());
        }
        let from = value("RADAR_MAIL_FROM")
            .ok_or("RADAR_MAIL_FROM is required when RADAR_SMTP_HOST is set.")?
            .trim()
            .parse()
            .map_err(|_| "RADAR_MAIL_FROM is not a valid address.")?;
        Ok(Some(Self {
            host,
            port,
            security,
            login,
            from,
        }))
    }
}
