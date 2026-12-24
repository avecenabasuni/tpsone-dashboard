use super::*;

const VIEW:&str="SELECT jsonb_build_object('id',t.id,'name',t.name,'division',t.division,
    'status',t.status,'archived_at',t.archived_at,
    'active_member_count',(SELECT count(*) FROM tenant_members m WHERE m.tenant_id=t.id AND m.active))
    FROM tenants t WHERE ($1::text IS NULL OR t.id=$1) ORDER BY lower(t.name),t.id";

pub(super) async fn view(db: &mut PgConnection, key: &str) -> Result<Value, Error> {
    Ok(sqlx::query_scalar(VIEW).bind(key).fetch_one(db).await?)
}

pub(super) async fn list(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    require_admin(&a)?;
    let rows: Vec<Value> = sqlx::query_scalar(VIEW)
        .bind(None::<String>)
        .fetch_all(&db)
        .await?;
    Ok(Json(json!(rows)))
}

fn division<'a>(body: &'a Value, fallback: &'a str) -> Result<&'a str, Error> {
    match body.get("division") {
        None => Ok(fallback),
        Some(v) => v
            .as_str()
            .filter(|d| matches!(*d, "tps" | "ps" | session::MARKETING))
            .ok_or_else(|| Error::field("division", "Divisi harus TPS, PS, atau Marketing.")),
    }
}

fn write_error(e: sqlx::Error) -> Error {
    if e.as_database_error()
        .is_some_and(|e| e.is_unique_violation())
    {
        let msg = "Nama tim sudah dipakai.";
        return Error(409, "conflict", msg, Some(json!({"name":msg})));
    }
    e.into()
}

pub(super) async fn create(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    let mut tx = admin_tx(&db, &a).await?;
    let key = format!("tnt_{}", id());
    let name = required(&v, "name", 60)?;
    let div = division(&v, "tps")?;
    sqlx::query("INSERT INTO tenants(id,name,division,created_by,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$5)")
        .bind(&key).bind(name).bind(div).bind(&a.id).bind(now()).execute(&mut *tx).await.map_err(write_error)?;
    audit(
        &mut tx,
        &a,
        Some(&key),
        "tenant",
        &key,
        "create",
        json!({"after":{"name":name,"division":div,"status":"active"}}),
    )
    .await?;
    let item = view(&mut tx, &key).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(item)))
}

pub(super) async fn rename(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let mut tx = admin_tx(&db, &a).await?;
    let old = view(&mut tx, &key).await?;
    let name = required(&v, "name", 60)?;
    let div = division(&v, old["division"].as_str().unwrap())?;
    if old["division"] != div {
        same_kind_of_work(&mut tx, &key, div).await?;
    }
    if let Some(diff) = changes(&old, &json!({"name":name,"division":div})) {
        sqlx::query("UPDATE tenants SET name=$2,division=$3,updated_at=$4 WHERE id=$1")
            .bind(&key)
            .bind(name)
            .bind(div)
            .bind(now())
            .execute(&mut *tx)
            .await
            .map_err(write_error)?;
        audit(&mut tx, &a, Some(&key), "tenant", &key, "update", diff).await?;
    }
    let item = view(&mut tx, &key).await?;
    tx.commit().await?;
    Ok(Json(item))
}

/// Marketing has KPIs and no deals, TPS and PS the other way around. Changing a team that already has
/// data would leave that data without a page to open it from.
async fn same_kind_of_work(db: &mut PgConnection, key: &str, division: &str) -> Result<(), Error> {
    let (deals, kpis): (bool, bool) = sqlx::query_as(
        "SELECT EXISTS(SELECT FROM project_divisions WHERE tenant_id=$1),EXISTS(SELECT FROM kpi_items WHERE tenant_id=$1)",
    )
    .bind(key)
    .fetch_one(db)
    .await?;
    if division == session::MARKETING && deals {
        return Err(Error::field(
            "division",
            "Tim ini masih punya deal, jadi tidak bisa menjadi Marketing.",
        ));
    }
    if division != session::MARKETING && kpis {
        return Err(Error::field(
            "division",
            "Tim ini punya Hoshin Plan Marketing, jadi divisinya tidak bisa diganti.",
        ));
    }
    Ok(())
}

async fn deactivations(db: &mut PgConnection, key: &str) -> Result<Vec<Value>, Error> {
    Ok(sqlx::query_scalar("SELECT jsonb_build_object(
        'personnel',jsonb_build_object('id',p.id,'full_name',p.full_name,'short_name',p.short_name),
        'active_in',jsonb_build_object('id',other.id,'name',other.name),
        'open_projects',(SELECT count(*) FROM projects j JOIN project_divisions d ON d.project_id=j.id
             WHERE d.tenant_id=$1 AND d.owner_id=p.id AND NOT j.is_closed AND j.deleted_at IS NULL))
        FROM tenant_members m JOIN personnel p ON p.id=m.personnel_id
        CROSS JOIN LATERAL (
            SELECT t.id,t.name FROM tenant_members om JOIN tenants t ON t.id=om.tenant_id
            WHERE om.active AND om.personnel_id=m.personnel_id AND t.status='active' AND t.id<>$1
            ORDER BY t.name,t.id LIMIT 1
        ) other
        WHERE m.tenant_id=$1 AND m.active AND p.role='staff'
        ORDER BY p.full_name,p.id").bind(key).fetch_all(db).await?)
}

pub(super) async fn preview_reactivation(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    require_admin(&a)?;
    let mut conn = db.acquire().await?;
    let team = view(&mut conn, &key).await?;
    let rows = deactivations(&mut conn, &key).await?;
    Ok(Json(
        json!({"tenant":{"id":key,"name":team["name"],"status":team["status"]},"deactivations":rows}),
    ))
}

pub(super) async fn archive(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    set_status(&db, &a, &key, "archived").await
}
pub(super) async fn reactivate(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    set_status(&db, &a, &key, "active").await
}

async fn set_status(db: &PgPool, a: &Actor, key: &str, status: &str) -> Reply {
    let mut tx = admin_tx(db, a).await?;
    let old = view(&mut tx, key).await?;
    if old["status"] == status {
        return Ok(Json(old));
    }
    let stamp = now();
    let archived = (status == "archived").then_some(stamp);
    let mut diff =
        json!({"before":{"status":old["status"]},"after":{"status":status,"archived_at":archived}});
    if status == "active" {
        let rows = deactivations(&mut tx, key).await?;
        let mut ids = vec![];
        for row in &rows {
            let pid = row["personnel"]["id"].as_str().unwrap();
            members::release(&mut tx, a, key, pid, None).await?;
            ids.push(pid);
        }
        diff["deactivated_count"] = json!(ids.len());
        diff["deactivated_personnel_ids"] = json!(ids);
    }
    sqlx::query("UPDATE tenants SET status=$2,archived_at=$3,updated_at=$4 WHERE id=$1")
        .bind(key)
        .bind(status)
        .bind(archived)
        .bind(stamp)
        .execute(&mut *tx)
        .await?;
    audit(&mut tx, a, Some(key), "tenant", key, "update", diff).await?;
    let item = view(&mut tx, key).await?;
    tx.commit().await?;
    Ok(Json(item))
}

pub(super) async fn preview_delete(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    require_admin(&a)?;
    let item=sqlx::query_scalar("SELECT jsonb_build_object(
        'tenant',jsonb_build_object('id',id,'name',name),'status',status,
        'retention_note','Pemulihan bergantung pada ketersediaan cadangan database.',
        'counts',jsonb_build_object(
            'projects',(SELECT count(*) FROM projects WHERE tenant_id=$1),
            'activities',(SELECT count(*) FROM activities WHERE tenant_id=$1),
            'products',(SELECT count(*) FROM products WHERE tenant_id=$1),
            'memberships',(SELECT count(*) FROM tenant_members WHERE tenant_id=$1),
            'project_stages',(SELECT count(*) FROM project_stages WHERE tenant_id=$1),
            'evidence',(SELECT count(*) FROM evidence WHERE tenant_id=$1),
            'personnel_products',(SELECT count(*) FROM personnel_products WHERE tenant_id=$1),
            'audit_log',(SELECT count(*) FROM audit_log WHERE tenant_id=$1),
            'project_comments',(SELECT count(*) FROM project_comments c JOIN projects j ON j.id=c.project_id WHERE j.tenant_id=$1),
            'project_attachments',(SELECT count(*) FROM project_attachments f JOIN projects j ON j.id=f.project_id WHERE j.tenant_id=$1)
        )||CASE WHEN division='marketing' THEN jsonb_build_object('kpis',
            (SELECT count(*) FROM kpi_items WHERE tenant_id=$1)) ELSE '{}' END
        ) FROM tenants WHERE id=$1").bind(key).fetch_one(&db).await?;
    Ok(Json(item))
}

pub(super) async fn remove(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let mut tx = admin_tx(&db, &a).await?;
    let (name, status): (String, String) =
        sqlx::query_as("SELECT name,status FROM tenants WHERE id=$1 FOR UPDATE")
            .bind(&key)
            .fetch_one(&mut *tx)
            .await?;
    if status != "archived" {
        return Err(conflict("Tim harus diarsip dulu."));
    }
    if v["confirm_name"] != name {
        return Err(Error::field("confirm_name", "Nama tim tidak sama."));
    }
    let cross: bool = sqlx::query_scalar(
        "SELECT EXISTS(
        SELECT 1 FROM products p JOIN project_products l ON l.product_id=p.id
        WHERE p.tenant_id=$1 AND l.tenant_id IS DISTINCT FROM $1
        UNION ALL
        SELECT 1 FROM products p JOIN personnel_products l ON l.product_id=p.id
        WHERE p.tenant_id=$1 AND l.tenant_id IS DISTINCT FROM $1)",
    )
    .bind(&key)
    .fetch_one(&mut *tx)
    .await?;
    if cross {
        return Err(conflict("Data tim ini masih dirujuk tim lain."));
    }
    let mut counts = json!({});
    // project_attachment_bytes follows project_attachments via ON DELETE CASCADE.
    let cleared = sqlx::query(
        "UPDATE certifications SET product_id=NULL,updated_at=$2
        WHERE product_id IN (SELECT id FROM products WHERE tenant_id=$1)",
    )
    .bind(&key)
    .bind(now())
    .execute(&mut *tx)
    .await?;
    counts["certifications_product_cleared"] = json!(cleared.rows_affected());
    for (table, statement) in [
        // kpi_results follows kpi_items via ON DELETE CASCADE.
        ("kpis", "DELETE FROM kpi_items WHERE tenant_id=$1"),
        ("evidence", "DELETE FROM evidence WHERE tenant_id=$1"),
        ("activities", "DELETE FROM activities WHERE tenant_id=$1"),
        (
            "project_stages",
            "DELETE FROM project_stages WHERE tenant_id=$1",
        ),
        (
            "project_products",
            "DELETE FROM project_products WHERE tenant_id=$1",
        ),
        (
            "project_attachments",
            "DELETE FROM project_attachments WHERE project_id IN (SELECT id FROM projects WHERE tenant_id=$1)",
        ),
        (
            "project_comments",
            "DELETE FROM project_comments WHERE project_id IN (SELECT id FROM projects WHERE tenant_id=$1)",
        ),
        ("projects", "DELETE FROM projects WHERE tenant_id=$1"),
        (
            "personnel_products",
            "DELETE FROM personnel_products WHERE tenant_id=$1",
        ),
        ("products", "DELETE FROM products WHERE tenant_id=$1"),
        (
            "personnel_tenant_selections",
            "DELETE FROM personnel_tenant_selections WHERE tenant_id=$1",
        ),
        (
            "tenant_members",
            "DELETE FROM tenant_members WHERE tenant_id=$1",
        ),
        ("audit_log", "DELETE FROM audit_log WHERE tenant_id=$1"),
    ] {
        let result = sqlx::query(statement)
            .bind(&key)
            .execute(&mut *tx)
            .await
            .map_err(|e| {
                if e.as_database_error()
                    .is_some_and(|d| d.is_foreign_key_violation())
                {
                    conflict("Data tim ini masih dirujuk tim lain.")
                } else {
                    e.into()
                }
            })?;
        counts[table] = json!(result.rows_affected());
    }
    sqlx::query("DELETE FROM tenants WHERE id=$1")
        .bind(&key)
        .execute(&mut *tx)
        .await?;
    audit(
        &mut tx,
        &a,
        None,
        "tenant",
        &key,
        "delete",
        json!({"tenant_id":key,"name":name,"counts":counts}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"id":key})))
}
