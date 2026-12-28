use crate::*;
use std::time::Duration;

pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/settings/system", get(status))
        .route("/settings/integration-audit", get(history))
}

fn dashboard(site: &str) -> Option<String> {
    match site {
        "datadoghq.com" | "datadoghq.eu" | "ddog-gov.com" => {
            Some(format!("https://app.{site}/apm/services"))
        }
        "us3.datadoghq.com" | "us5.datadoghq.com" | "ap1.datadoghq.com" | "ap2.datadoghq.com"
        | "uk1.datadoghq.com" | "us2.ddog-gov.com" => Some(format!("https://{site}/apm/services")),
        _ => None,
    }
}

// Only the configured local receiver is probed. No intake key or Docker socket in the API.
async fn receiver() -> Option<bool> {
    let endpoint = std::env::var("OTEL_EXPORTER_OTLP_ENDPOINT").ok()?;
    let url = reqwest::Url::parse(&endpoint).ok()?;
    let address = (url.host_str()?, url.port_or_known_default()?);
    Some(matches!(
        tokio::time::timeout(
            Duration::from_secs(2),
            tokio::net::TcpStream::connect(address)
        )
        .await,
        Ok(Ok(_))
    ))
}

async fn status(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    if !a.admin {
        return Err(Error::forbidden());
    }
    let (agent, backup) = tokio::join!(receiver(), backup::view(&db));
    let google = [
        "GOOGLE_CLIENT_ID",
        "GOOGLE_CLIENT_SECRET",
        "BETTER_AUTH_SECRET",
    ]
    .iter()
    .all(|key| auth::config(key).is_ok_and(|value| !value.trim().is_empty()));
    // A successful backup query is also a live database read.
    Ok(Json(json!({
        "checkedAt": now(),
        "googleConfigured": google,
        "postgres": true,
        "backup": backup?,
        "datadog": {
            "reachable": agent,
            "lastFailure": observability::last_export_failure(),
            "url": std::env::var("DD_SITE").ok().and_then(|site| dashboard(&site))
        }
    })))
}

async fn history(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    if !a.admin {
        return Err(Error::forbidden());
    }
    let service = q.get("service").map(String::as_str).unwrap_or("all");
    if !matches!(service, "all" | "ai" | "smtp" | "whatsapp") {
        return Err(Error::bad("Layanan tidak dikenal."));
    }
    let page = q
        .get("page")
        .map(String::as_str)
        .unwrap_or("1")
        .parse::<i64>()
        .ok()
        .filter(|p| (1..=100000).contains(p))
        .ok_or(Error::bad("Halaman tidak valid."))?;
    // Project only safe fields. Never forward changes_json, gateway identifiers or key hints.
    let mut entries: Vec<Value> = sqlx::query_scalar(r#"
        with events as (
          select l.*, case when entity='smtp_settings' then 'smtp'
                           when entity='integration' then 'whatsapp' else 'ai' end as service
          from audit_log l
          where entity in ('smtp_settings','ai_provider')
             or (entity='integration' and entity_id='whatsapp' and action <> 'import')
             or (entity='setting' and entity_id='ai_provider_chain')
             or (entity='app_settings' and entity_id in ('ai_model','ai_daily_limit','ai_zdr_only'))
        )
        select jsonb_build_object('id',e.id,'at',e.at,'actor',p.full_name,'service',e.service,
          'action',case when e.entity='setting' then 'order' when e.entity='app_settings'
                   then e.entity_id else e.action end,
          'ok',case when e.action in ('test_connection','send_test') then e.changes_json::jsonb->'ok' end,
          'provider',case when e.entity='ai_provider' then coalesce(
              e.changes_json::jsonb#>>'{after,name}', e.changes_json::jsonb#>>'{snapshot,name}', ap.name) end)
        from events e join personnel p on p.id=e.actor_personnel_id
        left join ai_providers ap on e.entity='ai_provider' and ap.id=e.entity_id
        where $1='all' or e.service=$1
        order by e.at desc,e.id desc limit 26 offset $2
    "#).bind(service).bind((page - 1) * 25).fetch_all(&db).await?;
    let more = entries.len() > 25;
    entries.truncate(25);
    Ok(Json(json!({"entries":entries,"more":more})))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strict_origin_checks_and_dashboard_allowlist() {
        let mut h = HeaderMap::new();
        assert!(invalid_source(&h, true));
        assert!(!invalid_source(&h, false));
        h.insert("sec-fetch-site", "same-origin".parse().unwrap());
        assert!(!invalid_source(&h, true));
        h.insert("origin", "https://other.invalid".parse().unwrap());
        assert!(invalid_source(&h, true));
        h.insert("origin", origin().parse().unwrap());
        assert!(!invalid_source(&h, true));
        h.insert("sec-fetch-site", "cross-site".parse().unwrap());
        assert!(invalid_source(&h, true));
        assert!(dashboard("datadoghq.com.example.invalid").is_none());
        assert_eq!(
            dashboard("datadoghq.eu").unwrap(),
            "https://app.datadoghq.eu/apm/services"
        );
    }
}
