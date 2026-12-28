use super::*;
use crate::catalog::normalize;
use chrono::NaiveDate;
use sqlx::Acquire;
use std::collections::{HashMap, HashSet};

fn tokens(raw: &str) -> Vec<&str> {
    let mut items = vec![];
    for v in raw.split([',', ';', '\n']).map(str::trim) {
        if !v.is_empty() && !items.contains(&v) {
            items.push(v)
        }
    }
    items
}
fn keyed(raw: &str) -> String {
    raw.to_lowercase()
        .split(|c: char| c.is_whitespace() || matches!(c, '_' | '-'))
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("_")
}
fn parse_date(raw: &str) -> Result<Value, Error> {
    if raw.is_empty() {
        return Ok(Value::Null);
    }
    let invalid = || Error::bad("Tanggal POC tidak valid.");
    let serial = raw.split('.').next().unwrap_or_default();
    if serial.len() == 5 && serial.bytes().all(|b| b.is_ascii_digit()) && raw.parse::<f64>().is_ok()
    {
        let d = NaiveDate::parse_from_str("1899-12-30", "%Y-%m-%d").unwrap()
            + chrono::Duration::days(serial.parse::<i64>().map_err(|_| invalid())?);
        return Ok(json!(d.to_string()));
    }
    if let Ok(timestamp) = chrono::DateTime::parse_from_rfc3339(raw) {
        return Ok(json!(timestamp.date_naive().to_string()));
    }
    let formatted = raw.replace(['/', '.'], "-");
    let day = NaiveDate::parse_from_str(&formatted, "%Y-%m-%d")
        .or_else(|_| NaiveDate::parse_from_str(&formatted, "%d-%m-%Y"))
        .map_err(|_| invalid())?;
    Ok(json!(day.to_string()))
}
fn month(raw: &str) -> Result<String, Error> {
    let err = || Error::bad("Target close tidak terbaca.");
    let text = raw.to_ascii_uppercase();
    if !text.is_ascii() {
        return Err(err());
    }
    if matches!(text.len(), 7 | 10) && text.as_bytes()[4] == b'-' {
        let value = &text[..7];
        date(&format!("{value}-01")).map_err(|_| err())?;
        return Ok(value.to_string());
    }
    let m = [
        "JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC",
    ]
    .iter()
    .position(|s| text.starts_with(s))
    .ok_or_else(err)?
        + 1;
    let compact = text.replace([' ', '-'], "");
    let year = if let Some((prefix, y)) = compact.split_once("FY") {
        if !matches!(prefix.as_bytes(), [_, _, _, b'Q', b'1'..=b'4']) || !matches!(y.len(), 2 | 4) {
            return Err(err());
        }
        y
    } else {
        text.split_whitespace()
            .nth(1)
            .filter(|s| s.len() == 4)
            .ok_or_else(err)?
    };
    let year = year.parse::<u16>().map_err(|_| err())? + if year.len() == 2 { 2000 } else { 0 };
    Ok(format!("{year:04}-{m:02}"))
}
fn amount(text: &str) -> Result<i64, Error> {
    let err = || Error::bad("Deal value harus angka positif.");
    if text.is_empty() {
        return Ok(0);
    }
    if text.contains('-') {
        return Err(err());
    }
    let digits = match text.rsplit_once(['.', ',']) {
        Some((a, b)) if (1..=2).contains(&b.len()) && b.bytes().all(|v| v.is_ascii_digit()) => a,
        _ => text,
    };
    digits
        .chars()
        .filter(char::is_ascii_digit)
        .collect::<String>()
        .parse::<i64>()
        .ok()
        .filter(|i| *i <= 9_007_199_254_740_991)
        .ok_or_else(err)
}
fn money(value: i64, code: &str) -> String {
    let mut number = value.to_string();
    let mut i = number.len();
    while i > 3 {
        i -= 3;
        number.insert(i, '.')
    }
    format!("{}{number}", if code == "USD" { "US$" } else { "Rp\u{a0}" })
}
fn fields(raw: &Value) -> Result<Value, Error> {
    let cell = |k: &str| raw[k].as_str().unwrap_or("").trim();
    let currency = match cell("deal_currency").to_lowercase().as_str() {
        "" | "idr" | "rp" | "rupiah" => "IDR",
        "usd" | "us$" | "$" | "dollar" | "dolar" => "USD",
        _ => return Err(Error::bad("Mata uang harus IDR atau USD.")),
    };
    let mut v = json!({"deal_value":amount(cell("deal_value"))?,"deal_currency":currency,
 "poc_start":parse_date(cell("poc_start"))?,"poc_end":parse_date(cell("poc_end"))?,
 "notes":if cell("notes").is_empty(){None}else{Some(cell("notes"))}});
    if !v["poc_start"].is_null()
        && !v["poc_end"].is_null()
        && v["poc_start"].as_str() > v["poc_end"].as_str()
    {
        return Err(Error::bad("POC selesai lebih awal dari POC mulai."));
    }
    v["poc_result"] = match cell("poc_result").to_lowercase().as_str() {
        "" => Value::Null,
        "success" | "sukses" | "berhasil" => json!("success"),
        "failed" | "fail" | "gagal" => json!("failed"),
        _ => return Err(Error::bad("Hasil POC harus Success atau Failed.")),
    };
    for k in [
        "bant_budget",
        "bant_authority",
        "bant_need",
        "bant_timeline",
    ] {
        v[k] = match cell(k).to_lowercase().as_str() {
            "ya" | "y" | "yes" | "1" | "25" | "true" | "x" | "v" | "✓" => json!(25),
            "" | "tidak" | "t" | "no" | "n" | "0" | "false" | "-" => json!(0),
            _ => return Err(Error::bad("BANT harus Ya atau Tidak.")),
        };
    }
    if !cell("deal_type").is_empty() {
        v["deal_type"] = match cell("deal_type").to_lowercase().as_str() {
            "new" | "baru" => json!("new"),
            "renewal" | "perpanjangan" => json!("renewal"),
            _ => return Err(Error::bad("Jenis deal harus New atau Renewal.")),
        };
    }
    if !cell("target_close").is_empty() {
        v["target_close_month"] = json!(month(cell("target_close"))?)
    }
    if !cell("license_end").is_empty() {
        v["license_end"] = parse_date(cell("license_end"))
            .map_err(|_| Error::bad("Tanggal lisensi berakhir tidak valid."))?;
    }
    for (k, max) in [("distributor", 100), ("deal_reg", 60)] {
        let s = cell(k);
        if s.chars().count() > max {
            return Err(Error::bad("Distributor atau deal reg terlalu panjang."));
        }
        if !s.is_empty() {
            v[k] = json!(s)
        }
    }
    let mut keys = vec![];
    for k in tokens(cell("stages")) {
        let name = keyed(k);
        if !stages::KEYS.contains(&name.as_str()) {
            return Err(Error::bad("Stage tidak dikenal."));
        }
        if !keys.contains(&name) {
            keys.push(name)
        }
    }
    if keys.iter().filter(|s| s.starts_with("close_")).count() > 1 {
        return Err(Error::bad("Pilih satu stage penutup."));
    }
    v["stage_keys"] = json!(keys);
    let status = keyed(cell("funnel_status"));
    if !status.is_empty() {
        if !stages::STATUSES.contains(&status.as_str()) {
            return Err(Error::bad("Status funnel tidak dikenal."));
        }
        v["funnel_status"] = json!(status);
    }
    Ok(v)
}

const COLUMNS: &[&str] = &[
    "customer",
    "owner_email",
    "products",
    "sales",
    "sales_division",
    "deal_value",
    "deal_currency",
    "bant_budget",
    "bant_authority",
    "bant_need",
    "bant_timeline",
    "poc_start",
    "poc_end",
    "poc_result",
    "stages",
    "funnel_status",
    "deal_type",
    "target_close",
    "distributor",
    "deal_reg",
    "license_end",
    "notes",
];
fn valid_row(raw: &Value) -> bool {
    raw.as_object().is_some_and(|row| {
        row.iter()
            .filter(|(k, _)| COLUMNS.contains(&k.as_str()))
            .all(|(_, v)| v.as_str().is_some_and(|s| s.encode_utf16().count() <= 5000))
    })
}

struct Lookups {
    people: Vec<(String, String, String, String)>,
    /// Active products of the team: id, name, brand key.
    products: Vec<(String, String, String)>,
    /// Brand key of every product name in the file, by lowercased name.
    keys: HashMap<String, String>,
    customers: Vec<(String, String)>,
    sales: Vec<(String, String, String, String)>,
    divisions: Vec<(String, String)>,
    matches: Vec<(String, String, String, String, String, String)>,
}
const PRODUCTS_MAX: usize = 20;

impl Lookups {
    async fn load(conn: &mut PgConnection, t: &str, rows: &[Value]) -> Result<Self, Error> {
        let emails: Vec<String> = rows
            .iter()
            .filter_map(|r| r["owner_email"].as_str())
            .map(|v| v.trim().to_lowercase())
            .collect();
        let customers: Vec<String> = rows
            .iter()
            .filter_map(|r| r["customer"].as_str())
            .map(normalize)
            .collect();
        let sales: Vec<String> = rows
            .iter()
            .filter_map(|r| r["sales"].as_str())
            .map(normalize)
            .collect();
        let codes: Vec<String> = rows
            .iter()
            .filter_map(|r| r["sales_division"].as_str())
            .map(|v| v.trim().to_lowercase())
            .collect();
        let people = sqlx::query_as("select lower(p.email),p.id,p.full_name,p.short_name from personnel p join tenant_members m on p.id=m.personnel_id where lower(p.email)=any($1) and m.tenant_id=$2 and p.active and m.active and p.role='staff'").bind(&emails).bind(t).fetch_all(&mut *conn).await?;
        // Matching a brand costs a lookup per name, so drop what `resolve` rejects anyway.
        let names: Vec<String> = rows
            .iter()
            .filter_map(|r| r["products"].as_str())
            .map(tokens)
            .filter(|names| names.len() <= PRODUCTS_MAX)
            .flatten()
            .filter(|name| name.chars().count() <= 100)
            .map(str::to_lowercase)
            .collect::<HashSet<_>>()
            .into_iter()
            .collect();
        let products = sqlx::query_as("select id,name,radar_product_key(name) from products where active and tenant_id=$1 order by name,id").bind(t).fetch_all(&mut *conn).await?;
        let keys = sqlx::query_as::<_, (String, String)>(
            "select name,radar_product_key(name) from unnest($1::text[]) as name",
        )
        .bind(&names)
        .fetch_all(&mut *conn)
        .await?
        .into_iter()
        .collect();
        let customers_found = sqlx::query_as(
            "select normalized_name,id from customers where normalized_name=any($1)",
        )
        .bind(&customers)
        .fetch_all(&mut *conn)
        .await?;
        let sales_found = sqlx::query_as("select s.normalized_name,s.id,d.id,lower(d.code) from sales_people s join sales_divisions d on s.division_id=d.id where s.normalized_name=any($1)").bind(&sales).fetch_all(&mut *conn).await?;
        let divisions = sqlx::query_as(
            "select lower(code),id from sales_divisions where lower(code)=any($1) and active",
        )
        .bind(&codes)
        .fetch_all(&mut *conn)
        .await?;
        let matches = sqlx::query_as("select p.owner_id,p.customer_id,pp.product_id,p.id,c.name,p.created_at::text from projects p join project_products pp on pp.project_id=p.id join customers c on c.id=p.customer_id where p.tenant_id=$1 and p.deleted_at is null and c.normalized_name=any($2) and p.owner_id in (select id from personnel where lower(email)=any($3)) order by p.created_at,p.id").bind(t).bind(&customers).bind(&emails).fetch_all(&mut *conn).await?;
        Ok(Self {
            people,
            products,
            keys,
            customers: customers_found,
            sales: sales_found,
            divisions,
            matches,
        })
    }
}

impl Lookups {
    /// The team's product for a lowercased name: that exact name first, then the same brand.
    fn product(&self, name: &str) -> Option<(String, String)> {
        let key = self.keys.get(name);
        self.products
            .iter()
            .find(|(_, n, _)| n.to_lowercase() == name)
            .or_else(|| self.products.iter().find(|(_, _, k)| Some(k) == key))
            .map(|(id, n, _)| (id.clone(), n.clone()))
    }
}

struct Resolved {
    values: Value,
    summary: Value,
    notes: Vec<String>,
    matched: Option<Value>,
    customer: String,
    sales: String,
    division: String,
    customer_id: Option<String>,
    sales_id: Option<String>,
}

fn resolve(lookup: &Lookups, a: &Actor, raw: &Value) -> Result<Resolved, Error> {
    if !valid_row(raw) {
        return Err(Error::bad("Isi sel tidak valid."));
    }
    let mut v = fields(raw)?;
    let mut notes = vec![];
    let customer = required(raw, "customer", 120)?.to_owned();
    let sales = required(raw, "sales", 120)?.to_owned();
    let email = required(raw, "owner_email", 254)?;
    if normalize(&sales).is_empty() || normalize(&customer).is_empty() {
        return Err(Error::bad("Nama customer atau sales tidak valid."));
    }
    let (_, person, name, short) = lookup
        .people
        .iter()
        .find(|(e, _, _, _)| e == &email.to_lowercase())
        .cloned()
        .ok_or(Error::bad("Pemilik bukan staff aktif tim ini."))?;
    if !a.can_edit(&person) {
        return Err(Error::bad("Pemilik bukan Anda atau bawahan Anda."));
    }
    let names = tokens(raw["products"].as_str().unwrap_or(""))
        .iter()
        .map(|s| s.to_lowercase())
        .collect::<Vec<_>>();
    if names.is_empty() || names.len() > PRODUCTS_MAX {
        return Err(Error::bad("Pilih 1 sampai 20 produk."));
    }
    let found: Vec<(String, String)> = names
        .iter()
        .filter_map(|name| lookup.product(name))
        .collect();
    if names.len() != found.len() {
        return Err(Error::bad("Produk harus aktif di katalog tim."));
    }
    // Two spellings of one brand name the same product once.
    let mut pids: Vec<String> = vec![];
    let mut product_names = vec![];
    for (id, name) in found {
        if !pids.contains(&id) {
            pids.push(id);
            product_names.push(name);
        }
    }
    let customer_id = lookup
        .customers
        .iter()
        .find(|(n, _)| n == &normalize(&customer))
        .map(|(_, id)| id.clone());
    if customer_id.is_none() {
        notes.push(format!("Customer baru \"{customer}\" akan dibuat."))
    }
    let code = raw["sales_division"].as_str().unwrap_or("").trim();
    let candidates: Vec<(String, String)> = lookup
        .sales
        .iter()
        .filter(|(n, _, _, c)| {
            n == &normalize(&sales) && (code.is_empty() || c == &code.to_lowercase())
        })
        .map(|(_, id, div, _)| (id.clone(), div.clone()))
        .collect();
    let (sales_id, division) = match candidates.as_slice() {
        [(sid, div)] => (Some(sid.clone()), div.clone()),
        [] => {
            let div = lookup
                .divisions
                .iter()
                .find(|(c, _)| c == &code.to_lowercase())
                .map(|(_, id)| id.clone())
                .ok_or(Error::bad("Isi kode divisi aktif untuk sales baru."))?;
            notes.push(format!(
                "Sales baru \"{sales}\" akan dibuat di divisi {code}."
            ));
            (None, div)
        }
        _ => {
            return Err(Error::bad(
                "Sales ada di beberapa divisi. Isi divisi sales.",
            ));
        }
    };
    let matched = pids.iter().find_map(|pid| lookup.matches.iter().find(|(owner,customer,product,_,_,_)| owner == &person && Some(customer) == customer_id.as_ref() && product == pid).map(|(_,_,_,id,customer,_)| json!({"id":id,"customer_name":customer,"owner_short_name":short})));
    v["product_ids"] = json!(pids);
    v["owner_id"] = json!(person);
    let labels = [
        "Presentation",
        "Demo Solution",
        "Sizing",
        "Assessment",
        "POC",
        "Tech Proposal",
        "Close Won",
        "Close Lost",
    ];
    let stage_labels = v["stage_keys"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|s| {
            stages::KEYS
                .iter()
                .position(|k| *k == *s)
                .map(|i| labels[i])
        })
        .collect::<Vec<_>>();
    let status = stages::STATUSES
        .iter()
        .position(|k| *k == v["funnel_status"])
        .map(|i| {
            [
                "Above Funnel",
                "In Funnel",
                "Commit",
                "Won",
                "Lost",
                "Dropped",
            ][i]
        });
    let summary = json!({"customer":customer,"owner":name,"products":product_names,"deal":money(v["deal_value"].as_i64().unwrap(),v["deal_currency"].as_str().unwrap()),"stages":stage_labels,"funnel_status":status});
    Ok(Resolved {
        values: v,
        summary,
        notes,
        matched,
        customer,
        sales,
        division,
        customer_id,
        sales_id,
    })
}

pub(super) async fn preview(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(input): Json<Value>,
) -> Reply {
    let t = a.deal_tenant(&input)?;
    let rows = input["rows"]
        .as_array()
        .filter(|x| (1..=500).contains(&x.len()))
        .ok_or(Error::bad("Import 1 sampai 500 baris."))?;
    if rows.iter().any(|raw| !valid_row(raw)) {
        return Err(Error::bad("Isi sel tidak valid."));
    }
    let mut conn = db.acquire().await?;
    let lookup = Lookups::load(&mut conn, &t, rows).await?;
    drop(conn);
    let mut out = vec![];
    let mut counts = json!({"new":0,"match":0,"error":0});
    for (index, raw) in rows.iter().enumerate() {
        let row = match resolve(&lookup, &a, raw) {
            Ok(r) => {
                json!({"index":index,"status":if r.matched.is_some(){"match"}else{"new"},"errors":[],"notes":r.notes,"match":r.matched,"summary":r.summary})
            }
            Err(e) if e.0 < 500 => {
                json!({"index":index,"status":"error","errors":[e.2],"notes":[],"match":null,"summary":null})
            }
            Err(e) => return Err(e),
        };
        let status = row["status"].as_str().unwrap();
        counts[status] = json!(counts[status].as_i64().unwrap() + 1);
        out.push(row)
    }
    Ok(Json(json!({"rows":out,"counts":counts})))
}

async fn commit_row(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    a: &Actor,
    t: &str,
    row: Resolved,
    update: bool,
) -> Result<String, Error> {
    let mut tx = tx.begin().await?;
    let mut v = row.values;
    let result = if update {
        let m = row
            .matched
            .ok_or(Error::bad("Project yang cocok tidak ditemukan lagi."))?;
        let key = field(&m, "id")?;
        let current = lock(&mut tx, a, key, true).await?;
        if current["owner"]["id"] != v["owner_id"]
            || current["tenant"]["id"] != t
            || current["customer"]["id"] != json!(row.customer_id)
        {
            return Err(conflict("Project sudah berubah."));
        }
        for (k, source) in [("product_ids", "product_ids"), ("stage_keys", "stages")] {
            let incoming = v[k].as_array_mut().unwrap();
            let existing = current[source].as_array().unwrap();
            if k == "product_ids" && !existing.iter().any(|x| incoming.contains(x)) {
                return Err(conflict("Produk project sudah berubah."));
            }
            for item in existing {
                let name = if source == "stages" {
                    &item["stage"]
                } else {
                    item
                };
                if !incoming.contains(name) {
                    incoming.push(name.clone())
                }
            }
        }
        write::modify(&mut tx, a, key, v).await?
    } else {
        let customer = match row.customer_id {
            Some(c) => c,
            None => {
                let k = id();
                let cid:String=sqlx::query_scalar("insert into customers(id,name,normalized_name,created_by,created_at,updated_at) values($1,$2,$3,$4,$5,$5) on conflict(normalized_name) do update set name=customers.name returning id").bind(&k).bind(&row.customer).bind(normalize(&row.customer)).bind(&a.id).bind(now()).fetch_one(&mut *tx).await?;
                if cid == k {
                    audit(
                        &mut tx,
                        a,
                        None,
                        "customer",
                        &k,
                        "create",
                        json!({"after":{"name":row.customer}}),
                    )
                    .await?;
                }
                cid
            }
        };
        let sales = match row.sales_id {
            Some(s) => s,
            None => {
                let k = id();
                let sid:String=sqlx::query_scalar("insert into sales_people(id,name,normalized_name,division_id,created_by,created_at,updated_at) values($1,$2,$3,$4,$5,$6,$6) on conflict(normalized_name,division_id) do update set name=sales_people.name returning id").bind(&k).bind(&row.sales).bind(normalize(&row.sales)).bind(&row.division).bind(&a.id).bind(now()).fetch_one(&mut *tx).await?;
                if sid == k {
                    audit(
                        &mut tx,
                        a,
                        None,
                        "sales_person",
                        &k,
                        "create",
                        json!({"after":{"name":row.sales,"division_id":row.division}}),
                    )
                    .await?;
                }
                sid
            }
        };
        v["tenant_id"] = json!(t);
        v["customer_id"] = json!(customer);
        v["sales_person_id"] = json!(sales);
        v["sales_division_id"] = json!(row.division);
        // A match from the other division must be resolved in the Funnel, not duplicated.
        v["link"] = json!("none");
        write::insert(&mut tx, a, v).await?
    };
    tx.commit().await?;
    Ok(field(&result, "id")?.to_string())
}
pub(super) async fn commit(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(input): Json<Value>,
) -> Reply {
    let t = a.deal_tenant(&input)?;
    let rows = input["rows"]
        .as_array()
        .filter(|x| (1..=50).contains(&x.len()))
        .ok_or(Error::bad("Simpan 1 sampai 50 baris."))?;
    // Validate the whole envelope before committing any row.
    for item in rows {
        if !matches!(item["index"].as_u64(), Some(0..=500))
            || !matches!(item["action"].as_str(), Some("update" | "skip" | "create"))
            || !valid_row(&item["row"])
        {
            return Err(Error::bad("Baris tidak valid."));
        }
    }
    let mut tx = db.begin().await?;
    let raw_rows: Vec<Value> = rows.iter().map(|item| item["row"].clone()).collect();
    let lookup = Lookups::load(&mut tx, &t, &raw_rows).await?;
    let mut resolved = Vec::with_capacity(rows.len());
    for item in rows {
        resolved.push(if item["action"] == "skip" {
            None
        } else {
            Some(resolve(&lookup, &a, &item["row"]))
        });
    }
    // Always in the same order, so two imports never wait for each other's owners.
    let owners: Vec<&str> = resolved
        .iter()
        .flatten()
        .flatten()
        .filter_map(|row| row.values["owner_id"].as_str())
        .collect();
    sqlx::query("select 1 from personnel where id=any($1) order by id for no key update")
        .bind(&owners)
        .execute(&mut *tx)
        .await?;
    let mut results = vec![];
    for (item, row) in rows.iter().zip(resolved) {
        let mut result =
            json!({"index":item["index"],"project_id":null,"status":"skipped","message":null});
        if item["action"] != "skip" {
            let update = item["action"] == "update";
            let outcome = match row.unwrap() {
                Ok(row) => commit_row(&mut tx, &a, &t, row, update).await,
                Err(e) => Err(e),
            };
            match outcome {
                Ok(key) => {
                    result["project_id"] = json!(key);
                    result["status"] = json!(if update { "updated" } else { "created" })
                }
                Err(e) if e.0 >= 500 => return Err(e),
                Err(e) => {
                    result["message"] = json!(e.2);
                    result["status"] = json!("error")
                }
            }
        }
        results.push(result)
    }
    tx.commit().await?;
    Ok(Json(json!({"results":results})))
}

#[cfg(test)]
mod tests;
