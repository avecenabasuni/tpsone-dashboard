//! Product targets per month (company wide), actuals, and the Hoshin Plan import.
use crate::*;

const AMOUNT_MAX: i64 = 1_000_000_000_000_000;
const IMPORT_MAX: usize = 200;
const VIEW: &str = "(to_jsonb(t)-'product_key'-'updated_by'-'brand_keys')||jsonb_build_object('total',q1+q2+q3+q4)";

pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/targets", get(list).put(upsert))
        .route("/targets/rate", put(rate))
        .route("/targets/import", post(import))
        .route("/targets/products", get(sync_preview).post(sync_products))
        .route("/targets/{key}", delete(remove))
}

fn parse_year(v: &Value) -> Result<i64, Error> {
    v.as_i64()
        .or_else(|| v.as_str()?.parse().ok())
        .filter(|n| (2020..=2100).contains(n))
        .ok_or(Error::bad("Tahun tidak valid."))
}

pub(crate) async fn list(State(db): State<PgPool>, Query(q): Query<Params>) -> Reply {
    let year = parse_year(&json!(q.get("year")))?;
    let data = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "select jsonb_build_object(
           'items',coalesce((select jsonb_agg({VIEW} order by product_key,currency) from product_targets t where year=$1),'[]'),
           'usd_idr_rate',(select usd_idr from target_rates where year=$1))"
    )))
    .bind(year)
    .fetch_one(&db)
    .await?;
    Ok(Json(data))
}

fn amount(v: &Value, key: &str) -> Result<i64, Error> {
    v.as_i64()
        .filter(|n| (0..=AMOUNT_MAX).contains(n))
        .ok_or_else(|| Error::field(key, "Target tidak valid."))
}

/// Splits an amount over `parts` months without losing the rounding remainder.
fn split(total: i64, parts: i64) -> impl Iterator<Item = i64> {
    (1..=parts).map(move |k| total * k / parts - total * (k - 1) / parts)
}

fn twelve(v: &Value, key: &str) -> Result<Vec<i64>, Error> {
    let items = v
        .as_array()
        .filter(|a| a.len() == 12)
        .ok_or_else(|| Error::field(key, "Isi 12 bulan, Januari sampai Desember."))?;
    items.iter().map(|x| amount(x, key)).collect()
}

/// `months`, or the older quarterly body. `None` keeps the stored months.
fn target_months(v: &Value) -> Result<Option<Vec<i64>>, Error> {
    if let Some(months) = v.get("months") {
        return twelve(months, "months").map(Some);
    }
    const QUARTERS: [&str; 4] = ["q1", "q2", "q3", "q4"];
    if QUARTERS.iter().all(|q| v.get(q).is_none()) {
        return Ok(None);
    }
    let mut months = Vec::with_capacity(12);
    for q in QUARTERS {
        months.extend(split(amount(&v[q], q)?, 3));
    }
    Ok(Some(months))
}

fn clean_name(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Control, zero-width and text direction characters, which can make a name look like another.
pub(crate) fn invisible(c: char) -> bool {
    c.is_control()
        || matches!(c, '\u{ad}' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}')
}

fn plain(s: &str) -> bool {
    !s.chars().any(invisible)
}

fn aliases(v: &Value) -> Result<Vec<String>, Error> {
    let bad = || {
        Error::field(
            "aliases",
            "Maksimal 10 nama lain, masing-masing 80 karakter.",
        )
    };
    let items = v.as_array().filter(|a| a.len() <= 10).ok_or_else(bad)?;
    let mut names: Vec<String> = Vec::new();
    for item in items {
        let name = clean_name(item.as_str().ok_or_else(bad)?);
        if name.chars().count() > 80 || !plain(&name) {
            return Err(bad());
        }
        if !name.is_empty() && !names.contains(&name) {
            names.push(name);
        }
    }
    Ok(names)
}

fn fiscal_start(v: &Value) -> Result<String, Error> {
    v.as_str()
        .filter(|s| s.len() == 7 && s.bytes().filter(u8::is_ascii_digit).count() == 6)
        .filter(|s| chrono::NaiveDate::parse_from_str(&format!("{s}-01"), "%Y-%m-%d").is_ok())
        .map(str::to_owned)
        .ok_or_else(|| Error::field("fy_start", "Awal FY harus berformat YYYY-MM."))
}

fn rate_value(v: &Value) -> Result<i64, Error> {
    v.as_i64()
        .filter(|n| (1_000..=1_000_000).contains(n))
        .ok_or_else(|| Error::field("usd_idr_rate", "Kurs harus antara 1.000 dan 1.000.000."))
}

/// Absent keeps the stored value, null clears it.
fn optional<T: serde::de::DeserializeOwned>(
    v: &Value,
    prev: Option<&Value>,
    key: &str,
    parse: impl Fn(&Value) -> Result<T, Error>,
) -> Result<Option<T>, Error> {
    match v.get(key) {
        Some(Value::Null) => Ok(None),
        Some(x) => parse(x).map(Some),
        None => Ok(prev.and_then(|p| serde_json::from_value(p[key].clone()).ok())),
    }
}

/// One writer at a time: a new brand has no row to lock, so two saves could both create it.
async fn lock(tx: &mut sqlx::PgConnection) -> Result<(), Error> {
    sqlx::query("select pg_advisory_xact_lock(hashtext('radar:targets'))")
        .execute(tx)
        .await?;
    Ok(())
}

/// Creates or replaces one target. An import also matches stored aliases and keeps the stored name.
async fn save(
    tx: &mut sqlx::PgConnection,
    a: &Actor,
    year: i64,
    v: &Value,
    importing: bool,
) -> Result<Value, Error> {
    let name = clean_name(required(v, "product_name", 80)?);
    if !plain(&name) {
        return Err(Error::field(
            "product_name",
            "Nama produk tidak boleh berisi karakter khusus.",
        ));
    }
    let currency = required(v, "currency", 3)?;
    if !matches!(currency, "IDR" | "USD") {
        return Err(Error::bad("Mata uang harus IDR atau USD."));
    }
    let months = target_months(v)?;
    let prev: Option<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "select {VIEW} from product_targets t where year=$1 and currency=$2 and (
           product_key=$3 or radar_brand_key(product_name)=radar_brand_key($3)
           or ($4 and exists(select from unnest(aliases) x where radar_brand_key(x)=radar_brand_key($3))))
         order by product_key=$3 desc,radar_brand_key(product_name)=radar_brand_key($3) desc,product_key
         limit 1 for update"
    )))
    .bind(year)
    .bind(currency)
    .bind(name.to_lowercase())
    .bind(importing)
    .fetch_optional(&mut *tx)
    .await?;
    let p = prev.as_ref();
    let months = months
        .or_else(|| p.and_then(|p| serde_json::from_value(p["months"].clone()).ok()))
        .ok_or_else(|| Error::field("months", "Target per bulan wajib diisi."))?;
    let actuals = optional(v, p, "actuals", |x| twelve(x, "actuals"))?.unwrap_or(vec![0; 12]);
    let tier = optional(v, p, "tier", |x| {
        x.as_i64()
            .filter(|n| (1..=3).contains(n))
            .map(|n| n as i16)
            .ok_or_else(|| Error::field("tier", "Tier harus 1 sampai 3."))
    })?;
    let fy_start = optional(v, p, "fy_start", fiscal_start)?;
    let ytd = optional(v, p, "principal_ytd", |x| amount(x, "principal_ytd"))?;
    let previous = optional(v, p, "previous_actual", |x| amount(x, "previous_actual"))?;
    let aliases = optional(v, p, "aliases", aliases)?.unwrap_or_default();
    let rate = optional(v, p, "usd_idr_rate", rate_value)?;
    let name = match p.and_then(|p| p["product_name"].as_str()) {
        Some(stored) if importing => stored.to_owned(),
        _ => name,
    };
    let item: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "insert into product_targets as t(id,product_key,product_name,year,currency,months,actuals,tier,fy_start,principal_ytd,previous_actual,aliases,usd_idr_rate,updated_at,updated_by)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         on conflict(id) do update set product_key=excluded.product_key,product_name=excluded.product_name,
           months=excluded.months,actuals=excluded.actuals,tier=excluded.tier,fy_start=excluded.fy_start,
           principal_ytd=excluded.principal_ytd,previous_actual=excluded.previous_actual,aliases=excluded.aliases,usd_idr_rate=excluded.usd_idr_rate,
           updated_at=excluded.updated_at,updated_by=excluded.updated_by
         returning {VIEW}"
    )))
    .bind(p.and_then(|p| p["id"].as_str()).map_or_else(id, str::to_owned))
    .bind(name.to_lowercase())
    .bind(name)
    .bind(year)
    .bind(currency)
    .bind(months)
    .bind(actuals)
    .bind(tier)
    .bind(fy_start)
    .bind(ytd)
    .bind(previous)
    .bind(aliases)
    .bind(rate)
    .bind(now())
    .bind(&a.id)
    .fetch_one(&mut *tx)
    .await?;
    let action = if prev.is_some() { "update" } else { "create" };
    let key = item["id"].as_str().unwrap_or_default();
    let changes = json!({"before":prev,"after":item});
    audit(tx, a, None, "product_target", key, action, changes).await?;
    Ok(item)
}

async fn upsert(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    if !a.admin {
        return Err(Error::forbidden());
    }
    let year = parse_year(&v["year"])?;
    let mut tx = db.begin().await?;
    lock(&mut tx).await?;
    let item = save(&mut tx, &a, year, &v, false).await?;
    tx.commit().await?;
    Ok(Json(item))
}

async fn save_rate(
    tx: &mut sqlx::PgConnection,
    a: &Actor,
    year: i64,
    v: &Value,
) -> Result<(), Error> {
    let rate = match v {
        Value::Null => None,
        _ => Some(rate_value(v)?),
    };
    let prev: Option<i64> =
        sqlx::query_scalar("select usd_idr from target_rates where year=$1 for update")
            .bind(year)
            .fetch_optional(&mut *tx)
            .await?;
    if prev == rate {
        return Ok(());
    }
    match rate {
        Some(rate) => sqlx::query("insert into target_rates(year,usd_idr,updated_at,updated_by) values($1,$2,$3,$4) on conflict(year) do update set usd_idr=excluded.usd_idr,updated_at=excluded.updated_at,updated_by=excluded.updated_by")
            .bind(year).bind(rate).bind(now()).bind(&a.id).execute(&mut *tx).await?,
        None => sqlx::query("delete from target_rates where year=$1")
            .bind(year).execute(&mut *tx).await?,
    };
    let changes = json!({"before":{"usd_idr_rate":prev},"after":{"usd_idr_rate":rate}});
    audit(
        tx,
        a,
        None,
        "target_rate",
        &year.to_string(),
        "update",
        changes,
    )
    .await
}

async fn rate(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    if !a.admin {
        return Err(Error::forbidden());
    }
    let year = parse_year(&v["year"])?;
    // Only an explicit null clears the rate.
    if v.get("usd_idr_rate").is_none() {
        return Err(Error::field("usd_idr_rate", "Kurs wajib diisi."));
    }
    let mut tx = db.begin().await?;
    save_rate(&mut tx, &a, year, &v["usd_idr_rate"]).await?;
    tx.commit().await?;
    Ok(Json(json!({"year":year,"usd_idr_rate":v["usd_idr_rate"]})))
}

/// All rows or none: a failing row names its product and nothing is stored.
async fn import(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    if !a.admin {
        return Err(Error::forbidden());
    }
    let year = parse_year(&v["year"])?;
    let rows = v["rows"]
        .as_array()
        .filter(|r| (1..=IMPORT_MAX).contains(&r.len()))
        .ok_or_else(|| Error::field("rows", "Isi 1 sampai 200 baris target."))?;
    let mut tx = db.begin().await?;
    lock(&mut tx).await?;
    let mut items: Vec<Value> = Vec::with_capacity(rows.len());
    for row in rows {
        let label = row["product_name"].as_str().unwrap_or("?");
        let item = save(&mut tx, &a, year, row, true)
            .await
            .map_err(|e| match e {
                Error(400, _, message, fields) => {
                    let detail = fields
                        .as_ref()
                        .and_then(Value::as_object)
                        .and_then(|f| f.values().next())
                        .and_then(Value::as_str)
                        .unwrap_or(message);
                    Error::field("rows", &format!("{label}: {detail}"))
                }
                other => other,
            })?;
        if items.iter().any(|x| x["id"] == item["id"]) {
            let stored = item["product_name"].as_str().unwrap_or(label);
            return Err(Error::field(
                "rows",
                &format!("{label}: target {stored} muncul lebih dari sekali di file."),
            ));
        }
        items.push(item);
    }
    if let Some(rate) = v.get("usd_idr_rate").filter(|r| !r.is_null()) {
        save_rate(&mut tx, &a, year, rate).await?;
    }
    tx.commit().await?;
    Ok(Json(json!({"year":year,"saved":items.len()})))
}

async fn remove(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(k): Path<String>,
) -> Reply {
    if !a.admin {
        return Err(Error::forbidden());
    }
    let mut tx = db.begin().await?;
    let snapshot: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "delete from product_targets t where id=$1 returning {VIEW}"
    )))
    .bind(&k)
    .fetch_one(&mut *tx)
    .await?;
    let changes = json!({"snapshot":snapshot});
    audit(&mut tx, &a, None, "product_target", &k, "delete", changes).await?;
    tx.commit().await?;
    Ok(Json(json!({"id":k})))
}

/// Every active team against every brand of the year, once per brand even with an IDR and a USD row.
const SYNC_ITEMS: &str = "
with brands as (
  select distinct on (key) key,brand from (
    select radar_product_key(product_name) as key,product_name as brand,currency,product_key from product_targets where year=$1
  ) x order by key,currency,product_key
), catalog as materialized (
  select tenant_id,name,active,radar_product_key(name) as key from products
)
select jsonb_build_object('tenant',jsonb_build_object('id',t.id,'name',t.name),'brand',b.brand,
  'status',case when p.active then 'exists' when not p.active then 'inactive' else 'new' end,
  'product_name',p.name)
from tenants t cross join brands b
left join lateral (
  select c.name,c.active from catalog c where c.tenant_id=t.id and c.key=b.key
  order by c.active desc,lower(c.name)=lower(b.brand) desc,c.name limit 1
) p on true
where t.status='active' and t.division<>'marketing' and ($2::text[] is null or t.id=any($2))
order by t.name,t.id,lower(b.brand)";

async fn sync_items(
    db: &mut sqlx::PgConnection,
    year: i64,
    teams: Option<&[String]>,
) -> Result<Vec<Value>, Error> {
    Ok(sqlx::query_scalar(SYNC_ITEMS)
        .bind(year)
        .bind(teams)
        .fetch_all(db)
        .await?)
}

async fn sync_preview(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    if !a.admin {
        return Err(Error::forbidden());
    }
    let year = parse_year(&json!(q.get("year")))?;
    let mut conn = db.acquire().await?;
    let items = sync_items(&mut conn, year, None).await?;
    Ok(Json(json!({"year":year,"items":items})))
}

fn team_ids(v: &Value) -> Result<Vec<String>, Error> {
    let bad = || Error::field("tenant_ids", "Pilih minimal satu tim.");
    let items = v
        .as_array()
        .filter(|a| (1..=100).contains(&a.len()))
        .ok_or_else(bad)?;
    let mut ids: Vec<String> = Vec::new();
    for item in items {
        let key = item
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 64)
            .ok_or_else(bad)?;
        if !ids.iter().any(|id| id == key) {
            ids.push(key.to_owned());
        }
    }
    Ok(ids)
}

async fn active_teams(db: &mut sqlx::PgConnection, teams: &[String]) -> Result<(), Error> {
    let found: Vec<bool> =
        sqlx::query_scalar("select status='active' from tenants where id=any($1) for share")
            .bind(teams)
            .fetch_all(db)
            .await?;
    if found.len() != teams.len() {
        return Err(Error::missing());
    }
    if found.contains(&false) {
        return Err(Error::field("tenant_ids", "Tim sudah diarsip."));
    }
    Ok(())
}

/// Same row and audit shape as creating the product in the catalogue.
async fn add_product(
    tx: &mut sqlx::PgConnection,
    a: &Actor,
    team: &str,
    name: &str,
) -> Result<(), Error> {
    let key = id();
    let before = json!({"color":"#64748b","active":true});
    sqlx::query("insert into products(id,name,color,active,created_at,updated_at,tenant_id) values($1,$2,$3,true,$4,$4,$5)")
        .bind(&key)
        .bind(name)
        .bind(before["color"].as_str())
        .bind(now())
        .bind(team)
        .execute(&mut *tx)
        .await?;
    let item: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "{} and p.id=$2",
        catalog::PRODUCT
    )))
    .bind(vec![team])
    .bind(&key)
    .fetch_one(&mut *tx)
    .await?;
    let changes = json!({"before":before,"after":item});
    audit(tx, a, Some(team), "product", &key, "create", changes).await
}

/// Creates the missing brands for the chosen teams. Existing and inactive products stay untouched.
async fn sync_products(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let mut tx = admin::admin_tx(&db, &a).await?;
    let year = parse_year(&v["year"])?;
    let teams = team_ids(&v["tenant_ids"])?;
    active_teams(&mut tx, &teams).await?;
    let mut created = 0;
    for item in sync_items(&mut tx, year, Some(&teams)).await? {
        if item["status"] != "new" {
            continue;
        }
        let team = item["tenant"]["id"].as_str().unwrap_or_default();
        let brand = item["brand"].as_str().unwrap_or_default();
        add_product(&mut tx, &a, team, brand).await?;
        created += 1;
    }
    tx.commit().await?;
    Ok(Json(json!({"year":year,"created":created})))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_keeps_the_total() {
        for total in [0, 1, 11, 1_000_003, AMOUNT_MAX * 4] {
            let months: Vec<_> = split(total, 12).collect();
            assert_eq!(months.iter().sum::<i64>(), total);
            assert!(months.iter().max().unwrap() - months.iter().min().unwrap() <= 1);
        }
    }

    #[test]
    fn fiscal_start_needs_a_real_month() {
        assert_eq!(fiscal_start(&json!("2026-11")).unwrap(), "2026-11");
        for bad in ["2026-13", "2026-1", "2026- 1", "2026/11", "26-11-1", ""] {
            assert!(fiscal_start(&json!(bad)).is_err(), "{bad}");
        }
    }
}
