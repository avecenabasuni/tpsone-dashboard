//! The nightly Google scan against a mocked Google and AI upstream. All data is synthetic.
use super::integrations::serve;
use super::*;
use axum::extract::Query as Search;
use chrono::{Duration, NaiveDate};
use std::sync::{Arc, Mutex};

/// What the mocked upstream saw, and how it should misbehave.
#[derive(Default)]
struct Upstream {
    classified: usize,
    cost: f64,
    /// Access token whose calendar answers with a server error.
    broken: Option<&'static str>,
    /// Person who switches the scan off while the AI reads their items.
    leaving: Option<&'static str>,
    /// What the AI says instead of a usable answer, and whether it answers at all.
    nonsense: Option<&'static str>,
    down: bool,
    /// Agenda items per day and mails in the inbox.
    events: usize,
    mails: usize,
}

#[derive(Clone)]
struct World {
    db: PgPool,
    r: Router,
    base: String,
    seen: Arc<Mutex<Upstream>>,
}

fn token(headers: &HeaderMap) -> String {
    headers["authorization"]
        .to_str()
        .unwrap()
        .trim_start_matches("Bearer ")
        .to_owned()
}

fn upstream(db: PgPool, seen: Arc<Mutex<Upstream>>) -> Router {
    let calendar = seen.clone();
    let inbox = seen.clone();
    Router::new()
        .route(
            "/token",
            post(|| async { (StatusCode::BAD_REQUEST, Json(json!({"error":"invalid_grant"}))) }),
        )
        .route(
            "/calendar/v3/calendars/primary/events",
            get(move |headers: HeaderMap, Search(q): Search<Params>| async move {
                let who = token(&headers);
                let (broken, events) = {
                    let seen = calendar.lock().unwrap();
                    (seen.broken, seen.events)
                };
                if broken == Some(who.as_str()) {
                    return (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({})));
                }
                let day = &q["timeMin"][..10];
                let items: Vec<_> = (1..=events)
                    .map(|n| {
                        json!({"id":format!("{who}-{day}-{n}"),"summary":format!("Agenda {who} {n}"),
                            "start":{"date":day},"end":{"date":day},
                            "htmlLink":"https://calendar.google.com/event?eid=x"})
                    })
                    .collect();
                (StatusCode::OK, Json(json!({ "items": items })))
            }),
        )
        .route(
            "/gmail/v1/users/me/messages",
            get(move |headers: HeaderMap| async move {
                let who = token(&headers);
                let ids: Vec<_> = (1..=inbox.lock().unwrap().mails)
                    .map(|n| json!({"id":format!("mail-{who}-{n}")}))
                    .collect();
                Json(json!({ "messages": ids }))
            }),
        )
        .route(
            "/gmail/v1/users/me/messages/{id}",
            get(|Path(key): Path<String>| async move {
                let subject = format!("Surat {key}");
                Json(json!({"id":key,"threadId":"t","internalDate":"1700000000000",
                    "payload":{"headers":[{"name":"Subject","value":subject}]}}))
            }),
        )
        .route(
            "/chat/completions",
            post(move |Json(v): Json<Value>| classify(db, seen, v)),
        )
}

async fn classify(
    db: PgPool,
    seen: Arc<Mutex<Upstream>>,
    v: Value,
) -> Result<Json<Value>, StatusCode> {
    let content = v["messages"][1]["content"].as_str().unwrap().to_owned();
    let items: Vec<Value> = serde_json::from_str(&content).unwrap();
    let (cost, leaving, nonsense, down) = {
        let mut seen = seen.lock().unwrap();
        seen.classified += 1;
        (seen.cost, seen.leaving, seen.nonsense, seen.down)
    };
    if down {
        return Err(StatusCode::INTERNAL_SERVER_ERROR);
    }
    if let Some(person) = leaving.filter(|p| content.contains(&format!("Agenda tok-{p} "))) {
        sqlx::query("delete from google_autoscan where personnel_id=$1")
            .bind(person)
            .execute(&db)
            .await
            .unwrap();
    }
    let answer: Vec<_> = (0..items.len())
        // The summary repeats the title, so a proposal stored on the wrong item shows.
        .map(|i| json!({"index":i,"target":"activity","confidence":90,"summary":items[i]["title"]}))
        .collect();
    let content = nonsense.map_or_else(|| json!({ "items": answer }).to_string(), String::from);
    Ok(Json(
        json!({"choices":[{"message":{"content":content},"finish_reason":"stop"}],
        "usage":{"prompt_tokens":50,"completion_tokens":10,"cost":cost}}),
    ))
}

/// "staff" and "peer" both work in the TPS team. Nobody is connected to Google yet.
async fn world(db: &PgPool) -> World {
    let r = fixture(db).await;
    sqlx::raw_sql(
        r#"insert into "user"(id,email,name) values ('w','peer@example.invalid','Peer');
        insert into personnel(id,email,full_name,short_name,role,user_id)
        values ('peer','peer@example.invalid','Peer','P','staff','w');
        insert into session(id,user_id,token,expires_at,updated_at) values ('w','w','peer',4102444800000,0);
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values('tnt_tps1','peer',0,0);"#,
    )
    .execute(db)
    .await
    .unwrap();
    let seen = Arc::new(Mutex::new(Upstream {
        events: 1,
        mails: 1,
        ..Upstream::default()
    }));
    let base = serve(upstream(db.clone(), seen.clone())).await;
    let provider = call(&r, "admin", "POST", "/ai-providers", "", json!({"kind":"openai_compatible","model":"fixture","name":"Only","base_url":"https://example.invalid","api_key":"local-fixture-secret"}), 201).await;
    sqlx::query("update ai_providers set base_url=$2 where id=$1")
        .bind(provider["id"].as_str())
        .bind(&base)
        .execute(db)
        .await
        .unwrap();
    let chain = json!({"order":[provider["id"]],"builtin_fallback":false});
    call(&r, "admin", "PUT", "/ai-providers/chain", "", chain, 200).await;
    World {
        db: db.clone(),
        r,
        base,
        seen,
    }
}

fn today() -> NaiveDate {
    (chrono::Utc::now() + Duration::hours(7)).date_naive()
}

fn ago(days: i64) -> String {
    (today() - Duration::days(days)).to_string()
}

impl World {
    /// A grant whose access token is `tok-{user}`; `expires` in epoch milliseconds.
    async fn connect(&self, user: &str, person: &str, expires: i64) {
        sqlx::query("insert into account(id,account_id,provider_id,user_id,access_token,refresh_token,access_token_expires_at,scope,updated_at)
            values($1,$1,'google',$1,$2,$3,$4,'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly',0)
            on conflict(id) do update set access_token=excluded.access_token,refresh_token=excluded.refresh_token,access_token_expires_at=excluded.access_token_expires_at")
            .bind(user)
            .bind(auth::seal(&format!("tok-{person}"), false).unwrap())
            .bind(auth::seal("fixture-grant", false).unwrap())
            .bind(expires)
            .execute(&self.db)
            .await
            .unwrap();
    }

    /// Connects and switches on as if it happened yesterday.
    async fn join(&self, user: &str, person: &str) {
        self.connect(user, person, 4102444800000).await;
        self.switch(person, true, 200).await;
        sqlx::query(
            "update google_autoscan set enabled_at=enabled_at-86400000 where personnel_id=$1",
        )
        .bind(person)
        .execute(&self.db)
        .await
        .unwrap();
    }

    async fn switch(&self, actor: &str, on: bool, status: u16) -> Value {
        let body = json!({ "enabled": on });
        call(
            &self.r,
            actor,
            "PUT",
            "/google-import/auto",
            "",
            body,
            status,
        )
        .await
    }

    async fn get(&self, actor: &str, url: &str) -> Value {
        call(&self.r, actor, "GET", url, "", Value::Null, 200).await
    }

    /// The scan of the night that starts `later` days from now.
    async fn night(&self, later: i64) -> i64 {
        self.night_while(later, &|| true).await
    }

    async fn night_while(&self, later: i64, open: &(dyn Fn() -> bool + Sync)) -> i64 {
        let day = today() + Duration::days(later);
        auth::GOOGLE_FIXTURE
            .scope(self.base.clone(), google::nightly(&self.db, day, open))
            .await
            .unwrap()
    }

    async fn scan_by_hand(&self, actor: &str) -> Value {
        let body = json!({"from":ago(1),"to":ago(1),"sources":["calendar","gmail"]});
        let url = "/google-import/scan";
        auth::GOOGLE_FIXTURE
            .scope(
                self.base.clone(),
                call(&self.r, actor, "POST", url, "", body, 200),
            )
            .await
    }

    async fn state(&self, person: &str) -> (Option<String>, Option<String>) {
        sqlx::query_as("select last_state,last_day from google_autoscan where personnel_id=$1")
            .bind(person)
            .fetch_one(&self.db)
            .await
            .unwrap()
    }

    async fn count(&self, query: &'static str) -> i64 {
        sqlx::query_scalar(query).fetch_one(&self.db).await.unwrap()
    }

    async fn items(&self, actor: &str) -> Vec<Value> {
        let panel = self.get(actor, "/notifications").await;
        panel["items"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|n| {
                assert_eq!(n["kind"], "google");
                n["items"].as_array().unwrap().clone()
            })
            .collect()
    }
}

fn some(s: &str) -> Option<String> {
    Some(s.into())
}

#[sqlx::test]
async fn people_switch_it_on_only_for_themselves(db: PgPool) {
    let w = world(&db).await;
    let url = "/google-import/auto";
    call(&w.r, "", "GET", url, "", Value::Null, 401).await;
    assert_eq!(
        w.get("staff", url).await,
        json!({"enabled":false,"connected":false,"last_run_at":null,"last_state":null})
    );
    let refused = w.switch("staff", true, 409).await;
    assert_eq!(
        refused["error"]["message"],
        "Google Workspace belum terhubung."
    );
    w.connect("u", "staff", 4102444800000).await;
    let on = w.switch("staff", true, 200).await;
    assert_eq!(
        (&on["enabled"], &on["connected"]),
        (&json!(true), &json!(true))
    );
    w.switch("staff", true, 200).await;
    // Admins have no way to name somebody else.
    for body in [
        json!({"enabled":true,"personnel_id":"peer"}),
        json!({"enabled":"yes"}),
        json!({}),
    ] {
        call(&w.r, "admin", "PUT", url, "", body, 400).await;
    }
    w.switch("admin", true, 409).await;
    assert_eq!(w.count("select count(*) from google_autoscan").await, 1);
    sqlx::query("update account set refresh_token=null")
        .execute(&db)
        .await
        .unwrap();
    let expired = w.switch("staff", true, 409).await;
    assert_eq!(expired["error"]["code"], "google_reconnect_required");
    // Switching off works without a usable grant.
    assert_eq!(w.switch("staff", false, 200).await["enabled"], false);
    w.switch("staff", false, 200).await;
    let audited: Vec<String> = sqlx::query_scalar(
        "select action from audit_log where entity='google_autoscan' and entity_id='staff' and actor_personnel_id='staff' order by at,action",
    )
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(audited, ["create", "delete"]);
}

#[sqlx::test]
async fn a_night_drafts_a_batch_and_never_repeats_an_item(db: PgPool) {
    let w = world(&db).await;
    w.join("u", "staff").await;
    w.seen.lock().unwrap().cost = 0.01;
    assert_eq!(w.night(0).await, 1);
    assert_eq!(w.state("staff").await, (some("ok"), some(&ago(1))));
    let batches = w.get("staff", "/google-import/batches").await;
    assert_eq!(batches["items"][0]["counts"]["pending"], 2);
    let items = w.items("staff").await;
    assert_eq!(items.len(), 1);
    assert_eq!(
        (&items[0]["kind"], &items[0]["count"], &items[0]["state"]),
        (&json!("google"), &json!(2), &Value::Null)
    );
    assert!(w.items("peer").await.is_empty());
    let used: (String, String, f64) =
        sqlx::query_as("select personnel_id,thread_id,cost_usd from ai_usage")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(used, ("staff".into(), "autoscan".into(), 0.01));
    assert_eq!(w.night(0).await, 0, "the same night scans nothing twice");
    assert_eq!(w.seen.lock().unwrap().classified, 1);
    // The next night brings a new agenda item; the mail was already seen.
    assert_eq!(w.night(1).await, 1);
    let items = w.items("staff").await;
    let mut counts: Vec<_> = items.iter().map(|i| i["count"].as_i64().unwrap()).collect();
    counts.sort();
    assert_eq!(counts, [1, 2]);
    assert_eq!(w.count("select count(*) from notifications").await, 1);
    let keys: Vec<String> = sqlx::query_scalar("select id from import_candidates")
        .fetch_all(&db)
        .await
        .unwrap();
    let body = json!({ "ids": keys });
    call(&w.r, "staff", "POST", "/google-import/skip", "", body, 200).await;
    assert!(
        w.items("staff").await.is_empty(),
        "handled batches disappear"
    );
}

#[sqlx::test]
async fn missed_nights_are_caught_up_day_by_day(db: PgPool) {
    let w = world(&db).await;
    w.join("u", "staff").await;
    sqlx::query("update google_autoscan set last_day=$1")
        .bind(ago(4))
        .execute(&db)
        .await
        .unwrap();
    assert_eq!(w.night(0).await, 3);
    let days: Vec<(String, String)> =
        sqlx::query_as("select from_date,to_date from import_batches order by from_date")
            .fetch_all(&db)
            .await
            .unwrap();
    assert_eq!(days, [3, 2, 1].map(|n| (ago(n), ago(n))));
    assert_eq!(w.state("staff").await.1, some(&ago(1)));
}

#[sqlx::test]
async fn a_dead_grant_asks_once_to_reconnect(db: PgPool) {
    let w = world(&db).await;
    w.join("u", "staff").await;
    w.connect("u", "staff", 0).await;
    assert_eq!(w.night(0).await, 0);
    assert_eq!(w.state("staff").await, (some("reconnect"), None));
    let status = w.get("staff", "/google-import/auto").await;
    assert_eq!(status["connected"], false);
    assert!(status["last_run_at"].is_i64());
    let items = w.items("staff").await;
    assert_eq!(items.len(), 1);
    assert_eq!(
        (&items[0]["state"], &items[0]["count"]),
        (&json!("reconnect"), &Value::Null)
    );
    call(
        &w.r,
        "staff",
        "POST",
        "/notifications/read",
        "",
        json!({"all":true}),
        200,
    )
    .await;
    w.night(1).await;
    assert_eq!(w.count("select count(*) from notifications").await, 1);
    assert_eq!(w.get("staff", "/notifications/count").await["unread"], 0);
    w.connect("u", "staff", 4102444800000).await;
    w.night(1).await;
    assert_eq!(w.state("staff").await.0, some("ok"));
    assert!(
        w.items("staff")
            .await
            .iter()
            .all(|i| i["state"] != "reconnect")
    );
}

#[sqlx::test]
async fn the_daily_budget_stops_the_night_and_the_next_one_continues(db: PgPool) {
    let w = world(&db).await;
    w.join("u", "staff").await;
    w.join("w", "peer").await;
    let limit = json!({"autoscan_daily_usd":0.5});
    call(&w.r, "admin", "PATCH", "/automation", "", limit, 200).await;
    w.seen.lock().unwrap().cost = 0.6;
    assert_eq!(w.night(0).await, 1);
    assert_eq!(w.state("peer").await.0, some("ok"));
    assert_eq!(w.state("staff").await, (some("budget"), None));
    assert_eq!(w.seen.lock().unwrap().classified, 1);
    // A new day has a new budget, and whoever is behind goes first.
    let next_day = "update ai_usage set at=at-86400000";
    sqlx::query(next_day).execute(&db).await.unwrap();
    assert_eq!(w.night(1).await, 1);
    // It continues where it stopped: the day missed first, the next one waits again.
    assert_eq!(w.state("staff").await, (some("budget"), some(&ago(1))));
    assert_eq!(w.state("peer").await, (some("budget"), some(&ago(1))));
    sqlx::query(next_day).execute(&db).await.unwrap();
    let none = json!({"autoscan_daily_usd":0});
    call(&w.r, "admin", "PATCH", "/automation", "", none, 200).await;
    assert_eq!(w.night(2).await, 0);
    assert_eq!(
        w.seen.lock().unwrap().classified,
        2,
        "zero switches the AI off"
    );
}

#[sqlx::test]
async fn one_failing_or_leaving_person_does_not_stop_the_others(db: PgPool) {
    let w = world(&db).await;
    w.join("u", "staff").await;
    w.join("w", "peer").await;
    // "peer" comes first in the queue.
    w.seen.lock().unwrap().broken = Some("tok-peer");
    assert_eq!(w.night(0).await, 1);
    assert_eq!(w.state("peer").await, (some("failed"), None));
    assert_eq!(w.state("staff").await.0, some("ok"));
    assert!(w.items("peer").await.is_empty());
    {
        let mut seen = w.seen.lock().unwrap();
        seen.broken = None;
        seen.leaving = Some("peer");
    }
    assert_eq!(w.night(1).await, 1, "only staff");
    assert_eq!(w.count("select count(*) from google_autoscan").await, 1);
    assert_eq!(
        w.count("select count(*) from import_batches where personnel_id='peer'")
            .await,
        0
    );
    // The call was made and paid for before the switch was seen.
    assert_eq!(
        w.count("select count(*) from ai_usage where personnel_id='peer'")
            .await,
        1
    );
}

#[sqlx::test]
async fn an_unusable_answer_leaves_the_items_without_a_suggestion(db: PgPool) {
    let w = world(&db).await;
    w.join("u", "staff").await;
    w.seen.lock().unwrap().nonsense = Some("maaf, tidak bisa");
    assert_eq!(w.night(0).await, 1);
    assert_eq!(w.state("staff").await, (some("ok"), some(&ago(1))));
    let open = "select count(*) from import_candidates where status='pending' and target='ignore'";
    assert_eq!(w.count(open).await, 2);
    assert!(w.items("staff").await.is_empty(), "nothing to act on");
}

#[sqlx::test]
async fn a_day_that_keeps_failing_is_given_up_after_three_nights(db: PgPool) {
    let w = world(&db).await;
    w.join("u", "staff").await;
    w.seen.lock().unwrap().broken = Some("tok-staff");
    for night in 0..2 {
        w.night(night).await;
        assert_eq!(w.state("staff").await, (some("failed"), None));
    }
    w.night(2).await;
    assert_eq!(w.state("staff").await, (some("failed"), some(&ago(1))));
    w.seen.lock().unwrap().broken = None;
    w.night(2).await;
    let caught_up = (today() + Duration::days(1)).to_string();
    assert_eq!(w.state("staff").await, (some("ok"), some(&caught_up)));
}

#[sqlx::test]
async fn the_night_ends_when_the_ai_is_down(db: PgPool) {
    let w = world(&db).await;
    w.join("u", "staff").await;
    w.join("w", "peer").await;
    sqlx::raw_sql(
        r#"insert into "user"(id,email,name) select 'x'||n,'x'||n||'@example.invalid','X' from generate_series(1,2) n;
        insert into personnel(id,email,full_name,short_name,role,user_id)
        select 'x'||n,'x'||n||'@example.invalid','X','X','staff','x'||n from generate_series(1,2) n;
        insert into session(id,user_id,token,expires_at,updated_at) select 'x'||n,'x'||n,'x'||n,4102444800000,0 from generate_series(1,2) n;
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) select 'tnt_tps1','x'||n,0,0 from generate_series(1,2) n;"#,
    )
    .execute(&db)
    .await
    .unwrap();
    w.join("x1", "x1").await;
    w.join("x2", "x2").await;
    w.seen.lock().unwrap().down = true;
    assert_eq!(w.night(0).await, 0);
    assert_eq!(
        w.seen.lock().unwrap().classified,
        3,
        "the fourth person is not tried"
    );
    let untouched = "select count(*) from google_autoscan where last_run_at is null";
    assert_eq!(w.count(untouched).await, 1);
    w.seen.lock().unwrap().down = false;
    assert_eq!(w.night(0).await, 4, "everybody continues once it is back");
}

#[sqlx::test]
async fn people_without_a_team_or_an_active_account_are_skipped(db: PgPool) {
    let w = world(&db).await;
    w.join("u", "staff").await;
    w.join("w", "peer").await;
    sqlx::raw_sql(
        "delete from tenant_members where personnel_id='peer'; update personnel set active=false where id='staff';",
    )
    .execute(&db)
    .await
    .unwrap();
    assert_eq!(w.night(0).await, 0);
    assert_eq!(w.seen.lock().unwrap().classified, 0);
    assert_eq!(
        w.count("select count(*) from google_autoscan where last_run_at is not null")
            .await,
        0
    );
}

#[sqlx::test]
async fn the_manual_scan_stays_quiet_and_admins_set_the_limit(db: PgPool) {
    let w = world(&db).await;
    w.connect("u", "staff", 4102444800000).await;
    let body = json!({"from":ago(1),"to":ago(1),"sources":["calendar"]});
    let batch = auth::GOOGLE_FIXTURE
        .scope(
            w.base.clone(),
            call(&w.r, "staff", "POST", "/google-import/scan", "", body, 200),
        )
        .await;
    assert_eq!(batch["counts"]["pending"], 1);
    for quiet in ["ai_usage", "notifications"] {
        let query = format!("select count(*) from {quiet}");
        let rows: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(query))
            .fetch_one(&db)
            .await
            .unwrap();
        assert_eq!(rows, 0, "{quiet}");
    }
    let view = w.get("admin", "/automation").await;
    assert_eq!(view["autoscan_daily_usd"], 1.0);
    for bad in [json!(-1), json!(101), json!("2")] {
        let body = json!({ "autoscan_daily_usd": bad });
        call(&w.r, "admin", "PATCH", "/automation", "", body, 400).await;
    }
    let body = json!({"autoscan_daily_usd":2.5});
    call(&w.r, "staff", "PATCH", "/automation", "", body.clone(), 403).await;
    let view = call(&w.r, "admin", "PATCH", "/automation", "", body, 200).await;
    assert_eq!(view["autoscan_daily_usd"], 2.5);
    assert_eq!(view["escalate_days"], 7);
    assert_eq!(
        w.count("select count(*) from audit_log where entity='app_settings' and entity_id='autoscan_daily_usd'").await,
        1
    );
    let run = json!({"job":"scan"});
    call(&w.r, "admin", "POST", "/automation/run", "", run, 400).await;
}

#[sqlx::test]
async fn nobody_new_starts_after_the_night_is_over(db: PgPool) {
    let w = world(&db).await;
    w.join("u", "staff").await;
    w.join("w", "peer").await;
    let asked = std::sync::atomic::AtomicUsize::new(0);
    let first_only = move || asked.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0;
    assert_eq!(w.night_while(0, &first_only).await, 1);
    assert_eq!(w.state("peer").await, (some("ok"), some(&ago(1))));
    assert_eq!(w.state("staff").await, (None, None));
    // The next night the one left behind goes first and catches up.
    let asked = std::sync::atomic::AtomicUsize::new(0);
    let first_only = move || asked.fetch_add(1, std::sync::atomic::Ordering::SeqCst) == 0;
    w.night_while(1, &first_only).await;
    assert_eq!(w.state("staff").await, (some("ok"), some(&ago(0))));
}

const NINTH: &str = "select count(*) from import_candidates where source_id='mail-tok-staff-9'";
const MAILS: &str = "select count(*) from import_candidates where source_kind='gmail'";

#[sqlx::test]
async fn a_full_day_is_classified_in_two_parts_with_up_to_25_mails(db: PgPool) {
    let w = world(&db).await;
    w.join("u", "staff").await;
    {
        let mut seen = w.seen.lock().unwrap();
        seen.events = 20;
        seen.mails = 30;
    }
    assert_eq!(w.night(0).await, 1);
    assert_eq!(w.count(NINTH).await, 1);
    assert_eq!(w.count(MAILS).await, 25);
    assert_eq!(w.seen.lock().unwrap().classified, 2);
    assert_eq!(w.count("select count(*) from ai_usage").await, 2);
    let matching = "select count(*) from import_candidates
        where target='activity' and fields_json::jsonb->>'summary'=source_title";
    assert_eq!(
        w.count(matching).await,
        45,
        "each answer stays on its own item"
    );
}

#[sqlx::test]
async fn a_manual_scan_still_reads_eight_mails(db: PgPool) {
    let w = world(&db).await;
    w.connect("u", "staff", 4102444800000).await;
    w.seen.lock().unwrap().mails = 30;
    w.scan_by_hand("staff").await;
    assert_eq!(w.count(MAILS).await, 8);
    assert_eq!(w.count(NINTH).await, 0);
    assert_eq!(w.seen.lock().unwrap().classified, 1);
}
