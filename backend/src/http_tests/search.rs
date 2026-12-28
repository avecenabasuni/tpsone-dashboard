use super::*;

#[sqlx::test]
async fn record_search_respects_scope_literals_and_order(db: PgPool) {
    let r = fixture(&db).await;
    sqlx::raw_sql(r#"
        insert into personnel(id,email,full_name,short_name,role) values
          ('peer','peer@example.invalid','Peer','P','staff');
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values
          ('tnt_tps1','peer',0,0),('private','staff',0,0);
        insert into customers(id,name,normalized_name,created_by,created_at,updated_at)
          values ('search_customer','Acme','acme','staff',0,0);
        insert into projects(id,tenant_id,customer_id,owner_id,project_name,funnel_status,created_by,created_at,updated_at)
          values ('search_project','tnt_tps1','search_customer','staff','Orion Migration','in_funnel','staff',0,0);
        insert into project_divisions(project_id,tenant_id,owner_id,joined_at)
          values ('search_project','tnt_tps1','staff',0) on conflict do nothing;
        insert into activities(id,tenant_id,personnel_id,type,date,summary,source,project_id,created_by,created_at,updated_at) values
          ('linked','tnt_tps1','staff','meeting','2026-01-01','Routine','manual','search_project','staff',0,0),
          ('literal','tnt_tps1','staff','meeting','2026-01-02','Rate 50%_complete','manual',null,'staff',0,0),
          ('similar','tnt_tps1','staff','meeting','2026-01-03','Rate 50XXcomplete','manual',null,'staff',0,0),
          ('peer','tnt_tps1','peer','meeting','2026-01-04','Rate 50%_complete','manual',null,'peer',0,0),
          ('other','private','staff','meeting','2026-01-05','Rate 50%_complete','manual',null,'staff',0,0);
        insert into certifications(id,personnel_id,issuer,name,kind,status,date,created_at,updated_at) values
          ('cert_literal','staff','Org','Rate 50%_complete','certification','pass','2026-01-02',0,0),
          ('cert_similar','staff','Org','Rate 50XXcomplete','certification','pass','2026-01-03',0,0),
          ('cert_peer','peer','Org','Rate 50%_complete','certification','pass','2026-01-04',0,0);
    "#).execute(&db).await.unwrap();

    for (url, expected) in [
        ("/activities?q=orion", "linked"),
        ("/activities?q=%25_", "literal"),
        ("/certifications?q=%25_", "cert_literal"),
    ] {
        let result = call(&r, "staff", "GET", url, "tnt_tps1", Value::Null, 200).await;
        let items = result["items"].as_array().unwrap();
        assert_eq!(items.len(), 1, "{url}");
        assert_eq!(items[0]["id"], expected, "{url}");
    }
    for (path, expected) in [
        ("activities", "similar"),
        ("certifications", "cert_similar"),
    ] {
        let url = format!("/{path}?q=Rate&limit=1");
        let result = call(&r, "staff", "GET", &url, "tnt_tps1", Value::Null, 200).await;
        assert_eq!(result["items"].as_array().unwrap().len(), 1);
        assert_eq!(result["items"][0]["id"], expected);
        assert_eq!(result["has_more"], true);
        let next = format!("{url}&offset=1");
        let result = call(&r, "staff", "GET", &next, "tnt_tps1", Value::Null, 200).await;
        assert_eq!(result["has_more"], false);
        assert_eq!(
            result["items"][0]["id"],
            expected.replace("similar", "literal")
        );
        let invalid = format!("/{path}?offset=-1");
        call(&r, "staff", "GET", &invalid, "tnt_tps1", Value::Null, 400).await;
        let empty = format!("/{path}?q=%20%20&limit=1");
        let result = call(&r, "staff", "GET", &empty, "tnt_tps1", Value::Null, 200).await;
        assert_eq!(result["items"][0]["id"], expected);
        let too_long = format!("/{path}?q={}", "x".repeat(201));
        call(&r, "staff", "GET", &too_long, "tnt_tps1", Value::Null, 400).await;
    }
}
