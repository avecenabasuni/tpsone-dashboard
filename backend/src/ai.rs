use crate::*;
use futures_util::future::join_all;
use serde::{Deserialize, Serialize};
use std::{
    sync::{LazyLock, Mutex},
    time::Duration,
};
mod chat;
mod providers;
pub(crate) use providers::connectivity;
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
        .connect_timeout(Duration::from_secs(8))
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
 where to_char(to_timestamp(u.at/1000.0) at time zone 'Asia/Jakarta','YYYY-MM')=$1 and u.thread_id<>'chat-removed' group by u.personnel_id,p.full_name)
 select jsonb_build_object('month',$1::text,'rows',coalesce(jsonb_agg(to_jsonb(rows) order by cost_usd desc,full_name),'[]'),
 'total',jsonb_build_object('turns',coalesce(sum(turns),0),'input_tokens',coalesce(sum(input_tokens),0),'output_tokens',coalesce(sum(output_tokens),0),'cost_usd',coalesce(sum(cost_usd),0))) from rows"#).bind(month).fetch_one(&db).await?))
}
// Catalogues are untrusted and can be much larger than the model list we display.
async fn catalogue(mut response: reqwest::Response) -> Result<Value, Error> {
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| FAILURE)? {
        if bytes.len().saturating_add(chunk.len()) > 8_388_608 {
            return Err(FAILURE);
        }
        bytes.extend_from_slice(&chunk);
    }
    let body: Value = serde_json::from_slice(&bytes).map_err(|_| FAILURE)?;
    if !body["data"].is_array() || !body["error"].is_null() {
        return Err(FAILURE);
    }
    Ok(body)
}

async fn models(Extension(a): Extension<Actor>) -> Reply {
    admin(&a)?;
    let req = client()?.get(auth::endpoint(
        "https://openrouter.ai/api/v1/models?supported_parameters=tools",
    ));
    let response =
        observability::outbound("openrouter", "GET", req.timeout(Duration::from_secs(10)))
            .await
            .map_err(|_| FAILURE)?;
    if !response.status().is_success() {
        return Err(FAILURE);
    }
    let body = catalogue(response).await?;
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

/// Marks in `ai_usage` for what the daily allowance counts besides the chat messages that still
/// exist: generated suggestions, and messages of a thread that its owner deleted.
const SUGGESTIONS: &str = "next-step";
const REMOVED_CHAT: &str = "chat-removed";

/// Chat messages and generated suggestions of one person today share one allowance. The caller holds
/// the lock on the person, so parallel requests cannot pass the limit together.
async fn check_allowance(
    conn: &mut sqlx::PgConnection,
    person: &str,
    settings: &Value,
) -> Result<(), Error> {
    let used: i64 = sqlx::query_scalar(
        "with today as (select (extract(epoch from date_trunc('day',now() at time zone 'Asia/Jakarta') at time zone 'Asia/Jakarta')*1000)::bigint as start)
         select (select count(*) from chat_messages m join chat_threads t on m.thread_id=t.id
                 where t.personnel_id=$1 and m.role='user' and m.created_at>=start)
              + (select count(*) from ai_usage where personnel_id=$1 and thread_id=any($2) and at>=start) from today",
    )
    .bind(person)
    .bind([SUGGESTIONS, REMOVED_CHAT])
    .fetch_one(conn)
    .await?;
    if used >= settings["ai_daily_limit"].as_i64().unwrap_or(50) {
        return Err(Error(
            429,
            "rate_limited",
            "Batas harian AI sudah tercapai. Coba lagi besok.",
            None,
        ));
    }
    Ok(())
}

/// Structured answers for a person, one per input, that together count once towards their daily
/// allowance. The use is recorded before the calls: an answer that fails or comes too late may be
/// billed all the same.
pub(crate) async fn limited(
    db: &PgPool,
    a: &Actor,
    system: &str,
    inputs: &[Value],
    schema: &Value,
) -> Result<Vec<Result<Value, Error>>, Error> {
    let settings = preferences::load(db).await?;
    // A missing provider is reported before anything counts.
    let providers = candidates(db, &settings).await?;
    let usage = id();
    let mut tx = db.begin().await?;
    sqlx::query("select id from personnel where id=$1 for update")
        .bind(&a.id)
        .execute(&mut *tx)
        .await?;
    check_allowance(&mut tx, &a.id, &settings).await?;
    sqlx::query("insert into ai_usage(id,personnel_id,thread_id,model,input_tokens,output_tokens,cost_usd,at) values($1,$2,$3,'',0,0,0,$4)")
        .bind(&usage)
        .bind(&a.id)
        .bind(SUGGESTIONS)
        .bind(now())
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    let zdr = settings["ai_zdr_only"] == true;
    let answers = join_all(inputs.iter().map(async |input| {
        let message = [json!({"role":"user","content":input.to_string()})];
        model::attempt(&providers, system, &message, None, zdr, Some(schema)).await
    }))
    .await;
    let done = || answers.iter().flatten();
    let sum = |key: &str| -> i64 { done().filter_map(|v| v[key].as_i64()).sum() };
    sqlx::query(
        "update ai_usage set model=$2,input_tokens=$3,output_tokens=$4,cost_usd=$5 where id=$1",
    )
    .bind(&usage)
    .bind(done().find_map(|v| v["model"].as_str()).unwrap_or_default())
    .bind(sum("input"))
    .bind(sum("output"))
    // Not `sum`: for no answers at all that is -0.
    .bind(
        done()
            .filter_map(|v| v["cost"].as_f64())
            .fold(0., |a, b| a + b),
    )
    .execute(db)
    .await?;
    Ok(answers)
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
