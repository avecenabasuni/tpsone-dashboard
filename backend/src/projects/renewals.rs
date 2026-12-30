use super::*;
mod funnel;
mod import;
pub(super) use funnel::{correct_license, sync};

const KINDS: &[&str] = &[
    "principal",
    "jsl",
    "license",
    "subscription",
    "managed_services",
    "other",
];

pub(super) const FIELDS: &[&str] = &[
    "renewal_services",
    "renewal_links",
    "renewal_periods",
    "quotation_sent_on",
];

pub(super) fn routes() -> Router<PgPool> {
    Router::new()
        .route("/renewals", get(list).post(create))
        .route("/renewals/import", post(import::run))
        .route("/renewals/report", get(report))
        .route("/renewals/{key}", get(detail).patch(update))
        .route("/renewals/{key}/deal", post(create_deal))
}

async fn report(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let year = q
        .get("year")
        .and_then(|s| s.parse::<i32>().ok())
        .filter(|n| (1900..=2200).contains(n))
        .ok_or(Error::field("year", "Pilih tahun dari 1900 sampai 2200."))?;
    let mut editable = a.subs.clone();
    editable.push(a.id.clone());
    let periods: Vec<Value> = sqlx::query_scalar(concat!(
        include_str!("renewals/scope.sql"),
        include_str!("renewals/report.sql")
    ))
    .bind(&a.selected)
    .bind(a.scope(None))
    .bind(editable)
    .bind(a.admin)
    .bind(None::<&str>)
    .bind(year)
    .fetch_all(&db)
    .await?;
    Ok(Json(json!({"year":year,"items":periods})))
}

async fn read(
    conn: &mut PgConnection,
    a: &Actor,
    key: Option<&str>,
    q: Params,
) -> Result<Value, Error> {
    let (_, limit) = list_search(&q)?;
    query_enum(&q, "sort", &["latest"])?;
    query_enum(&q, "kind", KINDS)?;
    query_enum(
        &q,
        "status",
        &[
            "active",
            "upcoming",
            "renewed",
            "expired",
            "pending",
            "stopped",
            "in_progress",
            "awaiting_date",
        ],
    )?;
    if let Some(month) = q.get("month") {
        date(&format!("{month}-01"))?;
    }
    let page = match q.get("page") {
        None => 1,
        Some(v) => v
            .parse::<i32>()
            .ok()
            .filter(|s| *s > 0)
            .ok_or(Error::field("page", "Halaman tidak valid."))?,
    };
    let mut editable = a.subs.clone();
    editable.push(a.id.clone());
    let mut result: Value = sqlx::query_scalar(concat!(
        include_str!("renewals/scope.sql"),
        include_str!("renewals/read.sql")
    ))
    .bind(&a.selected)
    .bind(a.scope(None))
    .bind(editable)
    .bind(a.admin)
    .bind(key)
    .bind(json!(q))
    .bind(limit as i64)
    .bind(i64::from(page - 1) * limit as i64)
    .fetch_one(conn)
    .await?;
    if key.is_some() {
        if result["total"] == 0 {
            return Err(Error::missing());
        }
        return Ok(result["items"][0].take());
    }
    result["page"] = json!(page);
    result["limit"] = json!(limit);
    Ok(result)
}
async fn list(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let mut conn = db.acquire().await?;
    Ok(Json(read(&mut conn, &a, None, q).await?))
}
async fn detail(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut conn = db.acquire().await?;
    Ok(Json(read(&mut conn, &a, Some(&key), Params::new()).await?))
}

fn valid_amount(v: &Value) -> Result<Option<i64>, Error> {
    match v {
        Value::Null => Ok(None),
        _ => v
            .as_i64()
            .filter(|n| (0..=9_007_199_254_740_991).contains(n))
            .map(Some)
            .ok_or(Error::field("amount", "Nilai layanan tidak valid.")),
    }
}
fn optional<'a>(v: &'a Value, k: &str) -> Result<Option<&'a str>, Error> {
    if v[k].is_null() {
        Ok(None)
    } else {
        field(v, k).map(Some)
    }
}
fn end(v: &Value) -> Result<&str, Error> {
    let day = field(v, "ends_on")?;
    date(day)?;
    Ok(day)
}

fn initial_start<'a>(v: &'a Value, end: &str) -> Result<Option<&'a str>, Error> {
    let start = optional(v, "starts_on")?;
    if let Some(day) = start {
        date(day).map_err(|_| Error::field("starts_on", "Tanggal mulai tidak valid."))?;
        if day > end {
            return Err(Error::field(
                "starts_on",
                "Tanggal mulai tidak boleh setelah tanggal akhir.",
            ));
        }
    }
    Ok(start)
}

fn notes(v: &Value) -> Result<Option<&str>, Error> {
    match &v["notes"] {
        Value::Null => Ok(None),
        Value::String(s) if s.trim().is_empty() => Ok(None),
        Value::String(s) if s.trim().chars().count() <= 2000 => Ok(Some(s.trim())),
        _ => Err(Error::field(
            "notes",
            "Isi catatan maksimal 2.000 karakter.",
        )),
    }
}

async fn event(
    conn: &mut PgConnection,
    a: &Actor,
    key: &str,
    action: &str,
    detail: Value,
) -> Result<(), Error> {
    sqlx::query("with changed as (update renewal_services set revision=revision+1 where id=$1 returning revision)
        insert into renewal_events(service_id,revision,actor_id,happened_at,action,detail)
        select $1,revision,$2,$3,$4,$5 from changed")
        .bind(key).bind(&a.id).bind(now()).bind(action).bind(detail).execute(conn).await?;
    Ok(())
}

async fn check_owner(
    conn: &mut PgConnection,
    a: &Actor,
    t: &str,
    o: &str,
    product: &str,
) -> Result<(), Error> {
    if !a.selected.iter().any(|s| s == t) || !a.can_edit(o) {
        return Err(Error::forbidden());
    }
    let ok: bool = sqlx::query_scalar(
        "select exists(select from tenant_members m
        join tenants t on t.id=m.tenant_id join personnel u on u.id=m.personnel_id
        join products b on b.tenant_id=t.id and b.id=$3
        join personnel_products h on h.product_id=b.id and h.personnel_id=u.id and h.tenant_id=t.id
        where t.id=$1 and t.division='ps' and t.status='active' and u.id=$2
        and m.active and u.active and u.role='staff' and b.active)",
    )
    .bind(t)
    .bind(o)
    .bind(product)
    .fetch_one(conn)
    .await?;
    if !ok {
        return Err(Error::field(
            "product_id",
            "Pilih produk aktif yang dipegang PIC PS.",
        ));
    }
    Ok(())
}

async fn assign(conn: &mut PgConnection, key: &str, v: &Value) -> Result<(), Error> {
    let team = optional(v, "marketing_team_id")?;
    let owner = optional(v, "marketing_owner_id")?;
    if team.is_some() || owner.is_some() {
        let valid:bool=sqlx::query_scalar("select exists(select from tenant_members m
            join tenants t on t.id=m.tenant_id join personnel u on u.id=m.personnel_id
            where m.tenant_id=$1 and m.personnel_id=$2 and t.division='marketing' and t.status='active'
            and m.active and u.active and u.role='staff')")
            .bind(team).bind(owner).fetch_one(&mut *conn).await?;
        if !valid {
            return Err(Error::field(
                "marketing_owner_id",
                "Pilih PIC Marketing aktif beserta timnya.",
            ));
        }
    }
    sqlx::query(
        "update renewal_services set marketing_team_id=$2,marketing_owner_id=$3 where id=$1",
    )
    .bind(key)
    .bind(team)
    .bind(owner)
    .execute(conn)
    .await?;
    Ok(())
}

async fn technical_partner(
    conn: &mut PgConnection,
    team: &str,
    owner: &str,
    product: &str,
    v: &Value,
) -> Result<(), Error> {
    let technical_team = optional(v, "technical_team_id")?;
    let technical_owner = optional(v, "technical_owner_id")?;
    match (technical_team, technical_owner) {
        (None, None) => Ok(()),
        (Some(t), Some(o)) => {
            let options = write::partners(conn, team, owner, &[product.to_owned()]).await?;
            if options
                .iter()
                .any(|p| p["tenant_id"] == t && p["owner_id"] == o)
            {
                Ok(())
            } else {
                Err(Error::field(
                    "technical_owner_id",
                    "Pilih PIC Technical aktif yang memegang produk ini.",
                ))
            }
        }
        _ => Err(Error::field(
            "technical_owner_id",
            "Pilih PIC Technical beserta timnya.",
        )),
    }
}

async fn register(
    conn: &mut PgConnection,
    a: &Actor,
    v: &Value,
    source: Option<&str>,
) -> Result<String, Error> {
    let team = a.tenant(v)?;
    let owner = field(v, "owner_id")?;
    let product = field(v, "product_id")?;
    check_owner(conn, a, &team, owner, product).await?;
    if source.is_none() {
        technical_partner(conn, &team, owner, product, v).await?;
    }
    let kind = v["kind"]
        .as_str()
        .map(str::trim)
        .filter(|kind| KINDS.contains(kind))
        .ok_or(Error::field("kind", "Pilih jenis renewal."))?;
    let day = end(v)?;
    let start = initial_start(v, day)?;
    let currency = optional(v, "currency")?.unwrap_or("IDR");
    if !matches!(currency, "IDR" | "USD") {
        return Err(Error::field("currency", "Pilih IDR atau USD."));
    }
    let key = id();
    sqlx::query("insert into renewal_services(id,tenant_id,owner_id,customer_id,sales_person_id,product_id,kind,contract_number,origin_id,initial_end,revision,notes,technical_team_id,technical_owner_id)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::text::date,0,$11,$12,$13)")
        .bind(&key).bind(&team).bind(owner).bind(field(v,"customer_id")?).bind(optional(v,"sales_person_id")?)
        .bind(product).bind(kind).bind(optional(v,"contract_number")?).bind(source).bind(day)
        .bind(notes(v)?)
        .bind(if source.is_none() { optional(v, "technical_team_id")? } else { None })
        .bind(if source.is_none() { optional(v, "technical_owner_id")? } else { None })
        .execute(&mut *conn).await?;
    sqlx::query("insert into renewal_periods(service_id,seq,starts_on,ends_on,amount,currency,source_id) values($1,1,$2::text::date,$3::text::date,$4,$5,$6)")
        .bind(&key).bind(start).bind(day).bind(valid_amount(&v["amount"])?).bind(currency).bind(source).execute(&mut *conn).await?;
    assign(conn, &key, v).await?;
    event(
        conn,
        a,
        &key,
        "created",
        json!({"starts_on":start,"ends_on":day,"kind":kind,"amount":v["amount"],"currency":currency}),
    )
    .await?;
    Ok(key)
}
async fn create(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    let mut tx = db.begin().await?;
    let key = register(&mut tx, &a, &v, None).await?;
    let res = read(&mut tx, &a, Some(&key), Params::new()).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(res)))
}

// Lock before comparing the revision. Re-read the live PS assignment under the lock.
async fn editable(
    conn: &mut PgConnection,
    a: &Actor,
    key: &str,
    v: &Value,
) -> Result<Value, Error> {
    sqlx::query_scalar::<_, String>(
        "select id from renewal_services where id=$1 and tenant_id=any($2) for update",
    )
    .bind(key)
    .bind(&a.selected)
    .fetch_one(&mut *conn)
    .await?;
    let r:Value=sqlx::query_scalar("select to_jsonb(r) || jsonb_build_object('technical_team_id',s.technical_team_id,'technical_owner_id',s.technical_owner_id) from renewal_register r join renewal_services s on s.id=r.id where r.id=$1 and r.ps_id in (select radar_people($2))")
        .bind(key).bind(a.scope(None)).fetch_one(conn).await?;
    if !a.can_edit(field(&r, "ps_id")?) {
        return Err(Error::forbidden());
    }
    if v["revision"] != r["revision"] {
        return Err(conflict("Layanan berubah. Muat ulang sebelum menyimpan."));
    }
    Ok(r)
}

async fn update(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    let mut tx = db.begin().await?;
    let r = editable(&mut tx, &a, &key, &v).await?;
    let action = field(&v, "action")?;
    let mut change = json!({});
    match action {
        "link" => {
            let project = field(&v, "project_id")?;
            let p = lock(&mut tx, &a, project, true).await?;
            funnel::link(&mut tx, &a, &r, &p, v["full_value"] == true).await?;
            change = json!({"project_id":project});
        }
        "unlink" => {
            if r["successor_id"].is_null() || !r["next_end"].is_null() {
                return Err(conflict("Tautan tidak bisa dilepas."));
            }
            let project = field(&r, "successor_id")?;
            lock(&mut tx, &a, project, true).await?;
            sqlx::query("update renewal_periods set successor_id=null where service_id=$1 and successor_id=$2")
                .bind(&key).bind(project).execute(&mut *tx).await?;
            change = json!({"project_id":project});
        }
        "stop" | "resume" => {
            if !r["successor_id"].is_null() || r["stopped"] == (action == "stop") {
                return Err(conflict("Periksa status layanan dan tautan deal."));
            }
            if action == "stop" {
                change = json!({"reason":required(&v,"reason",500)?})
            }
            sqlx::query("update renewal_services set stopped=$2 where id=$1")
                .bind(&key)
                .bind(action == "stop")
                .execute(&mut *tx)
                .await?;
        }
        "assign_marketing" => {
            assign(&mut tx, &key, &v).await?;
            change = json!({"marketing_owner_id":v["marketing_owner_id"],"marketing_team_id":v["marketing_team_id"]});
        }
        "edit" => {
            let mut merged = r.clone();
            for k in [
                "amount",
                "currency",
                "ends_on",
                "contract_number",
                "sales_person_id",
                "owner_id",
                "technical_team_id",
                "technical_owner_id",
            ] {
                if let Some(val) = v.get(k) {
                    merged[k] = val.clone();
                }
            }
            let number = optional(&merged, "contract_number")?;
            if r["source_id"].is_null() && r["successor_id"].is_null() {
                let day = end(&merged)?;
                initial_start(&merged, day)?;
                let currency = field(&merged, "currency")?;
                if !matches!(currency, "IDR" | "USD") {
                    return Err(Error::field("currency", "Pilih IDR atau USD."));
                }
                let owner = field(&merged, "owner_id")?;
                check_owner(
                    &mut tx,
                    &a,
                    field(&r, "tenant_id")?,
                    owner,
                    field(&r, "product_id")?,
                )
                .await?;
                if v.get("technical_team_id").is_some()
                    || v.get("technical_owner_id").is_some()
                    || (v.get("owner_id").is_some() && merged["owner_id"] != r["owner_id"])
                {
                    technical_partner(
                        &mut tx,
                        field(&r, "tenant_id")?,
                        owner,
                        field(&r, "product_id")?,
                        &merged,
                    )
                    .await?;
                }
                sqlx::query("update renewal_services set owner_id=$2,sales_person_id=$3,initial_end=$4::text::date,
                            technical_team_id=$5,technical_owner_id=$6 where id=$1")
                    .bind(&key).bind(owner).bind(optional(&merged,"sales_person_id")?).bind(day)
                    .bind(optional(&merged, "technical_team_id")?).bind(optional(&merged, "technical_owner_id")?)
                    .execute(&mut *tx).await?;
                sqlx::query("update renewal_periods set ends_on=$2::text::date,amount=$3,currency=$4 where service_id=$1 and seq=1")
                    .bind(&key).bind(day).bind(valid_amount(&merged["amount"])?).bind(currency).execute(&mut *tx).await?;
            } else if [
                "amount",
                "currency",
                "ends_on",
                "sales_person_id",
                "owner_id",
                "technical_team_id",
                "technical_owner_id",
            ]
            .iter()
            .any(|k| v.get(k).is_some())
            {
                return Err(conflict("Ubah periode atau PIC melalui project terkait."));
            }
            sqlx::query("update renewal_services set contract_number=$2 where id=$1")
                .bind(&key)
                .bind(number)
                .execute(&mut *tx)
                .await?;
            for k in [
                "amount",
                "currency",
                "ends_on",
                "contract_number",
                "sales_person_id",
                "owner_id",
                "technical_team_id",
                "technical_owner_id",
            ] {
                if v.get(k).is_some() {
                    change[k] = json!({"before":r[k],"after":merged[k]});
                }
            }
            nonempty(&change)?;
        }
        _ => return Err(Error::field("action", "Tindakan tidak dikenal.")),
    }
    event(&mut tx, &a, &key, action, change).await?;
    let res = read(&mut tx, &a, Some(&key), Params::new()).await?;
    tx.commit().await?;
    Ok(Json(res))
}

async fn create_deal(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    let mut tx = db.begin().await?;
    let r = editable(&mut tx, &a, &key, &v).await?;
    if r["status"] != "pending" {
        return Err(conflict("Layanan ini tidak menunggu deal baru."));
    }
    check_owner(
        &mut tx,
        &a,
        field(&r, "tenant_id")?,
        field(&r, "ps_id")?,
        field(&r, "product_id")?,
    )
    .await?;
    if v["separate_deal"] != true {
        let detail = read(&mut tx, &a, Some(&key), Params::new()).await?;
        if detail["candidates"]
            .as_array()
            .is_some_and(|rows| !rows.is_empty())
        {
            return Err(conflict(
                "Tinjau kandidat renewal sebelum membuat deal terpisah.",
            ));
        }
    }
    let day = field(&r, "ends_on")?.max(&today()).to_owned();
    let mut draft = json!({"customer_id":r["customer_id"],"tenant_id":r["tenant_id"],"owner_id":r["ps_id"],
        "sales_person_id":r["sales_id"],"product_ids":[r["product_id"]],"deal_currency":r["currency"],
        "deal_value":r["amount"],"deal_type":"renewal","target_close_month":&day[..7],"link":"new"});
    // A manual assignment is only a preference; recheck it against the live roster.
    if r["source_id"].is_null() && v.get("partner").is_none() && !r["technical_owner_id"].is_null()
    {
        let options = write::partners(
            &mut tx,
            field(&r, "tenant_id")?,
            field(&r, "ps_id")?,
            &[field(&r, "product_id")?.to_owned()],
        )
        .await?;
        if options.iter().any(|p| {
            p["tenant_id"] == r["technical_team_id"] && p["owner_id"] == r["technical_owner_id"]
        }) {
            draft["partner"] =
                json!({"tenant_id":r["technical_team_id"],"owner_id":r["technical_owner_id"]});
        }
    }
    for k in [
        "sales_person_id",
        "deal_value",
        "target_close_month",
        "project_name",
        "partner",
    ] {
        if let Some(value) = v.get(k) {
            draft[k] = value.clone();
        }
    }
    let p = write::insert(&mut tx, &a, draft).await?;
    funnel::link(&mut tx, &a, &r, &p, true).await?;
    event(&mut tx, &a, &key, "link", json!({"project_id":p["id"]})).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(p)))
}
