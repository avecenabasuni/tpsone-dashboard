//! Office email: settings, delivery over SMTP and the admin's test message. Off without
//! `RADAR_SMTP_HOST`. Addresses, message content and the password are never logged.
use crate::*;
use lettre::{
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::{Mailbox, MultiPart},
    transport::smtp::{Error as SmtpError, authentication::Credentials},
};
use std::{sync::Arc, time::Duration};

mod config;
mod outbox;
mod render;

pub use config::MailConfig;
#[cfg(test)]
pub(crate) use outbox::deliver;
pub(crate) use outbox::{prune, queue_digest, queue_reminders, stats, worker};

const TIMEOUT: Duration = Duration::from_secs(20);

/// The mail settings of this server, if it has any.
#[derive(Clone, Default)]
pub struct Mail(Option<Arc<MailConfig>>);

impl Mail {
    pub fn new(config: Option<MailConfig>) -> Self {
        Self(config.map(Arc::new))
    }
    pub fn config(&self) -> Option<&MailConfig> {
        self.0.as_deref()
    }
    pub fn is_on(&self) -> bool {
        self.0.is_some()
    }
}

/// Why a message did not go out, with a text that is safe to show and to log.
#[derive(Debug, PartialEq)]
struct Failure {
    permanent: bool,
    reason: &'static str,
}

impl From<SmtpError> for Failure {
    fn from(e: SmtpError) -> Self {
        // The server's reply can quote addresses, so only its status code is looked at.
        let code = e.status().map(|c| c.to_string());
        let reason = match code.as_deref() {
            Some("530" | "534" | "535") => {
                "Server email menolak login. Periksa RADAR_SMTP_USER dan RADAR_SMTP_PASSWORD."
            }
            _ if e.is_permanent() => "Server email menolak pesan.",
            _ if e.is_transient() => "Server email sedang menolak sementara. Coba lagi nanti.",
            _ if e.is_tls() => "Koneksi TLS ke server email gagal.",
            _ => "Server email tidak bisa dihubungi atau sertifikat TLS-nya ditolak.",
        };
        Self {
            permanent: e.is_permanent(),
            reason,
        }
    }
}

struct Mailer<'a> {
    from: &'a Mailbox,
    transport: AsyncSmtpTransport<Tokio1Executor>,
}

impl<'a> Mailer<'a> {
    fn new(config: &'a MailConfig) -> Result<Self, Failure> {
        type Transport = AsyncSmtpTransport<Tokio1Executor>;
        let builder = match config.security {
            config::Security::StartTls => Transport::starttls_relay(&config.host)?,
            config::Security::Tls => Transport::relay(&config.host)?,
            config::Security::None => Transport::builder_dangerous(&config.host),
        };
        let builder = builder.port(config.port).timeout(Some(TIMEOUT));
        let builder = match &config.login {
            Some((user, password)) => {
                builder.credentials(Credentials::new(user.clone(), password.clone()))
            }
            None => builder,
        };
        Ok(Self {
            from: &config.from,
            transport: builder.build(),
        })
    }

    /// `key` stays the same when a message is tried again, so mail programs can drop a second copy.
    async fn send(&self, key: &str, to: &str, mail: render::Rendered) -> Result<(), Failure> {
        const UNUSABLE: Failure = Failure {
            permanent: true,
            reason: "Alamat email penerima tidak valid.",
        };
        let to: Mailbox = to.parse().map_err(|_| UNUSABLE)?;
        let message = Message::builder()
            .from(self.from.clone())
            .to(to)
            .subject(mail.subject)
            .message_id(Some(format!("<{key}@{}>", self.from.email.domain())))
            .multipart(MultiPart::alternative_plain_html(mail.text, mail.html))
            .map_err(|_| UNUSABLE)?;
        self.transport.send(message).await?;
        Ok(())
    }
}

/// True for an address in the domain that may sign in.
fn allowed(email: &str) -> bool {
    email.split_once('@').is_some_and(|(local, domain)| {
        !local.is_empty() && domain.eq_ignore_ascii_case(auth::WORKSPACE_DOMAIN)
    })
}

pub fn routes() -> Router<PgPool> {
    Router::new().route("/automation/test-email", post(send_test))
}

/// Sends a fixed message to the admin who asks, so the settings can be checked.
async fn send_test(Extension(a): Extension<Actor>, Extension(mail): Extension<Mail>) -> Reply {
    if !a.admin {
        return Err(Error::forbidden());
    }
    let Some(config) = mail.config() else {
        return Err(Error(
            409,
            "email_off",
            "Email belum dikonfigurasi di server.",
            None,
        ));
    };
    let to = a.person["email"].as_str().unwrap_or_default();
    if !allowed(to) {
        return Err(Error::bad("Alamat email Anda di luar domain kantor."));
    }
    let sent = async {
        let mailer = Mailer::new(config)?;
        mailer.send(&id(), to, render::test(&origin())).await
    };
    sent.await
        .map_err(|f| Error(502, "mail_failed", f.reason, None))?;
    Ok(Json(json!({ "sent": true })))
}

#[cfg(test)]
mod tests;
