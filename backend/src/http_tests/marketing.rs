//! The Marketing division: its Hoshin Plan, who may open and report it, and that deals stay out of it.
//! All names, codes and figures are synthetic.
use super::*;

/// `lead` manages the Marketing team and `writer` reports to them. `staff` works in TPS 1.
async fn marketing(db: &PgPool) -> Router {
    let r = fixture(db).await;
    sqlx::raw_sql(r#"
 insert into "user"(id,email,name) values ('ul','lead@example.invalid','Lead'),('uw','writer@example.invalid','Writer'),('ud','designer@example.invalid','Designer'),('ug','gm@example.invalid','GM');
 insert into personnel(id,email,full_name,short_name,role,user_id,supervisor_id) values
  ('lead','lead@example.invalid','Lead Person','Lead','manager','ul',null),
  ('writer','writer@example.invalid','Writer Person','Writer','staff','uw','lead'),
  ('designer','designer@example.invalid','Designer Person','Designer','staff','ud','lead'),
  ('gm','gm@example.invalid','GM Person','GM','gm','ug',null);
 insert into tenants(id,name,division,created_at,updated_at) values('mkt','Marketing','marketing',0,0);
 insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values('mkt','lead',0,0),('mkt','writer',0,0),('mkt','designer',0,0);
 insert into session(id,user_id,token,expires_at,updated_at) values ('sl','ul','lead',4102444800000,0),('sw','uw','writer',4102444800000,0),('sd','ud','designer',4102444800000,0),('sg','ug','gm',4102444800000,0);
 "#).execute(db).await.unwrap();
    r
}

fn kpi(code: &str, parent: Option<&str>, pic: &str, monthly: f64) -> Value {
    json!({"code":code,"parent_code":parent,"category":"Customer","objective":"","goal":"","title":format!("KPI {code}"),
        "measurement":"link","unit":"post","pic_name":pic,"months":vec![monthly;12]})
}

fn plan(rows: Value) -> Value {
    json!({"tenant_id":"mkt","year":2027,"rows":rows,"people":[{"name":"Lead Person","personnel_id":"lead"},{"name":"Writer Person","personnel_id":"writer"}]})
}

async fn listed(r: &Router, actor: &str) -> Value {
    call(r, actor, "GET", "/kpis?year=2027", "", Value::Null, 200).await
}

fn find<'a>(list: &'a Value, code: &str) -> &'a Value {
    let items = list["items"].as_array().unwrap();
    items.iter().find(|x| x["code"] == code).unwrap()
}

async fn seeded(db: &PgPool) -> (Router, String, String) {
    let r = marketing(db).await;
    let rows = json!([
        kpi("M.1", Some("GOAL"), "Lead Person", 2.0),
        kpi("M.1.1", Some("M.1"), "Writer Person", 1.5)
    ]);
    let saved = call(&r, "admin", "POST", "/kpis/import", "", plan(rows), 200).await;
    assert_eq!(saved, json!({"year":2027,"saved":2}));
    let list = listed(&r, "admin").await;
    let key = |code: &str| find(&list, code)["id"].as_str().unwrap().to_owned();
    (r, key("M.1"), key("M.1.1"))
}

#[sqlx::test]
async fn plan_is_visible_to_the_team_gm_and_admin_only(db: PgPool) {
    let (r, _, child) = seeded(&db).await;
    for (actor, parent, own) in [
        ("admin", true, true),
        ("lead", true, true),
        ("writer", false, true),
        ("designer", false, false),
        ("gm", false, false),
    ] {
        let list = listed(&r, actor).await;
        assert_eq!(list["years"], json!([2027]), "{actor}");
        assert_eq!(find(&list, "M.1")["editable"], parent, "{actor}");
        assert_eq!(find(&list, "M.1.1")["editable"], own, "{actor}");
        assert_eq!(list["teams"][0]["people"].as_array().unwrap().len(), 3);
    }
    let list = listed(&r, "admin").await;
    let item = find(&list, "M.1.1");
    assert_eq!(item["months"], json!(vec![1.5; 12]));
    assert_eq!(item["pic"]["short_name"], "Writer");
    assert_eq!(item["results"], json!([]));

    let hidden = json!({"years":[],"teams":[],"items":[]});
    assert_eq!(listed(&r, "staff").await, hidden);
    let url = format!("/kpis/{child}/results/1");
    call(&r, "staff", "PUT", &url, "", json!({"value":1}), 404).await;
    // Leaving the team also ends access to one's own KPIs.
    sqlx::query("update tenant_members set active=false where personnel_id='writer'")
        .execute(&db)
        .await
        .unwrap();
    call(&r, "writer", "PUT", &url, "", json!({"value":1}), 403).await;
}

#[sqlx::test]
async fn results_are_entered_by_the_pic_or_their_lead(db: PgPool) {
    let (r, parent, child) = seeded(&db).await;
    let url = |key: &str, month: u8| format!("/kpis/{key}/results/{month}");
    let proof = "https://example.invalid/post/1";
    let body = json!({"value":3,"note":" First  post ","evidence":[proof]});
    let item = call(&r, "writer", "PUT", &url(&child, 1), "", body, 200).await;
    let result = &item["results"][0];
    assert_eq!(
        (&result["month"], &result["value"], &result["note"]),
        (&json!(1), &json!(3), &json!("First post"))
    );
    assert_eq!(result["evidence"], json!([proof]));
    assert_eq!(result["updated_by"], "Writer");

    let one = json!({"value":1});
    call(&r, "lead", "PUT", &url(&child, 2), "", one.clone(), 200).await;
    for (actor, key) in [("writer", &parent), ("designer", &child), ("gm", &child)] {
        call(&r, actor, "PUT", &url(key, 1), "", one.clone(), 403).await;
    }
    for bad in [
        json!({"value":-1}),
        json!({"value":"3"}),
        json!({"note":"no value"}),
        json!({"value":1,"evidence":["http://example.invalid/"]}),
        json!({"value":1,"note":"x".repeat(501)}),
        json!({}),
    ] {
        call(&r, "writer", "PUT", &url(&child, 1), "", bad, 400).await;
    }
    call(&r, "writer", "PUT", &url(&child, 13), "", one, 404).await;

    // Zero is a report, null takes the report back.
    let zero = json!({"value":0});
    let item = call(&r, "writer", "PUT", &url(&child, 2), "", zero, 200).await;
    assert_eq!(item["results"][1]["value"], 0);
    let none = json!({"value":null});
    let item = call(&r, "writer", "PUT", &url(&child, 2), "", none, 200).await;
    assert_eq!(item["results"].as_array().unwrap().len(), 1);
    let logged: i64 = sqlx::query_scalar(
        "select count(*) from audit_log where entity='kpi_result' and tenant_id='mkt'",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(logged, 4);
}

#[sqlx::test]
async fn a_second_import_keeps_results_and_linked_people(db: PgPool) {
    let (r, _, child) = seeded(&db).await;
    let url = format!("/kpis/{child}/results/1");
    call(&r, "writer", "PUT", &url, "", json!({"value":7}), 200).await;

    let mut row = kpi("M.1.1", Some("M.1"), "Writer Person", 4.0);
    row["actuals"] = json!([1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    let body =
        json!({"tenant_id":"mkt","year":2027,"rows":[row, kpi("M.2", None, "Someone New", 1.0)]});
    call(&r, "admin", "POST", "/kpis/import", "", body, 200).await;
    let list = listed(&r, "admin").await;
    assert_eq!(list["items"].as_array().unwrap().len(), 3);
    let item = find(&list, "M.1.1");
    assert_eq!(
        (&item["id"], &item["months"][0]),
        (&json!(child), &json!(4))
    );
    assert_eq!(item["pic"]["id"], "writer");
    let values: Vec<_> = item["results"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| (x["month"].clone(), x["value"].clone()))
        .collect();
    // January stays what the person entered, February comes from the file.
    assert_eq!(values, [(json!(1), json!(7)), (json!(2), json!(2))]);

    // An account that is added later is linked to every KPI of that name at once.
    assert!(find(&list, "M.2")["pic"]["id"].is_null());
    let body = json!({"tenant_id":"mkt","year":2027,"people":[{"name":"Someone New","personnel_id":"designer"}]});
    let linked = call(&r, "admin", "PUT", "/kpis/people", "", body.clone(), 200).await;
    assert_eq!(linked, json!({"year":2027,"updated":1}));
    call(&r, "lead", "PUT", "/kpis/people", "", body, 403).await;
    let list = listed(&r, "designer").await;
    assert_eq!(find(&list, "M.2")["pic"]["name"], "Someone New");
    assert_eq!(find(&list, "M.2")["editable"], true);
}

#[sqlx::test]
async fn import_is_for_admins_and_all_or_nothing(db: PgPool) {
    let r = marketing(&db).await;
    let good = kpi("M.1", None, "Lead Person", 1.0);
    let with = |key: &str, value: Value| {
        let mut row = kpi("M.2", None, "Lead Person", 1.0);
        row[key] = value;
        plan(json!([good, row]))
    };
    for actor in ["lead", "gm", "staff"] {
        let body = plan(json!([good]));
        call(&r, actor, "POST", "/kpis/import", "", body, 403).await;
    }
    for body in [
        with("code", json!("M.1")),
        with("code", json!("M 2 <b>")),
        with("code", json!("")),
        with("title", json!(" ")),
        with("pic_name", json!(null)),
        with("months", json!([1, 2, 3])),
        with("months", json!([-1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
        plan(json!([])),
    ] {
        let error = call(&r, "admin", "POST", "/kpis/import", "", body, 400).await;
        assert!(error["error"]["fields"]["rows"].is_string());
    }
    // Only a Marketing team, and only its own members as PIC.
    let mut body = plan(json!([good]));
    body["tenant_id"] = json!("tnt_tps1");
    call(&r, "admin", "POST", "/kpis/import", "", body, 400).await;
    let mut body = plan(json!([good]));
    body["people"][0]["personnel_id"] = json!("staff");
    call(&r, "admin", "POST", "/kpis/import", "", body, 400).await;
    let left: i64 = sqlx::query_scalar("select (select count(*) from kpi_items)+(select count(*) from audit_log where entity like 'kpi%')")
        .fetch_one(&db).await.unwrap();
    assert_eq!(left, 0);
}

#[sqlx::test]
async fn admins_correct_and_delete_a_kpi(db: PgPool) {
    let (r, parent, child) = seeded(&db).await;
    let url = format!("/kpis/{child}");
    let body = json!({"unit":"video","pic_id":"designer","months":[0,0,1,0,0,1,0,0,1,0,0,1]});
    call(&r, "lead", "PUT", &url, "", body.clone(), 403).await;
    let item = call(&r, "admin", "PUT", &url, "", body, 200).await;
    assert_eq!(item["title"], "KPI M.1.1");
    assert_eq!(item["unit"], "video");
    assert_eq!(item["pic"]["name"], "Designer Person");
    assert_eq!(item["months"][2], 1);
    for bad in [
        json!({"title":""}),
        json!({"pic_id":"staff"}),
        json!({"months":[1]}),
        json!({}),
    ] {
        call(&r, "admin", "PUT", &url, "", bad, 400).await;
    }
    call(&r, "lead", "DELETE", &url, "", Value::Null, 403).await;
    call(&r, "admin", "DELETE", &url, "", Value::Null, 200).await;
    call(&r, "admin", "DELETE", &url, "", Value::Null, 404).await;
    let list = listed(&r, "admin").await;
    assert_eq!(list["items"].as_array().unwrap().len(), 1);
    assert_eq!(list["items"][0]["id"], json!(parent));
}

#[sqlx::test]
async fn marketing_owns_no_deals(db: PgPool) {
    let r = marketing(&db).await;
    let deal = json!({"tenant_id":"mkt","customer_id":"c","owner_id":"lead","product_ids":["p"]});
    let error = call(&r, "lead", "POST", "/projects", "", deal, 400).await;
    let fields = &error["error"]["fields"];
    assert!(
        fields["tenant_id"].as_str().unwrap().contains("Marketing"),
        "{fields}"
    );
    let file = json!({"tenant_id":"mkt","rows":[{}]});
    for url in ["/projects/import/preview", "/projects/import/commit"] {
        call(&r, "lead", "POST", url, "", file.clone(), 400).await;
    }
    // Everyone can work on their activities, whatever the division.
    let body = json!({"tenant_id":"mkt","type_id":"meeting","date":"2026-11-02","summary":"Vendor meeting"});
    call(&r, "writer", "POST", "/activities", "", body, 201).await;
}

#[sqlx::test]
async fn reports_ignore_a_selected_marketing_team(db: PgPool) {
    let r = marketing(&db).await;
    let quarter = "?year=2027&quarter=1";
    for url in [
        "/reports/summary?month=2027-01".to_owned(),
        format!("/reports/technical{quarter}"),
        format!("/reports/commercial{quarter}"),
        format!("/reports/insights{quarter}"),
        "/reports/monthly-won?year=2027".to_owned(),
    ] {
        let alone = call(&r, "admin", "GET", &url, "tnt_tps1", Value::Null, 200).await;
        let both = call(&r, "admin", "GET", &url, "tnt_tps1,mkt", Value::Null, 200).await;
        assert_eq!(alone, both, "{url}");
        call(&r, "writer", "GET", &url, "", Value::Null, 200).await;
    }
}

#[sqlx::test]
async fn a_team_with_data_keeps_its_kind_of_division(db: PgPool) {
    let (r, _, _) = seeded(&db).await;
    let body = |name: &str, division: &str| json!({"name":name,"division":division});
    let sales = body("Marketing", "ps");
    call(&r, "admin", "PATCH", "/tenants/mkt", "", sales, 400).await;
    let url = "/tenants/private";
    let to_marketing = body("Private", "marketing");
    sqlx::raw_sql("insert into customers(id,name,normalized_name,created_by,created_at,updated_at) values('c','C','c','admin',0,0);
        insert into projects(id,tenant_id,customer_id,owner_id,deal_value,deal_currency,funnel_status,created_by,created_at,updated_at) values('d','private','c','admin',0,'IDR','in_funnel','admin',0,0);
        insert into project_divisions(project_id,tenant_id,owner_id,joined_at) values('d','private','admin',0) on conflict do nothing;")
        .execute(&db).await.unwrap();
    call(&r, "admin", "PATCH", url, "", to_marketing.clone(), 400).await;
    sqlx::raw_sql("delete from project_divisions; delete from projects;")
        .execute(&db)
        .await
        .unwrap();
    let team = call(&r, "admin", "PATCH", url, "", to_marketing, 200).await;
    assert_eq!(team["division"], "marketing");
    let unknown = body("Other", "sales");
    call(&r, "admin", "POST", "/tenants", "", unknown, 400).await;

    // Deleting an archived team for good takes its plan with it.
    call(
        &r,
        "admin",
        "POST",
        "/tenants/mkt/archive",
        "",
        json!({}),
        200,
    )
    .await;
    let preview = call(
        &r,
        "admin",
        "GET",
        "/tenants/mkt/delete-preview",
        "",
        Value::Null,
        200,
    )
    .await;
    assert_eq!(preview["counts"]["kpis"], 2);
    // Teams with deals have no plan, so the number is not reported for them.
    let url = "/tenants/tnt_tps1/delete-preview";
    let other = call(&r, "admin", "GET", url, "", Value::Null, 200).await;
    assert!(other["counts"].get("kpis").is_none());
    assert!(other["counts"]["projects"].is_number());
    let confirm = json!({"confirm_name":"Marketing"});
    call(&r, "admin", "DELETE", "/tenants/mkt", "", confirm, 200).await;
    let left: i64 = sqlx::query_scalar("select count(*) from kpi_items")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(left, 0);
}
