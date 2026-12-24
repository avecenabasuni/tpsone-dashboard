//! Hoshin Plan of the Marketing division: KPIs per person with a target, a result and proof per month.
use crate::*;
use sqlx::PgConnection;
use std::collections::HashMap;

const NUMBER_MAX: f64 = 1_000_000_000_000.0;
const IMPORT_MAX: usize = 300;
const EVIDENCE_MAX: usize = 10;
const ITEM: &str = "(to_jsonb(k)-'updated_at'-'updated_by'-'pic_name'-'pic_id')||jsonb_build_object(
  'pic',jsonb_build_object('name',k.pic_name,'id',p.id,'full_name',p.full_name,'short_name',p.short_name),
  'results',coalesce((select jsonb_agg(jsonb_build_object('month',r.month,'value',r.value,'note',r.note,
      'evidence',r.evidence,'updated_at',r.updated_at,'updated_by',u.short_name) order by r.month)
    from kpi_results r left join personnel u on u.id=r.updated_by where r.kpi_id=k.id),'[]'))";

pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/kpis", get(list))
        .route("/kpis/import", post(import))
        .route("/kpis/people", put(people))
        .route("/kpis/{key}", put(update).delete(remove))
        .route("/kpis/{key}/results/{month}", put(result))
}

fn year(v: &Value) -> Result<i64, Error> {
    v.as_i64()
        .or_else(|| v.as_str()?.parse().ok())
        .filter(|n| (2020..=2100).contains(n))
        .ok_or(Error::field("year", "Tahun tidak valid."))
}

/// Marketing teams this person belongs to. GM and admins may open every team.
fn teams(a: &Actor) -> Vec<String> {
    a.access
        .iter()
        .filter(|t| t["division"] == session::MARKETING)
        .filter_map(|t| t["id"].as_str().map(str::to_owned))
        .collect()
}

/// Results are entered by the PIC, by anyone the PIC reports to, or by whoever leads the team.
fn editable(a: &Actor, team: &Value, pic: &Value) -> bool {
    a.access
        .iter()
        .any(|t| t["id"] == *team && t["manage_records"] == true)
        || pic.as_str().is_some_and(|id| a.can_edit(id))
}

async fn list(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let year = year(&json!(q.get("year")))?;
    let teams = teams(&a);
    let mut data: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "select jsonb_build_object(
          'years',coalesce((select jsonb_agg(distinct year order by year) from kpi_items where tenant_id=any($1)),'[]'),
          'teams',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'people',
              coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'full_name',p.full_name,'short_name',p.short_name) order by p.full_name,p.id)
                from tenant_members m join personnel p on p.id=m.personnel_id
                where m.tenant_id=t.id and m.active and p.active),'[]')) order by lower(t.name),t.id)
            from tenants t where t.id=any($1)),'[]'),
          'items',coalesce((select jsonb_agg({ITEM} order by k.tenant_id,k.position,k.code)
            from kpi_items k left join personnel p on p.id=k.pic_id where k.tenant_id=any($1) and k.year=$2),'[]'))"
    )))
    .bind(&teams)
    .bind(year)
    .fetch_one(&db)
    .await?;
    for item in data["items"].as_array_mut().into_iter().flatten() {
        item["editable"] = json!(editable(&a, &item["tenant_id"], &item["pic"]["id"]));
    }
    Ok(Json(data))
}

async fn item(conn: &mut PgConnection, a: &Actor, key: &str) -> Result<Value, Error> {
    let mut item: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "select {ITEM} from kpi_items k left join personnel p on p.id=k.pic_id where k.id=$1"
    )))
    .bind(key)
    .fetch_one(conn)
    .await?;
    item["editable"] = json!(editable(a, &item["tenant_id"], &item["pic"]["id"]));
    Ok(item)
}

/// The stored row, locked. A KPI of a team this person cannot open does not exist for them.
async fn locked(conn: &mut PgConnection, a: &Actor, key: &str) -> Result<Value, Error> {
    Ok(sqlx::query_scalar(
        "select to_jsonb(k) from kpi_items k where id=$1 and tenant_id=any($2) for update",
    )
    .bind(key)
    .bind(teams(a))
    .fetch_one(conn)
    .await?)
}

/// Two decimals are enough for a count, and keep sums of months exact.
fn number(v: &Value) -> Option<f64> {
    v.as_f64()
        .map(|n| (n * 100.0).round() / 100.0)
        .filter(|n| (0.0..=NUMBER_MAX).contains(n))
}

fn twelve(v: &Value, key: &str) -> Result<Vec<f64>, Error> {
    v.as_array()
        .filter(|a| a.len() == 12)
        .and_then(|a| a.iter().map(number).collect())
        .ok_or_else(|| {
            Error::field(
                key,
                "Isi 12 bulan, Januari sampai Desember, dengan angka 0 atau lebih.",
            )
        })
}

/// Text with single spaces but its own line breaks. An absent field is an empty text.
fn text(v: &Value, key: &str, max: usize) -> Result<String, Error> {
    let bad = || Error::field(key, "Teks terlalu panjang atau berisi karakter khusus.");
    let raw = match v.get(key) {
        None | Some(Value::Null) => "",
        Some(x) => x.as_str().ok_or_else(bad)?,
    };
    let clean: Vec<String> = raw
        .lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|line| !line.is_empty())
        .collect();
    let clean = clean.join("\n");
    let hidden = |c: char| c != '\n' && targets::invisible(c);
    if clean.chars().count() > max || clean.chars().any(hidden) {
        return Err(bad());
    }
    Ok(clean)
}

fn filled(v: &Value, key: &str, max: usize) -> Result<String, Error> {
    let value = text(v, key, max)?;
    if value.is_empty() {
        return Err(Error::field(key, "Wajib diisi."));
    }
    Ok(value)
}

fn code(v: &Value, key: &str) -> Result<Option<String>, Error> {
    let value = text(v, key, 40)?;
    if value.is_empty() {
        return Ok(None);
    }
    if !value
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
    {
        return Err(Error::field(
            key,
            "Kode hanya boleh berisi huruf, angka, dan titik.",
        ));
    }
    Ok(Some(value))
}

/// Shown as a link to colleagues, so only plain https addresses are stored.
fn evidence(v: &Value) -> Result<Vec<String>, Error> {
    let bad = || Error::field("evidence", "Isi maksimal 10 link yang diawali https://.");
    let items = match v.get("evidence") {
        None | Some(Value::Null) => return Ok(vec![]),
        Some(x) => x
            .as_array()
            .filter(|a| a.len() <= EVIDENCE_MAX)
            .ok_or_else(bad)?,
    };
    let mut links: Vec<String> = vec![];
    for item in items {
        let link = item.as_str().map(str::trim).ok_or_else(bad)?;
        let url = reqwest::Url::parse(link).map_err(|_| bad())?;
        let plain = url.scheme() == "https"
            && url.host_str().is_some()
            && url.username().is_empty()
            && url.password().is_none();
        if !plain
            || link.len() > 1000
            || link
                .chars()
                .any(|c| c.is_whitespace() || targets::invisible(c))
        {
            return Err(bad());
        }
        if !links.iter().any(|l| l == link) {
            links.push(link.to_owned());
        }
    }
    Ok(links)
}

const RESULT: &str = "select jsonb_build_object('month',month,'value',value,'note',note,'evidence',evidence) from kpi_results where kpi_id=$1 and month=$2";

/// Sets the result of one month. A null value takes the report back.
async fn result(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path((key, month)): Path<(String, i16)>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    if !(1..=12).contains(&month) {
        return Err(Error::missing());
    }
    let mut tx = db.begin().await?;
    let kpi = locked(&mut tx, &a, &key).await?;
    if !editable(&a, &kpi["tenant_id"], &kpi["pic_id"]) {
        return Err(Error::forbidden().fix("Capaian ini diisi oleh PIC atau atasannya."));
    }
    let before: Option<Value> = sqlx::query_scalar(RESULT)
        .bind(&key)
        .bind(month)
        .fetch_optional(&mut *tx)
        .await?;
    if v.get("value").is_some_and(Value::is_null) {
        sqlx::query("delete from kpi_results where kpi_id=$1 and month=$2")
            .bind(&key)
            .bind(month)
            .execute(&mut *tx)
            .await?;
    } else {
        let value = number(&v["value"])
            .ok_or_else(|| Error::field("value", "Capaian harus angka 0 atau lebih."))?;
        sqlx::query(
            "insert into kpi_results(kpi_id,month,value,note,evidence,updated_at,updated_by)
             values($1,$2,$3::float8::numeric,$4,$5,$6,$7)
             on conflict(kpi_id,month) do update set value=excluded.value,note=excluded.note,
               evidence=excluded.evidence,updated_at=excluded.updated_at,updated_by=excluded.updated_by",
        )
        .bind(&key)
        .bind(month)
        .bind(value)
        .bind(text(&v, "note", 500)?)
        .bind(evidence(&v)?)
        .bind(now())
        .bind(&a.id)
        .execute(&mut *tx)
        .await?;
    }
    let after: Option<Value> = sqlx::query_scalar(RESULT)
        .bind(&key)
        .bind(month)
        .fetch_optional(&mut *tx)
        .await?;
    if before != after {
        let changes = json!({"code":kpi["code"],"month":month,"before":before,"after":after});
        let team = kpi["tenant_id"].as_str();
        audit(&mut tx, &a, team, "kpi_result", &key, "update", changes).await?;
    }
    let item = item(&mut tx, &a, &key).await?;
    tx.commit().await?;
    Ok(Json(item))
}

/// The person must work in the team, otherwise they could not open the KPI they are asked to report.
async fn member(conn: &mut PgConnection, team: &str, v: &Value) -> Result<Option<String>, Error> {
    if v.is_null() {
        return Ok(None);
    }
    let bad = || Error::field("pic_id", "PIC harus anggota aktif tim Marketing.");
    let key = v.as_str().ok_or_else(bad)?;
    sqlx::query_scalar(
        "select p.id from personnel p join tenant_members m on m.personnel_id=p.id
         where p.id=$1 and m.tenant_id=$2 and m.active and p.active",
    )
    .bind(key)
    .bind(team)
    .fetch_optional(conn)
    .await?
    .map(Some)
    .ok_or_else(bad)
}

/// Admins correct a KPI in place. Fields that are not sent keep their value.
async fn update(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    if !a.admin {
        return Err(Error::forbidden());
    }
    let mut tx = db.begin().await?;
    let before = locked(&mut tx, &a, &key).await?;
    let team = before["tenant_id"].as_str().unwrap_or_default().to_owned();
    let mut next = before.clone();
    for (field, max) in [("title", 1000), ("category", 60)] {
        if v.get(field).is_some() {
            next[field] = json!(filled(&v, field, max)?);
        }
    }
    for (field, max) in [("measurement", 2000), ("unit", 40)] {
        if v.get(field).is_some() {
            next[field] = json!(text(&v, field, max)?);
        }
    }
    if let Some(months) = v.get("months") {
        next["months"] = json!(twelve(months, "months")?);
    }
    if let Some(pic) = v.get("pic_id") {
        next["pic_id"] = json!(member(&mut tx, &team, pic).await?);
    }
    let months: Vec<f64> = twelve(&next["months"], "months")?;
    let after: Value = sqlx::query_scalar(
        "update kpi_items k set title=$2,category=$3,measurement=$4,unit=$5,months=$6::float8[]::numeric[],
           pic_id=$7,pic_name=case when $7 is null or $7 is not distinct from k.pic_id then k.pic_name
             else (select full_name from personnel where id=$7) end,
           updated_at=$8,updated_by=$9 where id=$1 returning to_jsonb(k)",
    )
    .bind(&key)
    .bind(next["title"].as_str())
    .bind(next["category"].as_str())
    .bind(next["measurement"].as_str())
    .bind(next["unit"].as_str())
    .bind(months)
    .bind(next["pic_id"].as_str())
    .bind(now())
    .bind(&a.id)
    .fetch_one(&mut *tx)
    .await?;
    let changes = json!({"before":before,"after":after});
    audit(&mut tx, &a, Some(&team), "kpi", &key, "update", changes).await?;
    let item = item(&mut tx, &a, &key).await?;
    tx.commit().await?;
    Ok(Json(item))
}

async fn remove(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    if !a.admin {
        return Err(Error::forbidden());
    }
    let mut tx = db.begin().await?;
    let row = locked(&mut tx, &a, &key).await?;
    let snapshot = item(&mut tx, &a, &key).await?;
    sqlx::query("delete from kpi_items where id=$1")
        .bind(&key)
        .execute(&mut *tx)
        .await?;
    let team = row["tenant_id"].as_str();
    let changes = json!({"snapshot":snapshot});
    audit(&mut tx, &a, team, "kpi", &key, "delete", changes).await?;
    tx.commit().await?;
    Ok(Json(json!({"id":key})))
}

/// One writer of plans at a time, so two imports cannot interleave.
async fn plan(tx: &mut PgConnection, a: &Actor, v: &Value) -> Result<(String, i64), Error> {
    if !a.admin {
        return Err(Error::forbidden());
    }
    let year = year(&v["year"])?;
    let team = teams(a)
        .into_iter()
        .find(|t| v["tenant_id"] == **t)
        .ok_or_else(|| Error::field("tenant_id", "Pilih tim Marketing."))?;
    sqlx::query("select pg_advisory_xact_lock(hashtext('radar:kpis'))")
        .execute(tx)
        .await?;
    Ok((team, year))
}

type Links = HashMap<String, Option<String>>;

/// Names of the file and the account each of them stands for.
async fn links(conn: &mut PgConnection, team: &str, v: &Value) -> Result<Links, Error> {
    let bad = || Error::field("people", "Daftar PIC tidak valid.");
    let rows = match v.get("people") {
        None => return Ok(Links::new()),
        Some(x) => x
            .as_array()
            .filter(|a| a.len() <= IMPORT_MAX)
            .ok_or_else(bad)?,
    };
    let mut found = Links::new();
    for row in rows {
        let person = row.get("personnel_id").ok_or_else(bad)?;
        found.insert(filled(row, "name", 120)?, member(conn, team, person).await?);
    }
    Ok(found)
}

async fn people(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let mut tx = db.begin().await?;
    let (team, year) = plan(&mut tx, &a, &v).await?;
    let mut updated = 0;
    for (name, person) in links(&mut tx, &team, &v).await? {
        let rows = sqlx::query(
            "update kpi_items set pic_id=$4,updated_at=$5,updated_by=$6
             where tenant_id=$1 and year=$2 and pic_name=$3 and pic_id is distinct from $4",
        )
        .bind(&team)
        .bind(year)
        .bind(&name)
        .bind(&person)
        .bind(now())
        .bind(&a.id)
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if rows > 0 {
            let changes =
                json!({"year":year,"pic_name":name,"after":{"pic_id":person},"items":rows});
            audit(
                &mut tx,
                &a,
                Some(&team),
                "kpi_pic",
                &team,
                "update",
                changes,
            )
            .await?;
        }
        updated += rows;
    }
    tx.commit().await?;
    Ok(Json(json!({"year":year,"updated":updated})))
}

/// All rows or none. Targets follow the file, but a result entered in RADAR is never overwritten.
async fn import(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let mut tx = db.begin().await?;
    let (team, year) = plan(&mut tx, &a, &v).await?;
    let rows = v["rows"]
        .as_array()
        .filter(|r| (1..=IMPORT_MAX).contains(&r.len()))
        .ok_or_else(|| Error::field("rows", "Isi 1 sampai 300 baris KPI."))?;
    let links = links(&mut tx, &team, &v).await?;
    let mut seen: Vec<String> = Vec::with_capacity(rows.len());
    for (position, row) in rows.iter().enumerate() {
        let label = row["code"].as_str().unwrap_or("?");
        let named = |message: &str| Error::field("rows", &format!("{label}: {message}"));
        let place = Place {
            team: &team,
            year,
            position: position as i32,
        };
        let code = save(&mut tx, &a, &place, row, &links)
            .await
            .map_err(|e| match e {
                Error(400, _, message, fields) => named(
                    fields
                        .as_ref()
                        .and_then(Value::as_object)
                        .and_then(|f| f.values().next())
                        .and_then(Value::as_str)
                        .unwrap_or(message),
                ),
                other => other,
            })?;
        if seen.contains(&code) {
            return Err(named("kode muncul lebih dari sekali di file."));
        }
        seen.push(code);
    }
    tx.commit().await?;
    Ok(Json(json!({"year":year,"saved":seen.len()})))
}

struct Place<'a> {
    team: &'a str,
    year: i64,
    position: i32,
}

async fn save(
    tx: &mut PgConnection,
    a: &Actor,
    place: &Place<'_>,
    v: &Value,
    links: &Links,
) -> Result<String, Error> {
    let code_ = code(v, "code")?.ok_or_else(|| Error::field("code", "Kode wajib diisi."))?;
    let name = filled(v, "pic_name", 120)?;
    let before: Option<Value> = sqlx::query_scalar(
        "select to_jsonb(k) from kpi_items k where tenant_id=$1 and year=$2 and code=$3 for update",
    )
    .bind(place.team)
    .bind(place.year)
    .bind(&code_)
    .fetch_optional(&mut *tx)
    .await?;
    let pic = match links.get(&name) {
        Some(person) => person.clone(),
        // Not matched this time: keep what an earlier import or an admin linked to this name.
        None => sqlx::query_scalar(
            "select pic_id from kpi_items where tenant_id=$1 and pic_name=$2 and pic_id is not null
                 order by year=$3 desc,code=$4 desc,updated_at desc limit 1",
        )
        .bind(place.team)
        .bind(&name)
        .bind(place.year)
        .bind(&code_)
        .fetch_optional(&mut *tx)
        .await?,
    };
    let after: Value = sqlx::query_scalar(
        "insert into kpi_items as k(id,tenant_id,year,code,parent_code,position,category,objective,goal,title,
           measurement,unit,pic_name,pic_id,months,updated_at,updated_by)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::float8[]::numeric[],$16,$17)
         on conflict(tenant_id,year,code) do update set parent_code=excluded.parent_code,position=excluded.position,
           category=excluded.category,objective=excluded.objective,goal=excluded.goal,title=excluded.title,
           measurement=excluded.measurement,unit=excluded.unit,pic_name=excluded.pic_name,pic_id=excluded.pic_id,
           months=excluded.months,updated_at=excluded.updated_at,updated_by=excluded.updated_by
         returning to_jsonb(k)",
    )
    .bind(id())
    .bind(place.team)
    .bind(place.year)
    .bind(&code_)
    .bind(code(v, "parent_code")?)
    .bind(place.position)
    .bind(filled(v, "category", 60)?)
    .bind(text(v, "objective", 1000)?)
    .bind(text(v, "goal", 2000)?)
    .bind(filled(v, "title", 1000)?)
    .bind(text(v, "measurement", 2000)?)
    .bind(text(v, "unit", 40)?)
    .bind(&name)
    .bind(pic)
    .bind(twelve(&v["months"], "months")?)
    .bind(now())
    .bind(&a.id)
    .fetch_one(&mut *tx)
    .await?;
    let key = after["id"].as_str().unwrap_or_default().to_owned();
    if let Some(actuals) = v.get("actuals").filter(|x| !x.is_null()) {
        sqlx::query(
            "insert into kpi_results(kpi_id,month,value,updated_at,updated_by)
             select $1,month,value::numeric,$3,$4 from unnest($2::float8[]) with ordinality as x(value,month)
             where value>0 on conflict do nothing",
        )
        .bind(&key)
        .bind(twelve(actuals, "actuals")?)
        .bind(now())
        .bind(&a.id)
        .execute(&mut *tx)
        .await?;
    }
    let stable = |v: &Value| {
        let mut v = v.clone();
        if let Some(o) = v.as_object_mut() {
            o.retain(|k, _| k != "updated_at" && k != "updated_by");
        }
        v
    };
    if before.as_ref().map(stable) != Some(stable(&after)) {
        let action = if before.is_some() { "update" } else { "create" };
        let changes = json!({"before":before,"after":after});
        audit(tx, a, Some(place.team), "kpi", &key, action, changes).await?;
    }
    Ok(code_)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_keep_two_decimals_and_stay_positive() {
        assert_eq!(number(&json!(712.5)), Some(712.5));
        assert_eq!(number(&json!(0.005)), Some(0.01));
        for bad in [json!(-1), json!("5"), json!(null), json!(1e13)] {
            assert_eq!(number(&bad), None, "{bad}");
        }
    }

    #[test]
    fn proof_must_be_a_plain_https_link() {
        let links = |v: Value| evidence(&json!({"evidence":v}));
        let ok = links(json!([
            " https://example.invalid/post/1 ",
            "https://example.invalid/post/1"
        ]));
        assert_eq!(ok.unwrap(), ["https://example.invalid/post/1"]);
        assert!(evidence(&json!({})).unwrap().is_empty());
        for bad in [
            "http://example.invalid/a",
            "javascript:alert(1)",
            "https://",
            "https://user:secret@example.invalid/",
            "https://example.invalid/a b",
            "example.invalid",
        ] {
            assert!(links(json!([bad])).is_err(), "{bad}");
        }
        assert!(links(json!(vec!["https://example.invalid/"; 11])).is_err());
    }
}
