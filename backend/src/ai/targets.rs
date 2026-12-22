//! Read-only target answers: company targets, DQ report actuals, and Close Won in RADAR.
use super::tools::text;
use crate::*;
use chrono::Datelike;

const BRANDS_MAX: usize = 40;

/// First and last month (1 to 12) of the requested period; the whole year when nothing is given.
fn months(v: &Value) -> Result<(usize, usize), Error> {
    let number = |key: &str, max: u64| match v.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(n) => n
            .as_u64()
            .filter(|n| (1..=max).contains(n))
            .map(|n| Some(n as usize))
            .ok_or_else(|| Error::bad("Bulan 1 sampai 12, kuartal 1 sampai 4.")),
    };
    Ok(match (number("month", 12)?, number("quarter", 4)?) {
        (Some(month), None) => (month, month),
        (None, Some(quarter)) => (quarter * 3 - 2, quarter * 3),
        (None, None) => (1, 12),
        _ => return Err(Error::bad("Pilih bulan atau kuartal, jangan keduanya.")),
    })
}

fn sum(values: &Value, (from, to): (usize, usize)) -> f64 {
    values.as_array().map_or(0.0, |m| {
        m[from - 1..to].iter().filter_map(Value::as_f64).sum()
    })
}

fn percent(part: f64, total: f64) -> Value {
    if total > 0.0 {
        json!((part / total * 1000.0).round() / 10.0)
    } else {
        Value::Null
    }
}

pub(super) async fn summary(db: &PgPool, a: &Actor, v: &Value) -> Result<Value, Error> {
    let this_year = i64::from((chrono::Utc::now() + chrono::Duration::hours(7)).year());
    let year = match v.get("year") {
        None | Some(Value::Null) => this_year,
        Some(n) => n
            .as_i64()
            .filter(|n| (2020..=2100).contains(n))
            .ok_or(Error::bad("Tahun tidak valid."))?,
    };
    let period = months(v)?;
    let query = || Query(Params::from([("year".to_string(), year.to_string())]));
    let Json(targets) = crate::targets::list(State(db.clone()), query()).await?;
    let Json(won) = reports::monthly_won(State(db.clone()), Extension(a.clone()), query()).await?;
    let wanted: Option<Vec<String>> = match text(v, "brand", 100)?.filter(|s| !s.is_empty()) {
        None => None,
        Some(brand) => {
            let ids: Vec<String> = sqlx::query_scalar(
                "select id from product_targets where year=$1 and radar_brand_key($2)=any(brand_keys)",
            )
            .bind(year)
            .bind(brand)
            .fetch_all(db)
            .await?;
            if ids.is_empty() {
                return Err(Error::missing().fix("Brand itu tidak punya target di tahun ini."));
            }
            Some(ids)
        }
    };
    let year_rate = targets["usd_idr_rate"].as_f64();
    let mut brands: Vec<(f64, Value)> = vec![];
    let mut totals = serde_json::Map::new();
    let items = targets["items"].as_array().map_or(&[][..], Vec::as_slice);
    for item in items {
        let id = item["id"].as_str().unwrap_or("");
        if wanted
            .as_ref()
            .is_some_and(|ids| !ids.iter().any(|x| x == id))
        {
            continue;
        }
        let currency = item["currency"].as_str().unwrap_or("IDR");
        let rate = year_rate.map(|r| item["usd_idr_rate"].as_f64().unwrap_or(r));
        let closed = won["items"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|w| w["name"] == item["product_name"]);
        let (idr, usd) = closed.map_or((0.0, 0.0), |w| {
            (sum(&w["idr"], period), sum(&w["usd"], period))
        });
        // A brand with a target in both currencies has two rows. Each counts deals in its own
        // currency only, like the Hoshin Plan page. The same goes for a year without a rate.
        let twin = items.iter().any(|x| {
            x["product_name"] == item["product_name"] && x["currency"] != item["currency"]
        });
        let radar = match (currency, rate.filter(|_| !twin)) {
            ("IDR", Some(r)) => idr + usd * r,
            ("IDR", None) => idr,
            (_, Some(r)) => usd + idr / r,
            _ => usd,
        }
        .round();
        let target = sum(&item["months"], period);
        let actual = sum(&item["actuals"], period);
        let entry = totals
            .entry(currency)
            .or_insert_with(|| json!({"target":0.0,"dq_actual":0.0,"radar_won":0.0}));
        for (key, value) in [
            ("target", target),
            ("dq_actual", actual),
            ("radar_won", radar),
        ] {
            entry[key] = json!(entry[key].as_f64().unwrap_or(0.0) + value);
        }
        // Rate, tier and money are numbers; the brand is a master-data name.
        let row = json!({"brand":item["product_name"],"currency":currency,"tier":item["tier"],"target":target,
            "dq_actual":actual,"dq_gap":target-actual,"dq_attainment_percent":percent(actual,target),
            "radar_won":radar,"radar_gap":target-radar,"radar_attainment_percent":percent(radar,target)});
        let in_usd = match (currency, rate) {
            ("IDR", Some(r)) => target / r,
            _ => target,
        };
        brands.push((in_usd, row));
    }
    brands.sort_by(|x, y| y.0.total_cmp(&x.0));
    let count = brands.len();
    let rows: Vec<Value> = brands
        .into_iter()
        .take(BRANDS_MAX)
        .map(|(_, row)| row)
        .collect();
    Ok(
        json!({"ok":true,"year":year,"month_from":period.0,"month_to":period.1,"usd_idr_rate":targets["usd_idr_rate"],
        "brand_count":count,"totals_by_currency":totals,"brands":rows,
        "notes":{"target":"Target seluruh perusahaan dari Hoshin Plan.","dq_actual":"Realisasi laporan DQ yang di-import.",
            "radar_won":"Close Won di RADAR dari deal yang bisa dibuka pengguna ini."}}),
    )
}

#[cfg(test)]
mod tests {
    use crate::ai::tools::execute;
    use crate::projects::tests::setup;
    use crate::*;

    #[sqlx::test]
    async fn target_summary_answers_brand_periods(db: PgPool) {
        let a = setup(&db).await;
        sqlx::raw_sql(
            "insert into product_targets(id,product_name,product_key,year,currency,months,actuals,aliases,updated_at)
             values ('t1','Demo','demo',2030,'USD','{100,200,300,0,0,0,0,0,0,0,0,0}','{40,250,0,0,0,0,0,0,0,0,0,0}','{\"Demo Networks\"}',0),
                    ('t2','Other','other',2030,'IDR','{1000,0,0,0,0,0,0,0,0,0,0,0}','{0,0,0,0,0,0,0,0,0,0,0,0}','{}',0);
             insert into target_rates(year,usd_idr,updated_at) values (2030,10000,0);
             insert into customers(id,name,normalized_name,created_by,created_at,updated_at) values ('tc','T','t','o',0,0);
             insert into projects(id,tenant_id,customer_id,owner_id,deal_value,deal_currency,is_closed,current_stage,funnel_status,created_by,created_at,updated_at)
             values ('w','a','tc','o',500000,'IDR',true,'close_won','won','o',0,0);
             insert into project_products(project_id,tenant_id,product_id) select 'w','a',id from products where tenant_id='a' and lower(name)='demo';
             insert into project_stages(id,project_id,stage,date,created_by,created_at) values ('ws','w','close_won','2030-02-10','o',0);",
        )
        .execute(&db)
        .await
        .unwrap();
        let ask = async |input: Value| execute(&db, &a, "target_summary", &input).await.unwrap();

        let february = ask(json!({"year":2030,"month":2,"brand":"demo networks"})).await;
        assert_eq!(february["brand_count"], 1, "{february}");
        let row = &february["brands"][0];
        assert_eq!(
            (&row["target"], &row["dq_actual"]),
            (&json!(200.0), &json!(250.0))
        );
        assert_eq!(row["dq_gap"], -50.0);
        // Rp500,000 at the yearly rate of Rp10,000.
        assert_eq!(
            (&row["radar_won"], &row["radar_gap"]),
            (&json!(50.0), &json!(150.0))
        );

        let all = ask(json!({"year":2030,"quarter":1})).await;
        assert_eq!(all["brands"][0]["brand"], "Demo");
        assert_eq!(all["totals_by_currency"]["USD"]["target"], 600.0);
        assert_eq!(all["totals_by_currency"]["IDR"]["target"], 1000.0);

        // With a second target in rupiah, the deal counts there and no longer in the dollar row.
        sqlx::raw_sql(
            "insert into product_targets(id,product_name,product_key,year,currency,months,updated_at)
             values ('t3','Demo','demo',2030,'IDR','{0,800000,0,0,0,0,0,0,0,0,0,0}',0)",
        )
        .execute(&db)
        .await
        .unwrap();
        let both = ask(json!({"year":2030,"month":2,"brand":"demo"})).await;
        assert_eq!(both["totals_by_currency"]["USD"]["radar_won"], 0.0);
        assert_eq!(both["totals_by_currency"]["IDR"]["radar_won"], 500000.0);

        assert_eq!(
            ask(json!({"year":2030,"brand":"unknown"})).await["code"],
            "not_found"
        );
        assert_eq!(ask(json!({"month":2,"quarter":1})).await["ok"], false);
        assert_eq!(ask(json!({"month":13})).await["ok"], false);
    }
}
