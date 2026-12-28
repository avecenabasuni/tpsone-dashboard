//! PS and TPS dashboard reports. All names and amounts are synthetic.
//! Quarter figures use a fixed far year; everything that depends on today is seeded relative to it.
use super::*;

const ALL: &str = "tnt_tps1,ps";
const Q1: &str = "year=2031&quarter=1";

/// `day(n)` is today plus n days in Jakarta, `month(n)` the month n months from now.
async fn seed(db: &PgPool, sql: &'static str) -> Router {
    let router = fixture(db).await;
    sqlx::raw_sql(r#"
        create function day(n int) returns text language sql as
            $$ select ((now() at time zone 'Asia/Jakarta')::date + n)::text $$;
        create function month(n int) returns text language sql as
            $$ select to_char((now() at time zone 'Asia/Jakarta') + make_interval(months => n), 'YYYY-MM') $$;
        insert into tenants(id,name,division,created_at,updated_at)
        values ('ps','Licensing','ps',0,0), ('other','Other','tps',0,0);
        insert into personnel(id,email,full_name,short_name,role) values
            ('peer','peer@example.invalid','Peer','P','staff'),
            ('far','far@example.invalid','Far','F','staff');
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at)
        values ('ps','peer',0,0), ('other','far',0,0);
        insert into customers(id,name,normalized_name,created_by,created_at,updated_at)
        values ('c','Globex','globex','staff',0,0);
    "#).execute(db).await.unwrap();
    sqlx::raw_sql(sql).execute(db).await.unwrap();
    router
}

async fn report(r: &Router, actor: &str, path: &str) -> Value {
    let url = format!("/reports/{path}");
    call(r, actor, "GET", &url, ALL, Value::Null, 200).await
}

fn counted(count: i64, idr: i64, usd: i64) -> Value {
    json!({"count":count,"value":{"idr":idr,"usd":usd}})
}

fn ids(list: &Value) -> Vec<&str> {
    list.as_array()
        .unwrap()
        .iter()
        .map(|v| v["id"].as_str().unwrap())
        .collect()
}

fn named<'a>(list: &'a Value, pointer: &str, name: &str) -> &'a Value {
    list.as_array()
        .unwrap()
        .iter()
        .find(|v| v.pointer(pointer).unwrap() == name)
        .unwrap()
}

#[sqlx::test]
async fn empty_database_returns_complete_shapes(db: PgPool) {
    let r = fixture(&db).await;
    let get = async |path: &str| call(&r, "admin", "GET", path, "tnt_tps1", Value::Null, 200).await;
    let zero = counted(0, 0, 0);
    let c = get(&format!("/reports/commercial?{Q1}")).await;
    assert_eq!((&c["year"], &c["quarter"]), (&json!(2031), &json!(1)));
    assert!(c["usd_idr_rate"].is_null());
    for key in [
        "open",
        "commit",
        "closing",
        "overdue",
        "won",
        "won_previous",
        "renewal",
        "unregistered",
    ] {
        assert_eq!(c["kpi"][key], zero, "{key}");
    }
    assert_eq!(c["status"].as_array().unwrap().len(), 3);
    assert_eq!(c["mix"].as_array().unwrap().len(), 3);
    let buckets: Vec<_> = c["renewals"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["bucket"].clone())
        .collect();
    assert_eq!(buckets, ["past", "30", "60", "90"]);
    for key in [
        "distributors",
        "closing_deals",
        "overdue_deals",
        "renewal_deals",
        "unregistered_deals",
        "top_deals",
        "people",
    ] {
        assert_eq!(c[key], json!([]), "{key}");
    }
    assert_eq!(
        c["divisions"],
        json!([{"division":"tps","open":zero,"commit":zero,"won":zero}])
    );
    assert_eq!(
        c["quality"],
        json!({"open":0,"no_value":0,"no_target_close":0,
        "no_deal_type":0,"no_distributor":0,"no_deal_reg":0})
    );

    let t = get(&format!("/reports/technical?{Q1}")).await;
    assert_eq!(
        t["kpi"],
        json!({
        "open":0,"needs_update":0,"poc_running":0,"poc_attention":0,"poc_success":0,"poc_failed":0,
        "poc_success_previous":0,"poc_failed_previous":0,"poc_days":null,"poc_days_previous":null,
        "won":0,"lost":0,"won_previous":0,"lost_previous":0,
        "activities":0,"activities_previous":0,"certs_expiring":0})
    );
    let stages: Vec<_> = t["stages"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["stage"].clone())
        .collect();
    assert_eq!(
        stages,
        [
            "presentation",
            "demo_solution",
            "sizing",
            "assessment",
            "poc",
            "tech_proposal"
        ]
    );
    assert_eq!(
        t["stages"][0],
        json!({"stage":"presentation","count":0,"avg_days":null})
    );
    for key in ["pocs", "activity_types", "people"] {
        assert_eq!(t[key], json!([]), "{key}");
    }
    assert_eq!(
        t["certifications"],
        json!({"valid":0,"expiring":0,"expired":0,
        "expiring_items":[],"brands":[]})
    );
}

#[sqlx::test]
async fn refuses_bad_periods_and_unreadable_owners(db: PgPool) {
    let r = seed(&db, "select 1").await;
    let long = "x".repeat(65);
    for name in ["commercial", "technical"] {
        for query in [
            "",
            "year=2031",
            "quarter=1",
            "year=1999&quarter=1",
            "year=2101&quarter=1",
            "year=2031&quarter=0",
            "year=2031&quarter=5",
            "year=x&quarter=1",
            &format!("{Q1}&owner={long}"),
        ] {
            let url = format!("/reports/{name}?{query}");
            call(&r, "admin", "GET", &url, ALL, Value::Null, 400).await;
        }
        for (actor, owner) in [
            ("staff", "peer"),
            ("staff", "nobody"),
            ("admin", "nobody"),
            ("admin", ""),
        ] {
            let url = format!("/reports/{name}?{Q1}&owner={owner}");
            call(&r, actor, "GET", &url, "tnt_tps1", Value::Null, 404).await;
        }
        let url = format!("/reports/{name}?{Q1}&owner=staff");
        call(&r, "staff", "GET", &url, "tnt_tps1", Value::Null, 200).await;
    }
}

#[sqlx::test]
async fn shared_deals_count_once_and_credit_every_owner_in_scope(db: PgPool) {
    let r = seed(&db, r#"
        insert into projects(id,tenant_id,customer_id,owner_id,deal_value,funnel_status,current_stage,
                             poc_start,created_by,created_at,updated_at) values
          ('shared','tnt_tps1','c','staff',100,'commit','poc',day(-1),'staff',0,0),
          ('peers','ps','c','peer',20,'in_funnel',null,null,'peer',0,0),
          ('outside','other','c','far',7000,'commit','poc',day(-1),'far',0,0),
          ('deleted','tnt_tps1','c','staff',9000,'commit','poc',day(-1),'staff',0,0);
        update projects set deleted_at=1 where id='deleted';
        insert into project_divisions(project_id,tenant_id,owner_id,joined_at) values ('shared','ps','peer',1);
        update projects set created_at = extract(epoch from timestamptz '2031-01-02 00:00+07') * 1000
          where id in ('shared','peers','outside','deleted');
        insert into audit_log(id, actor_personnel_id, source, entity, entity_id, action, changes_json, at)
        select id, 'staff', 'manual', 'project', id, 'update',
          '{"before":{"deal_value":1},"after":{"deal_value":2}}', created_at
        from projects where id in ('shared', 'outside', 'deleted');
        insert into activities(id,tenant_id,personnel_id,type,date,summary,source,created_by,created_at,updated_at)
        values ('a1','tnt_tps1','staff','meeting','2031-01-01','x','manual','staff',0,0),
               ('a2','ps','peer','call','2031-03-31','x','manual','peer',0,0),
               ('a3','other','far','call','2031-02-01','x','manual','far',0,0),
               ('a4','ps','peer','call','2030-12-31','x','manual','peer',0,0),
               ('a5','ps','peer','call','2030-09-30','x','manual','peer',0,0),
               ('a6','ps','peer','call','2031-04-01','x','manual','peer',0,0);
        insert into certifications(id,personnel_id,issuer,name,kind,status,date,expiry,created_at,updated_at)
        values ('mine','staff','Org','Mine','certification','pass',day(-100),day(10),0,0),
               ('theirs','far','Org','Theirs','certification','pass',day(-100),day(10),0,0);
    "#).await;

    let c = report(&r, "admin", &format!("commercial?{Q1}")).await;
    assert_eq!(c["movements"]["created"], json!([2, 0]));
    assert_eq!(c["movements"]["increased"], json!([1, 0]));
    assert_eq!(c["kpi"]["open"], counted(2, 120, 0));
    assert_eq!(c["kpi"]["commit"], counted(1, 100, 0));
    assert_eq!(
        named(&c["people"], "/personnel/id", "staff")["open"],
        counted(1, 100, 0)
    );
    assert_eq!(
        named(&c["people"], "/personnel/id", "peer")["open"],
        counted(2, 120, 0)
    );
    assert_eq!(c["people"].as_array().unwrap().len(), 2);
    assert_eq!(c["divisions"][0]["division"], "tps");
    assert_eq!(c["divisions"][0]["open"], counted(1, 100, 0));
    assert_eq!(c["divisions"][1]["open"], counted(2, 120, 0));
    assert_eq!(ids(&c["top_deals"]), ["shared", "peers"]);
    assert_eq!(c["top_deals"][0]["owner"], "S");
    assert_eq!(
        c["top_deals"][0]["pics"],
        json!([{"division":"tps","name":"S"},{"division":"ps","name":"P"}])
    );

    let t = report(&r, "admin", &format!("technical?{Q1}")).await;
    assert_eq!(t["kpi"]["poc_running"], 1);
    assert_eq!(ids(&t["pocs"]), ["shared"]);
    assert_eq!(t["kpi"]["activities"], 2);
    assert_eq!(t["kpi"]["activities_previous"], 1);
    assert_eq!(
        t["activity_types"],
        json!([{"name":"Call","count":1},{"name":"Meeting","count":1}])
    );
    let peer = named(&t["people"], "/personnel/id", "peer");
    assert_eq!(
        (&peer["open"], &peer["poc_running"], &peer["activities"]),
        (&json!(2), &json!(1), &json!(1))
    );
    assert_eq!(t["people"].as_array().unwrap().len(), 2);
    assert_eq!(ids(&t["certifications"]["expiring_items"]), ["mine"]);

    // A staff member reads only their own deals, people and certificates.
    let own = async |name: &str| {
        let url = format!("/reports/{name}?{Q1}");
        call(&r, "staff", "GET", &url, "tnt_tps1", Value::Null, 200).await
    };
    let c = own("commercial").await;
    assert_eq!(c["kpi"]["open"], counted(1, 100, 0));
    assert_eq!(c["people"].as_array().unwrap().len(), 1);
    let t = own("technical").await;
    assert_eq!(t["kpi"]["activities"], 1);
    assert_eq!(t["people"].as_array().unwrap().len(), 1);

    let c = report(&r, "admin", &format!("commercial?{Q1}&owner=peer")).await;
    assert_eq!(c["kpi"]["open"], counted(2, 120, 0));
    assert_eq!(c["people"].as_array().unwrap().len(), 1);
    assert_eq!(c["top_deals"][0]["owner"], "P");
    assert_eq!(
        c["top_deals"][0]["pics"],
        json!([{"division":"ps","name":"P"}])
    );
    let t = report(&r, "admin", &format!("technical?{Q1}&owner=staff")).await;
    assert_eq!(
        (&t["kpi"]["activities"], &t["kpi"]["activities_previous"]),
        (&json!(1), &json!(0))
    );
    assert_eq!(t["certifications"]["expiring"], 1);
    let t = report(&r, "admin", &format!("technical?{Q1}&owner=peer")).await;
    assert_eq!(t["certifications"]["expiring"], 0);
}

#[sqlx::test]
async fn commercial_boundaries(db: PgPool) {
    let r = seed(&db, r#"
        insert into projects(id,tenant_id,customer_id,owner_id,deal_value,funnel_status,target_close_month,
                             deal_type,distributor,deal_reg,is_closed,created_by,created_at,updated_at)
        select id,'tnt_tps1','c','staff',value,status,target,type,distributor,reg,status='won','staff',0,0
        from (values
          ('first',1,'commit','2031-01','renewal','Acme  Dist',null),
          ('last',2,'in_funnel','2031-03','new',' acme dist ','R1'),
          ('after',4,'above_funnel','2031-04',null,'Beta',null),
          ('before',8,'above_funnel','2030-12',null,null,null),
          ('late',16,'commit',month(-1),null,null,'R2'),
          ('due',32,'above_funnel',month(0),null,null,null),
          ('empty',0,'above_funnel',null,null,null,null),
          ('won_first',100,'won',null,null,null,null), ('won_last',200,'won',null,null,null,null),
          ('prev_last',400,'won',null,null,null,null), ('prev_first',800,'won',null,null,null,null),
          ('older',1600,'won',null,null,null,null), ('next',3200,'won',null,null,null,null)
        ) v(id,value,status,target,type,distributor,reg);
        insert into project_stages(id,project_id,stage,date,created_by,created_at)
        select id,id,'close_won',date,'staff',0 from (values
          ('won_first','2031-01-01'), ('won_last','2031-03-31'), ('prev_last','2030-12-31'),
          ('prev_first','2030-10-01'), ('older','2030-09-30'), ('next','2031-04-01')) v(id,date);
        update projects set created_at = extract(epoch from timestamptz '2031-01-01 00:00+07') * 1000
          where id = 'first';
        insert into audit_log(id, actor_personnel_id, source, entity, entity_id, action, changes_json, at)
        select id, 'staff', 'manual', 'project', 'first', 'update', payload, extract(epoch from stamp::timestamptz) * 1000
        from (values
          ('a','2030-12-31 23:59+07','{"before":{"deal_value":100},"after":{"deal_value":9}}'),
          ('b','2031-01-01 00:00+07','{"before":{"deal_value":9,"target_close_month":"2031-01"},"after":{"deal_value":11,"target_close_month":"2031-02"}}'),
          ('c','2031-01-02 00:00+07','{"before":{"deal_value":11},"after":{"deal_value":12}}'),
          ('d','2031-03-31 23:59+07','{"before":{"deal_value":12,"deal_currency":"IDR"},"after":{"deal_value":1,"deal_currency":"USD"}}'),
          ('e','2031-04-01 00:00+07','{"before":{"deal_value":12},"after":{"deal_value":1}}'),
          ('f','2031-03-01 00:00+07','{"applied":false,"before":{"deal_value":12},"after":{"deal_value":1}}')
        ) x(id,stamp,payload);
    "#).await;
    let c = report(&r, "admin", &format!("commercial?{Q1}")).await;
    assert_eq!(
        c["movements"],
        json!({"created":[1,0], "increased":[1,0], "decreased":[0,1], "shifted":[1,0]})
    );
    assert_eq!(c["kpi"]["open"], counted(7, 63, 0));
    assert_eq!(c["kpi"]["commit"], counted(2, 17, 0));
    assert_eq!(c["kpi"]["closing"], counted(2, 3, 0));
    assert_eq!(c["kpi"]["overdue"], counted(1, 16, 0));
    assert_eq!(c["kpi"]["won"], counted(2, 300, 0));
    assert_eq!(c["kpi"]["won_previous"], counted(2, 1200, 0));
    assert_eq!(c["kpi"]["renewal"], counted(1, 1, 0));
    assert_eq!(
        c["status"][2],
        json!({"status":"commit","count":2,"value":{"idr":17,"usd":0}})
    );
    assert_eq!(
        c["mix"][2],
        json!({"type":"unset","count":5,"value":{"idr":60,"usd":0}})
    );
    assert_eq!(c["distributors"].as_array().unwrap().len(), 2);
    assert_eq!(
        c["distributors"][0],
        json!({"name":"Beta","count":1,"value":{"idr":4,"usd":0}})
    );
    assert_eq!(c["distributors"][1]["count"], 2);
    assert_eq!(ids(&c["closing_deals"]), ["first", "last"]);
    assert_eq!(ids(&c["overdue_deals"]), ["late"]);
    assert_eq!(ids(&c["unregistered_deals"]), ["first"]);
    assert_eq!(
        ids(&c["top_deals"]),
        ["due", "late", "before", "after", "last", "first", "empty"]
    );
    assert_eq!(
        c["quality"],
        json!({"open":7,"no_value":1,"no_target_close":1,
        "no_deal_type":5,"no_distributor":4,"no_deal_reg":5})
    );
    let staff = &c["people"][0];
    assert_eq!(
        (&staff["won"], &staff["overdue"]),
        (&counted(2, 300, 0), &json!(1))
    );
}

#[sqlx::test]
async fn converts_with_yearly_and_brand_rates(db: PgPool) {
    let r = seed(&db, r#"
        insert into products(id,tenant_id,name) values ('acme','tnt_tps1','Acme'), ('glx','tnt_tps1','Globex');
        insert into projects(id,tenant_id,customer_id,owner_id,deal_value,deal_currency,created_by,created_at,updated_at)
        values ('a','tnt_tps1','c','staff',100,'USD','staff',0,0), ('g','tnt_tps1','c','staff',100,'USD','staff',0,0),
               ('rp','tnt_tps1','c','staff',32000,'IDR','staff',0,0);
        insert into project_products(project_id,product_id) values ('a','acme'), ('g','glx'), ('rp','glx');
        insert into product_targets(id,product_key,product_name,year,currency,months,usd_idr_rate,updated_at)
        values ('t','acme','Acme',2031,'USD','{0,0,0,0,0,0,0,0,0,0,0,0}',17000,0);
    "#).await;
    let c = report(&r, "admin", &format!("commercial?{Q1}")).await;
    assert_eq!(c["kpi"]["open"], counted(3, 32000, 200));
    sqlx::query("insert into target_rates(year,usd_idr,updated_at) values (2031,16000,0)")
        .execute(&db)
        .await
        .unwrap();
    let c = report(&r, "admin", &format!("commercial?{Q1}")).await;
    assert_eq!(c["usd_idr_rate"], 16000);
    // 100 x 17000 (brand) + 100 x 16000 (year) + 32000; 100 + 100 + 2 dollars.
    assert_eq!(c["kpi"]["open"], counted(3, 3_332_000, 202));
    assert_eq!(
        c["top_deals"][0]["value"],
        json!({"idr":1_700_000,"usd":100})
    );
    assert_eq!(c["top_deals"][0]["products"], json!(["Acme"]));
}

#[sqlx::test]
async fn renewal_buckets(db: PgPool) {
    let r = seed(&db, r#"
        insert into projects(id,tenant_id,customer_id,owner_id,deal_value,funnel_status,is_closed,license_end,
                             created_by,created_at,updated_at)
        select id,'tnt_tps1','c','staff',1,status,status in ('won','lost','dropped'),day(n),'staff',0,0
        from (values
          ('too_old','won',-91), ('p90','won',-90), ('p1','won',-1), ('d0','won',0), ('d30','commit',30),
          ('d31','won',31), ('d60','won',60), ('d61','won',61), ('d90','won',90), ('too_far','won',91),
          ('lost','lost',5), ('dropped','dropped',5)
        ) v(id,status,n);
    "#).await;
    let c = report(&r, "admin", &format!("commercial?{Q1}")).await;
    let counts: Vec<_> = c["renewals"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v["count"].clone())
        .collect();
    assert_eq!(counts, [2, 2, 2, 2]);
    assert_eq!(
        ids(&c["renewal_deals"]),
        ["p90", "p1", "d0", "d30", "d31", "d60", "d61", "d90"]
    );
}

#[sqlx::test]
async fn poc_states_results_and_stage_durations(db: PgPool) {
    let r = seed(&db, r#"
        insert into projects(id,tenant_id,customer_id,owner_id,current_stage,is_closed,poc_start,poc_end,
                             poc_result,created_by,created_at,updated_at)
        select id,'tnt_tps1','c','staff',stage,stage like 'close%',day(since),day(until),result,'staff',0,0
        from (values
          ('overdue','poc',-40,-1,null), ('long','poc',-31,0,null), ('edge','poc',-30,null,null),
          ('fresh','poc',-2,5,null), ('moved','tech_proposal',-20,null,null),
          ('old_closed','close_lost',-900,-800,null)
        ) v(id,stage,since,until,result);
        -- Results in the fixed quarter and the one before it.
        insert into projects(id,tenant_id,customer_id,owner_id,current_stage,poc_start,poc_end,poc_result,
                             created_by,created_at,updated_at)
        values ('ok','tnt_tps1','c','staff','sizing','2030-12-22','2031-01-01','success','staff',0,0),
               ('no','tnt_tps1','c','staff','sizing','2031-03-11','2031-03-31','failed','staff',0,0),
               ('next_stage','tnt_tps1','c','staff','tech_proposal','2031-02-01',null,'success','staff',0,0),
               ('before','tnt_tps1','c','staff','sizing','2030-12-27','2030-12-31','success','staff',0,0);
        insert into project_stages(id,project_id,stage,date,created_by,created_at)
        select project||stage,project,stage,date,'staff',0 from (values
          ('next_stage','poc','2031-02-01'), ('next_stage','tech_proposal','2031-02-07'),
          ('fresh','sizing',day(-10)), ('fresh','poc',day(-2)),
          ('moved','poc',day(-20)), ('moved','tech_proposal',day(-4)),
          ('old_closed','close_lost',day(-800)),
          ('edge','presentation',day(-500)), ('edge','demo_solution',day(-480))
        ) v(project,stage,date);
    "#).await;
    let t = report(&r, "admin", &format!("technical?{Q1}")).await;
    assert_eq!(t["kpi"]["poc_running"], 4);
    assert_eq!(t["kpi"]["poc_attention"], 3);
    let states: Vec<_> = t["pocs"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| {
            (
                p["id"].as_str().unwrap(),
                p["state"].as_str().unwrap(),
                p["days"].as_i64().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        states,
        [
            ("overdue", "overdue", 40),
            ("long", "long", 31),
            ("moved", "unresolved", 20),
            ("edge", "running", 30),
            ("fresh", "running", 2),
        ]
    );
    assert_eq!(t["kpi"]["poc_success"], 2);
    assert_eq!(t["kpi"]["poc_failed"], 1);
    assert_eq!(t["kpi"]["poc_success_previous"], 1);
    assert_eq!(t["kpi"]["poc_failed_previous"], 0);
    // 10, 20 and 6 days.
    assert_eq!(t["kpi"]["poc_days"], 12.0);
    assert_eq!(t["kpi"]["poc_days_previous"], 4.0);
    let stage = |key: &str| named(&t["stages"], "/stage", key).clone();
    assert_eq!(stage("poc")["count"], 4);
    assert_eq!(stage("tech_proposal")["count"], 2);
    // sizing lasted 8 days; poc 6 (next_stage) and 16 (moved). Older than 12 months does not count.
    assert_eq!(stage("sizing")["avg_days"], 8.0);
    assert_eq!(stage("poc")["avg_days"], 11.0);
    assert!(stage("presentation")["avg_days"].is_null());

    // The Funnel link behind the number lists the same deals.
    let focus = "/projects?focus=poc";
    let listed = call(&r, "admin", "GET", focus, ALL, Value::Null, 200).await;
    assert_eq!(listed["total"], t["kpi"]["poc_attention"]);

    // The threshold comes from the settings.
    sqlx::query("update app_settings set value_json='1' where key='poc_warn_days'")
        .execute(&db)
        .await
        .unwrap();
    let t = report(&r, "admin", &format!("technical?{Q1}")).await;
    assert_eq!(t["kpi"]["poc_attention"], 5);
}

#[sqlx::test]
async fn needs_update_and_closings(db: PgPool) {
    let r = seed(&db, r#"
        insert into projects(id,tenant_id,customer_id,owner_id,is_closed,created_by,created_at,updated_at)
        values ('stale','tnt_tps1','c','staff',false,'staff',0,0), ('edge','tnt_tps1','c','staff',false,'staff',0,0),
               ('won','tnt_tps1','c','staff',true,'staff',0,0), ('lost','tnt_tps1','c','staff',true,'staff',0,0);
        insert into project_stages(id,project_id,stage,date,created_by,created_at)
        select id,id,stage,date,'staff',0 from (values
          ('stale','sizing',day(-15)), ('edge','sizing',day(-14)),
          ('won','close_won','2031-01-01'), ('lost','close_lost','2030-10-01')) v(id,stage,date);
    "#).await;
    let t = report(&r, "admin", &format!("technical?{Q1}")).await;
    assert_eq!(t["people"][0]["needs_update"], 1);
    assert_eq!(
        (&t["kpi"]["won"], &t["kpi"]["lost"]),
        (&json!(1), &json!(0))
    );
    assert_eq!(
        (&t["kpi"]["won_previous"], &t["kpi"]["lost_previous"]),
        (&json!(0), &json!(1))
    );
}

#[sqlx::test]
async fn certification_brands_include_shortages(db: PgPool) {
    let r = seed(&db, r#"
        insert into products(id,tenant_id,name) values
          ('acme','tnt_tps1','Acme ISG'), ('acme2','ps','ACME-ISG'), ('glx','tnt_tps1','Globex');
        insert into projects(id,tenant_id,customer_id,owner_id,is_closed,created_by,created_at,updated_at)
        values ('one','tnt_tps1','c','staff',false,'staff',0,0), ('two','tnt_tps1','c','staff',false,'staff',0,0),
               ('done','tnt_tps1','c','staff',true,'staff',0,0);
        insert into project_products(project_id,product_id) values ('one','glx'), ('two','glx'), ('done','glx');
        insert into personnel(id,email,full_name,short_name,role,active)
        values ('gone','gone@example.invalid','Gone','G','staff',false);
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values ('tnt_tps1','gone',0,0);
        insert into certifications(id,personnel_id,issuer,product_id,name,kind,status,date,expiry,created_at,updated_at)
        select id,person,'Org',product,id,kind,status,day(-400),day(until),0,0 from (values
          ('today','staff','acme','certification','pass',0),
          ('edge','peer','acme2','certification','pass',90),
          ('later','staff','acme2','certification','pass',91),
          ('expired','peer','glx','certification','pass',-1),
          ('failed','staff','glx','certification','failed',10),
          ('training','staff','glx','training','done',10),
          ('inactive','gone','glx','certification','pass',10)
        ) v(id,person,product,kind,status,until);
    "#).await;
    let t = report(&r, "admin", &format!("technical?{Q1}")).await;
    let certs = &t["certifications"];
    assert_eq!(
        (&certs["valid"], &certs["expiring"], &certs["expired"]),
        (&json!(1), &json!(2), &json!(1))
    );
    assert_eq!(t["kpi"]["certs_expiring"], 2);
    assert_eq!(ids(&certs["expiring_items"]), ["today", "edge"]);
    let brands = certs["brands"].as_array().unwrap();
    assert_eq!(brands.len(), 2);
    assert_eq!(
        brands[0],
        json!({"name":"Globex","holders":0,"expiring":0,"open":2})
    );
    assert_eq!(
        (
            &brands[1]["holders"],
            &brands[1]["expiring"],
            &brands[1]["open"]
        ),
        (&json!(2), &json!(2), &json!(0))
    );
}

#[sqlx::test]
async fn division_narrows_the_selected_teams(db: PgPool) {
    let r = seed(
        &db,
        "insert into projects(id,tenant_id,customer_id,owner_id,deal_value,created_by,created_at,updated_at) values
            ('tps-only','tnt_tps1','c','staff',10,'staff',0,0), ('ps-only','ps','c','peer',20,'peer',0,0),
            ('both','tnt_tps1','c','staff',40,'staff',0,0);
         insert into project_divisions(project_id,tenant_id,owner_id,joined_at) values ('both','ps','peer',0);",
    )
    .await;
    for (query, count, idr) in [
        ("", 3, 70),
        ("&division=ps", 2, 60),
        ("&division=tps", 2, 50),
    ] {
        let c = report(&r, "admin", &format!("commercial?{Q1}{query}")).await;
        assert_eq!(c["kpi"]["open"], counted(count, idr, 0), "{query}");
        let i = report(&r, "admin", &format!("insights?{Q1}{query}")).await;
        assert_eq!(i["funnel"][0]["count"], count, "{query}");
    }
    let path = format!("/reports/technical?{Q1}&division=x");
    call(&r, "admin", "GET", &path, ALL, Value::Null, 400).await;
}
