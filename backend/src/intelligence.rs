//! Source-independent review API. Only the reviewer can promote a draft into business state.
use crate::*;
use sqlx::PgConnection;
mod extract;
mod queue;
mod review;
mod whatsapp;
pub use queue::worker;
pub(crate) use review::{apply, propose};
pub use whatsapp::webhook;

pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/intelligence", get(inbox))
        .route("/intelligence/manual", post(manual))
        .route("/intelligence/google/{key}", post(google_event))
        .route("/intelligence/{key}/review", post(review::review))
        .route("/intelligence/records/{key}", post(review::record))
        .route(
            "/intelligence/whatsapp",
            get(whatsapp::health).post(whatsapp::settings),
        )
        .route("/intelligence/whatsapp/import", post(whatsapp::import))
}
fn conflict(msg: &'static str) -> Error {
    Error(409, "conflict", msg, None)
}
pub(crate) async fn provenance(tx: &mut PgConnection, source: &str) -> Result<(), Error> {
    sqlx::query("select set_config('radar.source',$1,true)")
        .bind(source)
        .execute(tx)
        .await?;
    Ok(())
}
// A shared deal has one project lock. Evidence also requires the exact source division.
pub(crate) async fn scope(
    tx: &mut PgConnection,
    a: &Actor,
    t: &str,
    p: &str,
    edit: bool,
) -> Result<Value, Error> {
    if !a.selected.iter().any(|s| s == t) {
        return Err(Error::forbidden());
    }
    let owner:String=sqlx::query_scalar("select d.owner_id from projects p join project_divisions d on d.project_id=p.id
        where p.id=$1 and p.deleted_at is null and d.tenant_id=$2 and d.owner_id in(select radar_people($3)) for update of p,d")
        .bind(p).bind(t).bind(a.scope(None)).fetch_one(&mut *tx).await?;
    if edit && !a.can_edit(&owner) {
        return Err(Error::forbidden());
    }
    baseline(tx, p, t).await
}
async fn baseline(tx: &mut PgConnection, p: &str, t: &str) -> Result<Value, Error> {
    Ok(sqlx::query_scalar("select radar_baseline(p)||jsonb_build_object('work',coalesce((select jsonb_object_agg(id,version) from project_records where project_id=p.id and tenant_id=$2 and status='open'),'{}')) from projects p where id=$1 and deleted_at is null").bind(p).bind(t).fetch_one(tx).await?)
}
async fn inbox(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let projects:Vec<Value>=sqlx::query_scalar("select jsonb_build_object('id',p.id,'tenant_id',d.tenant_id,
    'label',concat(c.name,' · ',u.short_name,' · ',t.name,' · ',left(p.id,8)),'can_edit',$3 or d.owner_id=$4 or d.owner_id=any($5))
    from projects p join customers c on c.id=p.customer_id join project_divisions d on d.project_id=p.id
    join personnel u on u.id=d.owner_id join tenants t on t.id=d.tenant_id
    where p.deleted_at is null and d.tenant_id=any($1) and d.owner_id in(select radar_people($2)) order by c.name,p.id")
    .bind(&a.selected).bind(a.scope(None)).bind(a.admin).bind(&a.id).bind(&a.subs).fetch_all(&db).await?;
    if q.contains_key("projects_only") {
        return Ok(Json(json!({"projects":projects,"items":[],"records":[]})));
    }
    let items: Vec<Value> = sqlx::query_scalar(include_str!("intelligence/inbox.sql"))
        .bind(&a.selected)
        .bind(a.scope(None))
        .bind(q.get("project_id"))
        .bind(&a.id)
        .fetch_all(&db)
        .await?;
    let records:Vec<Value>=sqlx::query_scalar("select to_jsonb(r) from project_records r join projects p on p.id=r.project_id
      join project_divisions d on d.project_id=p.id and d.tenant_id=r.tenant_id
      where p.deleted_at is null and d.tenant_id=any($1) and d.owner_id in(select radar_people($2))
      and ($3::text is null or p.id=$3) order by (r.status='open') desc,r.updated_at desc limit 500")
      .bind(&a.selected).bind(a.scope(None)).bind(q.get("project_id")).fetch_all(&db).await?;
    Ok(Json(
        json!({"projects":projects,"items":items,"records":records}),
    ))
}

async fn manual(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    let t = a.tenant(&v)?;
    let p = required(&v, "project_id", 64)?;
    let mut tx = db.begin().await?;
    let base = scope(&mut tx, &a, &t, p, true).await?;
    let draft = review::validate(&v)?;
    let key = id();
    sqlx::query("insert into source_events(id,tenant_id,project_id,owner_id,source,conversation,external_id,revision,sender,body,occurred_at,ingested_at,baseline,state,available_at)
       values($1,$2,$3,$4,'manual',$4,$1,1,$4,$5,$6,$6,$7,'processed',$6)")
       .bind(&key).bind(&t).bind(p).bind(&a.id).bind(draft["summary"].as_str()).bind(now()).bind(base).execute(&mut *tx).await?;
    propose(&mut tx, &key, &[key.clone()], &draft).await?;
    tx.commit().await?;
    Ok(Json(json!({"ok":true})))
}

// The existing Google candidate is personal. Reuse its immutable source excerpt, never its AI summary as evidence.
pub(crate) async fn google_source(
    tx: &mut PgConnection,
    a: &Actor,
    key: &str,
    queued: bool,
) -> Result<(String, String, String), Error> {
    let (p,kind,external,title,excerpt,sender,day):(String,String,String,String,Option<String>,Option<String>,String)=
    sqlx::query_as("select match_id,source_kind,source_id,source_title,source_excerpt,source_from,source_date from import_candidates
      where id=$1 and personnel_id=$2 and match_kind='project' and match_id is not null and target in ('activity','project') for update")
      .bind(key).bind(&a.id).fetch_one(&mut *tx).await?;
    let t:String=sqlx::query_scalar("select d.tenant_id from project_divisions d join projects p on p.id=d.project_id
      where p.id=$1 and d.tenant_id=any($2) and d.owner_id in(select radar_people($3)) order by (d.owner_id=$4) desc,(d.tenant_id=p.tenant_id) desc,d.tenant_id limit 1")
       .bind(&p).bind(&a.selected).bind(a.scope(None)).bind(&a.id).fetch_one(&mut *tx).await?;
    let base = scope(tx, a, &t, &p, true).await?;
    let at = activities::date(&day)?
        .and_hms_opt(0, 0, 0)
        .unwrap()
        .and_utc()
        .timestamp_millis();
    let event:String=sqlx::query_scalar("insert into source_events(id,tenant_id,project_id,owner_id,source,conversation,external_id,revision,sender,body,occurred_at,ingested_at,baseline,state,available_at)
      values($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$10,$11,$12,$13,$11)
      on conflict(tenant_id,source,conversation,external_id,revision) do update set id=source_events.id returning id")
      .bind(id()).bind(&t).bind(&p).bind(&a.id).bind(kind).bind(format!("{}:{p}",a.id)).bind(external).bind(sender)
      .bind(format!("{title}\n{}",excerpt.unwrap_or_default())).bind(at).bind(now()).bind(base).bind(if queued{"queued"}else{"processed"}).fetch_one(tx).await?;
    Ok((event, t, p))
}
async fn google_event(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut tx = db.begin().await?;
    let (event, _, _) = google_source(&mut tx, &a, &key, true).await?;
    sqlx::query("update source_events set state='queued',available_at=$2,attempts=0 where id=$1 and state in ('processed','failed') and body is not null and not exists(select from proposal_evidence pe join change_proposals c on c.id=pe.proposal_id where pe.event_id=$1 and c.extraction->>'method' in ('rules','ai'))").bind(event).bind(now()).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(json!({"ok":true})))
}
#[cfg(test)]
pub(crate) use queue::process;
