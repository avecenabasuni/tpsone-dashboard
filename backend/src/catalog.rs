use crate::*;
use axum::extract::OriginalUri;
use unicode_normalization::UnicodeNormalization;
pub fn routes() -> Router<PgPool> {
    let mut r = Router::new()
        .route("/personnel", get(people))
        .route("/me/profile", get(profile).patch(change_profile))
        .route("/divisions", get(divisions).post(add_division))
        .route("/divisions/{key}", patch(edit_division))
        .route("/products", get(products).post(add_product))
        .route("/products/suggestions", get(suggest))
        .route(
            "/products/{key}",
            patch(edit_product).delete(delete_product),
        );
    for path in ["/customers", "/sales-people", "/activity-types"] {
        r = r.route(path, get(search).post(find_create));
        if path != "/activity-types" {
            r = r
                .route(&format!("{path}/{{key}}"), patch(rename))
                .route(&format!("{path}/{{key}}/merge"), post(merge));
        }
    }
    r
}
fn narrow(a: &Actor, q: &Params) -> Result<Vec<String>, Error> {
    match q.get("tenant_id") {
        Some(t) if a.selected.contains(t) => Ok(vec![t.clone()]),
        Some(_) => Err(Error::missing()),
        None => Ok(a.selected.clone()),
    }
}
const PEOPLE: &str = r#"select (to_jsonb(p)-'user_id')||
(case when $3 then jsonb_build_object('whatsapp_number',(select '+'||phone from personnel_whatsapp where personnel_id=p.id)) else '{}'::jsonb end)
||jsonb_build_object('linked',p.user_id is not null,'is_admin',p.role='admin',
'memberships',coalesce((select jsonb_agg(jsonb_build_object('tenant',jsonb_build_object('id',t.id,'name',t.name),'active',m.active,'is_tenant_admin',m.is_tenant_admin) order by t.name) from tenant_members m join tenants t on t.id=m.tenant_id where m.personnel_id=p.id and ($2 or m.tenant_id=any($1))),'[]'),
'products',coalesce(pr.items,'[]'),'product_ids',coalesce(pr.ids,'[]'))
from personnel p left join lateral (
 select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'color',s.color,'active',s.active) order by s.name) items,jsonb_agg(s.id order by s.name) ids
 from personnel_products l join products s on s.id=l.product_id where l.personnel_id=p.id and ($2 or l.tenant_id=any($1))
) pr on true
where ($3 or p.role<>'admin') and ($4::text is null or p.role=$4) and
case when $5::text is not null then p.id=$5 else ($6 or p.active) and ($2 or exists(select from tenant_members tm where tm.personnel_id=p.id and tm.tenant_id=any($1) and ($6 or tm.active))) end order by p.full_name"#;
async fn people(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    query_enum(&q, "role", &["staff", "spv", "manager", "gm", "admin"])?;
    query_enum(&q, "scope", &["all"])?;
    query_enum(&q, "include_inactive", &["0", "1"])?;
    if q.contains_key("scope") && q.contains_key("tenant_id") {
        return Err(Error::field(
            "tenant_id",
            "tenant_id tidak dapat dipakai bersama scope=all.",
        ));
    }
    let all = q.get("scope").is_some_and(|s| s == "all");
    let inactive = q.get("include_inactive").is_some_and(|s| s == "1");
    if !a.admin && (all || inactive) {
        return Err(Error::forbidden());
    }
    let rows = sqlx::query_scalar::<_, Value>(PEOPLE)
        .bind(narrow(&a, &q)?)
        .bind(all)
        .bind(a.admin)
        .bind(q.get("role"))
        .bind(None::<String>)
        .bind(inactive)
        .fetch_all(&db)
        .await?;
    Ok(Json(json!(rows)))
}
pub async fn person(db: &PgPool, a: &Actor, key: &str) -> Reply {
    Ok(Json(
        sqlx::query_scalar(PEOPLE)
            .bind(&a.selected)
            .bind(false)
            .bind(a.admin)
            .bind(None::<String>)
            .bind(key)
            .bind(true)
            .fetch_one(db)
            .await?,
    ))
}
async fn profile(State(db): State<PgPool>, Extension(mut a): Extension<Actor>) -> Reply {
    a.selected = a
        .access
        .iter()
        .filter(|v| v["role"] != "none")
        .map(|v| v["id"].as_str().unwrap().to_owned())
        .collect();
    person(&db, &a, &a.id).await
}
async fn change_profile(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let mut tx = db.begin().await?;
    if !v.as_object().is_some_and(|o| {
        o.keys()
            .all(|k| matches!(k.as_str(), "full_name" | "short_name" | "title"))
    }) {
        return Err(Error::bad("Input tidak valid"));
    }
    let v = admin::personnel::validate(&v, false)?;
    let current: Value =
        sqlx::query_scalar("select to_jsonb(p) from personnel p where id=$1 for update")
            .bind(&a.id)
            .fetch_one(&mut *tx)
            .await?;
    let mut before = json!({});
    let mut after = json!({});
    let mut next = current.clone();
    for (k, max) in [("full_name", 120), ("short_name", 40), ("title", 120)] {
        if v.get(k).is_none() {
            continue;
        }
        let value = if k == "title"
            && (v[k].is_null() || v[k].as_str().is_some_and(|s| s.trim().is_empty()))
        {
            Value::Null
        } else {
            json!(required(&v, k, max)?)
        };
        if current[k] != value {
            before[k] = current[k].clone();
            after[k] = value.clone();
            next[k] = value;
        }
    }
    if after != json!({}) {
        sqlx::query(
            "update personnel set full_name=$2,short_name=$3,title=$4,updated_at=$5 where id=$1",
        )
        .bind(&a.id)
        .bind(next["full_name"].as_str())
        .bind(next["short_name"].as_str())
        .bind(next["title"].as_str())
        .bind(now())
        .execute(&mut *tx)
        .await?;
        audit(
            &mut tx,
            &a,
            None,
            "personnel",
            &a.id,
            "update",
            json!({"before":before,"after":after}),
        )
        .await?;
    }
    tx.commit().await?;
    profile(State(db), Extension(a)).await
}
async fn divisions(State(db): State<PgPool>) -> Reply {
    Ok(Json(json!(
        sqlx::query_scalar::<_, Value>("select to_jsonb(d) from sales_divisions d order by code")
            .fetch_all(&db)
            .await?
    )))
}
async fn add_division(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    Ok((StatusCode::CREATED, division(db, a, None, v).await?))
}
async fn edit_division(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    division(db, a, Some(key), v).await
}
async fn division(db: PgPool, a: Actor, key: Option<String>, v: Value) -> Reply {
    if !a.admin {
        return Err(Error::forbidden());
    }
    let mut tx = db.begin().await?;
    let edit = key.is_some();
    let key = key.unwrap_or_else(id);
    let mut old = json!({});
    if edit {
        old =
            sqlx::query_scalar("select to_jsonb(d) from sales_divisions d where id=$1 for update")
                .bind(&key)
                .fetch_one(&mut *tx)
                .await?;
    }
    if edit
        && !["code", "name", "active"]
            .iter()
            .any(|k| v.get(k).is_some())
    {
        return Err(Error::bad("Tidak ada perubahan yang dikirim."));
    }
    let mut next = old.clone();
    for k in ["code", "name", "active"] {
        if let Some(s) = v.get(k) {
            next[k] = s.clone()
        }
    }
    let code = required(&next, "code", 10)?.to_uppercase();
    if !code.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(Error::bad("Kode tidak valid."));
    }
    let row:Value=sqlx::query_scalar("insert into sales_divisions as d(id,code,name,active) values($1,$2,$3,$4) on conflict(id) do update set name=excluded.name,code=excluded.code,active=excluded.active returning to_jsonb(d)").bind(&key).bind(code).bind(required(&next,"name",80)?).bind(!edit||next["active"].as_bool().ok_or(Error::field("active","Harus true atau false."))?).fetch_one(&mut *tx).await?;
    audit(
        &mut tx,
        &a,
        None,
        "division",
        &key,
        if edit { "update" } else { "create" },
        json!({"before":old,"after":row}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(row))
}
pub(crate) fn normalize(s: &str) -> String {
    s.nfkc()
        .collect::<String>()
        .to_lowercase()
        .replace(['\'', '’', '`'], "")
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !matches!(*w, "" | "pt" | "tbk"))
        .collect::<Vec<_>>()
        .join(" ")
}
// Only these static identifiers and projections are composed into SQL.
// Values supplied in a request are always bound separately.
struct Master {
    table: &'static str,
    entity: &'static str,
    column: &'static str,
    view: &'static str,
}
fn master(uri: &OriginalUri) -> Master {
    match uri.0.path().split('/').nth(2) {
        Some("sales-people") => Master {
            table: "sales_people",
            entity: "sales_person",
            column: "sales_person_id",
            view: "(jsonb_strip_nulls(to_jsonb(r))-'created_by'-'division_id') || jsonb_build_object('division',(select to_jsonb(d)-'active' from sales_divisions d where d.id=r.division_id))",
        },
        Some("activity-types") => Master {
            table: "activity_types",
            entity: "activity_type",
            column: "",
            view: "to_jsonb(r)-'created_by'-'created_at'",
        },
        _ => Master {
            table: "customers",
            entity: "customer",
            column: "customer_id",
            view: "to_jsonb(r)-'created_by'",
        },
    }
}
async fn search(State(db): State<PgPool>, uri: OriginalUri, Query(q): Query<Params>) -> Reply {
    let m = master(&uri);
    let term = normalize(q.get("q").map_or("", String::as_str));
    let limit: i64 = if m.entity == "activity_type" && term.is_empty() {
        200
    } else {
        20
    };
    let sql = format!(
        "select {} from {} r where strpos(normalized_name,$1)>0 and ($2::text is null or to_jsonb(r)->>'division_id'=$2) order by name limit $3",
        m.view, m.table
    );
    Ok(Json(json!(
        sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(sql))
            .bind(term)
            .bind(q.get("division_id"))
            .bind(limit)
            .fetch_all(&db)
            .await?
    )))
}
async fn find_create(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    uri: OriginalUri,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    let m = master(&uri);
    let activity = m.entity == "activity_type";
    if activity && !a.admin {
        return Err(Error::forbidden());
    }
    let name = required(&v, "name", if activity { 60 } else { 120 })?;
    let norm = normalize(name);
    if norm.is_empty() {
        return Err(Error::field("name", "Nama harus berisi huruf atau angka."));
    }
    let mut tx = db.begin().await?;
    let key = id();
    let div = if m.entity == "sales_person" {
        let d = required(&v, "division_id", 64)?;
        if !sqlx::query_scalar::<_,bool>("select exists(select from sales_divisions where id=$1 and active) or exists(select from sales_people where division_id=$1 and normalized_name=$2)").bind(d).bind(&norm).fetch_one(&mut *tx).await?{return Err(Error::field("division_id","Divisi tidak valid."))}
        Some(d)
    } else {
        None
    };
    let sql = match m.entity {
        "activity_type" => {
            "insert into activity_types(id,name,normalized_name,created_by,created_at) values($1,$2,$3,$4,$5) on conflict do nothing"
        }
        "sales_person" => {
            "insert into sales_people(id,name,normalized_name,created_by,created_at,updated_at,division_id) values($1,$2,$3,$4,$5,$5,$6) on conflict do nothing"
        }
        _ => {
            "insert into customers(id,name,normalized_name,created_by,created_at,updated_at) values($1,$2,$3,$4,$5,$5) on conflict do nothing"
        }
    };
    let mut insert = sqlx::query(sql)
        .bind(&key)
        .bind(name)
        .bind(&norm)
        .bind(&a.id)
        .bind(now());
    if let Some(d) = div {
        insert = insert.bind(d)
    }
    let created = insert.execute(&mut *tx).await?.rows_affected() > 0;
    let item:Value=sqlx::query_scalar(sqlx::AssertSqlSafe(format!("select {} from {} r where normalized_name=$1 and ($2::text is null or to_jsonb(r)->>'division_id'=$2)",m.view,m.table))).bind(&norm).bind(div).fetch_one(&mut *tx).await?;
    if created {
        audit(
            &mut tx,
            &a,
            None,
            m.entity,
            &key,
            "create",
            json!({"after":item}),
        )
        .await?
    }
    tx.commit().await?;
    Ok((
        if created {
            StatusCode::CREATED
        } else {
            StatusCode::OK
        },
        Json(json!({"item":item,"created":created})),
    ))
}
/// The address that drafts to a sales person start with. An empty value removes it.
fn email(v: &Value) -> Result<Option<String>, Error> {
    let text = match v {
        Value::Null => "",
        v => v
            .as_str()
            .ok_or(Error::field("email", "Email tidak valid."))?,
    }
    .trim()
    .to_lowercase();
    if text.is_empty() {
        return Ok(None);
    }
    let plain = |s: &str| {
        !s.is_empty()
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._%+-".contains(&b))
    };
    text.split_once('@')
        .filter(|(user, host)| {
            text.len() <= 254 && plain(user) && host.contains('.') && host.split('.').all(plain)
        })
        .ok_or(Error::field("email", "Email tidak valid."))?;
    Ok(Some(text))
}
async fn rename(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    uri: OriginalUri,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    if !a.admin {
        return Err(Error::forbidden());
    }
    let m = master(&uri);
    let name = required(&v, "name", 120)?;
    let norm = normalize(name);
    if norm.is_empty() {
        return Err(Error::bad("Nama tidak valid."));
    }
    let address = v
        .get("email")
        .filter(|_| m.entity == "sales_person")
        .map(email)
        .transpose()?;
    let mut tx = db.begin().await?;
    let before: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "select {} from {} r where id=$1 for update",
        m.view, m.table
    )))
    .bind(&key)
    .fetch_one(&mut *tx)
    .await?;
    if let Some(address) = address {
        sqlx::query("update sales_people set email=$2 where id=$1")
            .bind(&key)
            .bind(address)
            .execute(&mut *tx)
            .await?;
    }
    let item: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "update {} r set name=$2,normalized_name=$3,updated_at=$4 where id=$1 returning {}",
        m.table, m.view
    )))
    .bind(&key)
    .bind(name)
    .bind(norm)
    .bind(now())
    .fetch_one(&mut *tx)
    .await?;
    audit(
        &mut tx,
        &a,
        None,
        m.entity,
        &key,
        "update",
        json!({"before":before,"after":item}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(item))
}
async fn merge(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    uri: OriginalUri,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    if !a.admin {
        return Err(Error::forbidden());
    }
    let m = master(&uri);
    let target = required(&v, "into_id", 64)?;
    if target == key {
        return Err(Error::bad("Tujuan harus berbeda."));
    }
    let mut tx = db.begin().await?;
    let rows = sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(format!(
        "select {} from {} r where id in ($1,$2) order by id for update",
        m.view, m.table
    )))
    .bind(&key)
    .bind(target)
    .fetch_all(&mut *tx)
    .await?;
    if rows.len() != 2 {
        return Err(Error::missing());
    }
    if rows[0]["division"] != rows[1]["division"] {
        return Err(Error::field(
            "into_id",
            "Merge hanya untuk sales di divisi yang sama.",
        ));
    }
    let moved = sqlx::query(sqlx::AssertSqlSafe(format!(
        "update projects set {0}=$2 where {0}=$1",
        m.column
    )))
    .bind(&key)
    .bind(target)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "update renewal_services set {0}=$2, revision=revision+1 where {0}=$1",
        m.column
    )))
    .bind(&key)
    .bind(target)
    .execute(&mut *tx)
    .await?;
    if m.entity == "sales_person" {
        sqlx::query(
            "update sales_people r set email=coalesce(r.email,s.email) from sales_people s where r.id=$2 and s.id=$1",
        )
        .bind(&key)
        .bind(target)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "delete from {} where id=$1",
        m.table
    )))
    .bind(&key)
    .execute(&mut *tx)
    .await?;
    let item: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "update {} r set updated_at=$2 where id=$1 returning {}",
        m.table, m.view
    )))
    .bind(target)
    .bind(now())
    .fetch_one(&mut *tx)
    .await?;
    audit(&mut tx,&a,None,m.entity,&key,"merge",json!({"source":rows.iter().find(|r|r["id"]==key),"into_id":target,"into_name":item["name"],"moved_projects":moved})).await?;
    tx.commit().await?;
    Ok(Json(item))
}
pub(crate) const PRODUCT: &str = "select (to_jsonb(p)-'tenant_id')||jsonb_build_object('tenant',jsonb_build_object('id',t.id,'name',t.name)) from products p join tenants t on t.id=p.tenant_id where p.tenant_id=any($1)";
async fn products(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let items = sqlx::query_scalar::<_, Value>(sqlx::AssertSqlSafe(format!(
        "select item||jsonb_build_object('brand_key',radar_product_key(item->>'name'))
         from ({PRODUCT} and (not $2 or p.active)) q(item) order by item->>'name'"
    )))
    .bind(narrow(&a, &q)?)
    .bind(q.get("active").is_some_and(|s| s == "1"))
    .fetch_all(&db)
    .await?;
    Ok(Json(json!(items)))
}
async fn suggest(State(db): State<PgPool>) -> Reply {
    Ok(Json(json!(sqlx::query_scalar::<_,Value>("select to_jsonb(s) from (select distinct on (lower(p.name)) p.name,p.color from products p join tenants t on t.id=p.tenant_id where p.active and t.status='active' order by lower(p.name),p.created_at) s").fetch_all(&db).await?)))
}
async fn add_product(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    Ok((StatusCode::CREATED, product(db, a, None, Some(v)).await?))
}
async fn edit_product(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    product(db, a, Some(key), Some(v)).await
}
async fn delete_product(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    product(db, a, Some(key), None).await
}
async fn product(db: PgPool, a: Actor, key: Option<String>, input: Option<Value>) -> Reply {
    let mut tx = admin::write_tx(&db).await?;
    let edit = key.is_some();
    let key = key.unwrap_or_else(id);
    let old: Value = if edit {
        sqlx::query_scalar(
            "select to_jsonb(p) from products p where id=$1 and tenant_id=any($2) for update",
        )
        .bind(&key)
        .bind(&a.selected)
        .fetch_one(&mut *tx)
        .await?
    } else {
        json!({"color":"#64748b","active":true})
    };
    let t = if edit {
        old["tenant_id"].as_str().unwrap().to_owned()
    } else {
        a.tenant(input.as_ref().unwrap())?
    };
    let permission = if edit {
        "manage_products"
    } else {
        "add_products"
    };
    if !a
        .access
        .iter()
        .any(|s| s["id"] == t && s[permission] == true)
    {
        return Err(Error::forbidden());
    }
    // The session may have waited behind a role or membership change.
    let permitted:bool=sqlx::query_scalar("select exists(select from personnel p join tenants t on t.id=$2 and t.status='active' left join tenant_members m on m.personnel_id=p.id and m.tenant_id=t.id and m.active where p.id=$1 and p.active and (p.role='admin' or (m.active and (not $3 or m.is_tenant_admin or p.role in ('manager','gm')))))").bind(&a.id).bind(&t).bind(edit).fetch_one(&mut *tx).await?;
    if !permitted {
        return Err(Error::forbidden());
    }
    let (action, item) = if let Some(v) = input {
        if edit
            && !["name", "color", "active"]
                .iter()
                .any(|k| v.get(k).is_some())
        {
            return Err(Error::bad("Tidak ada perubahan yang dikirim."));
        }
        let mut next = old.clone();
        for k in ["name", "color", "active"] {
            if let Some(value) = v.get(k) {
                next[k] = value.clone()
            }
        }
        let name = required(&next, "name", 80)?;
        let color = required(&next, "color", 7)?;
        if color.len() != 7
            || !color.starts_with('#')
            || !color[1..].chars().all(|c| c.is_ascii_hexdigit())
        {
            return Err(Error::field("color", "Warna tidak valid."));
        }
        let active = !edit
            || next["active"]
                .as_bool()
                .ok_or(Error::bad("Status tidak valid."))?;
        if !active&&old["active"]==true&&sqlx::query_scalar::<_,bool>("select exists(select from personnel_products l join personnel p on p.id=l.personnel_id join tenant_members m on m.personnel_id=p.id and m.tenant_id=$2 where l.product_id=$1 and p.role='staff' and p.active and m.active and not exists(select from personnel_products x join products y on y.id=x.product_id where x.personnel_id=p.id and y.active and y.id<>$1 and y.tenant_id=$2))").bind(&key).bind(&t).fetch_one(&mut *tx).await?{return Err(Error(409,"conflict","Staff wajib memiliki produk aktif.",None))}
        sqlx::query("insert into products(id,name,color,active,created_at,updated_at,tenant_id) values($1,$2,$3,$4,$5,$5,$6) on conflict(id) do update set name=excluded.name,color=excluded.color,active=excluded.active,updated_at=excluded.updated_at").bind(&key).bind(name).bind(color.to_ascii_lowercase()).bind(active).bind(now()).bind(&t).execute(&mut *tx).await?;
        (
            if edit { "update" } else { "create" },
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!("{PRODUCT} and p.id=$2")))
                .bind(&a.selected)
                .bind(&key)
                .fetch_one(&mut *tx)
                .await?,
        )
    } else {
        if sqlx::query_scalar::<_,bool>("select exists(select from personnel_products where product_id=$1 union all select from project_products where product_id=$1 union all select from certifications where product_id=$1)").bind(&key).fetch_one(&mut *tx).await?{return Err(Error(409,"conflict","Produk masih dipakai.",None))}
        sqlx::query("delete from products where id=$1 and tenant_id=$2")
            .bind(&key)
            .bind(&t)
            .execute(&mut *tx)
            .await?;
        ("delete", json!({"id":key}))
    };
    audit(
        &mut tx,
        &a,
        Some(&t),
        "product",
        &key,
        action,
        json!({"before":old,"after":item}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(item))
}
