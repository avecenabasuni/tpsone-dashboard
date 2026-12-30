//! Suggestions on one deal. Accepting goes through the normal paths: a renewal is a new deal with
//! `renewal_of`, a stage is added like any other stage.
use super::*;

const KINDS: &[&str] = &["renewal", "next_stage"];

/// What is open for this deal now, plus the deals before and after it in the renewal chain.
pub(super) async fn list(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut conn = db.acquire().await?;
    let p = one(&mut conn, &a, &key).await?;
    Ok(Json(view(&mut conn, &a, &p).await?))
}

async fn view(conn: &mut PgConnection, a: &Actor, p: &Value) -> Result<Value, Error> {
    let key = field(p, "id")?;
    let mut res: Value = sqlx::query_scalar(include_str!("suggestions.sql"))
        .bind(key)
        .bind(a.teams())
        .bind(a.scope(None))
        .fetch_one(&mut *conn)
        .await?;
    let wants_draft = p["can_edit"] == true
        && res["items"]
            .as_array()
            .is_some_and(|items| items.iter().any(|i| i["kind"] == "renewal"));
    res["draft"] = if wants_draft {
        draft(conn, a, p).await?
    } else {
        Value::Null
    };
    Ok(res)
}

/// The renewal as it would be created, taken from the deal that was won. Products come from the
/// catalogue of the team that will own it, so a partner of a shared deal can accept as well.
async fn draft(conn: &mut PgConnection, a: &Actor, p: &Value) -> Result<Value, Error> {
    let divisions = p["divisions"].as_array().map_or(&[][..], Vec::as_slice);
    let mine = |d: &&Value| {
        a.selected.iter().any(|t| d["tenant"]["id"] == t.as_str())
            && d["owner"]["id"].as_str().is_some_and(|o| a.can_edit(o))
    };
    let Some(team) = divisions
        .iter()
        .filter(mine)
        .min_by_key(|d| d["division"] != "ps")
    else {
        return Ok(Value::Null);
    };
    let tenant = field(&team["tenant"], "id")?;
    let owner = field(&team["owner"], "id")?;
    let pids = write::brand_products(&mut *conn, tenant, owner, field(p, "id")?).await?;
    let products: Value = sqlx::query_scalar(
        "select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name),'[]') from products where id=any($1)",
    )
    .bind(&pids)
    .fetch_one(conn)
    .await?;
    // A licence that already ended is closed this month at the earliest.
    let month = p["license_end"]
        .as_str()
        .unwrap_or_default()
        .max(&today())
        .get(..7)
        .map(str::to_owned);
    Ok(json!({
        "renewal_of": p["id"], "tenant": team["tenant"], "owner": team["owner"],
        "customer": p["customer"], "sales_person": p["sales_person"], "sales_division": p["sales_division"],
        "products": products, "deal_type": "renewal", "deal_value": p["deal_value"],
        "deal_currency": p["deal_currency"], "distributor": p["distributor"], "target_close_month": month,
    }))
}

/// Rejects a suggestion for everyone on the deal, or brings rejected ones back.
pub(super) async fn dismiss(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path((key, kind)): Path<(String, String)>,
    Json(v): Json<Value>,
) -> Reply {
    if !KINDS.contains(&kind.as_str()) {
        return Err(Error::missing());
    }
    let dismissed = v["dismissed"]
        .as_bool()
        .ok_or(Error::field("dismissed", "Nilai tidak valid."))?;
    let mut tx = db.begin().await?;
    let p = lock(&mut tx, &a, &key, true).await?;
    let changed: Vec<String> = if dismissed {
        sqlx::query_scalar(
            "insert into suggestion_dismissals(project_id,kind,value,dismissed_by,dismissed_at)
             select distinct $1,$2,case $2 when 'renewal' then due else state end,$3,$4::bigint
             from radar_due(array(select owner_id from project_divisions where project_id=$1))
             where subject=$1 and kind=$2 on conflict do nothing returning value",
        )
        .bind(&key)
        .bind(&kind)
        .bind(&a.id)
        .bind(now())
        .fetch_all(&mut *tx)
        .await?
    } else {
        sqlx::query_scalar(
            "delete from suggestion_dismissals where project_id=$1 and kind=$2 returning value",
        )
        .bind(&key)
        .bind(&kind)
        .fetch_all(&mut *tx)
        .await?
    };
    if !changed.is_empty() {
        audit(
            &mut tx,
            &a,
            Some(field(&p["tenant"], "id")?),
            "project",
            &key,
            "update",
            json!({"suggestion":{"kind":kind,"value":changed,"dismissed":dismissed}}),
        )
        .await?;
    }
    let res = view(&mut tx, &a, &p).await?;
    tx.commit().await?;
    Ok(Json(res))
}

/// Checks the deal a renewal continues, and keeps it locked so two people cannot both renew it.
pub(super) async fn source(
    conn: &mut PgConnection,
    a: &Actor,
    v: &Value,
    customer: &str,
) -> Result<Option<String>, Error> {
    if v.get("renewal_of").is_none_or(Value::is_null) {
        return Ok(None);
    }
    let key = field(v, "renewal_of")?;
    let p = lock(conn, a, key, true).await?;
    if p["funnel_status"] != "won" || p["customer"]["id"] != customer {
        return Err(Error::field(
            "renewal_of",
            "Renewal harus melanjutkan deal Close Won dari customer yang sama.",
        ));
    }
    let taken: bool = sqlx::query_scalar(
        "select exists(select from projects where renewed_from=$1 and deleted_at is null)
            or exists(select from renewal_periods where source_id=$1)",
    )
    .bind(key)
    .fetch_one(conn)
    .await?;
    if taken {
        return Err(conflict("Deal ini sudah punya renewal."));
    }
    Ok(Some(key.to_owned()))
}
