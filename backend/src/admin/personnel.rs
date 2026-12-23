use super::*;

pub(crate) fn validate(v: &Value, create: bool) -> Result<Value, Error> {
    let mut out = json!({});
    for (k, max) in [("full_name", 120), ("short_name", 40), ("title", 120)] {
        if k == "title" && (v[k].is_null() || v[k].as_str().is_some_and(|s| s.trim().is_empty())) {
            if create || v.get(k).is_some() {
                out[k] = Value::Null
            }
        } else if create || v.get(k).is_some() {
            let s = required(v, k, max)?;
            if s.encode_utf16().count() > max
                || s.chars().any(|c| {
                    c.is_control()
                        || matches!(c as u32,
                0xad|0x600..=0x605|0x61c|0x6dd|0x70f|0x890..=0x891|0x8e2|0x180e|
                0x200b..=0x200f|0x2028..=0x202e|0x2060..=0x2064|0x2066..=0x206f|
                0xfeff|0xfff9..=0xfffb|0x110bd|0x110cd|0x13430..=0x1343f|0x1bca0..=0x1bca3|
                0x1d173..=0x1d17a|0xe0001|0xe0020..=0xe007f)
                })
            {
                return Err(Error::field(k, "Nama atau jabatan tidak valid."));
            }
            out[k] = json!(s);
        }
    }
    if create || v.get("email").is_some() {
        let email = required(v, "email", 254)?.to_lowercase();
        if !email
            .strip_suffix("@berca.co.id")
            .is_some_and(|s| !s.is_empty() && !s.contains('@') && !s.contains(char::is_whitespace))
        {
            return Err(Error::field(
                "email",
                "Email harus berakhiran @berca.co.id.",
            ));
        }
        out["email"] = json!(email);
    }
    if create || v.get("role").is_some() {
        if !matches!(
            v["role"].as_str(),
            Some("staff" | "spv" | "manager" | "gm" | "admin")
        ) {
            return Err(Error::field(
                "role",
                "Role harus staff, spv, manager, gm, atau admin.",
            ));
        }
        out["role"] = v["role"].clone();
    }
    if create || v.get("supervisor_id").is_some() {
        out["supervisor_id"] = if v["supervisor_id"].is_null() {
            Value::Null
        } else {
            json!(required(v, "supervisor_id", 64)?)
        };
    }
    if create {
        out["active"] = json!(true);
    } else {
        if let Some(active) = flag(v, "active")? {
            out["active"] = json!(active)
        }
        if v.get("product_ids").is_some() {
            return Err(Error::field(
                "product_ids",
                "Penugasan produk diubah lewat PUT /api/personnel/:id/products.",
            ));
        }
        if out == json!({}) {
            return Err(Error::bad("Tidak ada perubahan yang dikirim."));
        }
    }
    Ok(out)
}

fn supervises(supervisor: &str, worker: &str) -> bool {
    let levels = ["staff", "spv", "manager", "gm"];
    let rank = |role: &str| levels.iter().position(|s| *s == role);
    rank(supervisor)
        .zip(rank(worker))
        .is_some_and(|(a, b)| a > b)
}

async fn check_org(
    db: &mut PgConnection,
    pid: &str,
    role: &str,
    boss: Option<&str>,
) -> Result<(), Error> {
    if let Some(key) = boss {
        let valid:Option<String>=sqlx::query_scalar("WITH RECURSIVE reports(id) AS (
            SELECT $1::text UNION SELECT p.id FROM personnel p JOIN reports r ON p.supervisor_id=r.id)
            SELECT role FROM personnel WHERE id=$2 AND active AND id NOT IN (SELECT id FROM reports)")
            .bind(pid).bind(key).fetch_optional(&mut *db).await?;
        if !valid.is_some_and(|r| supervises(&r, role)) {
            return Err(Error::field(
                "supervisor_id",
                "Atasan harus aktif, berjenjang lebih tinggi, dan bukan admin atau bawahan.",
            ));
        }
    }
    let reports: Vec<String> =
        sqlx::query_scalar("SELECT role FROM personnel WHERE supervisor_id=$1")
            .bind(pid)
            .fetch_all(db)
            .await?;
    if reports.iter().any(|r| !supervises(role, r)) {
        return Err(Error::field(
            "role",
            "Pindahkan bawahan langsungnya ke atasan lain dulu.",
        ));
    }
    Ok(())
}

fn email_taken(e: sqlx::Error) -> Error {
    if e.as_database_error()
        .is_some_and(|d| d.is_unique_violation())
    {
        return Error(
            409,
            "conflict",
            "Email sudah terdaftar sebagai personnel.",
            Some(json!({"email":"Email sudah terdaftar."})),
        );
    }
    e.into()
}

async fn save_whatsapp(
    db: &mut PgConnection,
    a: &Actor,
    pid: &str,
    v: &Value,
) -> Result<(), Error> {
    let Some(raw) = v.get("whatsapp_number") else {
        return Ok(());
    };
    let invalid = || {
        Error::field(
            "whatsapp_number",
            "Gunakan nomor HP seperti 081234567890 atau +6281234567890.",
        )
    };
    let value = if raw.is_null() {
        ""
    } else {
        raw.as_str().ok_or_else(invalid)?.trim()
    };
    let changed = if value.is_empty() {
        sqlx::query("delete from personnel_whatsapp where personnel_id=$1")
            .bind(pid)
            .execute(&mut *db)
            .await?
    } else {
        if value.len() > 32 || value.contains('@') {
            return Err(invalid());
        }
        let phone: Option<String> = sqlx::query_scalar("select radar_wa_phone($1)")
            .bind(value)
            .fetch_one(&mut *db)
            .await?;
        sqlx::query("insert into personnel_whatsapp(personnel_id,phone) values($1,$2)
            on conflict(personnel_id) do update set phone=excluded.phone where personnel_whatsapp.phone<>excluded.phone")
            .bind(pid).bind(phone.ok_or_else(invalid)?).execute(&mut *db).await.map_err(|e| {
                if e.as_database_error().is_some_and(|d| d.is_unique_violation()) {
                    Error::field("whatsapp_number", "Nomor WhatsApp sudah terdaftar pada personnel lain.")
                } else { e.into() }
            })?
    };
    if changed.rows_affected() > 0 {
        audit(
            db,
            a,
            None,
            "personnel",
            pid,
            "update",
            json!({"whatsapp_number_changed":true}),
        )
        .await?;
    }
    Ok(())
}

pub(super) async fn create(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    let mut tx = admin_tx(&db, &a).await?;
    let mut next = validate(&v, true)?;
    let pid = id();
    let role = next["role"].as_str().unwrap();
    let boss = next["supervisor_id"].as_str();
    check_org(&mut tx, &pid, role, boss).await?;
    let products = members::products(&v)?;
    sqlx::query("INSERT INTO personnel(id,email,full_name,short_name,title,role,is_admin,supervisor_id,created_at,updated_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)")
        .bind(&pid).bind(next["email"].as_str()).bind(next["full_name"].as_str()).bind(next["short_name"].as_str())
        .bind(next["title"].as_str()).bind(role).bind(role=="admin").bind(boss).bind(now())
        .execute(&mut *tx).await.map_err(email_taken)?;
    if v.get("tenant_id").is_some() {
        let team = required(&v, "tenant_id", 64)?;
        members::activate(&mut tx, &a, team, &pid, false, &products).await?;
    } else if !products.is_empty() {
        return Err(Error::field(
            "product_ids",
            "Pilih tim dulu sebelum memilih produk.",
        ));
    }
    next["product_ids"] = json!(products);
    audit(
        &mut tx,
        &a,
        None,
        "personnel",
        &pid,
        "create",
        json!({"after":next}),
    )
    .await?;
    save_whatsapp(&mut tx, &a, &pid, &v).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, catalog::person(&db, &a, &pid).await?))
}

async fn check_staff(db: &mut PgConnection, pid: &str) -> Result<(), Error> {
    let (teams,missing):(i64,bool)=sqlx::query_as("SELECT count(*) FILTER (WHERE t.status='active'),
        coalesce(bool_or(NOT EXISTS(SELECT 1 FROM personnel_products pp JOIN products p ON p.id=pp.product_id
            WHERE pp.personnel_id=m.personnel_id AND pp.tenant_id=m.tenant_id AND p.active)),false)
        FROM tenant_members m JOIN tenants t ON t.id=m.tenant_id
        WHERE m.active AND m.personnel_id=$1")
        .bind(pid).fetch_one(db).await?;
    if teams > 1 {
        return Err(conflict(members::SINGLE_TEAM));
    }
    if missing {
        return Err(Error::field("role", members::STAFF_PRODUCTS));
    }
    Ok(())
}

async fn resign(db: &mut PgConnection, a: &Actor, pid: &str) -> Result<(), Error> {
    let stamp = members::stamp(db, pid).await?;
    let teams: Vec<String> =
        sqlx::query_scalar("SELECT tenant_id FROM tenant_members WHERE personnel_id=$1 AND active")
            .bind(pid)
            .fetch_all(&mut *db)
            .await?;
    for team in teams {
        members::release(db, a, &team, pid, Some(stamp)).await?;
    }
    sqlx::query("DELETE FROM personnel_products WHERE personnel_id=$1")
        .bind(pid)
        .execute(db)
        .await?;
    Ok(())
}

pub(super) async fn update(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(pid): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let mut tx = admin_tx(&db, &a).await?;
    let old: Value =
        sqlx::query_scalar("SELECT to_jsonb(p) FROM personnel p WHERE id=$1 FOR UPDATE")
            .bind(&pid)
            .fetch_one(&mut *tx)
            .await?;
    let mut next = old.clone();
    if !(v.get("whatsapp_number").is_some() && v.as_object().is_some_and(|o| o.len() == 1)) {
        for (k, value) in validate(&v, false)?.as_object().unwrap() {
            next[k] = value.clone()
        }
    }
    if next["role"] == "admin" {
        next["supervisor_id"] = Value::Null;
    }
    if !old["user_id"].is_null() && old["email"] != next["email"] {
        return Err(Error(
            409,
            "conflict",
            "Email tidak dapat diubah karena akun sudah tertaut ke login.",
            Some(json!({"email":"Email terkunci setelah akun tertaut."})),
        ));
    }
    if let Some(diff) = changes(&old, &next) {
        let role = next["role"].as_str().unwrap();
        let active = next["active"] == true;
        if old["role"] != role && role == "staff" {
            check_staff(&mut tx, &pid).await?
        }
        if old["role"] != role || old["supervisor_id"] != next["supervisor_id"] {
            check_org(&mut tx, &pid, role, next["supervisor_id"].as_str()).await?;
        }
        if old["role"] == "admin" && old["active"] == true && (role != "admin" || !active) {
            let other: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM personnel WHERE role='admin' AND active AND id<>$1)",
            )
            .bind(&pid)
            .fetch_one(&mut *tx)
            .await?;
            if !other {
                return Err(conflict("Harus tersisa minimal satu admin aktif."));
            }
        }
        sqlx::query(
            "UPDATE personnel SET email=$2,full_name=$3,short_name=$4,title=$5,role=$6,
            is_admin=$7,supervisor_id=$8,active=$9,updated_at=$10 WHERE id=$1",
        )
        .bind(&pid)
        .bind(next["email"].as_str())
        .bind(next["full_name"].as_str())
        .bind(next["short_name"].as_str())
        .bind(next["title"].as_str())
        .bind(role)
        .bind(role == "admin")
        .bind(next["supervisor_id"].as_str())
        .bind(active)
        .bind(now())
        .execute(&mut *tx)
        .await
        .map_err(email_taken)?;
        audit(&mut tx, &a, None, "personnel", &pid, "update", diff).await?;
        if old["active"] == true && !active {
            resign(&mut tx, &a, &pid).await?
        }
    }
    save_whatsapp(&mut tx, &a, &pid, &v).await?;
    tx.commit().await?;
    catalog::person(&db, &a, &pid).await
}
