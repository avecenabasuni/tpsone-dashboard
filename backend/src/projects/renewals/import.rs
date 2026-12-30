use super::*;

fn cell<'a>(row: &'a Value, name: &str) -> Option<&'a str> {
    row[name].as_str().map(str::trim).filter(|v| !v.is_empty())
}

async fn prepare(conn: &mut PgConnection, a: &Actor, row: &Value) -> Result<Value, Error> {
    if !row
        .as_object()
        .is_some_and(|o| o.values().all(Value::is_string))
    {
        return Err(Error::bad("Format baris tidak valid."));
    }
    // Resolve the assignment together, within the user's editable PS teams.
    let assignments: Vec<(String, String, String)> = sqlx::query_as(
        "select distinct t.id,p.id,b.id from tenants t
         join tenant_members m on m.tenant_id=t.id and m.active
         join personnel p on p.id=m.personnel_id and p.active and p.role='staff'
         join personnel_products h on h.personnel_id=p.id and h.tenant_id=t.id
         join products b on b.id=h.product_id and b.tenant_id=t.id and b.active
         where t.id=any($1) and t.status='active' and t.division='ps'
           and ($2::text is null or lower(t.name)=lower($2))
           and lower(p.full_name)=lower($3) and lower(b.name)=lower($4)
           and ($5 or p.id=$6 or p.id=any($7)) limit 2",
    )
    .bind(&a.selected)
    .bind(cell(row, "team"))
    .bind(cell(row, "owner"))
    .bind(cell(row, "product"))
    .bind(a.admin)
    .bind(&a.id)
    .bind(&a.subs)
    .fetch_all(&mut *conn)
    .await?;
    let [(team, owner, product)] = assignments.as_slice() else {
        return Err(Error::bad(if assignments.is_empty() {
            "Periksa nama PIC PS, produk, dan akses tim Anda."
        } else {
            "Ada beberapa penugasan yang cocok. Isi Tim PS untuk membedakannya."
        }));
    };
    let customers: Vec<String> =
        sqlx::query_scalar("select id from customers where lower(name)=lower($1) limit 2")
            .bind(cell(row, "customer"))
            .fetch_all(&mut *conn)
            .await?;
    let [customer] = customers.as_slice() else {
        return Err(Error::bad("Nama customer tidak ditemukan atau tidak unik."));
    };
    let sales = if let Some(name) = cell(row, "sales") {
        let ids: Vec<String> =
            sqlx::query_scalar("select id from sales_people where lower(name)=lower($1) limit 2")
                .bind(name)
                .fetch_all(&mut *conn)
                .await?;
        let [id] = ids.as_slice() else {
            return Err(Error::bad(
                "Nama Sales PIC tidak ditemukan atau tidak unik.",
            ));
        };
        Some(id.clone())
    } else {
        None
    };
    let technical = if let Some(name) = cell(row, "technical") {
        let options = write::partners(conn, team, owner, std::slice::from_ref(product)).await?;
        let matches: Vec<_> = options
            .iter()
            .filter(|p| {
                p["full_name"]
                    .as_str()
                    .is_some_and(|s| s.to_lowercase() == name.to_lowercase())
                    && cell(row, "technical_team").is_none_or(|t| {
                        p["tenant_name"]
                            .as_str()
                            .is_some_and(|s| s.to_lowercase() == t.to_lowercase())
                    })
            })
            .collect();
        let [partner] = matches.as_slice() else {
            return Err(Error::bad(
                "Periksa nama PIC TPS, produk, dan tim TPS. Penugasan harus unik.",
            ));
        };
        (*partner).clone()
    } else if cell(row, "technical_team").is_some() {
        return Err(Error::bad("Isi PIC TPS atau kosongkan Tim TPS."));
    } else {
        Value::Null
    };
    let kind = match field(row, "kind")?.to_lowercase().as_str() {
        "license" => "license",
        "subscription" => "subscription",
        "principal support" => "principal",
        "jsl maintenance" => "jsl",
        "managed services" => "managed_services",
        "lainnya" => "other",
        _ => return Err(Error::field("kind", "Jenis renewal tidak dikenal.")),
    };
    let amount =
        match row["amount"].as_str().unwrap_or("").trim() {
            "" => Value::Null,
            n => json!(n.parse::<i64>().map_err(|_| Error::field(
                "amount",
                "Nilai layanan harus berupa bilangan bulat."
            ))?),
        };
    let end = cell(row, "ends_on").ok_or(Error::bad("Isi tanggal berakhir."))?;
    date(end).map_err(|_| Error::bad("Periksa tanggal berakhir. Gunakan format YYYY-MM-DD."))?;
    if cell(row, "contract_number").is_some_and(|number| number.chars().count() > 64) {
        return Err(Error::bad("Nomor kontrak maksimal 64 karakter."));
    }
    Ok(json!({
        "technical_team_id":technical["tenant_id"], "technical_owner_id":technical["owner_id"],
        "tenant_id":team, "owner_id":owner, "product_id":product, "customer_id":customer,
        "sales_person_id":sales, "kind":kind, "starts_on":cell(row,"starts_on"), "ends_on":end,
        "amount":amount, "currency":cell(row,"currency").unwrap_or("IDR").to_uppercase(),
        "contract_number":cell(row,"contract_number"), "notes":cell(row,"notes")
    }))
}

pub(super) async fn run(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    let rows = v["rows"]
        .as_array()
        .filter(|r| !r.is_empty() && r.len() <= 100)
        .ok_or(Error::field("rows", "Pilih 1 sampai 100 baris."))?;
    let commit = v["commit"]
        .as_bool()
        .ok_or(Error::bad("Konfirmasi impor tidak valid."))?;
    if !a.access.iter().any(|t| {
        t["division"] == "ps"
            && t["id"]
                .as_str()
                .is_some_and(|id| a.selected.iter().any(|s| s == id))
    }) {
        return Err(Error::forbidden());
    }
    let mut tx = db.begin().await?;
    let mut results = Vec::new();
    let mut failed = false;
    for (index, row) in rows.iter().enumerate() {
        sqlx::query("savepoint renewal_import_row")
            .execute(&mut *tx)
            .await?;
        let result = match prepare(&mut tx, &a, row).await {
            Ok(prepared) => register(&mut tx, &a, &prepared, None).await.map(|_| ()),
            Err(e) => Err(e),
        };
        match result {
            Ok(()) => {
                sqlx::query("release savepoint renewal_import_row")
                    .execute(&mut *tx)
                    .await?;
                results.push(json!({"index":index,"error":null}));
            }
            Err(e) => {
                sqlx::query("rollback to savepoint renewal_import_row")
                    .execute(&mut *tx)
                    .await?;
                sqlx::query("release savepoint renewal_import_row")
                    .execute(&mut *tx)
                    .await?;
                if e.0 >= 500 {
                    return Err(e);
                }
                failed = true;
                let message = if e.0 == 409 {
                    "Kontrak sudah tercatat atau duplikat dalam file.".to_owned()
                } else if let Some(fields) = e.3 {
                    fields
                        .as_object()
                        .and_then(|o| o.values().next())
                        .and_then(Value::as_str)
                        .unwrap_or(e.2)
                        .to_owned()
                } else {
                    e.2.to_owned()
                };
                results.push(json!({"index":index,"error":message}));
            }
        }
    }
    if commit && !failed {
        tx.commit().await?;
    } else {
        tx.rollback().await?;
    }
    Ok(Json(json!({"rows":results,"saved":commit && !failed})))
}
