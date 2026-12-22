use super::*;

fn row(customer: &str, value: &str) -> Value {
    json!({"customer":customer,"sales":"Sales","owner_email":"owner@example.org","products":"Demo","deal_value":value})
}
fn item(index: u32, action: &str, row: Value) -> Value {
    json!({"index":index,"action":action,"row":row})
}
#[sqlx::test]
async fn malformed_and_frozen_matches(db: PgPool) {
    let actor = crate::projects::tests::setup(&db).await;
    let mut bad = row("New Customer", "2500");
    bad["deal_value"] = json!(2500);
    let result = commit(
        State(db.clone()),
        Extension(actor.clone()),
        Json(json!({"rows":[item(0,"create",row("New Customer","1000")),item(1,"create",bad)]})),
    )
    .await;
    assert_eq!(result.unwrap_err().0, 400);
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from projects")
            .fetch_one(&db)
            .await
            .unwrap(),
        0
    );
    let result = commit(State(db.clone()), Extension(actor.clone()), Json(json!({"rows":[item(0,"create",row("New Customer","1000")),item(1,"update",row("New Customer","2500"))]}))).await.unwrap().0;
    assert_eq!(result["results"][0]["status"], "created");
    assert_eq!(result["results"][1]["status"], "error");
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select deal_value from projects")
            .fetch_one(&db)
            .await
            .unwrap(),
        1000
    );
    let previewed = preview(State(db.clone()), Extension(actor), Json(json!({"rows":[{ "customer":"ABC", "sales":"Sales", "owner_email":"owner@example.org", "products":"Demo", "deal_value":"1000", "poc_start":"2026-01-02T10:00:00Z", "extra":42 }]}))).await.unwrap().0;
    assert_eq!(previewed["rows"][0]["status"], "new");
    assert_eq!(previewed["rows"][0]["summary"]["deal"], "Rp\u{a0}1.000");
}

#[sqlx::test]
async fn unexpected_failure_rolls_back_batch(db: PgPool) {
    let actor = crate::projects::tests::setup(&db).await;
    sqlx::raw_sql("create function fail_second_import() returns trigger language plpgsql as $$ begin if new.deal_value = 2500 then raise exception 'synthetic failure'; end if; return new; end $$; create trigger fail_import before insert or update on projects for each row execute function fail_second_import();").execute(&db).await.unwrap();
    let result = commit(State(db.clone()), Extension(actor), Json(json!({"rows":[item(0,"create",row("First Customer","1000")),item(1,"create",row("Second Customer","2500"))]}))).await;
    assert!(result.unwrap_err().0 >= 500);
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from projects")
            .fetch_one(&db)
            .await
            .unwrap(),
        0
    );
    assert_eq!(sqlx::query_scalar::<_, i64>("select count(*) from customers where normalized_name in ('first customer','second customer')").fetch_one(&db).await.unwrap(), 0);
}

#[sqlx::test]
async fn other_spelling_and_license_end(db: PgPool) {
    let actor = crate::projects::tests::setup(&db).await;
    crate::projects::tests::two_spellings(&db).await;
    let mut good = row("ABC", "1000");
    good["products"] = json!("acme storage, Acme ISG");
    good["license_end"] = json!("31/03/2027");
    let mut bad = good.clone();
    bad["license_end"] = json!("30/02/2027");
    let body = json!({"rows":[item(0,"create",good),item(1,"create",bad)]});
    let result = commit(State(db.clone()), Extension(actor), Json(body))
        .await
        .unwrap()
        .0;
    assert_eq!(result["results"][0]["status"], "created");
    assert_eq!(result["results"][1]["status"], "error");
    let saved: (String, String) = sqlx::query_as(
        "select p.license_end,string_agg(pp.product_id,',') from projects p join project_products pp on pp.project_id=p.id group by p.id",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(saved, ("2027-03-31".into(), "a1".into()));
    let assigned: bool = sqlx::query_scalar(
        "select exists(select from personnel_products where personnel_id='o' and product_id='a1')",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert!(assigned);
}
