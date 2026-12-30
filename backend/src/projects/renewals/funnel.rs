use super::*;

fn ps<'a>(a: &Actor, p: &'a Value) -> Result<&'a Value, Error> {
    p["divisions"]
        .as_array()
        .and_then(|rows| {
            rows.iter().find(|d| {
                d["division"] == "ps"
                    && a.selected.iter().any(|t| d["tenant"]["id"] == *t)
                    && d["owner"]["id"].as_str().is_some_and(|o| a.can_edit(o))
            })
        })
        .ok_or(Error::forbidden())
}
fn follows_license(kind: Option<&str>) -> bool {
    matches!(kind, Some("license" | "subscription" | "principal"))
}

fn entries<'a>(v: &'a Value, k: &str) -> Result<&'a [Value], Error> {
    match v.get(k) {
        None => Ok(&[]),
        Some(array) => array
            .as_array()
            .filter(|s| !s.is_empty() && s.len() <= 50 && s.iter().all(Value::is_object))
            .map(Vec::as_slice)
            .ok_or(Error::field(k, "Daftar layanan tidak valid.")),
    }
}
async fn matches_product(conn: &mut PgConnection, key: &str, product: &str) -> Result<(), Error> {
    let valid: bool = sqlx::query_scalar(
        "select exists(select from project_products pp
        join products b on b.id=pp.product_id join products x on x.id=$2
        where pp.project_id=$1 and radar_product_key(x.name)=radar_product_key(b.name))",
    )
    .bind(key)
    .bind(product)
    .fetch_one(conn)
    .await?;
    if !valid {
        return Err(Error::field(
            "product_id",
            "Produk layanan tidak sesuai dengan project.",
        ));
    }
    Ok(())
}
pub(super) async fn link(
    conn: &mut PgConnection,
    a: &Actor,
    r: &Value,
    p: &Value,
    full: bool,
) -> Result<(), Error> {
    let team = ps(a, p)?;
    if r["status"] != "pending"
        || !r["successor_id"].is_null()
        || p["is_closed"] == true
        || p["deal_type"] != "renewal"
        || p["customer"]["id"] != r["customer_id"]
        || team["tenant"]["id"] != r["tenant_id"]
        || team["owner"]["id"] != r["ps_id"]
    {
        return Err(conflict(
            "Pilih deal renewal terbuka untuk customer dan PIC PS yang sama.",
        ));
    }
    let key = field(p, "id")?;
    matches_product(conn, key, field(r, "product_id")?).await?;
    let changed=sqlx::query("update renewal_periods set successor_id=$3,successor_full_value=$4 where service_id=$1 and seq=$2 and successor_id is null
        and exists(select from projects where id=$3 and renewed_from is null)")
        .bind(field(r,"id")?).bind(r["seq"].as_i64().unwrap() as i32).bind(key).bind(full).execute(conn).await?;
    if changed.rows_affected() != 1 {
        return Err(conflict("Periksa kembali tautan renewal."));
    }
    Ok(())
}

async fn initial(
    conn: &mut PgConnection,
    a: &Actor,
    p: &Value,
    items: &[Value],
) -> Result<(), Error> {
    let key = field(p, "id")?;
    let team = ps(a, p)?;
    if p["funnel_status"] != "won"
        || sqlx::query_scalar::<_, bool>(
            "select exists(select from projects where renewed_from=$1 and deleted_at is null)
          or exists(select from renewal_periods where successor_id=$1)",
        )
        .bind(key)
        .fetch_one(&mut *conn)
        .await?
    {
        return Err(conflict(
            "Pilih project Close Won yang belum memiliki tautan renewal.",
        ));
    }
    for input in items {
        let mut v = input.clone();
        v["customer_id"] = p["customer"]["id"].clone();
        v["sales_person_id"] = p["sales_person"]["id"].clone();
        v["tenant_id"] = team["tenant"]["id"].clone();
        v["owner_id"] = team["owner"]["id"].clone();
        v["currency"] = p["deal_currency"].clone();
        if v.get("product_id").is_none() {
            let products =
                write::brand_products(conn, field(&v, "tenant_id")?, field(&v, "owner_id")?, key)
                    .await?;
            if let [only] = products.as_slice() {
                v["product_id"] = json!(only)
            }
        }
        matches_product(conn, key, field(&v, "product_id")?).await?;
        if items.len() == 1 && follows_license(v["kind"].as_str()) && v.get("ends_on").is_none() {
            v["ends_on"] = p["license_end"].clone()
        }
        if v["full_value"] == true {
            v["amount"] = p["deal_value"].clone()
        }
        register(conn, a, &v, Some(key)).await?;
    }
    Ok(())
}

async fn quote(conn: &mut PgConnection, a: &Actor, p: &Value, v: &Value) -> Result<(), Error> {
    let day = optional(v, "quotation_sent_on")?;
    if p["deal_type"] != "renewal" {
        return Err(Error::bad("Quotation hanya untuk project renewal."));
    }
    let key = field(p, "id")?;
    if let Some(day) = day {
        date(day)?;
        if day > today().as_str() {
            return Err(Error::field(
                "quotation_sent_on",
                "Tanggal kirim tidak boleh di masa depan.",
            ));
        }
        sqlx::query("insert into renewal_quotes(project_id,sent_on,recorded_by) values($1,$2::text::date,$3)
            on conflict(project_id) do update set sent_on=excluded.sent_on,recorded_by=excluded.recorded_by")
            .bind(key).bind(day).bind(&a.id).execute(&mut *conn).await?;
    } else {
        sqlx::query("delete from renewal_quotes where project_id=$1")
            .bind(key)
            .execute(&mut *conn)
            .await?;
    }
    let ids: Vec<String> = sqlx::query_scalar(
        "select service_id from renewal_periods where successor_id=$1 order by service_id",
    )
    .bind(key)
    .fetch_all(&mut *conn)
    .await?;
    for service in ids {
        event(
            conn,
            a,
            &service,
            "quotation",
            json!({"sent_on":day,"project_id":key}),
        )
        .await?;
    }
    Ok(())
}

// Called with both the project lock and the service lock. A new term is appended,
// never written over the current one. An explicit correction keeps its own event.
async fn period(
    conn: &mut PgConnection,
    a: &Actor,
    p: &Value,
    v: &Value,
    r: &Value,
) -> Result<(), Error> {
    let service = field(r, "id")?;
    let project = field(p, "id")?;
    let day = end(v)?;
    let amount = if v["full_value"] == true {
        p["deal_value"].as_i64()
    } else {
        valid_amount(&v["amount"])?
    };
    let currency = field(p, "deal_currency")?;
    if p["funnel_status"] != "won" {
        return Err(conflict("Periode baru memerlukan project Close Won."));
    }
    let old: Option<Value> = sqlx::query_scalar(
        "select to_jsonb(h) from renewal_periods h where service_id=$1 and source_id=$2",
    )
    .bind(service)
    .bind(project)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(old) = old {
        if !old["successor_id"].is_null() {
            return Err(conflict("Periode ini sudah memiliki penerus."));
        }
        if old["starts_on"].as_str().is_some_and(|start| day < start) {
            return Err(Error::bad("Tanggal akhir mendahului tanggal mulai."));
        }
        let reason = required(v, "reason", 500)?;
        let amount = if v.get("amount").is_none() && v["full_value"] != true {
            old["amount"].as_i64()
        } else {
            amount
        };
        sqlx::query("update renewal_periods set ends_on=$3::text::date,amount=$4,currency=$5 where service_id=$1 and source_id=$2")
            .bind(service).bind(project).bind(day).bind(amount).bind(currency).execute(&mut *conn).await?;
        if old["seq"] == 1 {
            sqlx::query("update renewal_services set initial_end=$2::text::date where id=$1")
                .bind(service)
                .bind(day)
                .execute(&mut *conn)
                .await?;
        }
        event(conn,a,service,"corrected",json!({"reason":reason,"before_end":old["ends_on"],"before_amount":old["amount"],"ends_on":day,"amount":amount,"currency":currency})).await?;
    } else {
        if r["successor_id"] != project || r["status"] != "awaiting_date" {
            return Err(conflict("Periksa deal penerus layanan."));
        }
        let last = activities::date(field(r, "ends_on")?)?;
        let start = optional(v, "starts_on")?
            .map(activities::date)
            .transpose()?
            .unwrap_or(last + chrono::Duration::days(1));
        if start <= last || start > activities::date(day)? {
            return Err(Error::field(
                "starts_on",
                "Periode harus sesudah periode lama dan berakhir pada atau setelah tanggal mulai.",
            ));
        }
        sqlx::query("insert into renewal_periods(service_id,seq,starts_on,ends_on,amount,currency,source_id)
            select service_id,seq+1,$3::text::date,$4::text::date,$5,$6,$2 from renewal_periods
            where service_id=$1 and successor_id=$2")
            .bind(service).bind(project).bind(start.to_string()).bind(day).bind(amount).bind(currency).execute(&mut *conn).await?;
        event(conn,a,service,"renewed",json!({"starts_on":start.to_string(),"ends_on":day,"amount":amount,"currency":currency})).await?;
    }
    Ok(())
}

// The legacy field can safely correct a single matching period. A bundle needs
// explicit service ids, otherwise a date change could move the wrong service.
pub(in crate::projects) async fn correct_license(
    conn: &mut PgConnection,
    a: &Actor,
    before: &Value,
    after: &Value,
) -> Result<(), Error> {
    let Some(previous) = before["license_end"].as_str() else {
        return Ok(());
    };
    let key = field(after, "id")?;
    let sources: Vec<(String, String, String)> =
        sqlx::query_as("select h.service_id,h.ends_on::text,s.kind from renewal_periods h join renewal_services s on s.id=h.service_id where h.source_id=$1")
            .bind(key)
            .fetch_all(&mut *conn)
            .await?;
    if !sources
        .iter()
        .any(|(_, day, kind)| day == previous && follows_license(Some(kind)))
    {
        return Ok(());
    }
    ps(a, after)?;
    let [(service, _, _)] = sources.as_slice() else {
        return Err(conflict("Pilih layanan yang tanggalnya berubah."));
    };
    sqlx::query("select id from renewal_services where id=$1 for update")
        .bind(service)
        .execute(&mut *conn)
        .await?;
    let item = json!({"ends_on":after["license_end"],"reason":"Koreksi tanggal lisensi di Funnel"});
    period(conn, a, after, &item, &json!({"id":service})).await
}

async fn validate(conn: &mut PgConnection, p: &Value) -> Result<(), Error> {
    let key = field(p, "id")?;
    let ok:bool=sqlx::query_scalar("select
        not exists(select from renewal_periods h join renewal_services s on s.id=h.service_id
            where (h.source_id=$1 or h.successor_id=$1) and (
                s.customer_id<>$2 or (h.source_id=$1 and ($3<>'won' or h.currency<>$4))
                or (h.successor_id=$1 and $5::text is distinct from 'renewal')
                or not exists(select from project_products pp join products b on b.id=pp.product_id
                    join products x on x.id=s.product_id where pp.project_id=$1
                    and radar_product_key(x.name)=radar_product_key(b.name))))
        and coalesce((select sum(amount) from renewal_periods where source_id=$1),0)<=$6::bigint
        and ($5 is not distinct from 'renewal' or not exists(select from renewal_quotes where project_id=$1))
        and not exists(select from renewal_periods h join renewal_services s on s.id=h.service_id
            join project_divisions successor on successor.project_id=h.successor_id and successor.tenant_id=s.tenant_id
            left join project_divisions source on source.project_id=h.source_id and source.tenant_id=s.tenant_id
            where (h.source_id=$1 or h.successor_id=$1) and successor.owner_id<>coalesce(source.owner_id,s.owner_id)
            and not exists(select from renewal_periods n where n.service_id=h.service_id and n.seq=h.seq+1))")
        .bind(key).bind(field(&p["customer"],"id")?).bind(field(p,"funnel_status")?)
        .bind(field(p,"deal_currency")?).bind(p["deal_type"].as_str()).bind(p["deal_value"].as_i64())
        .fetch_one(conn).await?;
    if !ok {
        return Err(conflict(
            "Periksa customer, produk, status, mata uang, dan total alokasi layanan pada project.",
        ));
    }
    Ok(())
}

pub(in crate::projects) async fn sync(
    conn: &mut PgConnection,
    a: &Actor,
    p: &Value,
    v: &Value,
) -> Result<(), Error> {
    let key = field(p, "id")?;
    let explicit = FIELDS.iter().any(|k| v.get(k).is_some());
    if explicit {
        ps(a, p)?;
    } else if !sqlx::query_scalar::<_, bool>(
        "select exists(select from renewal_periods where source_id=$1 or successor_id=$1)
          or exists(select from renewal_quotes where project_id=$1)",
    )
    .bind(key)
    .fetch_one(&mut *conn)
    .await?
    {
        return Ok(());
    }
    for item in entries(v, "renewal_links")? {
        let service = field(item, "id")?;
        let r = editable(conn, a, service, item).await?;
        link(conn, a, &r, p, item["full_value"] == true).await?;
        event(conn, a, service, "link", json!({"project_id":key})).await?;
    }
    let items = entries(v, "renewal_services")?;
    if !items.is_empty() {
        initial(conn, a, p, items).await?;
    }
    let periods = entries(v, "renewal_periods")?;
    for item in periods {
        let service = field(item, "id")?;
        let r = editable(conn, a, service, item).await?;
        period(conn, a, p, item, &r).await?;
    }
    if v.get("quotation_sent_on").is_some() {
        quote(conn, a, p, v).await?;
    }
    let linked: Vec<String> = sqlx::query_scalar(
        "select service_id from renewal_periods where successor_id=$1 order by service_id",
    )
    .bind(key)
    .fetch_all(&mut *conn)
    .await?;
    if matches!(p["funnel_status"].as_str(), Some("lost" | "dropped")) {
        for service in linked {
            sqlx::query("update renewal_periods set successor_id=null where service_id=$1 and successor_id=$2")
                .bind(&service).bind(key).execute(&mut *conn).await?;
            event(
                conn,
                a,
                &service,
                "closed_without_renewal",
                json!({"project_id":key,"status":p["funnel_status"]}),
            )
            .await?;
        }
    } else if let [service] = linked.as_slice()
        && periods.is_empty()
        && p["funnel_status"] == "won"
        && p["license_end"].is_string()
        && ps(a, p).is_ok()
    {
        let r: Value = sqlx::query_scalar("select to_jsonb(r) from renewal_register r where id=$1")
            .bind(service)
            .fetch_one(&mut *conn)
            .await?;
        if r["status"] == "awaiting_date"
            && r["successor_id"] == key
            && follows_license(r["kind"].as_str())
        {
            let item = json!({"ends_on":p["license_end"],"full_value":r["successor_full_value"]});
            period(conn, a, p, &item, &r).await?;
        }
    }
    validate(conn, p).await
}
