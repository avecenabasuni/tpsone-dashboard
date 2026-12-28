use crate::*;

pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/activities", get(list).post(create))
        .route("/activities/{key}", patch(update).delete(remove))
}
const VIEW: &str = r#"
select jsonb_build_object('id',a.id,'personnel',jsonb_build_object('id',p.id,'full_name',p.full_name,'short_name',p.short_name),
'type',jsonb_build_object('id',a.type,'name',coalesce(k.name,a.type)),
'tenant',jsonb_build_object('id',t.id,'name',t.name),'date',a.date,'summary',a.summary,
'project_id',linked.id,'project_name',linked.name,'source',a.source,'created_at',a.created_at,'updated_at',a.updated_at,
'can_edit',$3 or a.personnel_id=$4 or a.personnel_id=any($5),
'evidence',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'kind',e.kind,'url',e.url,'subject',e.subject,'from_addr',e.from_addr,'occurred_at',e.occurred_at,'snippet',e.snippet) order by e.created_at)
from evidence e where e.activity_id=a.id and e.tenant_id=any($1)),'[]'::jsonb))
from activities a join personnel p on p.id=a.personnel_id join tenants t on t.id=a.tenant_id
left join activity_types k on k.id=a.type
left join lateral (select j.id,concat(c.name,case when j.project_name is not null then concat(' (',j.project_name,')') else '' end) as name from projects j join customers c on c.id=j.customer_id
join project_divisions d on d.project_id=j.id and d.tenant_id=a.tenant_id
where j.id=a.project_id and j.deleted_at is null and d.owner_id in (select radar_people($2))) linked on true
where a.tenant_id=any($1) and a.personnel_id IN (SELECT radar_people($2))
and ($6::text is null or a.id=$6) and ($7::text is null or a.personnel_id=$7)
and ($8::text is null or a.type=$8) and ($9::text is null or a.date>=$9)
and ($10::text is null or a.date<=$10)
and ($11::text is null or linked.id=$11)
and ($12::text is null or strpos(lower(concat_ws(' ',a.summary,coalesce(k.name,a.type),p.full_name,p.short_name,linked.name)),lower($12))>0)
order by a.date desc,a.created_at desc,a.id limit $13 offset $14"#;
async fn views(
    db: &mut sqlx::PgConnection,
    a: &Actor,
    key: Option<&str>,
    q: &Params,
) -> Result<Vec<Value>, Error> {
    let (term, limit) = list_search(q)?;
    let offset = q.get("offset").map_or(Ok(0), |value| {
        value
            .parse::<i32>()
            .ok()
            .filter(|n| *n >= 0)
            .ok_or(Error::field("offset", "Nilai tidak valid."))
    })?;
    Ok(observability::database(
        "SELECT activities",
        sqlx::query_scalar(VIEW)
            .bind(&a.selected)
            .bind(a.scope(None))
            .bind(a.admin)
            .bind(&a.id)
            .bind(&a.subs)
            .bind(key)
            .bind(q.get("tps"))
            .bind(q.get("type"))
            .bind(q.get("from"))
            .bind(q.get("to"))
            .bind(q.get("project_id"))
            .bind(term)
            .bind((limit + 1) as i64)
            .bind(offset as i64)
            .fetch_all(db),
    )
    .await?)
}
pub fn date(s: &str) -> Result<chrono::NaiveDate, Error> {
    chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d")
        .ok()
        // PostgreSQL cannot cast year 0, so one such value would break every report that reads it.
        .filter(|d| d.to_string() == s && (1900..=2200).contains(&chrono::Datelike::year(d)))
        .ok_or(Error::field("date", "Tanggal tidak valid."))
}
pub(crate) async fn list(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    for k in ["from", "to"] {
        if let Some(v) = q.get(k) {
            date(v)?;
        }
    }
    if q.contains_key("to") && q.get("from") > q.get("to") {
        return Err(Error::field(
            "to",
            "Tanggal akhir harus sama atau sesudah tanggal awal.",
        ));
    }
    let mut items = views(
        &mut *observability::operation("db.connection.acquire", db.acquire()).await?,
        &a,
        None,
        &q,
    )
    .await?;
    let (_, limit) = list_search(&q)?;
    let has_more = items.len() > limit;
    items.truncate(limit);
    Ok(Json(json!({"items":items, "has_more":has_more})))
}
async fn validate(tx: &mut sqlx::PgConnection, v: &mut Value, create: bool) -> Result<(), Error> {
    if !create
        && !["date", "summary", "type_id", "project_id"]
            .iter()
            .any(|k| v.get(k).is_some())
    {
        return Err(Error::bad("Tidak ada perubahan yang dikirim."));
    }
    for (k, max) in [("summary", 2000), ("type_id", 64), ("date", 10)] {
        if create || v.get(k).is_some() {
            v[k] = json!(required(v, k, max)?);
        }
    }
    if let Some(day) = v["date"].as_str()
        && date(day)? > (chrono::Utc::now() + chrono::Duration::hours(7)).date_naive()
    {
        return Err(Error::field("date", "Tanggal tidak boleh di masa depan."));
    }
    if let Some(kind) = v["type_id"].as_str()
        && !sqlx::query_scalar::<_, bool>("select exists(select from activity_types where id=$1)")
            .bind(kind)
            .fetch_one(tx)
            .await?
    {
        return Err(Error::field("type_id", "Tipe aktivitas tidak dikenal."));
    }
    Ok(())
}
async fn project(tx: &mut sqlx::PgConnection, a: &Actor, t: &str, v: &Value) -> Result<(), Error> {
    if !v["project_id"].is_null() {
        intelligence::scope(tx, a, t, required(v, "project_id", 64)?, false).await?;
    }
    Ok(())
}
async fn create(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    let item = observability::activity(async {
        let mut tx = observability::database("BEGIN", db.begin()).await?;
        let item = insert(&mut tx, &a, v).await?;
        observability::database("COMMIT", tx.commit()).await?;
        Ok::<_, Error>(item)
    })
    .await?;
    Ok((StatusCode::CREATED, Json(item)))
}
pub(crate) enum Outcome {
    Created(Value),
    Linked(String),
    Review(Vec<Value>),
}

pub(crate) async fn insert(
    tx: &mut sqlx::PgConnection,
    a: &Actor,
    v: Value,
) -> Result<Value, Error> {
    match store(tx, a, v, None).await? {
        Outcome::Created(item) => Ok(item),
        _ => Err(Error(
            409,
            "duplicate_activity",
            "Aktivitas serupa sudah ada. Periksa sebelum mencatat aktivitas berbeda.",
            None,
        )),
    }
}

pub(crate) async fn store(
    tx: &mut sqlx::PgConnection,
    a: &Actor,
    mut v: Value,
    review: Option<(&Value, &Value)>,
) -> Result<Outcome, Error> {
    let tenant = a.tenant(&v)?;
    let owner = if a.admin || !a.subs.is_empty() {
        required(&v, "personnel_id", 64)?
    } else {
        &a.id
    };
    if !a.can_edit(owner) {
        return Err(Error::field(
            "personnel_id",
            "Personnel harus Anda sendiri atau bawahan Anda.",
        ));
    }

    if !sqlx::query_scalar::<_,bool>("select exists(select from personnel p join tenant_members m on m.personnel_id=p.id where p.id=$1 and m.tenant_id=$2 and p.active and m.active)").bind(owner).bind(&tenant).fetch_one(&mut *tx).await?{return Err(Error::field("personnel_id","Personnel bukan anggota aktif tim."))}
    let owner = owner.to_owned();
    validate(tx, &mut v, true).await?;
    project(tx, a, &tenant, &v).await?;
    let links: Vec<String> =
        serde_json::from_value(v.get("evidence_links").cloned().unwrap_or(json!([])))
            .map_err(|_| Error::bad("Link bukti tidak valid."))?;
    if links.len() > 5
        || links.iter().any(|s| {
            s.len() > 2000
                || !reqwest::Url::parse(s.trim()).is_ok_and(|url| url.scheme() == "https")
        })
    {
        return Err(Error::field("evidence_links", "Link bukti tidak valid."));
    }
    // Serialize even unlinked/manual submissions for the same performer.
    sqlx::query("select id from personnel where id=$1 for update")
        .bind(&owner)
        .execute(&mut *tx)
        .await?;
    let proposal = review.and_then(|(r, _)| r["id"].as_str());
    let matches: Vec<Value> = sqlx::query_scalar(include_str!("activity_matches.sql"))
        .bind(&tenant)
        .bind(&owner)
        .bind(v["project_id"].as_str())
        .bind(v["date"].as_str())
        .bind(v["summary"].as_str())
        .bind(proposal)
        .fetch_all(&mut *tx)
        .await?;
    let mut linked = None;
    let exact: Vec<_> = matches.iter().filter(|m| m["same_event"] == true).collect();
    if let Some((row, request)) = review {
        use intelligence::decisions::{Choice, choice};
        match choice(row, request, &matches)? {
            Some((Choice::New, _)) => (),
            Some((Choice::Attach, k)) => linked = Some(k),
            Some((Choice::Reopen, _)) => {
                return Err(Error::bad("Aktivitas tidak dapat dibuka ulang."));
            }
            None if exact.len() == 1 && request["batch"] == true => {
                linked = Some(required(exact[0], "id", 64)?.to_owned())
            }
            None if !matches.is_empty() => return Ok(Outcome::Review(matches)),
            None => (),
        }
    } else if !matches.is_empty() && v["allow_duplicate"] != true {
        return Ok(Outcome::Review(matches));
    }
    let key = linked.clone().unwrap_or_else(id);
    let at = now();
    if linked.is_none() {
        sqlx::query("insert into activities(id,personnel_id,type,date,summary,source,created_by,created_at,updated_at,tenant_id,project_id) values($1,$2,$3,$4,$5,coalesce(nullif(current_setting('radar.source',true),''),'manual'),$6,$7,$7,$8,$9)").bind(&key).bind(&owner).bind(v["type_id"].as_str()).bind(v["date"].as_str()).bind(v["summary"].as_str()).bind(&a.id).bind(at).bind(&tenant).bind(v["project_id"].as_str()).execute(&mut *tx).await?;
    }
    if linked.is_some() && !v["project_id"].is_null() {
        let attached = sqlx::query(
            "update activities set project_id=$2,updated_at=$3 where id=$1 and project_id is null",
        )
        .bind(&key)
        .bind(v["project_id"].as_str())
        .bind(at)
        .execute(&mut *tx)
        .await?;
        if attached.rows_affected() == 1 {
            audit(
                tx,
                a,
                Some(&tenant),
                "activity",
                &key,
                "update",
                json!({"before":{"project_id":null},"after":{"project_id":v["project_id"]}}),
            )
            .await?;
        }
    }
    if let Some(k) = proposal {
        sqlx::query("insert into activity_evidence(activity_id,event_id) select $1,event_id from proposal_evidence where proposal_id=$2 on conflict do nothing")
            .bind(&key).bind(k).execute(&mut *tx).await?;
    }
    for link in &links {
        sqlx::query("insert into evidence(id,activity_id,kind,url,created_by,created_at,tenant_id) select $1,$2,'link',$3,$4,$5,$6 where not exists(select from evidence where activity_id=$2 and url=$3)").bind(id()).bind(&key).bind(link.trim()).bind(&a.id).bind(at).bind(&tenant).execute(&mut *tx).await?;
    }
    if linked.is_some() {
        return Ok(Outcome::Linked(key));
    }
    audit(tx,a,Some(&tenant),"activity",&key,"create",json!({"duplicate_override":v["allow_duplicate"]==true,"after":{"project_id":v["project_id"],"personnel_id":owner,"type_id":v["type_id"],"summary":v["summary"],"date":v["date"],"evidence_links":links,"evidence_link_count":links.len()}})).await?;
    let item = views(tx, a, Some(&key), &Params::new())
        .await?
        .pop()
        .ok_or(Error::missing())?;
    Ok(Outcome::Created(item))
}
async fn lock(tx: &mut sqlx::PgConnection, a: &Actor, key: &str) -> Result<String, Error> {
    let(t,owner):(String,String)=sqlx::query_as("select tenant_id,personnel_id from activities where id=$1 and tenant_id=any($2) and personnel_id IN (SELECT radar_people($3)) for update").bind(key).bind(&a.selected).bind(a.scope(None)).fetch_one(tx).await?;
    if !a.can_edit(&owner) {
        return Err(Error::forbidden());
    }
    Ok(t)
}
async fn update(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(mut v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let mut tx = db.begin().await?;
    let t = lock(&mut tx, &a, &key).await?;
    validate(&mut tx, &mut v, false).await?;
    project(&mut tx, &a, &t, &v).await?;
    let old:Value=sqlx::query_scalar("select jsonb_build_object('project_id',project_id,'summary',summary,'type_id',type,'date',date) from activities where id=$1").bind(&key).fetch_one(&mut *tx).await?;
    let mut before = json!({});
    let mut after = json!({});
    for k in ["summary", "type_id", "date", "project_id"] {
        if v.get(k).is_some() && old[k] != v[k] {
            before[k] = old[k].clone();
            after[k] = v[k].clone()
        }
    }
    if after != json!({}) {
        sqlx::query("update activities set type=coalesce($3,type),date=coalesce($4,date),summary=coalesce($5,summary),project_id=case when $7 then $8 else project_id end,updated_at=$6 where id=$1 and tenant_id=$2").bind(&key).bind(&t).bind(v["type_id"].as_str()).bind(v["date"].as_str()).bind(v["summary"].as_str()).bind(now()).bind(v.get("project_id").is_some()).bind(v["project_id"].as_str()).execute(&mut *tx).await?;
        audit(
            &mut tx,
            &a,
            Some(&t),
            "activity",
            &key,
            "update",
            json!({"before":before,"after":after}),
        )
        .await?;
    }
    let item = views(&mut tx, &a, Some(&key), &Params::new())
        .await?
        .pop()
        .ok_or(Error::missing())?;
    tx.commit().await?;
    Ok(Json(item))
}
async fn remove(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut tx = db.begin().await?;
    let t = lock(&mut tx, &a, &key).await?;
    let snapshot = views(&mut tx, &a, Some(&key), &Params::new())
        .await?
        .pop()
        .ok_or(Error::missing())?;
    sqlx::query("delete from evidence where activity_id=$1 and tenant_id=$2")
        .bind(&key)
        .bind(&t)
        .execute(&mut *tx)
        .await?;
    sqlx::query("delete from activities where id=$1 and tenant_id=$2")
        .bind(&key)
        .bind(&t)
        .execute(&mut *tx)
        .await?;
    audit(
        &mut tx,
        &a,
        Some(&t),
        "activity",
        &key,
        "delete",
        json!({"snapshot":snapshot}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"id":key})))
}
