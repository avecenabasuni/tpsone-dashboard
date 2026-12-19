use super::*;

pub(super) const STAFF_PRODUCTS: &str = "Staff wajib memegang minimal 1 produk.";
pub(super) const SINGLE_TEAM: &str =
    "Staff hanya boleh aktif di satu tim. Nonaktifkan keanggotaan lain dulu.";

const MEMBERS:&str="
    SELECT jsonb_build_object(
        'personnel',jsonb_build_object('id',p.id,'email',p.email,'full_name',p.full_name,
            'short_name',p.short_name,'role',p.role,'active',p.active),
        'active',m.active,'is_tenant_admin',m.is_tenant_admin,
        'product_ids',coalesce(items.ids,'[]'),'products',coalesce(items.products,'[]'),
        'created_at',m.created_at,'updated_at',m.updated_at)
    FROM tenant_members m JOIN personnel p ON p.id=m.personnel_id
    CROSS JOIN LATERAL (
        SELECT jsonb_agg(s.id ORDER BY s.name) AS ids,
               jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'color',s.color,'active',s.active)
                         ORDER BY s.name) AS products
        FROM personnel_products l JOIN products s ON s.id=l.product_id
        WHERE l.tenant_id=m.tenant_id AND l.personnel_id=m.personnel_id
    ) items
    WHERE m.tenant_id=$1 AND ($2::text IS NULL OR m.personnel_id=$2)
    ORDER BY p.full_name,p.id";

pub(super) async fn list(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    require_admin(&a)?;
    let mut conn = db.acquire().await?;
    tenants::view(&mut conn, &key).await?;
    let items: Vec<Value> = sqlx::query_scalar(MEMBERS)
        .bind(&key)
        .bind(None::<String>)
        .fetch_all(&mut *conn)
        .await?;
    Ok(Json(json!(items)))
}

pub(super) fn products(v: &Value) -> Result<Vec<String>, Error> {
    let mut ids = vec![];
    if let Some(input) = v.get("product_ids") {
        let values = input
            .as_array()
            .filter(|p| p.len() <= 50)
            .ok_or_else(|| Error::field("product_ids", "Maksimal 50 produk per personnel."))?;
        for value in values {
            let key = value
                .as_str()
                .filter(|p| !p.is_empty())
                .ok_or_else(|| Error::field("product_ids", "ID produk tidak valid."))?;
            if !ids.iter().any(|x| x == key) {
                ids.push(key.to_owned());
            }
        }
    }
    Ok(ids)
}

async fn sync_products(
    db: &mut PgConnection,
    team: &str,
    pid: &str,
    role: &str,
    requested: &[String],
) -> Result<Option<Value>, Error> {
    let held: Vec<String> = sqlx::query_scalar(
        "SELECT product_id FROM personnel_products WHERE tenant_id=$1 AND personnel_id=$2",
    )
    .bind(team)
    .bind(pid)
    .fetch_all(&mut *db)
    .await?;
    let products = sqlx::query_as::<_, (String, bool)>(
        "SELECT id,active FROM products WHERE tenant_id=$1 AND id=ANY($2) FOR SHARE",
    )
    .bind(team)
    .bind(requested)
    .fetch_all(&mut *db)
    .await?;
    if products.len() != requested.len() {
        return Err(Error::field("product_ids", "Produk bukan milik tim ini."));
    }
    if products
        .iter()
        .any(|(key, active)| !*active && !held.contains(key))
    {
        return Err(Error::field(
            "product_ids",
            "Produk nonaktif tidak dapat ditambahkan.",
        ));
    }
    if role == "staff" && !products.iter().any(|(_, active)| *active) {
        return Err(Error::field("product_ids", STAFF_PRODUCTS));
    }
    let added: Vec<_> = requested.iter().filter(|s| !held.contains(s)).collect();
    let removed: Vec<_> = held.iter().filter(|s| !requested.contains(s)).collect();
    if added.is_empty() && removed.is_empty() {
        return Ok(None);
    }
    sqlx::query("DELETE FROM personnel_products WHERE tenant_id=$1 AND personnel_id=$2 AND product_id=ANY($3)")
        .bind(team).bind(pid).bind(&removed).execute(&mut *db).await?;
    sqlx::query(
        "INSERT INTO personnel_products(tenant_id,personnel_id,product_id,assigned_at)
        SELECT $1,$2,product_id,$4 FROM unnest($3::text[]) AS product_id",
    )
    .bind(team)
    .bind(pid)
    .bind(&added)
    .bind(now())
    .execute(&mut *db)
    .await?;
    Ok(Some(
        json!({"product_ids":{"added":added,"removed":removed}}),
    ))
}

pub(super) async fn assign(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(pid): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    if v.get("product_ids").is_none() {
        return Err(Error::field("product_ids", "Daftar produk wajib diisi."));
    }
    let requested = products(&v)?;
    let team = a.tenant(&v)?;
    let mut tx = write_tx(&db).await?;
    let allowed:bool=sqlx::query_scalar("SELECT EXISTS(
        SELECT 1 FROM personnel p LEFT JOIN tenant_members m ON p.id=m.personnel_id AND m.tenant_id=$1 AND m.active
        WHERE p.id=$2 AND p.active AND (p.role='admin' OR (m.active AND
             (p.id=$3 OR m.is_tenant_admin OR p.role IN ('manager','gm')))))")
        .bind(&team).bind(&a.id).bind(&pid).fetch_one(&mut *tx).await?;
    if !allowed {
        return Err(Error::forbidden());
    }
    let role:String=sqlx::query_scalar("SELECT p.role FROM personnel p JOIN tenant_members m ON m.personnel_id=p.id
        JOIN tenants t ON t.id=m.tenant_id WHERE t.status='active' AND m.active AND t.id=$1 AND p.id=$2
        AND ($3 OR p.role<>'admin') FOR UPDATE OF p")
        .bind(&team).bind(&pid).bind(a.admin).fetch_one(&mut *tx).await?;
    if let Some(diff) = sync_products(&mut tx, &team, &pid, &role, &requested).await? {
        sqlx::query("UPDATE personnel SET updated_at=$2 WHERE id=$1")
            .bind(&pid)
            .bind(now())
            .execute(&mut *tx)
            .await?;
        audit(&mut tx, &a, Some(&team), "personnel", &pid, "update", diff).await?;
    }
    tx.commit().await?;
    catalog::person(&db, &a, &pid).await
}

// A later membership update must win even if the clock is unchanged. A
// resignation affecting multiple teams uses the same stamp on every row.
pub(super) async fn stamp(db: &mut PgConnection, pid: &str) -> Result<i64, Error> {
    Ok(sqlx::query_scalar("SELECT greatest($2,coalesce(max(updated_at),0)+1) FROM tenant_members WHERE personnel_id=$1")
        .bind(pid).bind(now()).fetch_one(db).await?)
}

pub(super) async fn release(
    db: &mut PgConnection,
    a: &Actor,
    team: &str,
    pid: &str,
    stamp_override: Option<i64>,
) -> Result<(), Error> {
    let was_admin: bool = sqlx::query_scalar(
        "SELECT is_tenant_admin FROM tenant_members WHERE tenant_id=$1 AND personnel_id=$2",
    )
    .bind(team)
    .bind(pid)
    .fetch_one(&mut *db)
    .await?;
    let updated = if let Some(t) = stamp_override {
        t
    } else {
        stamp(db, pid).await?
    };
    sqlx::query("UPDATE tenant_members SET active=false,is_tenant_admin=false,updated_at=$3 WHERE tenant_id=$1 AND personnel_id=$2")
        .bind(team).bind(pid).bind(updated).execute(&mut *db).await?;
    let released:Vec<String>=sqlx::query_scalar("DELETE FROM personnel_products WHERE tenant_id=$1 AND personnel_id=$2 RETURNING product_id")
        .bind(team).bind(pid).fetch_all(&mut *db).await?;
    audit(db,a,Some(team),"tenant_member",pid,"update",json!({
        "tenant_id":team,"personnel_id":pid,"released_product_ids":released,
        "before":{"active":true,"is_tenant_admin":was_admin},"after":{"active":false,"is_tenant_admin":false}
    })).await
}

pub(super) async fn activate(
    db: &mut PgConnection,
    a: &Actor,
    team: &str,
    pid: &str,
    admin: bool,
    requested: &[String],
) -> Result<(), Error> {
    if tenants::view(db, team).await?["status"] != "active" {
        return Err(conflict("Tim ini diarsip."));
    }
    let (active, role): (bool, String) =
        sqlx::query_as("SELECT active,role FROM personnel WHERE id=$1 FOR UPDATE")
            .bind(pid)
            .fetch_optional(&mut *db)
            .await?
            .ok_or_else(|| Error::field("personnel_id", "Personnel tidak ditemukan."))?;
    if !active {
        return Err(Error::field(
            "personnel_id",
            "Personnel nonaktif tidak dapat ditambahkan ke tim.",
        ));
    }
    let existing: Option<bool> = sqlx::query_scalar(
        "SELECT active FROM tenant_members WHERE tenant_id=$1 AND personnel_id=$2",
    )
    .bind(team)
    .bind(pid)
    .fetch_optional(&mut *db)
    .await?;
    if existing == Some(true) {
        return Err(conflict("Personnel ini sudah anggota aktif tim ini."));
    }
    sync_products(db, team, pid, &role, requested).await?;
    if role == "staff" {
        let elsewhere: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM tenant_members m JOIN tenants t ON t.id=m.tenant_id
            WHERE m.personnel_id=$1 AND m.active AND t.status='active' AND t.id<>$2)",
        )
        .bind(pid)
        .bind(team)
        .fetch_one(&mut *db)
        .await?;
        if elsewhere {
            return Err(conflict(SINGLE_TEAM));
        }
    }
    let updated = stamp(db, pid).await?;
    sqlx::query("INSERT INTO tenant_members(tenant_id,personnel_id,is_tenant_admin,active,created_at,updated_at)
        VALUES($1,$2,$3,true,$4,$5) ON CONFLICT(tenant_id,personnel_id)
        DO UPDATE SET active=true,is_tenant_admin=$3,updated_at=$5")
        .bind(team).bind(pid).bind(admin).bind(now()).bind(updated).execute(&mut *db).await?;
    let mut after = json!({"active":true,"is_tenant_admin":admin,"product_ids":requested});
    let (action, diff) = if existing.is_some() {
        (
            "update",
            json!({"tenant_id":team,"personnel_id":pid,"before":{"active":false},"after":after}),
        )
    } else {
        after["tenant_id"] = json!(team);
        after["personnel_id"] = json!(pid);
        ("create", json!({"after":after}))
    };
    audit(db, a, Some(team), "tenant_member", pid, action, diff).await
}

pub(super) async fn create(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(team): Path<String>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    let mut tx = admin_tx(&db, &a).await?;
    let pid = required(&v, "personnel_id", 64)?;
    activate(
        &mut tx,
        &a,
        &team,
        pid,
        flag(&v, "is_tenant_admin")?.unwrap_or(false),
        &products(&v)?,
    )
    .await?;
    let item = sqlx::query_scalar(MEMBERS)
        .bind(&team)
        .bind(pid)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(item)))
}

pub(super) async fn update(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path((team, pid)): Path<(String, String)>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let mut tx = admin_tx(&db, &a).await?;
    let active = flag(&v, "active")?;
    let admin = flag(&v, "is_tenant_admin")?;
    let requested = products(&v)?;
    let has_products = v.get("product_ids").is_some();
    if active.is_none() && admin.is_none() && !has_products {
        return Err(Error::bad("Tidak ada perubahan yang dikirim."));
    }
    let (was_active,was_admin):(bool,bool)=sqlx::query_as(
        "SELECT active,is_tenant_admin FROM tenant_members WHERE tenant_id=$1 AND personnel_id=$2 FOR UPDATE")
        .bind(&team).bind(&pid).fetch_one(&mut *tx).await?;
    if active == Some(false) {
        if admin == Some(true) {
            return Err(Error::field(
                "is_tenant_admin",
                "Keanggotaan nonaktif tidak bisa menjadi admin tim.",
            ));
        }
        if has_products {
            return Err(Error::field(
                "product_ids",
                "Menonaktifkan keanggotaan melepas semua produk di tim ini.",
            ));
        }
        if was_active {
            let open:bool=sqlx::query_scalar("SELECT EXISTS(
                SELECT 1 FROM project_divisions d JOIN projects p ON p.id=d.project_id
                WHERE d.tenant_id=$1 AND d.owner_id=$2 AND NOT p.is_closed AND p.deleted_at IS NULL)")
                .bind(&team).bind(&pid).fetch_one(&mut *tx).await?;
            if open {
                return Err(conflict(
                    "Masih ada project open. Alihkan dulu lewat ganti pemilik.",
                ));
            }
            release(&mut tx, &a, &team, &pid, None).await?;
        }
    } else if active == Some(true) && !was_active {
        activate(&mut tx, &a, &team, &pid, admin.unwrap_or(false), &requested).await?;
    } else if has_products {
        return Err(Error::field(
            "product_ids",
            "Penugasan produk Anggota aktif diubah lewat PUT /api/personnel/:id/products.",
        ));
    } else if let Some(next) = admin {
        if !was_active {
            return Err(conflict(
                "Keanggotaan nonaktif. Aktifkan dulu keanggotaannya.",
            ));
        }
        if next != was_admin {
            let updated = stamp(&mut tx, &pid).await?;
            sqlx::query("UPDATE tenant_members SET is_tenant_admin=$3,updated_at=$4 WHERE tenant_id=$1 AND personnel_id=$2")
                .bind(&team).bind(&pid).bind(next).bind(updated).execute(&mut *tx).await?;
            audit(&mut tx,&a,Some(&team),"tenant_member",&pid,"update",json!({
                "tenant_id":team,"personnel_id":pid,"before":{"is_tenant_admin":was_admin},"after":{"is_tenant_admin":next}
            })).await?;
        }
    }
    let item = sqlx::query_scalar(MEMBERS)
        .bind(&team)
        .bind(&pid)
        .fetch_one(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(item))
}
