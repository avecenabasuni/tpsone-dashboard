use crate::*;
use activities::date;
pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/certifications", get(list).post(create))
        .route("/certifications/issuers", get(issuers))
        .route("/certifications/{key}", patch(update).delete(remove))
}
pub(crate) const VIEW: &str = r#"
with visible as (
 select m.personnel_id,jsonb_agg(jsonb_build_object('id',t.id,'name',t.name) order by lower(t.name)) teams
 from tenant_members m join tenants t on t.id=m.tenant_id join personnel p on p.id=m.personnel_id
 where m.tenant_id=any($1) and ((p.active and m.active) or
 (not p.active and m.tenant_id=(select tenant_id from tenant_members where personnel_id=p.id order by updated_at desc,tenant_id limit 1)))
 group by m.personnel_id
), records as (
 select c.*,v.teams,p.full_name,p.short_name,s.name product_name,
 case when c.expiry is null then null when c.expiry<(now() at time zone 'Asia/Jakarta')::date::text then 'expired'
 when c.expiry<=((now() at time zone 'Asia/Jakarta')::date+90)::text then 'expiring' else 'valid' end expiry_status
 from certifications c join personnel p on p.id=c.personnel_id left join visible v on v.personnel_id=p.id left join products s on s.id=c.product_id
 where c.personnel_id IN (SELECT radar_people($2)) and (v.teams is not null or ($3 and c.personnel_id=$4))
)
select (to_jsonb(r)-'full_name'-'short_name'-'personnel_id'-'product_id'-'product_name'-'teams')||
jsonb_build_object('personnel',jsonb_build_object('id',personnel_id,'full_name',full_name,'short_name',short_name),
'product',case when product_id is not null then jsonb_build_object('id',product_id,'name',product_name) end,
'can_edit',$5 or personnel_id=$4 or personnel_id=any($6),'tenants',coalesce(teams,'[]')) as item
from records r where ($7::text is null or id=$7) and ($8::text is null or personnel_id=$8)
and ($9::text is null or issuer=$9) and ($10::text is null or kind=$10)
and ($11::text is null or status=$11) and ($12::text is null or expiry_status=$12)"#;
async fn views(
    db: &mut sqlx::PgConnection,
    a: &Actor,
    key: Option<&str>,
    q: &Params,
    after: bool,
    distinct: bool,
) -> Result<Vec<Value>, Error> {
    let (term, limit) = list_search(q)?;
    let filtered = format!(
        "{VIEW} and ($13::text is null or strpos(lower(concat_ws(' ',name,issuer,product_name,full_name,short_name)),lower($13))>0)"
    );
    let sql = if distinct {
        format!("select distinct item->'issuer' from ({filtered}) s order by 1 limit 100")
    } else {
        let offset = match q.get("offset") {
            None => 0,
            Some(value) => value
                .parse::<i32>()
                .ok()
                .filter(|n| *n >= 0)
                .ok_or(Error::field("offset", "Nilai tidak valid."))?,
        };
        let fetch = limit + 1;
        format!("{filtered} order by date desc,created_at desc,id limit {fetch} offset {offset}")
    };
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(&a.selected)
        .bind(a.scope(None))
        .bind(after)
        .bind(&a.id)
        .bind(a.admin)
        .bind(&a.subs)
        .bind(key)
        .bind(q.get("tps"))
        .bind(q.get("issuer"))
        .bind(q.get("kind"))
        .bind(q.get("status"))
        .bind(q.get("expiry"))
        .bind(term)
        .fetch_all(db)
        .await?)
}
async fn list(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    query_enum(&q, "kind", &["certification", "training"])?;
    query_enum(
        &q,
        "status",
        &["planned", "ongoing", "done", "pass", "failed"],
    )?;
    query_enum(&q, "expiry", &["expired", "expiring", "valid"])?;
    let mut q = q;
    for (k, max) in [("issuer", 100), ("tps", 64)] {
        if let Some(s) = q.get_mut(k) {
            *s = s.trim().to_string();
            if s.encode_utf16().count() > max {
                return Err(Error::field(k, "Terlalu panjang."));
            }
        }
    }
    let (_, limit) = list_search(&q)?;
    let mut items = views(&mut *db.acquire().await?, &a, None, &q, false, false).await?;
    let has_more = items.len() > limit;
    items.truncate(limit);
    Ok(Json(json!({"items": items, "has_more": has_more})))
}
async fn issuers(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    Ok(Json(json!(
        views(
            &mut *db.acquire().await?,
            &a,
            None,
            &Params::new(),
            false,
            true
        )
        .await?
    )))
}
async fn create(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    Ok((StatusCode::CREATED, write(db, a, None, Some(v)).await?))
}
async fn update(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    write(db, a, Some(key), Some(v)).await
}
async fn remove(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    write(db, a, Some(key), None).await
}
async fn write(db: PgPool, a: Actor, key: Option<String>, patch: Option<Value>) -> Reply {
    let mut tx = db.begin().await?;
    let item = write_in(&mut tx, &a, key, patch).await?;
    tx.commit().await?;
    Ok(Json(item))
}
pub(crate) async fn write_in(
    tx: &mut sqlx::PgConnection,
    a: &Actor,
    key: Option<String>,
    patch: Option<Value>,
) -> Result<Value, Error> {
    let edit = key.is_some();
    let key = key.unwrap_or_else(id);
    let mut old = json!({});
    let mut snapshot = json!({});
    if edit {
        old=sqlx::query_scalar("select to_jsonb(c) from certifications c where id=$1 and personnel_id IN (SELECT radar_people($2)) for update").bind(&key).bind(a.scope(None)).fetch_one(&mut *tx).await?;
        snapshot = views(tx, a, Some(&key), &Params::new(), false, false)
            .await?
            .pop()
            .ok_or(Error::missing())?;
        if snapshot["can_edit"] != true {
            return Err(Error::forbidden());
        }
    }
    let Some(v) = patch else {
        sqlx::query("delete from certifications where id=$1")
            .bind(&key)
            .execute(&mut *tx)
            .await?;
        audit(
            tx,
            a,
            None,
            "certification",
            &key,
            "delete",
            json!({"snapshot":snapshot}),
        )
        .await?;
        return Ok(json!({"id":key}));
    };
    let owner = if edit {
        old["personnel_id"].as_str().unwrap()
    } else if a.admin || !a.subs.is_empty() {
        required(&v, "personnel_id", 64)?
    } else {
        &a.id
    };
    if !a.can_edit(owner) {
        return Err(Error::forbidden());
    }
    if !edit&&owner!=a.id&&!sqlx::query_scalar::<_,bool>("select exists(select from personnel p join tenant_members m on m.personnel_id=p.id where p.id=$1 and p.active and m.active and m.tenant_id=any($2))").bind(owner).bind(&a.selected).fetch_one(&mut *tx).await?{return Err(Error::field("personnel_id","Personnel tidak ditemukan atau nonaktif."))}
    let mut next = old.clone();
    for k in [
        "name",
        "issuer",
        "date",
        "expiry",
        "kind",
        "status",
        "product_id",
    ] {
        if let Some(x) = v.get(k) {
            next[k] = x.clone()
        }
    }
    let name = required(&next, "name", 200)?;
    let issuer = required(&next, "issuer", 100)?;
    let kind = required(&next, "kind", 20)?;
    let status = required(&next, "status", 15)?;
    if !matches!(
        (kind, status),
        ("training", "planned" | "ongoing" | "done")
            | ("certification", "planned" | "ongoing" | "pass" | "failed")
    ) {
        return Err(Error::field("status", "Status tidak valid."));
    }
    let day = required(&next, "date", 10)?;
    let d = date(day)?;
    if matches!(status, "pass" | "failed" | "done")
        && d > (chrono::Utc::now() + chrono::Duration::hours(7)).date_naive()
    {
        return Err(Error::field("date", "Tanggal tidak boleh di masa depan."));
    }
    if !next["expiry"].is_null() && date(required(&next, "expiry", 10)?)? <= d {
        return Err(Error::field(
            "expiry",
            "Expiry harus lebih besar dari tanggal.",
        ));
    }
    if !next["product_id"].is_null()&&next["product_id"]!=old["product_id"]&&!sqlx::query_scalar::<_,bool>("select exists(select from products s join tenant_members m on m.tenant_id=s.tenant_id join personnel p on p.id=m.personnel_id where s.id=$1 and s.active and s.tenant_id=any($2) and p.id=$3 and p.active and m.active)").bind(required(&next,"product_id",64)?).bind(&a.selected).bind(owner).fetch_one(&mut *tx).await?{return Err(Error::field("product_id","Produk tidak ditemukan."))}
    if next != old {
        sqlx::query("insert into certifications(id,personnel_id,issuer,product_id,name,kind,status,date,expiry,created_at,updated_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) on conflict(id) do update set issuer=excluded.issuer,product_id=excluded.product_id,name=excluded.name,kind=excluded.kind,status=excluded.status,date=excluded.date,expiry=excluded.expiry,updated_at=excluded.updated_at").bind(&key).bind(owner).bind(issuer).bind(next["product_id"].as_str()).bind(name).bind(kind).bind(status).bind(day).bind(next["expiry"].as_str()).bind(now()).execute(&mut *tx).await?;
        next["personnel_id"] = json!(owner);
        audit(
            tx,
            a,
            None,
            "certification",
            &key,
            if edit { "update" } else { "create" },
            json!({"before":old,"after":next}),
        )
        .await?;
    }
    let result = views(tx, a, Some(&key), &Params::new(), true, false)
        .await?
        .pop()
        .ok_or(Error::missing())?;
    Ok(result)
}
