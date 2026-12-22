//! Monthly targets, the Hoshin import, and the 0009 upgrade path. All amounts are synthetic.
use super::*;

fn row(name: &str, monthly: i64) -> Value {
    json!({"product_name":name,"currency":"USD","months":vec![monthly;12]})
}

#[sqlx::test]
async fn only_admins_write_targets(db: PgPool) {
    let r = fixture(&db).await;
    let body = json!({"year":2027,"rows":[row("Acme", 1)]});
    call(&r, "staff", "POST", "/targets/import", "", body, 403).await;
    let body = json!({"year":2027,"usd_idr_rate":15000});
    call(&r, "staff", "PUT", "/targets/rate", "", body, 403).await;
    let list = call(
        &r,
        "staff",
        "GET",
        "/targets?year=2027",
        "",
        Value::Null,
        200,
    )
    .await;
    assert_eq!(list, json!({"items":[],"usd_idr_rate":null}));
}

#[sqlx::test]
async fn import_updates_by_brand_and_keeps_absent_fields(db: PgPool) {
    let r = fixture(&db).await;
    let mut first = row("ACME-ISG", 100);
    first["aliases"] = json!(["Acme Storage", " Acme  Storage "]);
    first["fy_start"] = json!("2026-11");
    let body = json!({"year":2027,"usd_idr_rate":15000,"rows":[first,row("Globex",5)]});
    let saved = call(&r, "admin", "POST", "/targets/import", "", body, 200).await;
    assert_eq!(saved, json!({"year":2027,"saved":2}));

    // The other workbook writes the brand differently and carries no target months.
    let update = json!({"product_name":"acme storage","currency":"USD","tier":1,"actuals":[7,0,0,0,0,0,0,0,0,0,0,3]});
    let body = json!({"year":2027,"rows":[update]});
    call(&r, "admin", "POST", "/targets/import", "", body, 200).await;
    let list = call(
        &r,
        "staff",
        "GET",
        "/targets?year=2027",
        "",
        Value::Null,
        200,
    )
    .await;
    assert_eq!(list["usd_idr_rate"], 15000);
    assert_eq!(list["items"].as_array().unwrap().len(), 2);
    let acme = &list["items"][0];
    assert_eq!(acme["product_name"], "ACME-ISG");
    assert_eq!(acme["aliases"], json!(["Acme Storage"]));
    assert_eq!(acme["fy_start"], "2026-11");
    assert_eq!(acme["tier"], 1);
    assert_eq!((&acme["q1"], &acme["total"]), (&json!(300), &json!(1200)));
    assert_eq!(acme["actuals"][11], 3);

    // Null clears a field. The quarterly body from older clients still works.
    let body = json!({"product_name":"Acme ISG","year":2027,"currency":"USD","tier":null,"q1":10,"q2":0,"q3":0,"q4":2});
    let item = call(&r, "admin", "PUT", "/targets", "", body, 200).await;
    assert_eq!(item["id"], acme["id"]);
    assert_eq!(item["product_name"], "Acme ISG");
    assert!(item["tier"].is_null());
    assert_eq!(item["months"], json!([3, 3, 4, 0, 0, 0, 0, 0, 0, 0, 1, 1]));
    assert_eq!(item["actuals"][0], 7);
}

#[sqlx::test]
async fn import_is_all_or_nothing(db: PgPool) {
    let r = fixture(&db).await;
    let bad = json!({"product_name":"Globex","currency":"USD","months":[-1,0,0,0,0,0,0,0,0,0,0,0]});
    for rows in [
        json!([row("Acme", 1), bad]),
        json!([row("Acme", 1), row("A.C.M.E", 2)]),
        json!([row("Acme", 1), {"product_name":"Empty","currency":"USD"}]),
        json!([]),
    ] {
        let body = json!({"year":2027,"usd_idr_rate":15000,"rows":rows});
        let error = call(&r, "admin", "POST", "/targets/import", "", body, 400).await;
        assert!(error["error"]["fields"]["rows"].is_string());
    }
    let body = json!({"year":2027,"usd_idr_rate":5,"rows":[row("Acme",1)]});
    call(&r, "admin", "POST", "/targets/import", "", body, 400).await;
    let left: i64 = sqlx::query_scalar("select (select count(*) from product_targets)+(select count(*) from target_rates)+(select count(*) from audit_log where entity in ('product_target','target_rate'))")
        .fetch_one(&db).await.unwrap();
    assert_eq!(left, 0);
}

#[sqlx::test]
async fn rate_can_be_changed_and_cleared(db: PgPool) {
    let r = fixture(&db).await;
    for rate in [json!(15000), json!(14000), Value::Null] {
        let body = json!({"year":2027,"usd_idr_rate":rate});
        call(&r, "admin", "PUT", "/targets/rate", "", body, 200).await;
        let list = call(
            &r,
            "staff",
            "GET",
            "/targets?year=2027",
            "",
            Value::Null,
            200,
        )
        .await;
        assert_eq!(list["usd_idr_rate"], rate);
    }
    for rate in [json!(999), json!("15000"), json!(1_000_001)] {
        let body = json!({"year":2027,"usd_idr_rate":rate});
        call(&r, "admin", "PUT", "/targets/rate", "", body, 400).await;
    }
    // Leaving the rate out is a mistake, not a request to clear it.
    let body = json!({"year":2027});
    call(&r, "admin", "PUT", "/targets/rate", "", body, 400).await;
}

#[sqlx::test]
async fn concurrent_saves_of_one_brand_make_one_target(db: PgPool) {
    let r = fixture(&db).await;
    let save = async |name: &str| {
        let mut body = row(name, 1);
        body["year"] = json!(2027);
        call(&r, "admin", "PUT", "/targets", "", body, 200).await
    };
    tokio::join!(save("Acme ISG"), save("ACME-ISG"), save("acme isg"));
    let count: i64 = sqlx::query_scalar("select count(*) from product_targets")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(count, 1);
}

#[sqlx::test]
async fn brand_rate_is_kept_changed_and_cleared(db: PgPool) {
    let r = fixture(&db).await;
    let save = async |rate: Option<Value>, status: u16| {
        let mut body = row("Acme", 1);
        body["year"] = json!(2027);
        if let Some(rate) = rate {
            body["usd_idr_rate"] = rate;
        }
        call(&r, "admin", "PUT", "/targets", "", body, status).await
    };
    assert_eq!(save(None, 200).await["usd_idr_rate"], Value::Null);
    assert_eq!(save(Some(json!(14000)), 200).await["usd_idr_rate"], 14000);
    // A client that does not know the field keeps the stored rate.
    assert_eq!(save(None, 200).await["usd_idr_rate"], 14000);
    for rate in [json!(999), json!("14000"), json!(1_000_001)] {
        save(Some(rate), 400).await;
    }
    assert_eq!(
        save(Some(Value::Null), 200).await["usd_idr_rate"],
        Value::Null
    );
}

#[sqlx::test(migrations = false)]
async fn migration_spreads_existing_quarters(db: PgPool) {
    let migrator = sqlx::migrate!();
    let run = async |after: i64, until: i64| {
        for m in migrator
            .iter()
            .filter(|m| m.version > after && m.version <= until)
        {
            sqlx::raw_sql(sqlx::AssertSqlSafe(m.sql.as_str().to_owned()))
                .execute(&db)
                .await
                .unwrap();
        }
    };
    run(0, 8).await;
    sqlx::raw_sql("insert into product_targets(id,product_key,product_name,year,currency,q1,q2,q3,q4,updated_at) values('t','acme','Acme',2026,'IDR',10,0,3,1000000000000000,0)")
        .execute(&db).await.unwrap();
    run(8, 9).await;
    let (months, quarters): (Vec<i64>, Vec<i64>) =
        sqlx::query_as("select months,array[q1,q2,q3,q4] from product_targets")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(quarters, [10, 0, 3, 1_000_000_000_000_000]);
    assert_eq!(months[..9], [3, 3, 4, 0, 0, 0, 1, 1, 1]);
}

#[sqlx::test]
async fn product_sync_creates_missing_brands_once(db: PgPool) {
    let r = fixture(&db).await;
    let mut acme = row("Acme ISG", 100);
    acme["aliases"] = json!(["Acme Storage"]);
    let rupiah = json!({"product_name":"Acme ISG","currency":"IDR","months":vec![1;12]});
    let rows = [acme, rupiah, row("Globex", 5), row("Initech", 5)];
    let body = json!({"year":2027,"rows":rows});
    call(&r, "admin", "POST", "/targets/import", "", body, 200).await;
    sqlx::raw_sql("insert into products(id,name,tenant_id,active) values('p1','Acme Storage','tnt_tps1',true),('p2','Globex','tnt_tps1',false);
        insert into tenants(id,name,status,created_at,updated_at) values('gone','Gone','archived',0,0);")
        .execute(&db).await.unwrap();

    let url = "/targets/products?year=2027";
    call(&r, "staff", "GET", url, "", Value::Null, 403).await;
    let preview = call(&r, "admin", "GET", url, "", Value::Null, 200).await;
    let of = |team: &str| {
        preview["items"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|i| i["tenant"]["id"] == team)
            .map(|i| {
                (
                    i["brand"].clone(),
                    i["status"].clone(),
                    i["product_name"].clone(),
                )
            })
            .collect::<Vec<_>>()
    };
    let item =
        |brand: &str, status: &str, name: Option<&str>| (json!(brand), json!(status), json!(name));
    assert_eq!(
        of("tnt_tps1"),
        [
            item("Acme ISG", "exists", Some("Acme Storage")),
            item("Globex", "inactive", Some("Globex")),
            item("Initech", "new", None),
        ]
    );
    assert_eq!(of("private").len(), 3);
    assert!(of("gone").is_empty());

    let post = "/targets/products";
    let body = json!({"year":2027,"tenant_ids":["tnt_tps1","private"]});
    call(&r, "staff", "POST", post, "", body.clone(), 403).await;
    let first = call(&r, "admin", "POST", post, "", body.clone(), 200).await;
    assert_eq!(first, json!({"year":2027,"created":4}));
    let second = call(&r, "admin", "POST", post, "", body, 200).await;
    assert_eq!(second, json!({"year":2027,"created":0}));
    for (teams, code) in [
        (json!(["nope"]), 404),
        (json!(["gone"]), 400),
        (json!([]), 400),
    ] {
        let body = json!({"year":2027,"tenant_ids":teams});
        call(&r, "admin", "POST", post, "", body, code).await;
    }
    let audited: i64 = sqlx::query_scalar("select count(*) from audit_log where entity='product' and action='create' and tenant_id in ('tnt_tps1','private') and changes_json::jsonb->'after'->>'name' is not null")
        .fetch_one(&db).await.unwrap();
    assert_eq!(audited, 4);
    let untouched: bool = sqlx::query_scalar("select active from products where id='p2'")
        .fetch_one(&db)
        .await
        .unwrap();
    assert!(!untouched);
    let listed = call(
        &r,
        "staff",
        "GET",
        "/products",
        "tnt_tps1",
        Value::Null,
        200,
    )
    .await;
    let keys: Vec<_> = listed
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["brand_key"].clone())
        .collect();
    assert_eq!(keys, [json!("acmeisg"), json!("globex"), json!("initech")]);
}
