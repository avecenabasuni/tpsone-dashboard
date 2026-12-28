//! Renewal and next stage suggestions through the router. All data is synthetic.
use super::notifications::{due, kinds, of, panel, row, run, seed, sql};
use super::*;

async fn suggestions(r: &Router, actor: &str, key: &str) -> Value {
    let url = format!("/projects/{key}/suggestions");
    call(r, actor, "GET", &url, "", Value::Null, 200).await
}

async fn decide(r: &Router, actor: &str, path: &str, dismissed: bool, status: u16) -> Value {
    let url = format!("/projects/{path}");
    call(
        r,
        actor,
        "PUT",
        &url,
        "",
        json!({ "dismissed": dismissed }),
        status,
    )
    .await
}

/// The body the client sends when a draft is accepted unchanged.
fn accept(draft: &Value) -> Value {
    json!({
        "tenant_id": draft["tenant"]["id"], "owner_id": draft["owner"]["id"],
        "customer_id": draft["customer"]["id"], "sales_person_id": draft["sales_person"]["id"],
        "product_ids": draft["products"].as_array().unwrap().iter().map(|p| p["id"].clone()).collect::<Vec<_>>(),
        "deal_type": draft["deal_type"], "deal_value": draft["deal_value"], "deal_currency": draft["deal_currency"],
        "distributor": draft["distributor"], "target_close_month": draft["target_close_month"],
        "renewal_of": draft["renewal_of"], "link": "none",
    })
}

const WON: &str = r#"
    insert into personnel_products(personnel_id,product_id,tenant_id) values ('staff','pt','tnt_tps1');
    insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,current_stage,is_closed,
        license_end,sales_person_id,deal_value,deal_currency,distributor) values
    ('won','ps','peer','c','peer',1,0,'won','close_won',true,day(45),'s',500,'USD','Distri');
    insert into project_products(project_id,product_id,tenant_id) values ('won','pp','ps');
"#;

#[sqlx::test]
async fn a_won_deal_becomes_a_renewal_after_approval(db: PgPool) {
    let r = seed(&db).await;
    sql(&db, WON).await;
    assert_eq!(due(&db, "peer").await, [row("renewal", "won", Some("60"))]);
    assert_eq!(run(&r, "reminders").await, 1);
    assert_eq!(kinds(&panel(&r, "peer", "inbox").await), [("renewal", 1)]);

    let v = suggestions(&r, "peer", "won").await;
    assert_eq!(
        (&v["items"][0]["kind"], &v["renewed_by"]),
        (&json!("renewal"), &Value::Null)
    );
    let draft = &v["draft"];
    assert_eq!(draft["products"], json!([{"id":"pp","name":"Acme"}]));
    assert_eq!(
        (
            &draft["deal_value"],
            &draft["deal_currency"],
            &draft["distributor"]
        ),
        (&json!(500), &json!("USD"), &json!("Distri"))
    );
    let count = async || {
        sqlx::query_scalar::<_, i64>("select count(*) from projects")
            .fetch_one(&db)
            .await
            .unwrap()
    };
    assert_eq!(count().await, 1, "looking at it creates nothing");

    let made = call(&r, "peer", "POST", "/projects", "", accept(draft), 201).await;
    assert_eq!(
        (&made["deal_type"], &made["deal_value"]),
        (&json!("renewal"), &json!(500))
    );
    assert!(
        made.get("renewed_from").is_none(),
        "the project view keeps its shape"
    );
    let again = call(&r, "peer", "POST", "/projects", "", accept(draft), 409).await;
    assert!(
        again["error"]["message"]
            .as_str()
            .unwrap()
            .contains("renewal")
    );
    assert_eq!(count().await, 2);

    let key = made["id"].as_str().unwrap();
    let v = suggestions(&r, "peer", "won").await;
    assert_eq!(
        (&v["items"], &v["draft"], &v["renewed_by"]["id"]),
        (&json!([]), &Value::Null, &json!(key))
    );
    assert_eq!(suggestions(&r, "peer", key).await["renews"]["id"], "won");
    assert_eq!(panel(&r, "peer", "inbox").await["items"], json!([]));

    // Deleting the renewal brings the suggestion back.
    call(
        &r,
        "peer",
        "DELETE",
        &format!("/projects/{key}"),
        "",
        Value::Null,
        200,
    )
    .await;
    assert_eq!(
        suggestions(&r, "peer", "won").await["items"][0]["kind"],
        "renewal"
    );
}

#[sqlx::test]
async fn two_people_cannot_renew_the_same_deal(db: PgPool) {
    let r = seed(&db).await;
    sql(&db, WON).await;
    let draft = suggestions(&r, "peer", "won").await["draft"].clone();
    let send = async |actor: &'static str| {
        let req = Request::builder()
            .method("POST")
            .uri("/api/projects")
            .header("cookie", format!("radar_session={actor}"))
            .header("content-type", "application/json")
            .body(Body::from(accept(&draft).to_string()))
            .unwrap();
        r.clone().oneshot(req).await.unwrap().status().as_u16()
    };
    let (one, two) = tokio::join!(send("peer"), send("boss"));
    let mut codes = [one, two];
    codes.sort();
    assert_eq!(codes, [201, 409]);
}

#[sqlx::test]
async fn renewals_check_the_source_deal(db: PgPool) {
    let r = seed(&db).await;
    sql(&db, WON).await;
    sql(&db, "insert into customers(id,name,normalized_name,created_by,created_at,updated_at) values ('c2','Initech','initech','staff',0,0);
        insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at) values ('open','ps','peer','c2','peer',1,0),('foreign','other','far','c','far',1,0);
        update projects set funnel_status='won',is_closed=true where id='foreign';").await;
    let draft = suggestions(&r, "peer", "won").await["draft"].clone();
    let send = async |changes: Value, status: u16| {
        let mut body = accept(&draft);
        for (k, v) in changes.as_object().unwrap() {
            body[k] = v.clone();
        }
        call(&r, "peer", "POST", "/projects", "", body, status).await
    };
    send(json!({"renewal_of":"foreign"}), 404).await;
    send(json!({"renewal_of":"missing"}), 404).await;
    send(json!({"renewal_of":7}), 400).await;
    send(json!({"customer_id":"c2"}), 400).await;
    send(json!({"renewal_of":"open","customer_id":"c2"}), 400).await;
    // The suggestions of a deal are as private as the deal.
    for actor in ["far", "staff"] {
        call(
            &r,
            actor,
            "GET",
            "/projects/won/suggestions",
            "",
            Value::Null,
            404,
        )
        .await;
        decide(&r, actor, "won/suggestions/renewal", true, 404).await;
    }
    decide(&r, "peer", "won/suggestions/nope", true, 404).await;
    call(
        &r,
        "peer",
        "PUT",
        "/projects/won/suggestions/renewal",
        "",
        json!({"dismissed":"yes"}),
        400,
    )
    .await;
    // A TPS colleague with an open deal for the same product: a person must choose, nothing is joined silently.
    sql(&db, "insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at) values ('pair','tnt_tps1','staff','c','staff',1,0);
        insert into project_products(project_id,product_id,tenant_id) values ('pair','pt','tnt_tps1');").await;
    let v = send(json!({}), 409).await;
    assert_eq!(v["error"]["fields"]["link"], "link_required");
    let joined = send(json!({"link":"pair"}), 200).await;
    assert_eq!(
        (&joined["id"], &joined["joined"]),
        (&json!("pair"), &json!(true))
    );
    assert_eq!(
        suggestions(&r, "peer", "won").await["renewed_by"]["id"],
        "pair"
    );
}

#[sqlx::test]
async fn a_rejected_renewal_stays_away_until_the_licence_changes(db: PgPool) {
    let r = seed(&db).await;
    sql(&db, WON).await;
    // On a shared deal the PS side decides; one answer counts for everyone.
    sql(&db, "insert into project_divisions(project_id,tenant_id,owner_id,joined_at) values ('won','tnt_tps1','staff',0);").await;
    assert!(due(&db, "staff").await.is_empty());
    run(&r, "reminders").await;
    let v = decide(&r, "peer", "won/suggestions/renewal", true, 200).await;
    assert_eq!((&v["items"], &v["draft"]), (&json!([]), &Value::Null));
    assert_eq!(panel(&r, "peer", "inbox").await["items"], json!([]));
    sql(
        &db,
        "update projects set license_end=day(20) where id='won';",
    )
    .await;
    assert_eq!(due(&db, "peer").await, [row("renewal", "won", Some("30"))]);
    decide(&r, "peer", "won/suggestions/renewal", true, 200).await;
    assert!(due(&db, "peer").await.is_empty());
    let v = decide(&r, "peer", "won/suggestions/renewal", false, 200).await;
    assert_eq!(v["items"][0]["kind"], "renewal", "undo");
    let logged: i64 = sqlx::query_scalar(
        "select count(*) from audit_log where entity='project' and entity_id='won'",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(logged, 3);
    // A renewal somebody made by hand for the same customer and brand also ends the suggestion.
    let body = json!({"tenant_id":"ps","customer_id":"c","sales_person_id":"s","product_ids":["pp"],"deal_type":"renewal","link":"new"});
    call(&r, "peer", "POST", "/projects", "", body, 201).await;
    assert!(due(&db, "peer").await.is_empty());
}

#[sqlx::test]
async fn poc_data_suggests_the_next_stage(db: PgPool) {
    let r = seed(&db).await;
    sql(&db, "insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,poc_start,poc_end) values
        ('start','tnt_tps1','staff','c','staff',ms(),0,'in_funnel',day(-1),day(20)),
        ('later','tnt_tps1','staff','c','staff',ms(),0,'in_funnel',day(5),day(20)),
        ('done','tnt_tps1','staff','c','staff',ms(),0,'in_funnel',day(-9),day(-1)),
        ('skip','tnt_tps1','staff','c','staff',ms(),0,'in_funnel',day(-9),day(-1));
        update projects set poc_result='success',current_stage='poc' where id='done';
        update projects set poc_result='failed',current_stage='poc' where id='skip';
        insert into project_stages(id,project_id,tenant_id,stage,date,created_by,created_at) values ('d','done','tnt_tps1','poc',day(-9),'staff',0),('k','skip','tnt_tps1','poc',day(-9),'staff',0);").await;
    let wanted = [
        row("next_stage", "done", Some("tech_proposal")),
        row("next_stage", "start", Some("poc")),
    ];
    assert_eq!(due(&db, "staff").await, wanted);
    run(&r, "reminders").await;
    let list = panel(&r, "staff", "inbox").await;
    assert_eq!(kinds(&list), [("next_stage", 1), ("next_stage", 1)]);
    let mut projects: Vec<_> = list["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["items"][0]["project"]["id"].as_str().unwrap())
        .collect();
    projects.sort();
    assert_eq!(projects, ["done", "start"]);
    let stage: Option<String> =
        sqlx::query_scalar("select current_stage from projects where id='start'")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(stage, None, "nothing moves by itself");
    call(
        &r,
        "staff",
        "POST",
        "/projects/done/stages",
        "",
        json!({"stage":"tech_proposal"}),
        201,
    )
    .await;
    assert_eq!(
        due(&db, "staff").await,
        [row("next_stage", "start", Some("poc"))]
    );
    decide(&r, "staff", "start/suggestions/next_stage", true, 200).await;
    assert!(due(&db, "staff").await.is_empty());
    // Suggestions are optional, so a supervisor never hears about them.
    decide(&r, "staff", "start/suggestions/next_stage", false, 200).await;
    run(&r, "reminders").await;
    sql(&db, "update reminders set created_at=0;").await;
    run(&r, "reminders").await;
    assert_eq!(panel(&r, "boss", "inbox").await["items"], json!([]));
}

#[sqlx::test]
async fn admins_are_asked_for_the_dq_report(db: PgPool) {
    let r = seed(&db).await;
    let day: i32 =
        sqlx::query_scalar("select extract(day from now() at time zone 'Asia/Jakarta')::int")
            .fetch_one(&db)
            .await
            .unwrap();
    let missing = async || due(&db, "admin").await.iter().any(|d| d.0 == "dq");
    assert!(!missing().await, "no targets, no question");
    sql(&db, "insert into product_targets(id,product_key,product_name,year,currency,months,actuals,updated_at) values ('t','acme','Acme',
        extract(year from (now() at time zone 'Asia/Jakarta') - interval '1 month'),'USD',array_fill(10::bigint,array[12]),array_fill(0::bigint,array[12]),0);").await;
    assert_eq!(missing().await, day > 5);
    if day > 5 {
        run(&r, "reminders").await;
        let list = panel(&r, "admin", "inbox").await;
        let item = &of(&list, "dq")["items"][0];
        assert_eq!(
            (&item["project"], item["due"].as_str().unwrap().len()),
            (&Value::Null, 7)
        );
    }
    assert!(!due(&db, "boss").await.iter().any(|d| d.0 == "dq"));
    sql(
        &db,
        "update product_targets set actuals=array_fill(1::bigint,array[12]);",
    )
    .await;
    assert!(!missing().await);
}
