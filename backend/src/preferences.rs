use crate::*;
pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/saved-views", get(views).post(create))
        .route("/saved-views/{key}", patch(edit).delete(remove))
        .route("/settings", get(settings).patch(configure))
        .route("/targets", get(targets).put(target))
        .route("/targets/{key}", delete(remove_target))
        .route("/suggestions", get(suggestions).post(submit))
        .route("/suggestions/implemented", get(implemented))
        .route("/suggestions/{key}", patch(status))
}
const SAVED: &str = "jsonb_build_object('id',id,'page',page,'name',name,'state',state_json::jsonb,'updated_at',updated_at)";
async fn views(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    if q.get("page").map(String::as_str) != Some("funnel") {
        return Err(Error::bad("Halaman tidak valid."));
    }
    let items = sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(format!(
        "select {SAVED} from saved_views where personnel_id=$1 and page='funnel' order by name"
    )))
    .bind(&a.id)
    .fetch_all(&db)
    .await?;
    Ok(Json(json!({"items":items})))
}
fn view_name(v: &Value) -> Result<&str, Error> {
    let name = required(v, "name", 60)?;
    if name.encode_utf16().count()>60 || name.chars().any(|c| c.is_control() || matches!(c as u32,0xad|0x600..=0x605|0x61c|0x6dd|0x70f|0x890..=0x891|0x8e2|0x180e|0x200b..=0x200f|0x2028..=0x202e|0x2060..=0x2064|0x2066..=0x206f|0xfeff|0xfff9..=0xfffb|0x110bd|0x110cd|0x13430..=0x1343f|0x1bca0..=0x1bca3|0x1d173..=0x1d17a|0xe0001|0xe0020..=0xe007f)) {
    return Err(Error::field("name","Nama tidak boleh berisi karakter khusus."))
 }
    Ok(name)
}
fn state(v: &Value) -> Result<String, Error> {
    let mut out = json!({"search":{},"hidden_columns":[],"mode":"table"});
    for k in ["search", "hidden_columns", "mode"] {
        if let Some(val) = v.get(k) {
            out[k] = val.clone()
        }
    }
    if !v.is_object()
        || !matches!(out["mode"].as_str(), Some("table" | "kanban"))
        || !out["hidden_columns"].as_array().is_some_and(|xs| {
            xs.len() <= 60
                && xs
                    .iter()
                    .all(|x| x.as_str().is_some_and(|s| s.chars().count() <= 40))
        })
        || !out["search"].as_object().is_some_and(|o| {
            o.iter().all(|(k, x)| {
                k.chars().count() <= 40
                    && (x.is_number() || x.as_str().is_some_and(|s| s.chars().count() <= 200))
            })
        })
    {
        return Err(Error::bad("Tampilan tidak valid."));
    }
    Ok(out.to_string())
}
fn saved_view_error(error: sqlx::Error) -> Error {
    if error.as_database_error().and_then(|e| e.constraint())
        == Some("saved_views_owner_page_name_uq")
    {
        let message = "Nama tampilan sudah dipakai.";
        Error(409, "conflict", message, Some(json!({"name":message})))
    } else {
        error.into()
    }
}
async fn create(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    if v["page"] != "funnel" {
        return Err(Error::bad("Halaman tidak valid."));
    }
    let mut tx = db.begin().await?;
    sqlx::query("select id from personnel where id=$1 for update")
        .bind(&a.id)
        .execute(&mut *tx)
        .await?;
    if sqlx::query_scalar::<_, i64>(
        "select count(*) from saved_views where personnel_id=$1 and page='funnel'",
    )
    .bind(&a.id)
    .fetch_one(&mut *tx)
    .await?
        >= 20
    {
        return Err(Error(
            409,
            "conflict",
            "Maksimal 20 tampilan tersimpan. Hapus yang tidak dipakai.",
            None,
        ));
    }
    let item = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "insert into saved_views(id,personnel_id,page,name,state_json,created_at,updated_at)
         values($1,$2,'funnel',$3,$4,$5,$5) returning {SAVED}"
    )))
    .bind(id())
    .bind(&a.id)
    .bind(view_name(&v)?)
    .bind(state(&v["state"])?)
    .bind(now())
    .fetch_one(&mut *tx)
    .await
    .map_err(saved_view_error)?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(item)))
}
async fn edit(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(k): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let name = v.get("name").map(|_| view_name(&v)).transpose()?;
    let value = v.get("state").map(state).transpose()?;
    if name.is_none() && value.is_none() {
        return Err(Error::bad("Tidak ada perubahan yang dikirim."));
    }
    let updated = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "update saved_views set name=coalesce($3,name),state_json=coalesce($4,state_json),
         updated_at=$5 where id=$1 and personnel_id=$2 returning {SAVED}"
    )))
    .bind(k)
    .bind(&a.id)
    .bind(name)
    .bind(value)
    .bind(now())
    .fetch_one(&db)
    .await
    .map_err(saved_view_error)?;
    Ok(Json(updated))
}
async fn remove(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(k): Path<String>,
) -> Reply {
    let key: String =
        sqlx::query_scalar("delete from saved_views where id=$1 and personnel_id=$2 returning id")
            .bind(k)
            .bind(&a.id)
            .fetch_one(&db)
            .await?;
    Ok(Json(json!({"id":key})))
}
fn valid(k: &str, v: &Value) -> bool {
    match k {
        "stale_days" | "poc_warn_days" => v.as_i64().is_some_and(|n| (1..=365).contains(&n)),
        "ai_daily_limit" => v.as_i64().is_some_and(|n| (1..=1000).contains(&n)),
        "ai_model" => {
            v.is_null()
                || v.as_str()
                    .is_some_and(|s| !s.trim().is_empty() && s.len() <= 200)
        }
        "ai_zdr_only" => v.is_boolean(),
        _ => false,
    }
}
pub async fn load(db: &PgPool) -> Result<Value, Error> {
    let mut v = json!({"stale_days":14,"poc_warn_days":30,"ai_model":null,"ai_daily_limit":50,"ai_zdr_only":false});
    for (k, s) in sqlx::query_as::<_, (String, String)>("select key,value_json from app_settings")
        .fetch_all(db)
        .await?
    {
        if let Ok(x) = serde_json::from_str(&s)
            && valid(&k, &x)
        {
            v[k] = x
        }
    }
    Ok(v)
}
async fn settings(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    let mut v = load(&db).await?;
    if !a.admin {
        v.as_object_mut()
            .unwrap()
            .retain(|k, _| !k.starts_with("ai_"))
    }
    Ok(Json(v))
}
async fn configure(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    if !a.admin {
        return Err(Error::forbidden());
    }
    let mut tx = db.begin().await?;
    for (k, x) in v
        .as_object()
        .filter(|o| !o.is_empty())
        .ok_or(Error::bad("Input tidak valid"))?
    {
        if !valid(k, x) {
            return Err(Error::field(k, "Input tidak valid"));
        }
        let old: Option<String> =
            sqlx::query_scalar("select value_json from app_settings where key=$1 for update")
                .bind(k)
                .fetch_optional(&mut *tx)
                .await?;
        let prev = old.and_then(|s| serde_json::from_str::<Value>(&s).ok());
        if prev.as_ref() == Some(x) {
            continue;
        }
        sqlx::query("insert into app_settings(key,value_json,updated_at,updated_by) values($1,$2,$3,$4) on conflict(key) do update set value_json=excluded.value_json,updated_at=excluded.updated_at,updated_by=excluded.updated_by").bind(k).bind(x.to_string()).bind(now()).bind(&a.id).execute(&mut *tx).await?;
        audit(
            &mut tx,
            &a,
            None,
            "app_settings",
            k,
            "update",
            json!({"before":{"value":prev},"after":{"value":x}}),
        )
        .await?;
    }
    tx.commit().await?;
    Ok(Json(load(&db).await?))
}
const TARGET: &str =
    "(to_jsonb(t)-'product_key'-'updated_by')||jsonb_build_object('total',q1+q2+q3+q4)";
async fn targets(State(db): State<PgPool>, Query(q): Query<Params>) -> Reply {
    let year = q
        .get("year")
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|n| (2020..=2100).contains(n))
        .ok_or(Error::bad("Tahun tidak valid."))?;
    let items = sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(format!(
        "select {TARGET} from product_targets t where year=$1 order by product_key,currency"
    )))
    .bind(year)
    .fetch_all(&db)
    .await?;
    Ok(Json(json!({"items":items})))
}
async fn target(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    if !a.admin {
        return Err(Error::forbidden());
    }
    let name = required(&v, "product_name", 80)?
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let currency = required(&v, "currency", 3)?;
    let year = v["year"]
        .as_i64()
        .or_else(|| v["year"].as_str()?.parse().ok())
        .filter(|n| (2020..=2100).contains(n))
        .ok_or(Error::bad("Tahun tidak valid."))?;
    if !matches!(currency, "IDR" | "USD") {
        return Err(Error::bad("Mata uang harus IDR atau USD."));
    }
    let amount = |k: &str| {
        v[k].as_i64()
            .filter(|n| (0..=1_000_000_000_000_000).contains(n))
            .ok_or(Error::field(k, "Target tidak valid."))
    };
    let mut tx = db.begin().await?;
    let prev:Option<Value>=sqlx::query_scalar(sqlx::AssertSqlSafe(format!("select {TARGET} from product_targets t where product_key=$1 and year=$2 and currency=$3 for update"))).bind(name.to_lowercase()).bind(year).bind(currency).fetch_optional(&mut *tx).await?;
    let item:Value=sqlx::query_scalar(sqlx::AssertSqlSafe(format!("insert into product_targets as t(id,product_key,product_name,year,currency,q1,q2,q3,q4,updated_at,updated_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict(product_key,year,currency) do update set product_name=excluded.product_name,q1=excluded.q1,q2=excluded.q2,q3=excluded.q3,q4=excluded.q4,updated_at=excluded.updated_at,updated_by=excluded.updated_by returning {TARGET}"))).bind(id()).bind(name.to_lowercase()).bind(name).bind(year).bind(currency).bind(amount("q1")?).bind(amount("q2")?).bind(amount("q3")?).bind(amount("q4")?).bind(now()).bind(&a.id).fetch_one(&mut *tx).await?;
    audit(
        &mut tx,
        &a,
        None,
        "product_target",
        item["id"].as_str().unwrap(),
        if prev.is_some() { "update" } else { "create" },
        json!({"before":prev,"after":item}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(item))
}
async fn remove_target(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(k): Path<String>,
) -> Reply {
    if !a.admin {
        return Err(Error::forbidden());
    }
    let mut tx = db.begin().await?;
    let snapshot: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "delete from product_targets t where id=$1 returning {TARGET}"
    )))
    .bind(&k)
    .fetch_one(&mut *tx)
    .await?;
    audit(
        &mut tx,
        &a,
        None,
        "product_target",
        &k,
        "delete",
        json!({"snapshot":snapshot}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"id":k})))
}
const SUGGESTIONS: &str = r#"select (to_jsonb(s)-'personnel_id'-'status_updated_by'-'sender_tenants_json')||
 jsonb_build_object('author',jsonb_build_object('id',p.id,'full_name',p.full_name,'short_name',p.short_name),
 'sender_tenants',coalesce((select jsonb_agg(jsonb_build_object('id',x->>'id','name',coalesce(t.name,x->>'name'))) from jsonb_array_elements(s.sender_tenants_json::jsonb) x left join tenants t on t.id=x->>'id'),'[]'))
 from suggestions s join personnel p on p.id=s.personnel_id"#;
async fn suggestions(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    if !a.admin {
        return Err(Error::forbidden());
    }
    query_enum(
        &q,
        "status",
        &["new", "in_review", "implemented", "rejected"],
    )?;
    Ok(Json(json!(sqlx::query_scalar::<_,Value>(sqlx::AssertSqlSafe(format!("{SUGGESTIONS} where ($1::text is null or s.status=$1) order by s.created_at desc,s.id desc limit 200"))).bind(q.get("status")).fetch_all(&db).await?)))
}
async fn implemented(State(db): State<PgPool>) -> Reply {
    Ok(Json(json!(sqlx::query_scalar::<_,Value>("select jsonb_build_object('id',id,'title',title,'implemented_version',implemented_version) from suggestions where status='implemented' and implemented_version is not null order by created_at desc limit 200").fetch_all(&db).await?)))
}
async fn submit(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    if a.selected.is_empty() {
        return Err(Error::forbidden());
    }
    let mut tx = db.begin().await?;
    let k = id();
    let title = required(&v, "title", 120)?;
    let teams: Vec<_> = a
        .access
        .iter()
        .filter(|s| a.selected.iter().any(|t| s["id"] == *t))
        .map(|s| json!({"id":s["id"],"name":s["name"]}))
        .collect();
    sqlx::query("insert into suggestions(id,personnel_id,title,body,sender_tenants_json,created_at,updated_at) values($1,$2,$3,$4,$5,$6,$6)").bind(&k).bind(&a.id).bind(title).bind(required(&v,"body",2000)?).bind(json!(teams).to_string()).bind(now()).execute(&mut *tx).await?;
    audit(
        &mut tx,
        &a,
        None,
        "suggestion",
        &k,
        "create",
        json!({"after":{"title":title,"status":"new"}}),
    )
    .await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(json!({"id":k}))))
}
async fn status(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(k): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    if !a.admin {
        return Err(Error::forbidden());
    }
    let status = required(&v, "status", 15)?;
    let version = match status {
        "implemented" => {
            let version = required(&v, "implemented_version", 20)?;
            if !include_str!("../../shared/changelog.ts")
                .lines()
                .any(|s| s.trim() == format!("version: \"{version}\","))
            {
                return Err(Error::field("implemented_version", "Versi tidak dikenal."));
            }
            Some(version)
        }
        "new" | "in_review" | "rejected" => None,
        _ => return Err(Error::bad("Status saran tidak dikenal.")),
    };
    let mut tx = db.begin().await?;
    let before:Value=sqlx::query_scalar("select jsonb_build_object('status',status,'implemented_version',implemented_version) from suggestions where id=$1 for update").bind(&k).fetch_one(&mut *tx).await?;
    sqlx::query("update suggestions set status=$2,implemented_version=$3,status_updated_by=$4,updated_at=$5 where id=$1").bind(&k).bind(status).bind(version).bind(&a.id).bind(now()).execute(&mut *tx).await?;
    audit(
        &mut tx,
        &a,
        None,
        "suggestion",
        &k,
        "update",
        json!({"before":before,"after":{"status":status,"implemented_version":version}}),
    )
    .await?;
    let item = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("{SUGGESTIONS} where s.id=$1")))
        .bind(&k)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(item))
}
