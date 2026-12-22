use crate::*;
use sqlx::PgConnection;

mod members;
pub(crate) mod personnel;
mod tenants;
#[cfg(test)]
mod tests;

pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/tenants", get(tenants::list).post(tenants::create))
        .route(
            "/tenants/{id}",
            patch(tenants::rename).delete(tenants::remove),
        )
        .route("/tenants/{id}/archive", post(tenants::archive))
        .route(
            "/tenants/{id}/reactivation-preview",
            get(tenants::preview_reactivation),
        )
        .route("/tenants/{id}/reactivate", post(tenants::reactivate))
        .route("/tenants/{id}/delete-preview", get(tenants::preview_delete))
        .route(
            "/tenants/{id}/members",
            get(members::list).post(members::create),
        )
        .route(
            "/tenants/{id}/members/{personnel_id}",
            patch(members::update),
        )
        .route("/personnel", post(personnel::create))
        .route("/personnel/{id}", patch(personnel::update))
        .route("/personnel/{id}/products", put(members::assign))
}

fn require_admin(a: &Actor) -> Result<(), Error> {
    if !a.admin {
        return Err(Error::forbidden().fix("Hanya admin yang dapat mengelola tim dan pengguna."));
    }
    Ok(())
}

fn conflict(msg: &'static str) -> Error {
    Error(409, "conflict", msg, None)
}

fn flag(body: &Value, key: &str) -> Result<Option<bool>, Error> {
    body.get(key)
        .map(|v| {
            v.as_bool()
                .ok_or_else(|| Error::field(key, "Harus true atau false."))
        })
        .transpose()
}

// Membership changes, reactivation and role changes share cross-row rules
// (one active team per staff member and at least one active global admin).
// Serialize those infrequent writes and recheck rights after waiting.
pub(crate) async fn write_tx(
    db: &PgPool,
) -> Result<sqlx::Transaction<'static, sqlx::Postgres>, Error> {
    let mut tx = db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext('radar:membership'))")
        .execute(&mut *tx)
        .await?;
    Ok(tx)
}

pub(crate) async fn admin_tx(
    db: &PgPool,
    a: &Actor,
) -> Result<sqlx::Transaction<'static, sqlx::Postgres>, Error> {
    require_admin(a)?;
    let mut tx = write_tx(db).await?;
    let active: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM personnel WHERE id=$1 AND active AND role='admin')",
    )
    .bind(&a.id)
    .fetch_one(&mut *tx)
    .await?;
    if !active {
        return Err(Error::forbidden());
    }
    Ok(tx)
}

fn changes(old: &Value, new: &Value) -> Option<Value> {
    let mut before = json!({});
    let mut after = json!({});
    for (key, v) in new.as_object()? {
        if old[key] != *v {
            before[key] = old[key].clone();
            after[key] = v.clone();
        }
    }
    (!after.as_object()?.is_empty()).then(|| json!({"before":before,"after":after}))
}
