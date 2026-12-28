//! Incoming group evidence. Pairing is restricted to the bundled gateway.
#[path = "gateway.rs"]
pub(super) mod gateway;
use super::*;
use axum::{body::Bytes, extract::DefaultBodyLimit};
use hmac::{Hmac, Mac};
use sha2::Sha512;
use std::sync::Mutex;

#[cfg(test)]
tokio::task_local! { pub(crate) static TEST_GATEWAY: String; }

fn env(k: &str) -> String {
    #[cfg(test)]
    if let Ok(url) = TEST_GATEWAY.try_with(Clone::clone) {
        match k {
            "RADAR_WAHA_URL" => return url,
            "RADAR_WAHA_API_KEY" => return "synthetic-test-key-00000000000000".into(),
            "RADAR_WAHA_HMAC" => return "synthetic-test-mac-00000000000000".into(),
            _ => {}
        }
    }
    if managed() {
        match k {
            "RADAR_WAHA_SESSION" => return "default".into(),
            "RADAR_WAHA_URL" => return "http://waha:3000".into(),
            "RADAR_WAHA_API_KEY" | "RADAR_WAHA_HMAC" => {
                // VM uses environment credentials. Never mix a partial pair with
                // the generated key volume used by development Compose.
                if ["RADAR_WAHA_API_KEY", "RADAR_WAHA_HMAC"]
                    .iter()
                    .any(|name| std::env::var(name).is_ok_and(|v| !v.is_empty()))
                {
                    return std::env::var(k).unwrap_or_default();
                }
                let name = if k == "RADAR_WAHA_API_KEY" {
                    "api"
                } else {
                    "hmac"
                };
                return std::fs::read_to_string(format!("/run/radar-wa/{name}"))
                    .unwrap_or_default()
                    .trim()
                    .to_owned();
            }
            _ => {}
        }
    }
    std::env::var(k).unwrap_or_default()
}
fn managed() -> bool {
    #[cfg(test)]
    if TEST_GATEWAY.try_with(|_| ()).is_ok() {
        return true;
    }
    std::env::var("RADAR_WHATSAPP").as_deref() == Ok("managed")
}
fn manual() -> bool {
    matches!(
        std::env::var("RADAR_WHATSAPP").as_deref(),
        Ok("manual") | Err(std::env::VarError::NotPresent)
    )
}
fn live() -> bool {
    if managed() {
        let hmac = env("RADAR_WAHA_HMAC");
        let key = env("RADAR_WAHA_API_KEY");
        return hmac.len() >= 32 && key.len() >= 32 && hmac != key;
    }
    env("RADAR_WHATSAPP") == "waha"
        && env("RADAR_WAHA_HMAC").len() >= 32
        && !env("RADAR_WAHA_SESSION").is_empty()
        && !env("RADAR_WAHA_ACCOUNT").is_empty()
}
// Mock approvals must never become live approvals after an environment switch.
pub(super) fn account_scope() -> String {
    if managed() {
        return "managed".into();
    }
    if live() {
        gateway::scope_key(&env("RADAR_WAHA_ACCOUNT"))
    } else if manual() {
        "manual".into()
    } else {
        "mock".into()
    }
}
pub(super) fn enabled() -> bool {
    manual() || env("RADAR_WHATSAPP") == "mock" || live()
}
// Look up only the signed participant of an approved, leased group event.
// Never send chat contents, use a numeric LID as a phone, or follow redirects.
async fn lookup_phone(base: &str, session: &str, key: &str, lid: &str) -> Option<String> {
    let digits = lid.strip_suffix("@lid")?;
    if digits.is_empty() || !digits.bytes().all(|c| c.is_ascii_digit()) || key.is_empty() {
        return None;
    }
    let mut url = reqwest::Url::parse(base).ok()?;
    if !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || session.is_empty()
        || matches!(session, "." | "..")
    {
        return None;
    }
    url.path_segments_mut()
        .ok()?
        .pop_if_empty()
        .extend(["api", session, "lids", digits]);
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(2))
        .build()
        .ok()?;
    let response = observability::outbound("waha", "GET", client.get(url).header("X-Api-Key", key))
        .await
        .ok()?;
    if response.status() != reqwest::StatusCode::OK {
        return None;
    }
    let payload = response.json::<Value>().await.ok()?;
    let number = payload["pn"].as_str()?.strip_suffix("@c.us")?;
    (payload["lid"] == lid
        && (8..=15).contains(&number.len())
        && number.bytes().all(|c| c.is_ascii_digit()))
    .then(|| number.to_owned())
}

pub(super) async fn resolve_lids(
    db: &PgPool,
    events: &mut [Value],
    lease: &str,
) -> Result<(), Error> {
    // Bundled NOWEB runs without a persistent message store. Its LID endpoint
    // is unavailable. We use signed participant metadata at ingestion instead.
    if managed() {
        return Ok(());
    }
    let base = env("RADAR_WAHA_URL");
    let key = env("RADAR_WAHA_API_KEY");
    if !live() || base.is_empty() || key.is_empty() {
        return Ok(());
    }
    resolve_batch(db, events, lease, &base, &env("RADAR_WAHA_SESSION"), &key).await
}

pub(crate) async fn resolve_batch(
    db: &PgPool,
    events: &mut [Value],
    lease: &str,
    base: &str,
    session: &str,
    key: &str,
) -> Result<(), Error> {
    let mut seen = std::collections::HashSet::new();
    for event in events.iter() {
        let Some(sender) = event["sender"].as_str() else {
            continue;
        };
        if event["new"] != true
            || event["verifiable"] != true
            || !event["identity"].is_null()
            || !sender.ends_with("@lid")
            || !seen.insert(sender)
        {
            continue;
        }
        let Some(phone) = lookup_phone(base, session, key, sender).await else {
            continue;
        };
        // Check the lease and group again after network I/O. Cache only a local
        // active personnel match, never an external contact's phone.
        sqlx::query("insert into whatsapp_lid_links(account_scope,sender,personnel_id)
            select e.account_scope,e.sender,w.personnel_id from source_events e
            join project_sources s on s.provider=e.source and s.group_id=e.conversation
                and s.project_id=e.project_id and s.tenant_id=e.tenant_id and s.account_scope=e.account_scope
            join integration_connections c on c.provider=s.provider
            join personnel_whatsapp w on w.phone=$1 join personnel p on p.id=w.personnel_id
            where e.id=$2 and e.sender=$3 and e.source='whatsapp' and e.sender_verifiable
                and e.account_scope=radar_wa_scope($4) and e.lease=$5 and e.state='processing' and s.enabled
                and c.status='enabled' and p.active
            on conflict do nothing")
            .bind(phone).bind(event["id"].as_str()).bind(sender).bind(account_scope())
            .bind(lease).execute(db).await?;
    }
    if seen.is_empty() {
        return Ok(());
    }
    let rows: Vec<(String, Option<String>)> = sqlx::query_as(
        "update source_events e set captured_sender_id=coalesce(captured_sender_id,radar_event_identity(e))
         where lease=$1 and state='processing' and sender_verifiable and source='whatsapp'
         returning e.id,radar_event_identity(e)")
        .bind(lease).fetch_all(db).await?;
    for (id, identity) in rows {
        if let Some(e) = events.iter_mut().find(|e| e["id"] == id) {
            e["identity"] = json!(identity);
        }
    }
    Ok(())
}

pub fn webhook() -> Router<PgPool> {
    Router::new()
        .route("/webhooks/waha", post(receive))
        .layer(DefaultBodyLimit::max(128 * 1024))
}
fn admin(a: &Actor) -> Result<(), Error> {
    if a.admin {
        Ok(())
    } else {
        Err(Error::forbidden())
    }
}
fn group(v: &Value) -> Result<&str, Error> {
    required(v, "group_id", 100)?
        .strip_suffix("@g.us")
        .filter(|s| {
            !s.is_empty()
                && s.chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        })
        .map(|_| v["group_id"].as_str().unwrap())
        .ok_or(Error::bad("ID grup tidak valid."))
}
pub(super) async fn health(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    admin(&a)?;
    let rows:Vec<Value>=sqlx::query_scalar("select jsonb_build_object('tenant_id',($1::text[])[1],'status',coalesce(c.status,'disabled'),
    'mode',case when c.status='enabled' and $3 then c.processing_mode else 'disabled' end,
    'interval_minutes',coalesce(c.interval_minutes,20),'window_minutes',coalesce(c.window_minutes,30),
    'gateway_state',c.gateway_state,'gateway_at',c.gateway_at,'last_event_at',c.last_event_at,'last_error',c.last_error,'gap_since',c.gap_since,
    'failed',(select count(*) from source_events where source='whatsapp' and tenant_id=any($1) and state='failed'),
    'queued',(select count(*) from source_events where source='whatsapp' and tenant_id=any($1) and state in ('processing','queued')),
    'groups',coalesce((select jsonb_agg(jsonb_build_object('tenant_id',s.tenant_id,'group_id',s.group_id,'project_id',s.project_id,'sender',s.routine_sender,'routines',s.routines,'routine_owner',s.routine_owner,
       'owner_id',(select owner_id from project_divisions where project_id=s.project_id and tenant_id=s.tenant_id),
       'enabled',coalesce(s.enabled and s.account_scope=radar_wa_scope($2),false)) order by group_id)
      from project_sources s where s.tenant_id=any($1) and s.provider='whatsapp'),'[]'))
    from integration_connections c where c.provider='whatsapp' and cardinality($1)>0")
      .bind(&a.selected).bind(account_scope()).bind(enabled()).fetch_all(&db).await?;
    Ok(Json(
        json!({"managed":managed(),"available":enabled(),"live":live(),"connections":rows}),
    ))
}
pub(super) async fn settings(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    admin(&a)?;
    let action = required(&v, "action", 24)?;
    let t = if matches!(action, "map" | "unmap" | "routines") {
        a.tenant(&v)?
    } else {
        a.selected.first().cloned().ok_or_else(Error::forbidden)?
    };
    if !enabled() && !matches!(action, "disable" | "disconnect" | "purge" | "unmap") {
        return Err(Error::forbidden());
    }
    let pairing = if managed() && matches!(action, "enable" | "map") {
        let gateway = gateway::Client::new()?;
        let key = gateway.connected().await?;
        if v["account"] != key {
            return Err(conflict("Akun berubah. Muat ulang WhatsApp."));
        }
        if action == "map" {
            let id = group(&v)?;
            if !gateway.groups().await?.iter().any(|item| item["id"] == id) {
                return Err(conflict(
                    "Grup sudah tidak tersedia. Muat ulang daftar grup.",
                ));
            }
        }
        Some(key)
    } else {
        None
    };
    let mut tx = db.begin().await?;
    let state: String = sqlx::query_scalar(
        "select status from integration_connections where provider='whatsapp' for update",
    )
    .fetch_one(&mut *tx)
    .await?;
    if let Some(key) = pairing {
        let saved = sqlx::query(
            "update integration_connections set managed_scope=$1
            where provider='whatsapp' and (managed_scope=$1 or (managed_scope is null and $2))",
        )
        .bind(key)
        .bind(action == "enable")
        .execute(&mut *tx)
        .await?;
        if saved.rows_affected() != 1 {
            return Err(conflict(
                "Akun berbeda. Putuskan koneksi lama sebelum mengganti akun.",
            ));
        }
    }
    match action {
        "configure" | "routines" => {
            if state != "enabled" {
                return Err(conflict("Aktifkan integrasi terlebih dahulu."));
            }
            policy::configure(&mut tx, &a, &t, &v).await?;
        }
        "enable" | "disable" | "disconnect" => {
            let status = match action {
                "enable" => "enabled",
                "disable" => "disabled",
                _ => "disconnected",
            };
            sqlx::query("update integration_connections set status=$1,processing_mode='shadow',configured_by=null,activated_at=$2,gap_since=case when $1='enabled' then gap_since else coalesce(gap_since,$2) end where provider='whatsapp'")
               .bind(status).bind(now()).execute(&mut *tx).await?;
            if action != "enable" {
                sqlx::query("update project_sources set routines='[]',routine_owner=null,routine_sender=null where provider='whatsapp'")
                  .execute(&mut *tx).await?;
            }
            if action == "disconnect" {
                sqlx::query(
                    "delete from whatsapp_lid_links where account_scope=radar_wa_scope($1)",
                )
                .bind(account_scope())
                .execute(&mut *tx)
                .await?;
                sqlx::query(
                    "delete from whatsapp_identities where account_scope=radar_wa_scope($1)",
                )
                .bind(account_scope())
                .execute(&mut *tx)
                .await?;
                if managed() {
                    sqlx::query("update integration_connections set managed_scope=null,gateway_state=null,gateway_at=null where provider='whatsapp'")
                        .execute(&mut *tx).await?;
                }
                sqlx::query("update project_sources set enabled=false where provider='whatsapp'")
                    .execute(&mut *tx)
                    .await?;
            }
        }
        "map" => {
            if state != "enabled" {
                return Err(conflict("Aktifkan integrasi terlebih dahulu."));
            }
            let g = group(&v)?;
            let p = required(&v, "project_id", 64)?;
            scope(&mut tx, &a, &t, p, true).await?;
            sqlx::query_scalar::<_,String>("select id from tenants where id=$1 and status='active' and division in ('tps','ps') for share")
                .bind(&t).fetch_one(&mut *tx).await?;
            let n=sqlx::query("insert into project_sources(tenant_id,group_id,project_id,approved_by,approved_at,account_scope) values($1,$2,$3,$4,$5,radar_wa_scope($6))
              on conflict(provider,group_id) do update set enabled=true,routines='[]',routine_owner=null,routine_sender=null,approved_by=$4,approved_at=$5,account_scope=radar_wa_scope($6)
              where project_sources.tenant_id=$1 and project_sources.project_id=$3")
              .bind(&t).bind(g).bind(p).bind(&a.id).bind(now()).bind(account_scope()).execute(&mut *tx).await?;
            if n.rows_affected() != 1 {
                return Err(conflict("Grup sudah terhubung ke project lain."));
            }
        }
        "unmap" => {
            sqlx::query("update project_sources set enabled=false where tenant_id=$1 and provider='whatsapp' and group_id=$2")
                .bind(&t).bind(group(&v)?).execute(&mut *tx).await?;
            sqlx::query("update integration_connections set gap_since=coalesce(gap_since,$1) where provider='whatsapp'").bind(now()).execute(&mut *tx).await?;
        }
        "retry" => {
            sqlx::query("update source_events set state='queued',attempts=0,available_at=$2 where tenant_id=any($1) and source='whatsapp' and state='failed' and body is not null")
                .bind(&a.selected).bind(now()).execute(&mut *tx).await?;
            sqlx::query(
                "update integration_connections set last_error=null where provider='whatsapp'",
            )
            .execute(&mut *tx)
            .await?;
        }
        "purge" => {
            let keys:Vec<String>=sqlx::query_scalar("select id from source_events where source='whatsapp' and tenant_id=any($1) and body is not null for update").bind(&a.selected).fetch_all(&mut *tx).await?;
            queue::redact(&mut tx, &keys, queue::Redaction::Purged).await?;
        }
        _ => return Err(Error::bad("Tindakan tidak valid.")),
    }
    if !matches!(action, "retry" | "purge") {
        sqlx::query("update integration_connections set policy_revision=policy_revision+1 where provider='whatsapp'")
          .execute(&mut *tx).await?;
    }
    audit(
        &mut tx,
        &a,
        matches!(action, "map" | "unmap" | "routines").then_some(t.as_str()),
        "integration",
        "whatsapp",
        action,
        json!({"project_id":v["project_id"],"group_id":v["group_id"],"mode":v["mode"],"owner_id":v["owner_id"],"routines":v["routines"],"interval":v["interval_minutes"],"window":v["window_minutes"]}),
    )
    .await?;
    tx.commit().await?;
    if managed() && action == "disconnect" {
        // Local revocation must survive an unavailable gateway.
        gateway::Client::new()?.disconnect().await?;
    }
    Ok(Json(json!({"ok":true})))
}
struct Message {
    alternate: Option<String>,
    external: String,
    sender: String,
    body: Option<String>,
    at: i64,
    revision: i64,
}
async fn ingest(
    db: &PgPool,
    tenant: Option<&str>,
    g: &str,
    messages: Vec<Message>,
    actor: Option<&Actor>,
    incoming: Option<&str>,
) -> Reply {
    if !enabled() {
        return Err(Error::forbidden());
    }
    let mut tx = db.begin().await?;
    let (t,p):(String,String)=observability::operation("intelligence.match_project", sqlx::query_as("select s.tenant_id,s.project_id from project_sources s join integration_connections c using(provider)
        join tenants t on t.id=s.tenant_id and t.status='active' and t.division in ('tps','ps')
        where s.provider='whatsapp' and s.group_id=$1 and s.enabled and s.account_scope=radar_wa_scope($3) and c.status='enabled' and ($2::text is null or s.tenant_id=$2) and ($4::text is null or c.managed_scope=$4) for update of c,s")
        .bind(g).bind(tenant).bind(account_scope()).bind(incoming).fetch_optional(&mut *tx)).await?.ok_or_else(Error::forbidden)?;
    sqlx::query_scalar::<_,String>("select p.id from projects p join project_divisions d on d.project_id=p.id where p.id=$1 and p.deleted_at is null and d.tenant_id=$2 for update of p,d")
      .bind(&p).bind(&t).fetch_one(&mut *tx).await?;
    let base = baseline(&mut tx, &p, &t).await?;
    let (mode,revision,interval):(String,i64,i32)=sqlx::query_as(
        "select processing_mode,policy_revision,interval_minutes from integration_connections where provider='whatsapp'")
        .fetch_one(&mut *tx).await?;
    // A fixed boundary never slides forward under continuous traffic.
    let period = i64::from(interval) * 60_000;
    let captured = now();
    let due = (captured / period + 1) * period;
    let mut count = 0;
    let (mut replayed, mut stale, mut corrected, mut withdrawn) = (0, 0, 0, 0);
    for m in messages {
        if m.at <= 0 || m.at > now() + 300000 || m.revision < 0 {
            return Err(Error::bad("Waktu tidak valid."));
        }
        let previous:Option<(String,i64,String,bool)>=sqlx::query_as("select id,revision,state,(body is not distinct from $4 and sender is not distinct from $5 and occurred_at=$6) from source_events where tenant_id=$1 and source='whatsapp' and conversation=$2 and external_id=$3 and state<>'superseded' for update")
           .bind(&t).bind(g).bind(&m.external).bind(&m.body).bind(&m.sender).bind(m.at).fetch_optional(&mut *tx).await?;
        if let Some((old, rev, state, same)) = previous {
            if state == "deleted" {
                if m.body.is_none() {
                    replayed += 1
                } else {
                    stale += 1
                }
                continue;
            }
            if actor.is_some() && m.revision == rev && !same && state != "expired" {
                return Err(conflict("Isi pesan berubah. Gunakan revisi lebih tinggi."));
            }
            if (m.body.is_some() || actor.is_some()) && m.revision <= rev {
                if m.revision == rev && same {
                    replayed += 1
                } else {
                    stale += 1
                }
                continue;
            }
            if m.body.is_some() {
                corrected += 1
            }
            sqlx::query("update source_events set state='superseded' where id=$1")
                .bind(&old)
                .execute(&mut *tx)
                .await?;
            queue::redact(&mut tx, &[old], queue::Redaction::Revised).await?;
        }
        let deleted = m.body.is_none();
        if deleted {
            withdrawn += 1
        }
        let mut alternate_id: Option<String> = None;
        if !deleted
            && actor.is_none()
            && managed()
            && let Some(number) = &m.alternate
        {
            alternate_id = sqlx::query_scalar("select w.personnel_id from personnel_whatsapp w
                join personnel p on p.id=w.personnel_id where w.phone=$1 and p.active for share of w")
                .bind(number).fetch_optional(&mut *tx).await?;
            if let Some(person) = &alternate_id {
                sqlx::query(
                    "insert into whatsapp_lid_links(account_scope,sender,personnel_id)
                    values(radar_wa_scope('managed'),$1,$2) on conflict do nothing",
                )
                .bind(&m.sender)
                .bind(person)
                .execute(&mut *tx)
                .await?;
            } else {
                // Never credit a cached personnel match against a different number.
                sqlx::query("delete from whatsapp_lid_links where account_scope=radar_wa_scope('managed') and sender=$1")
                    .bind(&m.sender).execute(&mut *tx).await?;
            }
        }
        sqlx::query("insert into source_events(id,tenant_id,project_id,source,conversation,external_id,revision,sender,body,occurred_at,ingested_at,baseline,state,available_at,account_scope,policy_revision,captured_mode,sender_verifiable,captured_sender_id)
          values($1,$2,$3,'whatsapp',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,radar_wa_scope($14),$15,$16,$17,case when $17 and $7 is not null then coalesce($18,radar_wa_identity(radar_wa_scope($14),$7)) end)")
          .bind(id()).bind(&t).bind(&p).bind(g).bind(m.external).bind(if deleted{i64::MAX}else{m.revision})
          .bind(if deleted{None}else{Some(m.sender)}).bind(m.body).bind(m.at).bind(captured).bind(&base)
          .bind(if deleted{"deleted"}else{"queued"}).bind(due).bind(account_scope()).bind(revision)
          .bind(if actor.is_some() && live() {"shadow"}else{&mode}).bind(actor.is_none() || !live()).bind(alternate_id).execute(&mut *tx).await?;
        count += 1;
    }
    sqlx::query("update integration_connections set last_event_at=$1 where provider='whatsapp'")
        .bind(now())
        .execute(&mut *tx)
        .await?;
    if let Some(a) = actor {
        audit(
            &mut tx,
            a,
            Some(&t),
            "integration",
            "whatsapp",
            "import",
            json!({"project_id":p,"count":count}),
        )
        .await?
    }
    tx.commit().await?;
    Ok(Json(
        json!({"accepted":count,"replayed":replayed,"stale":stale,"corrected":corrected,"withdrawn":withdrawn}),
    ))
}
pub(super) async fn import(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    admin(&a)?;
    if !enabled() || v["approved"] != true {
        return Err(Error::forbidden());
    }
    let t = a.tenant(&v)?;
    let g = group(&v)?;
    let mut messages = vec![];
    for x in v["messages"]
        .as_array()
        .filter(|a| (1..=100).contains(&a.len()))
        .ok_or(Error::bad("Maksimal 100 pesan."))?
    {
        let withdrawn = x["withdrawn"] == true;
        if (withdrawn || x.get("revision").is_some()) && env("RADAR_WHATSAPP") != "mock" {
            return Err(Error::bad(
                "Revisi simulasi hanya tersedia dalam mode mock.",
            ));
        }
        let revision = match x.get("revision") {
            Some(r) => r
                .as_i64()
                .filter(|r| (0..=9007199254740991).contains(r))
                .ok_or(Error::bad("Revisi tidak valid."))?,
            None if withdrawn => return Err(Error::bad("Revisi penarikan wajib diisi.")),
            None => 0,
        };
        messages.push(Message {
            alternate: None,
            external: required(x, "id", 200)?.into(),
            body: if withdrawn {
                None
            } else {
                Some(required(x, "body", 4000)?.into())
            },
            sender: if withdrawn {
                String::new()
            } else {
                required(x, "sender", 120)?.into()
            },
            at: x["occurred_at"]
                .as_i64()
                .ok_or(Error::bad("Waktu tidak valid."))?,
            revision,
        });
    }
    observability::operation(
        "whatsapp.ingest",
        ingest(&db, Some(&t), g, messages, Some(&a), None),
    )
    .await
}

fn signature(h: &HeaderMap, body: &[u8], key: &[u8]) -> Result<(), Error> {
    let header = |name: &str| h.get(name).and_then(|x| x.to_str().ok()).unwrap_or("");
    let s = header("x-webhook-hmac");
    if header("x-webhook-hmac-algorithm") != "sha512" || s.len() != 128 || !s.is_ascii() {
        return Err(Error::forbidden());
    }
    let mut tag = [0; 64];
    for (i, b) in tag.iter_mut().enumerate() {
        *b = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).map_err(|_| Error::forbidden())?
    }
    let mut mac = Hmac::<Sha512>::new_from_slice(key).map_err(|_| Error::forbidden())?;
    mac.update(body);
    mac.verify_slice(&tag).map_err(|_| Error::forbidden())
}
// The alternate must belong to this participant and group, never a quoted
// message, display name or number typed in the chat.
fn alternate_number(m: &Value, sender: &str, group: &str) -> Option<String> {
    let key = &m["_data"]["key"];
    let lid = sender.strip_suffix("@lid")?;
    if lid.is_empty()
        || !lid.bytes().all(|c| c.is_ascii_digit())
        || key["remoteJid"] != group
        || key["participant"] != sender
        || key["fromMe"] != false
    {
        return None;
    }
    let phone = key["participantAlt"]
        .as_str()?
        .strip_suffix("@s.whatsapp.net")?;
    ((8..=15).contains(&phone.len()) && phone.bytes().all(|c| c.is_ascii_digit()))
        .then(|| phone.to_owned())
}

fn decode(v: &Value) -> Result<(String, Message), Error> {
    let event = required(v, "event", 32)?;
    let payload = &v["payload"];
    let m = if event == "message.revoked" {
        &payload["after"]
    } else {
        payload
    };
    let parts: Vec<_> = required(m, "id", 500)?.split('_').collect();
    if parts.len() < 3 || parts[0] != "false" || !parts[1].ends_with("@g.us") || m["fromMe"] == true
    {
        return Err(Error::forbidden());
    }
    let g = parts[1];
    if m["from"].as_str().is_some_and(|x| x != g) {
        return Err(Error::forbidden());
    }
    let external = match event {
        "message.edited" => required(payload, "editedMessageId", 200)?,
        "message.revoked" => required(payload, "revokedMessageId", 200)?,
        "message" if !parts[2].is_empty() && parts[2].len() <= 200 => parts[2],
        _ => return Err(Error::bad("Event tidak didukung.")),
    };
    let stamp = v["timestamp"]
        .as_i64()
        .filter(|x| x.abs_diff(now()) <= 300000)
        .ok_or_else(Error::forbidden)?;
    let at = m["timestamp"]
        .as_i64()
        .and_then(|x| x.checked_mul(1000))
        .unwrap_or(stamp);
    let sender = m["participant"]
        .as_str()
        .or_else(|| parts.get(3).copied())
        .unwrap_or("unknown");
    Ok((
        g.into(),
        Message {
            alternate: alternate_number(m, sender, g),
            external: external.into(),
            at,
            sender: sender.chars().take(120).collect(),
            body: if event == "message.revoked" {
                None
            } else {
                Some(required(m, "body", 4000)?.into())
            },
            revision: if event == "message" { 0 } else { stamp },
        },
    ))
}
async fn receive(State(db): State<PgPool>, h: HeaderMap, body: Bytes) -> Reply {
    if !live() {
        return Err(Error::missing());
    }
    static WINDOW: Mutex<(i64, u32)> = Mutex::new((0, 0));
    {
        let mut limit = WINDOW.lock().unwrap();
        if now() - limit.0 >= 60000 {
            *limit = (now(), 0)
        }
        if limit.1 >= 300 {
            return Err(Error(429, "rate_limit", "Terlalu banyak permintaan.", None));
        }
        limit.1 += 1;
    }
    signature(&h, &body, env("RADAR_WAHA_HMAC").as_bytes())?;
    let v: Value = serde_json::from_slice(&body).map_err(|_| Error::bad("Payload tidak valid."))?;
    if v["session"] != env("RADAR_WAHA_SESSION") {
        return Err(Error::forbidden());
    }
    let incoming = if managed() {
        v["me"]["id"].as_str().map(gateway::scope_key)
    } else {
        None
    };
    let matches_account = if managed() {
        let pinned: Option<String> = sqlx::query_scalar(
            "select managed_scope from integration_connections where provider='whatsapp'",
        )
        .fetch_one(&db)
        .await?;
        incoming.is_some() && pinned == incoming
    } else {
        v["me"]["id"] == env("RADAR_WAHA_ACCOUNT")
    };
    if v["event"] == "session.status" {
        let stamp = v["timestamp"]
            .as_i64()
            .filter(|s| s.abs_diff(now()) <= 300000)
            .ok_or_else(Error::forbidden)?;
        let state = required(&v["payload"], "status", 32)?;
        if !matches!(
            state,
            "WORKING"
                | "STOPPED"
                | "STARTING"
                | "SCAN_QR_CODE"
                | "FAILED"
                | "PASSKEY_REQUIRED"
                | "PASSKEY_CONFIRMATION_REQUIRED"
        ) {
            return Err(Error::bad("Status tidak valid."));
        }
        if state == "WORKING" && !matches_account {
            return Err(Error::forbidden());
        }
        sqlx::query("update integration_connections c set gateway_state=$1,gateway_at=$2,
           gap_since=case when $1='WORKING' then gap_since else coalesce(gap_since,$2) end
           where c.provider='whatsapp' and c.status='enabled' and coalesce(gateway_at,0)<$2
           and exists(select from project_sources s where s.provider=c.provider and s.account_scope=radar_wa_scope($3) and s.enabled)")
           .bind(state).bind(stamp).bind(account_scope()).execute(&db).await?;
        return Ok(Json(json!({"ok":true})));
    }
    if !matches_account {
        return Err(Error::forbidden());
    }
    let (g, msg) = decode(&v)?;
    let result = observability::operation(
        "whatsapp.ingest",
        ingest(&db, None, &g, vec![msg], None, incoming.as_deref()),
    )
    .await;
    if result.is_err() {
        sqlx::query("update integration_connections c set last_error='Ingest gagal.',gap_since=coalesce(gap_since,$2) where c.provider='whatsapp' and exists(select from project_sources s where s.group_id=$1 and s.provider=c.provider and s.enabled)").bind(g).bind(now()).execute(&db).await?;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn intelligence_flow_signed_group_envelopes() {
        let key = b"local-synthetic-key";
        let envelope = json!({"timestamp":now(),"event":"message","payload":{"id":"false_123@g.us_ABC_42@lid","body":"Update: ready"}});
        let body = envelope.to_string();
        let mut mac = Hmac::<Sha512>::new_from_slice(key).unwrap();
        mac.update(body.as_bytes());
        let sig = mac
            .finalize()
            .into_bytes()
            .iter()
            .map(|x| format!("{x:02x}"))
            .collect::<String>();
        let mut headers = HeaderMap::new();
        headers.insert("x-webhook-hmac", sig.parse().unwrap());
        headers.insert("x-webhook-hmac-algorithm", "sha512".parse().unwrap());
        signature(&headers, body.as_bytes(), key).unwrap();
        assert!(signature(&headers, b"changed", key).is_err());
        let (g, msg) = decode(&envelope).unwrap();
        assert_eq!((g.as_str(), msg.external.as_str()), ("123@g.us", "ABC"));
        let mut direct = envelope;
        direct["payload"]["id"] = json!("false_42@lid_ABC");
        assert!(decode(&direct).is_err());
        let (_,revoked)=decode(&json!({"timestamp":now(),"event":"message.revoked","payload":{"after":{"id":"false_123@g.us_B"},"revokedMessageId":"ABC"}})).unwrap();
        assert!(revoked.body.is_none());
        assert_eq!(revoked.external, "ABC");
    }
}
