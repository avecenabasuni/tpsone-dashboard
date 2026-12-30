use super::*;

fn ids(v: &Value, max: usize) -> Result<Vec<String>, Error> {
    let mut out = vec![];
    for id in v
        .as_array()
        .filter(|a| !a.is_empty() && a.len() <= max)
        .ok_or(Error::bad("Jumlah pilihan tidak valid."))?
    {
        let key = id
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 256)
            .ok_or(Error::bad("ID tidak valid."))?
            .to_owned();
        if !out.contains(&key) {
            out.push(key)
        }
    }
    Ok(out)
}
async fn owner(conn: &mut PgConnection, a: &Actor, t: &str, person: &str) -> Result<(), Error> {
    if !a.can_edit(person) || !a.access.iter().any(|v| v["id"] == t) {
        return Err(Error::forbidden());
    }
    if !sqlx::query_scalar::<_,bool>("select exists(select from tenant_members m join personnel o on o.id=m.personnel_id join tenants t on t.id=m.tenant_id where m.tenant_id=$1 and m.personnel_id=$2 and m.active and o.active and o.role='staff' and t.status='active')").bind(t).bind(person).fetch_one(conn).await?{return Err(Error::field("owner_id","Pemilik harus staff aktif tim ini."))}
    Ok(())
}
const PERSON_PRODUCTS_MAX: usize = 50;

/// Every product must be an active one of the deal's team. Those the owner does not hold yet are
/// assigned to them in the same transaction, if the actor may manage that owner (`assign`).
async fn products(
    conn: &mut PgConnection,
    a: &Actor,
    t: &str,
    o: &str,
    pids: &[String],
    assign: bool,
) -> Result<(), Error> {
    if pids.is_empty() {
        return Ok(());
    }
    let found = sqlx::query_scalar::<_, String>(
        "select id from products where tenant_id=$1 and active and id=any($2) for share",
    )
    .bind(t)
    .bind(pids)
    .fetch_all(&mut *conn)
    .await?;
    if found.len() != pids.len() {
        return Err(Error::field(
            "product_ids",
            "Produk harus aktif dan milik tim project.",
        ));
    }
    let missing = pids.len() - held(conn, t, o, Some(pids)).await?.len();
    if missing == 0 {
        return Ok(());
    }
    if !assign {
        return Err(Error::field(
            "product_ids",
            "Produk harus sedang dipegang pemilik project.",
        ));
    }
    hold(conn, a, t, o, pids).await
}
/// Products a person holds in a team, optionally only the given ones.
async fn held(
    conn: &mut PgConnection,
    t: &str,
    o: &str,
    only: Option<&[String]>,
) -> Result<Vec<String>, Error> {
    Ok(sqlx::query_scalar(
        "select product_id from personnel_products where tenant_id=$1 and personnel_id=$2 and ($3::text[] is null or product_id=any($3))",
    )
    .bind(t)
    .bind(o)
    .bind(only)
    .fetch_all(conn)
    .await?)
}
async fn hold(
    conn: &mut PgConnection,
    a: &Actor,
    t: &str,
    o: &str,
    pids: &[String],
) -> Result<(), Error> {
    // Serialises with the assignment in admin/members.rs, so the limit holds.
    sqlx::query("select 1 from personnel where id=$1 for no key update")
        .bind(o)
        .execute(&mut *conn)
        .await?;
    let held = held(conn, t, o, None).await?;
    let added: Vec<&String> = pids.iter().filter(|p| !held.contains(p)).collect();
    if added.is_empty() {
        return Ok(());
    }
    if held.len() + added.len() > PERSON_PRODUCTS_MAX {
        return Err(Error::field(
            "product_ids",
            "Pemilik sudah mencapai batas 50 produk. Lepas produk yang tidak dipakai dulu.",
        ));
    }
    sqlx::query("insert into personnel_products(tenant_id,personnel_id,product_id,assigned_at) select $1,$2,unnest($3::text[]),$4")
        .bind(t)
        .bind(o)
        .bind(&added)
        .bind(now())
        .execute(&mut *conn)
        .await?;
    sqlx::query("update personnel set updated_at=$2 where id=$1")
        .bind(o)
        .bind(now())
        .execute(&mut *conn)
        .await?;
    let changes = json!({"product_ids":{"added":added,"removed":[]}});
    audit(conn, a, Some(t), "personnel", o, "update", changes).await
}
async fn links(conn: &mut PgConnection, key: &str, t: &str, pids: &[String]) -> Result<(), Error> {
    sqlx::query("delete from project_products where project_id=$1 and not(product_id=any($2))")
        .bind(key)
        .bind(pids)
        .execute(&mut *conn)
        .await?;
    sqlx::query("insert into project_products(project_id,tenant_id,product_id) select $1,$2,unnest($3::text[]) on conflict do nothing").bind(key).bind(t).bind(pids).execute(conn).await?;
    Ok(())
}
pub(super) async fn partners(
    conn: &mut PgConnection,
    team: &str,
    person: &str,
    pids: &[String],
) -> Result<Vec<Value>, Error> {
    Ok(sqlx::query_scalar(include_str!("partners.sql"))
        .bind(team)
        .bind(pids)
        .bind(person)
        .fetch_all(conn)
        .await?)
}

pub(super) async fn partner_options(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let v = json!(q);
    let team = a.deal_tenant(&v)?;
    let person = field(&v, "owner_id")?;
    let pids = ids(
        &json!(
            q.get("product_ids")
                .ok_or(Error::bad("Pilih produk."))?
                .split(',')
                .collect::<Vec<_>>()
        ),
        20,
    )?;
    let mut conn = db.acquire().await?;
    owner(&mut conn, &a, &team, person).await?;
    Ok(Json(json!(
        partners(&mut conn, &team, person, &pids).await?
    )))
}

async fn attach(
    conn: &mut PgConnection,
    a: &Actor,
    key: &str,
    origin: &str,
    team: &str,
    person: &str,
) -> Result<(), Error> {
    sqlx::query("insert into project_divisions(project_id,tenant_id,owner_id,joined_by,joined_at) values($1,$2,$3,$4,$5)")
        .bind(key).bind(team).bind(person).bind(&a.id).bind(now()).execute(&mut *conn).await?;
    let changes = json!({"event_id":id(),"division_joined":{"tenant_id":team,"owner_id":person}});
    for t in [origin, team] {
        audit(conn, a, Some(t), "project", key, "update", changes.clone()).await?;
    }
    notifications::tell(conn, a, person, "assigned", key).await?;
    Ok(())
}

async fn pair(
    conn: &mut PgConnection,
    a: &Actor,
    key: &str,
    team: &str,
    person: &str,
    pids: &[String],
    v: &Value,
) -> Result<(), Error> {
    let choices = partners(conn, team, person, pids).await?;
    let selected = match (v.get("partner"), choices.as_slice()) {
        (Some(wanted), _) => choices
            .iter()
            .find(|c| c["tenant_id"] == wanted["tenant_id"] && c["owner_id"] == wanted["owner_id"]),
        (None, [only]) => Some(only),
        _ => None,
    };
    let selected = selected.ok_or_else(|| {
        let message = if choices.is_empty() {
            "Belum ada PIC aktif di divisi pasangan yang memegang semua produk ini. Lengkapi penugasan produk terlebih dahulu."
        } else {
            "Pilih PIC pasangan yang sesuai di form project."
        };
        Error::field("partner", message)
    })?;
    attach(
        conn,
        a,
        key,
        team,
        field(selected, "tenant_id")?,
        field(selected, "owner_id")?,
    )
    .await
}

async fn find(
    conn: &mut PgConnection,
    t: &str,
    c: &str,
    products: &[String],
    person: &str,
    only: Option<&str>,
) -> Result<Vec<Value>, Error> {
    Ok(sqlx::query_scalar("select jsonb_build_object('id',p.id,'project_name',p.project_name,'tenant',jsonb_build_object('id',t.id,'name',t.name),'division',t.division,'owner_short_name',o.short_name,'funnel_status',p.funnel_status,'created_at',p.created_at,'products',jsonb_agg(r.name order by r.name))
 from projects p join personnel o on o.id=p.owner_id join tenants t on t.id=p.tenant_id join project_products pp on pp.project_id=p.id join products r on r.id=pp.product_id
 where t.status='active' and p.deleted_at is null and not p.is_closed and p.customer_id=$2 and ($4::text is null or p.id=$4)
 and t.division<>(select division from tenants where id=$1) and p.owner_id<>$5
 and (not exists(select from project_divisions d where d.project_id=p.id and d.tenant_id<>p.tenant_id)
      or exists(select from project_divisions d where d.project_id=p.id and d.tenant_id=$1 and d.owner_id=$5))
 and radar_product_key(r.name) in (select radar_product_key(name) from products where id=any($3) and tenant_id=$1)
 group by p.id,t.id,o.id order by p.updated_at desc,p.id limit 10").bind(t).bind(c).bind(products).bind(only).bind(person).fetch_all(conn).await?)
}
pub(super) async fn candidates(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let v = json!(q);
    let t = a.deal_tenant(&v)?;
    let pids = ids(
        &json!(
            q.get("product_ids")
                .ok_or(Error::bad("Pilih produk."))?
                .split(',')
                .map(str::trim)
                .collect::<Vec<_>>()
        ),
        20,
    )?;
    let mut conn = db.acquire().await?;
    let person = q.get("owner_id").map(String::as_str).unwrap_or(&a.id);
    if !a.can_edit(person) {
        return Err(Error::forbidden());
    }
    Ok(Json(json!(
        find(
            &mut conn,
            &t,
            field(&v, "customer_id")?,
            &pids,
            person,
            None
        )
        .await?
    )))
}

const SIMPLE: &[&str] = &[
    "project_name",
    "customer_id",
    "owner_id",
    "sales_person_id",
    "sales_division_id",
    "deal_value",
    "deal_currency",
    "bant_budget",
    "bant_authority",
    "bant_need",
    "bant_timeline",
    "poc_start",
    "poc_end",
    "poc_result",
    "notes",
    "deal_type",
    "target_close_month",
    "distributor",
    "deal_reg",
    "license_end",
];
async fn normalize(conn: &mut PgConnection, v: &mut Value, old: &Value) -> Result<(), Error> {
    for k in SIMPLE {
        let Some(x) = v.get_mut(*k) else { continue };
        let bad = || Error::field(k, "Nilai tidak valid.");
        match *k {
            "customer_id" | "owner_id" | "sales_person_id" | "sales_division_id" => {
                if x.is_null() && *k == "sales_division_id" {
                    continue;
                }
                let s = x
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty() && s.chars().count() <= 64)
                    .ok_or_else(bad)?;
                *x = json!(s)
            }
            "deal_value" => {
                if !matches!(x.as_i64(), Some(0..=9_007_199_254_740_991)) {
                    return Err(bad());
                }
            }
            "deal_currency" => {
                if !matches!(x.as_str(), Some("IDR" | "USD")) {
                    return Err(bad());
                }
            }
            k if k.starts_with("bant_") => {
                if !matches!(x.as_i64(), Some(0 | 25)) {
                    return Err(bad());
                }
            }
            _ if x.is_null() => continue,
            "poc_start" | "poc_end" => date(x.as_str().ok_or_else(bad)?)?,
            "license_end" => date(x.as_str().ok_or_else(bad)?).map_err(|_| bad())?,
            "poc_result" => {
                if !matches!(x.as_str(), Some("success" | "failed")) {
                    return Err(bad());
                }
            }
            "deal_type" => {
                if !matches!(x.as_str(), Some("new" | "renewal")) {
                    return Err(bad());
                }
            }
            "target_close_month" => date(&format!("{}-01", x.as_str().ok_or_else(bad)?))?,
            _ => {
                let max = match *k {
                    "notes" => 5000,
                    "project_name" => 200,
                    "distributor" => 100,
                    _ => 60,
                };
                let s = x
                    .as_str()
                    .map(str::trim)
                    .filter(|s| s.chars().count() <= max)
                    .ok_or_else(bad)?;
                *x = if s.is_empty() { Value::Null } else { json!(s) };
            }
        }
    }
    if let (Some(start), Some(end)) = (
        v.get("poc_start").unwrap_or(&old["poc_start"]).as_str(),
        v.get("poc_end").unwrap_or(&old["poc_end"]).as_str(),
    ) && end < start
    {
        return Err(Error::field(
            "poc_end",
            "Tanggal akhir POC tidak boleh lebih awal dari tanggal mulai POC.",
        ));
    }
    if let Some(sales) = v["sales_person_id"].as_str()
        && v.get("sales_division_id").is_none()
        && old["sales_person"]["id"] != sales
    {
        let div: String = sqlx::query_scalar("select division_id from sales_people where id=$1")
            .bind(sales)
            .fetch_optional(conn)
            .await?
            .ok_or(Error::field("sales_person_id", "Sales tidak ditemukan."))?;
        v["sales_division_id"] = json!(div);
    }
    Ok(())
}

// Populate only explicitly allowed fields. Server-owned IDs, tenant and derived state never come from JSON.
async fn save(conn: &mut PgConnection, key: &str, v: &Value) -> Result<(), Error> {
    let vals: serde_json::Map<_, _> = SIMPLE
        .iter()
        .filter_map(|k| v.get(*k).map(|x| (k.to_string(), x.clone())))
        .collect();
    sqlx::query(
        "update projects p set (
            customer_id, owner_id, sales_person_id, sales_division_id, deal_value, deal_currency,
            bant_budget, bant_authority, bant_need, bant_timeline, poc_start, poc_end, poc_result,
            notes, deal_type, target_close_month, distributor, deal_reg, license_end, project_name, updated_at
         ) = (
            select r.customer_id, r.owner_id, r.sales_person_id, r.sales_division_id,
                   r.deal_value, r.deal_currency, r.bant_budget, r.bant_authority, r.bant_need,
                   r.bant_timeline, r.poc_start, r.poc_end, r.poc_result, r.notes, r.deal_type,
                   r.target_close_month, r.distributor, r.deal_reg, r.license_end, r.project_name, $3::bigint
            from jsonb_populate_record(p,$2::jsonb) r
         ) where p.id=$1",
    )
    .bind(key)
    .bind(Value::Object(vals))
    .bind(now())
    .execute(conn)
    .await?;
    Ok(())
}
pub(super) async fn create(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    let mut tx = db.begin().await?;
    let res = insert(&mut tx, &a, v).await?;
    tx.commit().await?;
    Ok((
        if res["joined"] == true {
            StatusCode::OK
        } else {
            StatusCode::CREATED
        },
        Json(res),
    ))
}
pub(crate) async fn insert(
    conn: &mut PgConnection,
    a: &Actor,
    mut v: Value,
) -> Result<Value, Error> {
    let t = a.deal_tenant(&v)?;
    let customer = field(&v, "customer_id")?.to_owned();
    let person = if a.admin || !a.subs.is_empty() {
        field(&v, "owner_id")?.to_owned()
    } else {
        a.id.clone()
    };
    owner(conn, a, &t, &person).await?;
    v["owner_id"] = json!(person);
    let pids = ids(&v["product_ids"], 20)?;
    products(conn, a, &t, &person, &pids, true).await?;
    let renews = suggestions::source(conn, a, &v, &customer).await?;
    let link = if v.get("link").is_some() {
        field(&v, "link")?
    } else {
        "auto"
    };
    // "none" never joins: any shared-deal candidate must be chosen by a person.
    let strict = link == "none";
    if link != "new" {
        // Serialize the candidate check and creation for this customer. Otherwise TPS and PS
        // entering the same opportunity concurrently can both see an empty candidate list.
        sqlx::query("select id from customers where id=$1 for no key update")
            .bind(&customer)
            .execute(&mut *conn)
            .await?;
        let pick = (link != "auto" && !strict).then_some(link);
        let choices = find(conn, &t, &customer, &pids, &person, pick).await?;
        if choices.len() > 1 || (strict && !choices.is_empty()) {
            return Err(Error(
                409,
                "conflict",
                "Pilih deal pasangan atau buat deal terpisah.",
                Some(json!({"link":"link_required"})),
            ));
        }
        if let Some(choice) = choices.first() {
            if renewals::FIELDS.iter().any(|k| v.get(k).is_some()) {
                return Err(conflict(
                    "Tinjau dan tautkan layanan pada deal yang sudah ada.",
                ));
            }
            let key = field(choice, "id")?;
            sqlx::query_scalar::<_,String>("select id from projects where id=$1 and not is_closed and deleted_at is null for update").bind(key).fetch_one(&mut *conn).await?;
            if find(conn, &t, &customer, &pids, &person, Some(key))
                .await?
                .is_empty()
            {
                return Err(conflict("Deal tidak lagi tersedia."));
            }
            let assigned: bool = sqlx::query_scalar(
                "select exists(select from project_divisions where project_id=$1 and tenant_id=$2 and owner_id=$3)",
            ).bind(key).bind(&t).bind(&person).fetch_one(&mut *conn).await?;
            if !assigned {
                let missing:bool = sqlx::query_scalar(
                    "select exists(select from project_products pp join products p on p.id=pp.product_id
                     where pp.project_id=$1 and not exists(select from personnel_products h join products r on r.id=h.product_id
                     where h.tenant_id=$2 and h.personnel_id=$3 and r.active and radar_product_key(r.name)=radar_product_key(p.name)))"
                ).bind(key).bind(&t).bind(&person).fetch_one(&mut *conn).await?;
                if missing {
                    return Err(Error::field(
                        "product_ids",
                        "PIC harus memegang semua produk pada deal.",
                    ));
                }
                attach(conn, a, key, field(&choice["tenant"], "id")?, &t, &person).await?;
            }
            renew(conn, key, renews.as_deref()).await?;
            let mut view = one(conn, a, key).await?;
            view["joined"] = json!(true);
            return Ok(view);
        }
        if link != "auto" && !strict {
            return Err(Error::field(
                "link",
                "Deal yang dipilih tidak bisa digabung lagi.",
            ));
        }
    }
    field(&v, "sales_person_id")?;
    normalize(conn, &mut v, &Value::Null).await?;
    let key = id();
    sqlx::query("insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at) values($1,$2,$3,$4,$5,$6,$6)").bind(&key).bind(&t).bind(&person).bind(customer).bind(&a.id).bind(now()).execute(&mut *conn).await?;
    save(conn, &key, &v).await?;
    links(conn, &key, &t, &pids).await?;
    renew(conn, &key, renews.as_deref()).await?;
    let base = json!({"id":key,"tenant":{"id":t},"stages":[]});
    stages::sync(conn, a, &base, &v).await?;
    let mut audit_input = v.clone();
    if let Some(fields) = audit_input.as_object_mut() {
        fields.retain(|name, _| !renewals::FIELDS.contains(&name.as_str()));
    }
    audit(
        conn,
        a,
        Some(&t),
        "project",
        &key,
        "create",
        json!({"after":audit_input}),
    )
    .await?;
    pair(conn, a, &key, &t, &person, &pids, &v).await?;
    notifications::tell(conn, a, &person, "assigned", &key).await?;
    let mut view = one(conn, a, &key).await?;
    renewals::sync(conn, a, &view, &v).await?;
    if renewals::FIELDS.iter().any(|k| v.get(k).is_some()) {
        view = one(conn, a, &key).await?;
    }
    view["joined"] = json!(false);
    Ok(view)
}
/// Records which deal this one continues. A partner's deal that already continues another one keeps it.
async fn renew(conn: &mut PgConnection, key: &str, source: Option<&str>) -> Result<(), Error> {
    if source.is_none() {
        return Ok(());
    }
    sqlx::query(
        "update projects set renewed_from=$2 where id=$1 and id<>$2 and renewed_from is null",
    )
    .bind(key)
    .bind(source)
    .execute(conn)
    .await?;
    Ok(())
}
pub(crate) async fn modify(
    conn: &mut PgConnection,
    a: &Actor,
    key: &str,
    mut v: Value,
) -> Result<Value, Error> {
    if !SIMPLE
        .iter()
        .chain(["stage_keys", "product_ids", "funnel_status", "partner"].iter())
        .chain(renewals::FIELDS)
        .any(|k| v.get(*k).is_some())
    {
        return Err(Error::bad("Tidak ada perubahan yang dikirim."));
    }
    let p = lock(conn, a, key, true).await?;
    // Compare under the row lock, before changing stages, assignments or services.
    if let Some(revision) = v.get("revision") {
        if !revision.is_u64() {
            return Err(Error::bad("Versi project tidak valid."));
        }
        if revision != &p["revision"] {
            return Err(Error(
                409,
                "project_revision_conflict",
                "Project sudah diperbarui. Salin perubahan Anda, lalu buka kembali project untuk melihat data terbaru.",
                None,
            ));
        }
    }
    let t = field(&p["tenant"], "id")?;
    normalize(conn, &mut v, &p).await?;
    let person = v["owner_id"].as_str().unwrap_or(field(&p["owner"], "id")?);
    if person != p["owner"]["id"] {
        owner(conn, a, t, person).await?;
        if p["divisions"]
            .as_array()
            .unwrap()
            .iter()
            .any(|d| d["is_origin"] == false && d["owner"]["id"] == person)
        {
            return Err(Error::field(
                "owner_id",
                "PIC Technical dan Commercial harus berbeda.",
            ));
        }
    }
    if v.get("partner").is_some() {
        if p["divisions"].as_array().unwrap().len() != 1 {
            return Err(conflict("Kedua PIC sudah ditugaskan. Muat ulang project."));
        }
        let pids = ids(v.get("product_ids").unwrap_or(&p["product_ids"]), 20)?;
        pair(conn, a, key, t, person, &pids, &v).await?;
    }
    let mut changed = SIMPLE.iter().any(|&k| {
        v.get(k).is_some_and(|next| {
            let old = if let Some(name) = k.strip_suffix("_id") {
                &p[name]["id"]
            } else {
                &p[k]
            };
            old != next
        })
    });
    if let Some(pids) = v.get("product_ids") {
        let pids = ids(pids, 20)?;
        let added = pids
            .iter()
            .filter(|k| !p["product_ids"].as_array().unwrap().contains(&json!(k)))
            .cloned()
            .collect::<Vec<_>>();
        // A partner of a shared deal, or an owner who left the team, keeps the assignments as is.
        let assign = match owner(conn, a, t, person).await {
            Err(e) if e.0 >= 500 => return Err(e),
            outcome => outcome.is_ok(),
        };
        products(conn, a, t, person, &added, assign).await?;
        if !added.is_empty()
            && let Some(other) = p["divisions"]
                .as_array()
                .unwrap()
                .iter()
                .find(|d| d["is_origin"] == false)
        {
            let choices = partners(conn, t, person, &added).await?;
            if !choices.iter().any(|c| {
                c["tenant_id"] == other["tenant"]["id"] && c["owner_id"] == other["owner"]["id"]
            }) {
                return Err(Error::field(
                    "product_ids",
                    "PIC pasangan juga harus memegang produk yang ditambahkan.",
                ));
            }
        }
        if !added.is_empty() || pids.len() != p["product_ids"].as_array().unwrap().len() {
            links(conn, key, t, &pids).await?;
            changed = true;
        }
    }
    if changed {
        save(conn, key, &v).await?;
    }
    if v.get("stage_keys").is_some() || v.get("funnel_status").is_some() {
        stages::sync(conn, a, &p, &v).await?
    }
    if person != p["owner"]["id"] {
        notifications::tell(conn, a, person, "assigned", key).await?;
    }
    let mut after = one(conn, a, key).await?;
    if after["license_end"] != p["license_end"] && v.get("renewal_periods").is_none() {
        renewals::correct_license(conn, a, &p, &after).await?;
    }
    renewals::sync(conn, a, &after, &v).await?;
    if renewals::FIELDS.iter().any(|k| v.get(k).is_some())
        || after["renewal_entries"]
            .as_array()
            .is_some_and(|rows| !rows.is_empty())
    {
        after = one(conn, a, key).await?;
    }
    let mut changes = json!({"before":{},"after":{}});
    for k in SIMPLE.iter().chain(["funnel_status"].iter()) {
        let k = *k;
        if k == "funnel_status" && v.get(k).is_none() {
            continue;
        }
        let name = k.strip_suffix("_id").unwrap_or(k);
        let old = &p[name];
        let new = &after[name];
        if old == new {
            continue;
        }
        let raw = |v: &Value| v.get("id").unwrap_or(v).clone();
        changes["before"][k] = raw(old);
        changes["after"][k] = raw(new);
    }
    let old = p["product_ids"].as_array().unwrap();
    let new = after["product_ids"].as_array().unwrap();
    if old != new {
        changes["product_ids"] = json!({"added":new.iter().filter(|x|!old.contains(x)).collect::<Vec<_>>(),"removed":old.iter().filter(|x|!new.contains(x)).collect::<Vec<_>>()});
    }
    if changes["after"] != json!({}) || old != new {
        audit(conn, a, Some(t), "project", key, "update", changes).await?;
    }
    Ok(after)
}
pub(super) async fn update(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let mut tx = db.begin().await?;
    let res = modify(&mut tx, &a, &key, v).await?;
    tx.commit().await?;
    Ok(Json(res))
}
pub(super) async fn remove(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut tx = db.begin().await?;
    let p = lock(&mut tx, &a, &key, false).await?;
    if p["can_delete"] != true {
        return Err(Error::forbidden());
    }
    if sqlx::query_scalar::<_, bool>(
        "select exists(select from renewal_periods where source_id=$1 or successor_id=$1)",
    )
    .bind(&key)
    .fetch_one(&mut *tx)
    .await?
    {
        return Err(conflict("Project masih terkait dengan riwayat layanan."));
    }
    sqlx::query("update projects set deleted_at=$1 where id=$2")
        .bind(now())
        .bind(&key)
        .execute(&mut *tx)
        .await?;
    audit(
        &mut tx,
        &a,
        Some(field(&p["tenant"], "id")?),
        "project",
        &key,
        "delete",
        json!({"snapshot":p}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"id":key})))
}
pub(super) async fn bulk(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    let keys = ids(&v["ids"], 100)?;
    if keys.len() != v["ids"].as_array().unwrap().len()
        || !v["patch"].as_object().is_some_and(|obj| {
            !obj.is_empty()
                && obj.keys().all(|k| {
                    matches!(
                        k.as_str(),
                        "funnel_status"
                            | "deal_type"
                            | "target_close_month"
                            | "distributor"
                            | "deal_reg"
                    )
                })
        })
    {
        return Err(Error::bad("Perubahan tidak valid."));
    }
    let mut items = vec![];
    for k in keys {
        let mut tx = db.begin().await?;
        match modify(&mut tx, &a, &k, v["patch"].clone()).await {
            Ok(_) => {
                tx.commit().await?;
                items.push(json!({"id":k,"ok":true,"error":null}))
            }
            Err(e) => {
                tx.rollback().await?;
                items.push(json!({"id":k,"ok":false,"error":e.2}))
            }
        }
    }
    Ok(Json(json!({"items":items})))
}

/// The deal's products in another team: one per brand, the same spelling first, then one the owner
/// already holds.
pub(super) async fn brand_products(
    conn: &mut PgConnection,
    t: &str,
    person: &str,
    key: &str,
) -> Result<Vec<String>, Error> {
    Ok(sqlx::query_scalar(
        "select distinct on (w.key) r.id
         from (select radar_product_key(x.name) as key,x.name from project_products pr join products x on x.id=pr.product_id where pr.project_id=$3) w
         join products r on r.tenant_id=$1 and r.active and radar_product_key(r.name)=w.key
         left join personnel_products pp on pp.product_id=r.id and pp.personnel_id=$2
         order by w.key,lower(r.name)=lower(w.name) desc,pp.product_id is null,r.name,r.id",
    )
    .bind(t)
    .bind(person)
    .bind(key)
    .fetch_all(conn)
    .await?)
}

// Old clients must not split an opportunity into two single-owner copies.
pub(super) async fn leave() -> Reply {
    Err(conflict(
        "Deal wajib memiliki PIC Technical dan Commercial. Deal tidak bisa dipisah.",
    ))
}
