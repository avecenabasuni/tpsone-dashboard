use crate::*;
use serde::{Deserialize, Serialize};
use std::{
    sync::{LazyLock, Mutex},
    time::Duration,
};
mod chat;
mod providers;
use providers::*;

pub fn routes() -> Router<PgPool> {
    chat::routes()
        .route("/ai-providers", get(list).post(create))
        .route("/ai-providers/chain", put(order))
        .route("/ai-providers/{key}", patch(edit).delete(remove))
        .route("/ai-providers/{key}/test", post(test))
        .route("/settings/ai-models", get(models))
        .route("/settings/ai-usage", get(usage))
}
const FAILURE: Error = Error(
    502,
    "upstream_error",
    "AI sedang tidak bisa dihubungi. Coba lagi sebentar lagi.",
    None,
);
fn client() -> Result<reqwest::Client, Error> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(90))
        .connect_timeout(Duration::from_secs(30))
        .build()
        .map_err(|_| FAILURE)
}
fn admin(a: &Actor) -> Result<(), Error> {
    if a.admin {
        Ok(())
    } else {
        Err(Error::forbidden())
    }
}
async fn usage(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    admin(&a)?;
    let month = q.get("month").cloned().unwrap_or_else(|| {
        (chrono::Utc::now() + chrono::Duration::hours(7))
            .format("%Y-%m")
            .to_string()
    });
    activities::date(&format!("{month}-01"))?;
    Ok(Json(sqlx::query_scalar(r#"with rows as (
 select u.personnel_id,p.full_name,count(*) turns,sum(u.input_tokens) input_tokens,sum(u.output_tokens) output_tokens,sum(u.cost_usd) cost_usd
 from ai_usage u join personnel p on p.id=u.personnel_id
 where to_char(to_timestamp(u.at/1000.0) at time zone 'Asia/Jakarta','YYYY-MM')=$1 group by u.personnel_id,p.full_name)
 select jsonb_build_object('month',$1::text,'rows',coalesce(jsonb_agg(to_jsonb(rows) order by cost_usd desc,full_name),'[]'),
 'total',jsonb_build_object('turns',coalesce(sum(turns),0),'input_tokens',coalesce(sum(input_tokens),0),'output_tokens',coalesce(sum(output_tokens),0),'cost_usd',coalesce(sum(cost_usd),0))) from rows"#).bind(month).fetch_one(&db).await?))
}
async fn models(Extension(a): Extension<Actor>) -> Reply {
    admin(&a)?;
    let req = client()?.get(auth::endpoint(
        "https://openrouter.ai/api/v1/models?supported_parameters=tools",
    ));
    let body = observability::outbound("openrouter", "GET", req)
        .await
        .map_err(|_| FAILURE)?
        .error_for_status()
        .map_err(|_| FAILURE)?
        .json::<Value>()
        .await
        .map_err(|_| FAILURE)?;
    let mut rows:Vec<_>=body["data"].as_array().ok_or(FAILURE)?.iter().filter_map(|v|{
 let key=v["id"].as_str()?;
 let price=|k:&str|(v["pricing"][k].as_str().and_then(|s|s.parse::<f64>().ok()).unwrap_or_default()*1e9).round()/1000.;
 Some(json!({"id":key,"name":v["name"].as_str().unwrap_or(key),"context_length":v["context_length"].as_i64().unwrap_or(0),"prompt_usd_per_mtok":price("prompt"),"completion_usd_per_mtok":price("completion")}))
 }).collect();
    rows.sort_by_cached_key(|r| r["name"].as_str().unwrap_or("").to_lowercase());
    Ok(Json(json!(rows)))
}

mod model;
mod targets;
mod tools;
mod writes;
pub async fn complete(
    db: &PgPool,
    system: &str,
    messages: Value,
    schema: &Value,
) -> Result<Value, Error> {
    let settings = preferences::load(db).await?;
    let providers = candidates(db, &settings).await?;
    model::attempt(
        &providers,
        system,
        messages.as_array().ok_or(FAILURE)?,
        None,
        settings["ai_zdr_only"] == true,
        Some(schema),
    )
    .await
}

// Extraction has a separate allow-list of exactly one provider revision. Never
// substitute the normal chat fallback chain if its configuration changes.
pub(crate) async fn extract_pinned(
    db: &PgPool,
    pin: &str,
    system: &str,
    input: Value,
    schema: &Value,
) -> Result<String, Error> {
    let settings = preferences::load(db).await?;
    let provider = candidates(db, &settings)
        .await?
        .into_iter()
        .find(|p| p.kind != "builtin" && format!("{}@{}", p.id, p.updated_at) == pin)
        .ok_or_else(Error::forbidden)?;
    extract_with(
        provider,
        system,
        input,
        schema,
        settings["ai_zdr_only"] == true,
    )
    .await
}

async fn extract_with(
    provider: Provider,
    system: &str,
    input: Value,
    schema: &Value,
    zdr: bool,
) -> Result<String, Error> {
    let answer = model::attempt(
        &[provider],
        system,
        &[json!({"role":"user","content":input.to_string()})],
        None,
        zdr,
        Some(schema),
    )
    .await?;
    Ok(answer["text"].as_str().ok_or(FAILURE)?.to_owned())
}

// Only compiled into the test binary. No provider record, chain or application
// database is consulted. The key is read by the caller from standard input.
#[cfg(test)]
pub(crate) async fn extract_fixture(
    url: &str,
    model: &str,
    key: &str,
    system: &str,
    input: Value,
    schema: &Value,
) -> Result<String, Error> {
    let base = reqwest::Url::parse(url).map_err(|_| FAILURE)?;
    if base.scheme() != "https"
        || !base.has_host()
        || !base.username().is_empty()
        || base.password().is_some()
        || base.query().is_some()
        || base.fragment().is_some()
        || key.is_empty()
        || model.is_empty()
    {
        return Err(FAILURE);
    }
    let provider = Provider {
        id: "fixture".into(),
        name: "Fixture".into(),
        kind: "openai_compatible".into(),
        model: model.into(),
        base_url: Some(url.trim_end_matches('/').into()),
        updated_at: 0,
        api_key_hint: String::new(),
        api_key_sealed: auth::seal(key, true)?,
    };
    extract_with(provider, system, input, schema, false).await
}
