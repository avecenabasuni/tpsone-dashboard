use super::*;

pub(super) async fn inbox(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let projects:Vec<Value>=sqlx::query_scalar("select jsonb_build_object('id',p.id,'tenant_id',d.tenant_id,
    'customer',c.name,'project_name',p.project_name,'origin',p.tenant_id=d.tenant_id,
    'products',(select jsonb_agg(pr.name) from project_products pp join products pr on pr.id=pp.product_id where pp.project_id=p.id and pp.tenant_id=d.tenant_id),
    'label',concat(c.name,case when p.project_name is not null then concat(' (',p.project_name,')') else '' end,' #',left(p.id,8),', ',u.short_name,' (',t.name,')'),'can_edit',$3 or d.owner_id=$4 or d.owner_id=any($5))
    from projects p join customers c on c.id=p.customer_id join project_divisions d on d.project_id=p.id
    join personnel u on u.id=d.owner_id join tenants t on t.id=d.tenant_id
    where p.deleted_at is null and d.tenant_id=any($1) and d.owner_id in(select radar_people($2)) order by c.name,p.id")
    .bind(&a.selected).bind(a.scope(None)).bind(a.admin).bind(&a.id).bind(&a.subs).fetch_all(&db).await?;
    if q.contains_key("projects_only") {
        return Ok(Json(json!({"projects":projects,"items":[],"records":[]})));
    }
    let limit = q
        .get("limit")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(50)
        .clamp(1, 100);
    let offset = q
        .get("offset")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0)
        .max(0);
    let mut items: Vec<Value> = sqlx::query_scalar(include_str!("inbox.sql"))
        .bind(&a.selected)
        .bind(a.scope(None))
        .bind(q.get("project_id"))
        .bind(&a.id)
        .bind(q.get("status"))
        .bind(q.get("source"))
        .bind(q.get("kind"))
        .bind(limit + 1)
        .bind(offset)
        .fetch_all(&db)
        .await?;
    let has_more = items.len() > limit as usize;
    items.truncate(limit as usize);
    association::enrich(&db, &a, &mut items).await?;
    let record_offset = q
        .get("record_offset")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0)
        .max(0);
    let mut timeline_records: Vec<Value> = sqlx::query_scalar(
        "select to_jsonb(r)||jsonb_build_object('automatic',exists(select from change_proposals cp
        where cp.result_id=r.id and cp.status='applied' and cp.automatic)) from project_records r join projects p on p.id=r.project_id
      join project_divisions d on d.project_id=p.id and d.tenant_id=r.tenant_id
      where p.deleted_at is null and d.tenant_id=any($1) and d.owner_id in(select radar_people($2))
      and ($3::text is null or p.id=$3) order by r.updated_at desc,r.id desc limit 51 offset $4",
    )
    .bind(&a.selected)
    .bind(a.scope(None))
    .bind(q.get("project_id"))
    .bind(record_offset)
    .fetch_all(&db)
    .await?;
    let records_has_more = timeline_records.len() > 50;
    timeline_records.truncate(50);
    let open_records: Vec<Value> = sqlx::query_scalar(
        "select to_jsonb(r)||jsonb_build_object('automatic',exists(select from change_proposals cp
        where cp.result_id=r.id and cp.status='applied' and cp.automatic)) from project_records r join projects p on p.id=r.project_id
      join project_divisions d on d.project_id=p.id and d.tenant_id=r.tenant_id
      where p.deleted_at is null and d.tenant_id=any($1) and d.owner_id in(select radar_people($2))
      and ($3::text is null or p.id=$3) and r.status='open' order by r.updated_at desc,r.id desc",
    )
    .bind(&a.selected)
    .bind(a.scope(None))
    .bind(q.get("project_id"))
    .fetch_all(&db)
    .await?;
    let latest_record_at: Option<i64> = sqlx::query_scalar(
        "select max(r.updated_at) from project_records r join projects p on p.id=r.project_id
      join project_divisions d on d.project_id=p.id and d.tenant_id=r.tenant_id
      where p.deleted_at is null and d.tenant_id=any($1) and d.owner_id in(select radar_people($2))
      and ($3::text is null or p.id=$3)",
    )
    .bind(&a.selected)
    .bind(a.scope(None))
    .bind(q.get("project_id"))
    .fetch_one(&db)
    .await?;
    let latest_activity_at: Option<i64> = sqlx::query_scalar(
        "select max(a.updated_at) from activities a
        join project_divisions d on d.project_id=a.project_id and d.tenant_id=a.tenant_id
        where a.project_id=$3 and d.tenant_id=any($1) and d.owner_id in(select radar_people($2))
        and a.personnel_id in(select radar_people($2))",
    )
    .bind(&a.selected)
    .bind(a.scope(None))
    .bind(q.get("project_id"))
    .fetch_one(&db)
    .await?;
    let pending_count: i64 = sqlx::query_scalar("select count(*) from change_proposals c join projects p on p.id=c.project_id
      join project_divisions d on d.project_id=p.id and d.tenant_id=c.tenant_id
      where p.deleted_at is null and d.tenant_id=any($1) and d.owner_id in(select radar_people($2))
      and ($3::text is null or p.id=$3) and (c.owner_id is null or c.owner_id=$4) and (c.status in ('pending','conflict') OR (c.automatic AND c.reconciliation))")
      .bind(&a.selected).bind(a.scope(None)).bind(q.get("project_id")).bind(&a.id).fetch_one(&db).await?;
    let daily: Option<Value> = if q.contains_key("project_id") {
        Some(
            sqlx::query_scalar(include_str!("daily.sql"))
                .bind(&a.selected)
                .bind(a.scope(None))
                .bind(q.get("project_id"))
                .bind(&a.id)
                .fetch_one(&db)
                .await?,
        )
    } else {
        None
    };
    let mut records = open_records.clone();
    records.extend(
        timeline_records
            .iter()
            .filter(|r| r["status"] != "open")
            .cloned(),
    );
    Ok(Json(
        json!({"projects":projects,"items":items,"records":records,"open_records":open_records,
        "latest_activity_at":latest_activity_at,"latest_record_at":latest_record_at,"timeline_records":timeline_records,"records_has_more":records_has_more,"pending_count":pending_count,"has_more":has_more,"daily":daily}),
    ))
}
