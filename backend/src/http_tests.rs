//! Full router tests with per-test PostgreSQL databases and synthetic sessions.
use super::*;
use axum::body::{Body, to_bytes};
use tower::ServiceExt;

async fn fixture(db: &PgPool) -> Router {
    sqlx::raw_sql(r#"
 insert into "user"(id,email,name) values ('u','staff@example.invalid','Local'),('v','admin@example.invalid','Admin');
 insert into personnel(id,email,full_name,short_name,role,user_id,is_admin)
 values ('staff','staff@example.invalid','Local','S','staff','u',false), ('admin','admin@example.invalid','Admin','A','admin','v',true);
 insert into tenants(id,name,created_at,updated_at) values('private','Private',0,0);
 insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values('tnt_tps1','staff',0,0);
 insert into session(id,user_id,token,expires_at,updated_at) values ('s','u','staff',4102444800000,0),('a','v','admin',4102444800000,0);
 "#).execute(db).await.unwrap();
    app(db.clone())
}
async fn call(
    r: &Router,
    actor: &str,
    method: &str,
    url: &str,
    tenant: &str,
    v: Value,
    status: u16,
) -> Value {
    let mut req = Request::builder()
        .uri(format!("/api{url}"))
        .method(method)
        .header("x-request-id", "test-id")
        .header("content-type", "application/json");
    if !actor.is_empty() {
        req = req.header("cookie", format!("radar_session={actor}"))
    }
    if !tenant.is_empty() {
        req = req.header("x-tenant-ids", tenant)
    }
    let resp = r
        .clone()
        .oneshot(req.body(Body::from(v.to_string())).unwrap())
        .await
        .unwrap();
    let code = resp.status().as_u16();
    assert_eq!(resp.headers()["x-request-id"], "test-id");
    let body = to_bytes(resp.into_body(), 4_000_000).await.unwrap();
    assert_eq!(
        code,
        status,
        "{method} {url} returned {}",
        String::from_utf8_lossy(&body)
    );
    let result: Value = serde_json::from_slice(&body).unwrap();
    if code >= 400 {
        assert_eq!(result["error"]["requestId"], "test-id", "{url}")
    }
    result
}
#[sqlx::test]
async fn session_and_scope(db: PgPool) {
    let r = fixture(&db).await;
    call(&r, "", "GET", "/health", "", json!(null), 200).await;
    call(&r, "", "GET", "/me", "", json!(null), 401).await;
    let me = call(&r, "staff", "GET", "/me", "stale", json!(null), 200).await;
    assert_eq!(me["tenants"]["selected"], json!(["tnt_tps1"]));
    assert_eq!(me["permissions"]["manageUsers"], false);
    for (url, t, code) in [
        ("/activities", "private", 403),
        ("/reports/summary?month=ALL", "a,,b", 400),
        ("/personnel?scope=all", "", 403),
        ("/tenants", "", 403),
        ("/ai-providers", "", 403),
        ("/settings/ai-usage", "", 403),
        ("/products?tenant_id=private", "", 404),
        ("/unknown", "", 404),
    ] {
        call(&r, "staff", "GET", url, t, json!(null), code).await;
    }
    call(
        &r,
        "staff",
        "PUT",
        "/me/tenant-selection",
        "",
        json!({"tenant_ids":["private"]}),
        403,
    )
    .await;
    let selected = call(
        &r,
        "staff",
        "PUT",
        "/me/tenant-selection",
        "",
        json!({"tenant_ids":["tnt_tps1","tnt_tps1"]}),
        200,
    )
    .await;
    assert_eq!(selected["selected"], me["tenants"]["selected"]);
    call(
        &r,
        "staff",
        "PATCH",
        "/me/profile",
        "",
        json!({"role":"admin"}),
        400,
    )
    .await;
    call(
        &r,
        "staff",
        "PATCH",
        "/me/profile",
        "",
        json!({"full_name":"Local Person"}),
        200,
    )
    .await;
    let csrf = Request::builder()
        .uri("/api/auth/sign-out")
        .method("POST")
        .header("cookie", "radar_session=staff")
        .header("origin", "https://example.invalid")
        .body(Body::empty())
        .unwrap();
    assert_eq!(r.clone().oneshot(csrf).await.unwrap().status(), 403);
    let malformed = Request::builder()
        .uri("/api/activities")
        .method("POST")
        .header("cookie", "radar_session=staff")
        .header("content-type", "application/json")
        .body(Body::from("{"))
        .unwrap();
    let response = r.clone().oneshot(malformed).await.unwrap();
    assert_eq!(response.status(), 400);
    let payload: Value =
        serde_json::from_slice(&to_bytes(response.into_body(), 4096).await.unwrap()).unwrap();
    assert_eq!(payload["error"]["code"], "validation");
    call(
        &r,
        "staff",
        "GET",
        "/auth/get-session",
        "",
        json!(null),
        200,
    )
    .await;
    call(&r, "admin", "POST", "/auth/sign-out", "", json!({}), 200).await;
    call(&r, "admin", "GET", "/me", "", json!(null), 401).await;
    sqlx::query("update personnel set active=false where id='staff'")
        .execute(&db)
        .await
        .unwrap();
    call(&r, "staff", "GET", "/me", "", json!(null), 401).await;
}
#[sqlx::test]
async fn hierarchy_and_team_boundaries(db: PgPool) {
    let r = fixture(&db).await;
    sqlx::raw_sql(r#"
        insert into "user"(id,email,name)
        values ('m','m@example.invalid','Manager'), ('g','g@example.invalid','GM');
        insert into personnel(id,email,full_name,short_name,role,user_id) values
          ('manager','m@example.invalid','Manager','M','manager','m'),
          ('gm','g@example.invalid','GM','G','gm','g'),
          ('peer','peer@example.invalid','Peer','P','staff',null);
        insert into session(id,user_id,token,expires_at,updated_at) values
          ('m','m','manager',4102444800000,0), ('g','g','gm',4102444800000,0);
        update personnel set supervisor_id='manager' where id='staff';
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values
          ('tnt_tps1','manager',0,0), ('tnt_tps1','peer',0,0), ('private','staff',0,0);
        insert into activities(id,tenant_id,personnel_id,type,date,summary,source,created_by,created_at,updated_at)
        select p.id,'tnt_tps1',p.id,'meeting','2026-01-04','test','manual',p.id,0,0
        from personnel p where p.id in ('staff','admin','peer');
        insert into activities(id,tenant_id,personnel_id,type,date,summary,source,created_by,created_at,updated_at)
        values ('other','private','staff','meeting','2026-01-04','test','manual','staff',0,0);
    "#).execute(&db).await.unwrap();
    for (actor, expected) in [
        ("staff", vec!["staff"]),
        ("manager", vec!["staff"]),
        ("gm", vec!["peer", "staff"]),
        ("admin", vec!["admin", "peer", "staff"]),
    ] {
        let activities = call(
            &r,
            actor,
            "GET",
            "/activities",
            "tnt_tps1",
            Value::Null,
            200,
        )
        .await;
        let mut ids = activities["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|item| item["id"].as_str().unwrap())
            .collect::<Vec<_>>();
        ids.sort();
        assert_eq!(ids, expected, "visible records for {actor}");
    }
    let change = json!({"summary":"Edited by supervisor"});
    for (actor, key, status) in [
        ("manager", "peer", 404),
        ("manager", "other", 404),
        ("gm", "peer", 403),
        ("gm", "admin", 404),
        ("manager", "staff", 200),
    ] {
        call(
            &r,
            actor,
            "PATCH",
            &format!("/activities/{key}"),
            "tnt_tps1",
            change.clone(),
            status,
        )
        .await;
    }
    call(
        &r,
        "manager",
        "GET",
        "/activities",
        "private",
        Value::Null,
        403,
    )
    .await;
    let me = call(&r, "manager", "GET", "/me", "", Value::Null, 200).await;
    assert_eq!(me["org"]["subordinate_ids"], json!(["staff"]));
    assert_eq!(me["permissions"]["manageTeamRecords"], true);
    assert_eq!(me["permissions"]["manageUsers"], false);
}
#[sqlx::test]
async fn activity_certification_and_dashboard(db: PgPool) {
    let r = fixture(&db).await;
    for url in [
        "/me/profile",
        "/personnel",
        "/google/status",
        "/google-import/batches",
        "/projects",
        "/reports/summary?month=ALL",
        "/reports/insights?year=2026&quarter=1",
        "/products/suggestions",
        "/certifications/issuers",
        "/activity-types",
        "/chat/threads",
        "/settings",
        "/suggestions/implemented",
        "/saved-views?page=funnel",
    ] {
        call(&r, "staff", "GET", url, "", json!(null), 200).await;
    }
    let mut v = json!({"personnel_id":"admin","summary":"Local test","date":"2025-12-01","type_id":"meeting","evidence_links":["http://example.invalid/"]});
    call(&r, "staff", "POST", "/activities", "", v.clone(), 400).await;
    v["evidence_links"] = json!(["https://example.invalid/"]);
    let item = call(&r, "staff", "POST", "/activities", "", v, 201).await;
    assert_eq!(item["personnel"]["id"], "staff");
    assert_eq!(item["evidence"][0]["kind"], "link");
    let path = format!("/activities/{}", item["id"].as_str().unwrap());
    call(&r, "admin", "DELETE", &path, "private", json!(null), 404).await;
    call(
        &r,
        "staff",
        "PATCH",
        &path,
        "",
        json!({"summary":"Revised"}),
        200,
    )
    .await;
    let c=call(&r,"staff","POST","/certifications","",json!({"issuer":"Local","name":"Course","date":"2025-12-01","kind":"training","status":"done"}),201).await;
    let path_c = format!("/certifications/{}", c["id"].as_str().unwrap());
    call(
        &r,
        "staff",
        "PATCH",
        &path_c,
        "",
        json!({"expiry":"2025-12-01"}),
        400,
    )
    .await;
    let summary = call(
        &r,
        "staff",
        "GET",
        "/reports/summary?month=2025-12&tps=staff",
        "",
        json!(null),
        200,
    )
    .await;
    assert_eq!(summary["cert_recap"]["total"]["training_done"], 1);
    assert_eq!(summary["productivity"]["series"][0]["counts"][0], 1);
    call(&r, "staff", "DELETE", &path, "", json!(null), 200).await;
    call(&r, "staff", "DELETE", &path_c, "", json!(null), 200).await;
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from evidence")
            .fetch_one(&db)
            .await
            .unwrap(),
        0
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>("select count(*) from audit_log where entity='activity'")
            .fetch_one(&db)
            .await
            .unwrap(),
        3
    );
}
#[sqlx::test]
async fn catalog_and_personal_views(db: PgPool) {
    let r = fixture(&db).await;
    for url in [
        "/divisions",
        "/sales-people",
        "/customers",
        "/settings/ai-usage",
        "/ai-providers",
        "/targets?year=2026",
        "/tenants",
        "/personnel?scope=all",
    ] {
        call(&r, "admin", "GET", url, "", json!(null), 200).await;
    }
    for (path, v) in [
        ("/customers", json!({"name":"PT. Example, Tbk"})),
        ("/activity-types", json!({"name":"Workshop Local"})),
        (
            "/sales-people",
            json!({"name":"Example","division_id":"div_ci"}),
        ),
    ] {
        let row = call(&r, "admin", "POST", path, "", v.clone(), 201).await;
        let again = call(&r, "admin", "POST", path, "", v, 200).await;
        assert_eq!(row["item"], again["item"]);
        assert_eq!(again["created"], false);
    }
    let product = call(
        &r,
        "staff",
        "POST",
        "/products",
        "",
        json!({"name":"Product","color":"#123ABC"}),
        201,
    )
    .await;
    assert_eq!(product["color"], "#123abc");
    let path = format!("/products/{}", product["id"].as_str().unwrap());
    call(
        &r,
        "staff",
        "PATCH",
        &path,
        "",
        json!({"active":false}),
        403,
    )
    .await;
    call(
        &r,
        "admin",
        "PATCH",
        &path,
        "",
        json!({"name":"Product 2"}),
        200,
    )
    .await;
    call(&r, "admin", "DELETE", &path, "", json!(null), 200).await;
    let target=call(&r,"admin","PUT","/targets","",json!({"product_name":" Product  2 ","year":2026,"currency":"USD","q1":1,"q2":2,"q3":3,"q4":4}),200).await;
    assert_eq!(target["total"], 10);
    let view = call(
        &r,
        "staff",
        "POST",
        "/saved-views",
        "",
        json!({"name":"Local","page":"funnel","state":{}}),
        201,
    )
    .await;
    let path = format!("/saved-views/{}", view["id"].as_str().unwrap());
    let duplicate = call(
        &r,
        "staff",
        "POST",
        "/saved-views",
        "",
        json!({"name":"Local","page":"funnel","state":{}}),
        409,
    )
    .await;
    assert_eq!(
        duplicate["error"]["fields"]["name"],
        "Nama tampilan sudah dipakai."
    );
    call(&r, "admin", "DELETE", &path, "", json!(null), 404).await;
    call(
        &r,
        "staff",
        "PATCH",
        &path,
        "",
        json!({"state":{"mode":"kanban"}}),
        200,
    )
    .await;
    call(&r, "staff", "DELETE", &path, "", json!(null), 200).await;
    let suggestion = call(
        &r,
        "staff",
        "POST",
        "/suggestions",
        "",
        json!({"title":"Suggestion","body":"Local test"}),
        201,
    )
    .await;
    let path = format!("/suggestions/{}", suggestion["id"].as_str().unwrap());
    let s = call(
        &r,
        "admin",
        "PATCH",
        &path,
        "",
        json!({"status":"implemented","implemented_version":"1.4.0"}),
        200,
    )
    .await;
    assert_eq!(s["sender_tenants"][0]["id"], "tnt_tps1");
    call(
        &r,
        "admin",
        "PATCH",
        "/settings",
        "",
        json!({"ai_daily_limit":2,"stale_days":6}),
        200,
    )
    .await;
    let public = call(&r, "staff", "GET", "/settings", "", json!(null), 200).await;
    assert_eq!(public, json!({"stale_days":6,"poc_warn_days":30}));
}

mod differential;
mod integrations;
pub(crate) static UPSTREAM_MOCK: std::sync::OnceLock<String> = std::sync::OnceLock::new();

// Snapshot of the 104 method/path pairs in worker/routes on 5f3aad8.
// OPTIONS asks Axum which methods match without performing any writes.
#[sqlx::test]
async fn mounts_all_worker_routes(db: PgPool) {
    let r = fixture(&db).await;
    for line in include_str!("http_tests/routes.txt").lines() {
        let (method, path) = line.split_once(' ').unwrap();
        let path = path
            .split('/')
            .map(|s| if s.starts_with(':') { "test-id" } else { s })
            .collect::<Vec<_>>()
            .join("/");
        let req = Request::builder()
            .method("OPTIONS")
            .uri(format!("/api{path}"))
            .header("cookie", "radar_session=staff")
            .body(Body::empty())
            .unwrap();
        let res = r.clone().oneshot(req).await.unwrap();
        let allowed = res
            .headers()
            .get("allow")
            .and_then(|v| v.to_str().ok())
            .unwrap_or_default();
        assert!(
            allowed.split(',').any(|m| m.trim() == method),
            "missing {line}, allowed {allowed}"
        );
    }
}
mod autoscan;
mod contextual;
mod dashboards;
mod intelligence_flow;
mod marketing;
mod next_steps;
mod notifications;
mod renewals;
mod review_integrity;
mod search;
mod suggestions;
mod targets;
mod telemetry;
