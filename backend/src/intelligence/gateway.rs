//! The browser never receives gateway credentials or raw session/group responses.
use super::*;
use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::{Method, StatusCode};
use sha2::Digest;

const SESSION: &str = "/api/sessions/default";

pub(super) fn scope_key(account: &str) -> String {
    format!(
        "{:x}",
        sha2::Sha256::digest(format!("{}:{}", account, env("RADAR_WAHA_SESSION")))
    )
}

fn unavailable() -> Error {
    Error(
        502,
        "gateway",
        "WhatsApp belum siap. Coba lagi atau periksa layanan WAHA.",
        None,
    )
}

pub(super) struct Client {
    http: reqwest::Client,
    base: String,
    key: String,
}
impl Client {
    pub(super) fn new() -> Result<Self, Error> {
        if !managed() || !live() {
            return Err(unavailable());
        }
        Self::build(env("RADAR_WAHA_URL"), env("RADAR_WAHA_API_KEY"))
    }

    fn build(base: String, key: String) -> Result<Self, Error> {
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(12))
            .build()
            .map_err(|_| unavailable())?;
        Ok(Self { http, base, key })
    }

    fn request(&self, method: Method, path: &str) -> reqwest::RequestBuilder {
        self.http
            .request(method, format!("{}{path}", self.base))
            .header("X-Api-Key", &self.key)
    }

    async fn session(&self) -> Result<Value, Error> {
        let res = self
            .request(Method::GET, SESSION)
            .send()
            .await
            .map_err(|_| unavailable())?;
        if res.status() == StatusCode::NOT_FOUND {
            return Ok(json!({"status":"ABSENT"}));
        }
        if !res.status().is_success() {
            return Err(unavailable());
        }
        res.json().await.map_err(|_| unavailable())
    }

    async fn connect(&self) -> Result<(), Error> {
        let state = self.session().await?;
        let req = match state["status"].as_str() {
            Some("ABSENT") => self.request(Method::POST, "/api/sessions").json(&json!({
                "name":"default","start":true,
                "config":{"ignore":{"status":true,"broadcast":true,"channels":true}}
            })),
            Some("STOPPED") => self.request(Method::POST, &format!("{SESSION}/start")),
            Some("FAILED") => self.request(Method::POST, &format!("{SESSION}/restart")),
            Some("STARTING" | "WORKING" | "SCAN_QR_CODE") => return Ok(()),
            _ => return Err(unavailable()),
        };
        if !req
            .send()
            .await
            .map_err(|_| unavailable())?
            .status()
            .is_success()
        {
            return Err(unavailable());
        }
        Ok(())
    }

    pub(super) async fn disconnect(&self) -> Result<(), Error> {
        let res = self.request(Method::DELETE, SESSION).send().await;
        if res.is_ok_and(|r| r.status().is_success() || r.status() == StatusCode::NOT_FOUND) {
            Ok(())
        } else {
            Err(conflict(
                "Izin grup dicabut. Ulangi putuskan koneksi atau keluarkan perangkat lewat WhatsApp.",
            ))
        }
    }

    fn account(state: &Value) -> Option<&str> {
        if state["status"] != "WORKING" {
            return None;
        }
        state["me"]["id"]
            .as_str()
            .filter(|id| !id.is_empty() && id.len() <= 120)
    }

    pub(super) async fn connected(&self) -> Result<String, Error> {
        Self::account(&self.session().await?)
            .map(scope_key)
            .ok_or_else(|| conflict("Hubungkan akun WhatsApp terlebih dahulu."))
    }

    async fn status(&self, pinned: Option<&str>) -> Result<Value, Error> {
        let state = self.session().await?;
        let mut result = json!({"status":state["status"]});
        if let Some(account) = Self::account(&state) {
            let key = scope_key(account);
            result["mismatch"] = json!(pinned.is_some_and(|old| old != key));
            result["linked"] = json!(pinned == Some(&key));
            result["account"] = json!(key);
            let number = account.split(['@', ':']).next().unwrap_or("");
            if number.len() >= 7 && number.bytes().all(|b| b.is_ascii_digit()) {
                result["suffix"] = json!(&number[number.len() - 4..]);
            }
        } else if state["status"] == "SCAN_QR_CODE" {
            let res = self
                .request(Method::GET, "/api/default/auth/qr")
                .header("Accept", "image/png")
                .send()
                .await
                .map_err(|_| unavailable())?;
            if res.status().is_success() {
                let png = res.bytes().await.map_err(|_| unavailable())?;
                if png.len() > 256 * 1024 || !png.starts_with(b"\x89PNG\r\n\x1a\n") {
                    return Err(unavailable());
                }
                result["qr"] = json!(format!("data:image/png;base64,{}", STANDARD.encode(png)));
            }
        }
        Ok(result)
    }

    pub(super) async fn groups(&self) -> Result<Vec<Value>, Error> {
        let mut groups = std::collections::BTreeMap::new();
        for offset in (0..5000).step_by(100) {
            let path = format!(
                "/api/default/groups?exclude=participants&limit=100&offset={offset}&sortBy=id&sortOrder=asc"
            );
            let response = self
                .request(Method::GET, &path)
                .send()
                .await
                .map_err(|_| unavailable())?;
            if !response.status().is_success() {
                return Err(unavailable());
            }
            let data: Value = response.json().await.map_err(|_| unavailable())?;
            let rows: Vec<_> = match &data {
                Value::Object(o) => o.values().collect(),
                Value::Array(a) => a.iter().collect(),
                _ => return Err(unavailable()),
            };
            let before = groups.len();
            for row in &rows {
                let id = row["id"]
                    .as_str()
                    .or_else(|| row["id"]["_serialized"].as_str())
                    .unwrap_or("");
                if group(&json!({"group_id":id})).is_err() {
                    continue;
                }
                let title: String = row["subject"]
                    .as_str()
                    .or_else(|| row["name"].as_str())
                    .unwrap_or(id)
                    .chars()
                    .take(250)
                    .collect();
                groups.insert(id.to_owned(), json!({"id":id,"name":title}));
            }
            if rows.len() < 100 || groups.len() == before {
                break;
            }
        }
        Ok(groups.into_values().collect())
    }
}

pub(crate) async fn handle(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<Response, Error> {
    admin(&a)?;
    let client = Client::new()?;
    let action = required(&v, "action", 16)?;
    let pinned: Option<String> = sqlx::query_scalar(
        "select managed_scope from integration_connections where provider='whatsapp'",
    )
    .fetch_one(&db)
    .await?;
    let data = match action {
        "connect" | "status" => {
            if action == "connect" {
                client.connect().await?;
            }
            client.status(pinned.as_deref()).await?
        }
        "groups" => {
            let account = client.connected().await?;
            if pinned.as_ref() != Some(&account) || v["account"] != account {
                return Err(conflict("Konfirmasi akun WhatsApp terlebih dahulu."));
            }
            json!({"status":"WORKING","groups":client.groups().await?})
        }
        _ => return Err(Error::bad("Tindakan tidak valid.")),
    };
    Ok(([("Cache-Control", "private, no-store")], Json(data)).into_response())
}
