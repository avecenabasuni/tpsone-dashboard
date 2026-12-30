use crate::*;
use sqlx::PgConnection;
pub(crate) mod comments;
mod files;
mod import;
mod next_steps;
mod renewals;
pub(crate) mod stages;
mod suggestions;
#[cfg(test)]
pub(crate) mod tests;
pub(crate) mod write;

pub fn routes() -> Router<PgPool> {
    next_steps::routes()
        .merge(renewals::routes())
        .route("/projects", get(list).post(write::create))
        .route("/projects/summary", get(summary))
        .route("/projects/participants", get(participants))
        .route("/projects/partner-options", get(write::partner_options))
        .route(
            "/projects/{key}",
            get(detail).patch(write::update).delete(write::remove),
        )
        .route("/projects/link-candidates", get(write::candidates))
        .route("/projects/{key}/leave", post(write::leave))
        .route("/projects/bulk", post(write::bulk))
        .route(
            "/projects/import/preview",
            post(import::preview).layer(axum::extract::DefaultBodyLimit::max(12 * 1024 * 1024)),
        )
        .route(
            "/projects/import/commit",
            post(import::commit).layer(axum::extract::DefaultBodyLimit::max(12 * 1024 * 1024)),
        )
        .route("/projects/{key}/stages", post(stages::create))
        .route(
            "/projects/{key}/stages/{stage}",
            patch(stages::change).delete(stages::remove),
        )
        .route("/projects/{key}/suggestions", get(suggestions::list))
        .route(
            "/projects/{key}/suggestions/{kind}",
            put(suggestions::dismiss),
        )
        .route("/projects/{key}/history", get(comments::history))
        .route(
            "/projects/{key}/comments",
            get(comments::list).post(comments::create),
        )
        .route(
            "/projects/{key}/comments/{comment}",
            patch(comments::change).delete(comments::remove),
        )
        .route(
            "/projects/{key}/attachments",
            get(files::list)
                .post(files::upload)
                .layer(axum::extract::DefaultBodyLimit::max(11 * 1024 * 1024)),
        )
        .route("/projects/{key}/attachments/{file}", delete(files::remove))
        .route(
            "/projects/{key}/attachments/{file}/download",
            get(files::download),
        )
}

fn conflict(msg: &'static str) -> Error {
    Error(409, "conflict", msg, None)
}
fn field<'a>(v: &'a Value, key: &str) -> Result<&'a str, Error> {
    v[key]
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 64)
        .ok_or_else(|| Error::field(key, "Pilihan tidak valid."))
}
fn today() -> String {
    (chrono::Utc::now() + chrono::Duration::hours(7))
        .date_naive()
        .to_string()
}
fn date(s: &str) -> Result<(), Error> {
    crate::activities::date(s).map(|_| ())
}

async fn views(
    conn: &mut PgConnection,
    a: &Actor,
    key: Option<&str>,
    q: Value,
    page: i64,
    size: i64,
) -> Result<Value, Error> {
    let access: Vec<_> = a.access.iter().filter_map(|v| v["id"].as_str()).collect();
    let mut editable = a.subs.clone();
    editable.push(a.id.clone());
    let mut res: Value = sqlx::query_scalar(concat!(
        include_str!("projects/filter.sql"),
        include_str!("projects/read.sql")
    ))
    .bind(&a.selected)
    .bind(a.scope(None))
    .bind(q)
    .bind(key)
    .bind(access)
    .bind(editable)
    .bind(a.admin)
    .bind(size)
    .bind((page - 1) * size)
    .fetch_one(conn)
    .await?;
    res["page"] = json!(page);
    res["page_size"] = json!(size);
    Ok(res)
}

async fn one(conn: &mut PgConnection, a: &Actor, key: &str) -> Result<Value, Error> {
    let mut v = views(conn, a, Some(key), json!({}), 1, 1).await?;
    if v["total"] == 0 {
        return Err(Error::missing());
    }
    Ok(v["items"][0].take())
}

// Serialise mutations of a deal and recheck visibility after acquiring its lock.
async fn lock(conn: &mut PgConnection, a: &Actor, key: &str, edit: bool) -> Result<Value, Error> {
    sqlx::query_scalar::<_,String>("select id from projects where id=$1 and deleted_at is null and exists(select from project_divisions d where d.project_id=$1 and d.tenant_id=any($2) and d.owner_id IN (SELECT radar_people($3))) for update")
 .bind(key).bind(&a.selected).bind(a.scope(None)).fetch_one(&mut *conn).await?;
    let v = one(conn, a, key).await?;
    if edit && v["can_edit"] != true {
        return Err(Error::forbidden());
    }
    Ok(v)
}

pub(crate) async fn detail(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut conn = db.acquire().await?;
    Ok(Json(one(&mut conn, &a, &key).await?))
}

pub(crate) async fn list(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let num = |key: &str, default: i64, max: i64| -> Result<i64, Error> {
        match q.get(key) {
            None => Ok(default),
            Some(v) => v
                .parse::<i64>()
                .ok()
                .filter(|n| (1..=max).contains(n))
                .ok_or(Error::field(key, "Nilai tidak valid.")),
        }
    };
    let page = num("page", 1, i32::MAX.into())?;
    let size = num("page_size", 50, 100)?;
    let query = filters(&q)?;
    let mut conn = db.acquire().await?;
    Ok(Json(views(&mut conn, &a, None, query, page, size).await?))
}

/// Include partners already visible on a readable deal, never the other team's roster.
async fn participants(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    let rows = sqlx::query_scalar::<_, Value>(
        "SELECT jsonb_build_object('division',t.division,'id',o.id,'short_name',o.short_name)
         FROM projects p JOIN project_divisions d ON d.project_id=p.id
         JOIN tenants t ON t.id=d.tenant_id JOIN personnel o ON o.id=d.owner_id
         WHERE p.deleted_at IS NULL AND EXISTS (
             SELECT FROM project_divisions v WHERE v.project_id=p.id
             AND v.tenant_id=ANY($1) AND v.owner_id IN (SELECT radar_people($2)))
         GROUP BY t.division,o.id ORDER BY o.short_name,o.id,t.division",
    )
    .bind(&a.selected)
    .bind(a.scope(None))
    .fetch_all(&db)
    .await?;
    Ok(Json(json!(rows)))
}

/// Status and product totals of every deal that matches the Funnel filters.
async fn summary(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let year: i64 = today()[..4].parse().expect("today() starts with a year");
    let data = sqlx::query_scalar(concat!(
        include_str!("projects/filter.sql"),
        include_str!("projects/summary.sql")
    ))
    .bind(&a.selected)
    .bind(a.scope(None))
    .bind(filters(&q)?)
    .bind(None::<String>)
    .bind(year)
    .fetch_one(&db)
    .await?;
    Ok(Json(data))
}

fn filters(q: &Params) -> Result<Value, Error> {
    for (key, allowed) in [
        (
            "sort",
            &[
                "updated_desc",
                "created_desc",
                "customer_asc",
                "deal_value_idr_desc",
                "deal_value_usd_desc",
                "stale_desc",
            ][..],
        ),
        ("status", &["open", "closed", "needs_update"]),
        ("shared", &["1"]),
        ("stage", stages::KEYS),
        ("funnel_status", stages::STATUSES),
        ("deal_type", &["new", "renewal"]),
        (
            "focus",
            &[
                "overdue",
                "no_deal_reg",
                "license",
                "poc",
                "no_value",
                "no_target_close",
                "no_deal_type",
                "no_distributor",
            ],
        ),
        ("team", &["ps", "tps"]),
    ] {
        if q.get(key).is_some_and(|v| !allowed.contains(&v.as_str())) {
            return Err(Error::field(key, "Filter tidak valid."));
        }
    }
    let quarters = ["target_quarter", "closed_quarter", "poc_quarter"];
    if quarters.iter().filter_map(|key| q.get(*key)).any(|v| {
        !matches!(
            v.as_bytes(),
            [
                b'0'..=b'9',
                b'0'..=b'9',
                b'0'..=b'9',
                b'0'..=b'9',
                b'-',
                b'Q',
                b'1'..=b'4'
            ]
        )
    }) {
        return Err(Error::bad("Kuartal tidak valid."));
    }
    let mut query = json!(q);
    if let Some(term) = q.get("q") {
        if term.chars().count() > 200 {
            return Err(Error::bad("Pencarian terlalu panjang."));
        }
        query["q"] = json!(crate::catalog::normalize(term));
        query["project_q"] = json!(term.trim().to_lowercase());
    }
    Ok(query)
}
