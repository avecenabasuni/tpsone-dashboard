//! AI next steps through the router, against a mocked AI. All data is synthetic.
use super::integrations::serve;
use super::notifications::{due, kinds, panel, row, run, seed, sql};
use super::*;
use std::sync::{Arc, Mutex};

/// What the AI was asked, one deal at a time, and what it answers. "{status}" becomes the status of
/// that deal. `down` is the status it fails for, or "all".
#[derive(Default)]
struct Ai {
    asked: Vec<Value>,
    answer: Value,
    down: &'static str,
    /// Refuses JSON schemas, as some compatible providers do.
    no_schemas: bool,
}
type Shared = Arc<Mutex<Ai>>;

/// The deals of notifications::seed: "both" is shared by staff (TPS) and peer (PS), "solo" belongs to
/// staff, "foreign" to a team none of them may open.
async fn world(db: &PgPool) -> (Router, Shared) {
    let r = seed(db).await;
    sql(db, r#"
        update sales_people set email='sales@example.invalid' where id='s';
        insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,current_stage,
            is_closed,target_close_month,sales_person_id,notes,deal_value) values
        ('both','tnt_tps1','staff','c','staff',ms(),0,'in_funnel','sizing',false,month(-1),'s','Catatan deal',987654),
        ('solo','tnt_tps1','staff','c','staff',ms(),0,'above_funnel','presentation',false,month(2),null,null,0),
        ('foreign','other','far','c','far',ms(),0,'commit','poc',false,month(-1),'s',null,0);
        insert into project_divisions(project_id,tenant_id,owner_id,joined_at) values ('both','ps','peer',1) on conflict do nothing;
        insert into activities(id,tenant_id,personnel_id,type,date,summary,source,project_id,created_by,created_at,updated_at)
        values ('t','tnt_tps1','staff','meeting',day(-3),'Rahasia tim TPS','manual','both','staff',0,0);
    "#)
    .await;
    let ai = Shared::default();
    let seen = ai.clone();
    let base = serve(Router::new().route(
        "/chat/completions",
        post(move |Json(v): Json<Value>| async move {
            let mut ai = seen.lock().unwrap();
            if ai.no_schemas && v["response_format"]["type"] != "json_object" {
                return Err(StatusCode::BAD_REQUEST);
            }
            let content = v["messages"][1]["content"].as_str().unwrap();
            let asked: Value = serde_json::from_str(content).unwrap();
            let status = asked["deal"]["status"].as_str().unwrap().to_owned();
            ai.asked.push(asked);
            if ai.down == "all" || ai.down == status {
                return Err(StatusCode::INTERNAL_SERVER_ERROR);
            }
            let answer = ai.answer.to_string().replace("{status}", &status);
            Ok(Json(
                json!({"choices":[{"message":{"content":answer},"finish_reason":"stop"}],
                "usage":{"prompt_tokens":50,"completion_tokens":10,"cost":0.25}}),
            ))
        }),
    ))
    .await;
    let p = call(&r, "admin", "POST", "/ai-providers", "",
        json!({"name":"Mock","kind":"openai_compatible","base_url":"https://example.invalid/v1","model":"m","api_key":"fixture-secret"}), 201).await;
    call(
        &r,
        "admin",
        "PUT",
        "/ai-providers/chain",
        "",
        json!({"order":[p["id"]],"builtin_fallback":false}),
        200,
    )
    .await;
    sqlx::query("update ai_providers set base_url=$1")
        .bind(base)
        .execute(db)
        .await
        .unwrap();
    (r, ai)
}

fn step(changes: Value) -> Value {
    let mut v = json!({"kind":"meeting","contact":"sales","title":"Minta Sales atur meeting","reason":"Target close lewat",
        "date":null,"time":"14:00","subject":"Tindak lanjut","message":"Halo Sales"});
    for (k, x) in changes.as_object().unwrap() {
        v[k] = x.clone();
    }
    v
}

fn answer(ai: &Shared, items: Value) {
    ai.lock().unwrap().answer = json!({ "items": items });
}

async fn get_steps(r: &Router, actor: &str, url: &str) -> Value {
    call(r, actor, "GET", url, "", Value::Null, 200).await
}

async fn generate(r: &Router, actor: &str, url: &str, status: u16) -> Value {
    call(r, actor, "POST", url, "", json!({}), status).await
}

fn titles(v: &Value) -> Vec<&str> {
    v["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["title"].as_str().unwrap())
        .collect()
}

#[sqlx::test]
async fn suggestions_are_personal_and_follow_the_deal(db: PgPool) {
    let (r, ai) = world(&db).await;
    let url = "/projects/both/next-steps";
    let empty = get_steps(&r, "staff", url).await;
    assert_eq!(empty, json!({"items":[],"saved":[]}));
    assert!(ai.lock().unwrap().asked.is_empty(), "looking costs nothing");

    answer(
        &ai,
        json!([
            step(json!({})),
            step(json!({"contact":"ps","kind":"message","title":"Tanya Peer"}))
        ]),
    );
    let v = generate(&r, "staff", url, 200).await;
    assert_eq!(titles(&v), ["Minta Sales atur meeting", "Tanya Peer"]);
    let first = &v["items"][0];
    assert_eq!(
        first["contact"],
        json!({"type":"sales","id":"s","name":"Sales","email":"sales@example.invalid"})
    );
    assert_eq!(
        (&first["due_time"], &first["outdated"], &first["deal"]),
        (
            &json!("14:00"),
            &json!(false),
            &json!({"id":"both","customer":"Globex","products":[],"can_edit":true})
        )
    );
    assert_eq!(v["items"][1]["contact"]["id"], "peer");

    // A colleague on the same deal sees neither the suggestions nor what they were based on.
    assert_eq!(get_steps(&r, "peer", url).await["items"], json!([]));
    generate(&r, "peer", url, 200).await;
    let asked = ai.lock().unwrap().asked.clone();
    assert_eq!(asked[0]["deal"]["activities"][0]["text"], "Rahasia tim TPS");
    assert_eq!(asked[1]["deal"]["activities"], Value::Null);
    assert_eq!(asked[1]["deal"]["ps"]["is_you"], true);
    let sent = json!(asked).to_string();
    for private in ["987654", "@example.invalid", "\"both\""] {
        assert!(!sent.contains(private), "{private} stays here");
    }
    // The reader is not a contact, so the message to "ps" became a task for Peer.
    let peer = get_steps(&r, "peer", url).await;
    assert_eq!(
        (&peer["items"][1]["kind"], &peer["items"][1]["contact"]),
        (&json!("task"), &Value::Null)
    );

    // A new answer replaces the old one, and a changed deal marks it as old.
    answer(&ai, json!([step(json!({"title":"Baru"}))]));
    assert_eq!(titles(&generate(&r, "staff", url, 200).await), ["Baru"]);
    call(
        &r,
        "staff",
        "PATCH",
        "/projects/both",
        "",
        json!({"notes":"Sudah berubah"}),
        200,
    )
    .await;
    assert_eq!(
        get_steps(&r, "staff", url).await["items"][0]["outdated"],
        true
    );
    assert_eq!(
        get_steps(&r, "staff", "/next-steps").await["items"],
        json!([])
    );
}

#[sqlx::test]
async fn other_peoples_deals_and_steps_stay_closed(db: PgPool) {
    let (r, ai) = world(&db).await;
    answer(&ai, json!([step(json!({}))]));
    for method in ["GET", "POST"] {
        call(
            &r,
            "staff",
            method,
            "/projects/foreign/next-steps",
            "",
            json!({}),
            404,
        )
        .await;
        call(
            &r,
            "",
            method,
            "/projects/both/next-steps",
            "",
            json!({}),
            401,
        )
        .await;
    }
    assert!(ai.lock().unwrap().asked.is_empty());
    let v = generate(&r, "staff", "/projects/both/next-steps", 200).await;
    let key = v["items"][0]["id"].as_str().unwrap().to_owned();
    let body = json!({"summary":"x","deadline":"2099-01-05","assignee":null});
    for actor in ["peer", "boss", "admin", "far"] {
        call(
            &r,
            actor,
            "PUT",
            &format!("/next-steps/{key}"),
            "",
            json!({"dismissed":true}),
            404,
        )
        .await;
        call(
            &r,
            actor,
            "POST",
            &format!("/next-steps/{key}/save"),
            "",
            body.clone(),
            404,
        )
        .await;
    }
    // Losing the deal hides the suggestion from its owner as well.
    sql(
        &db,
        "update project_divisions set owner_id='far',tenant_id='other' where project_id='both' and tenant_id='tnt_tps1'",
    )
    .await;
    call(
        &r,
        "staff",
        "POST",
        &format!("/next-steps/{key}/save"),
        "",
        body,
        404,
    )
    .await;
    assert_eq!(
        get_steps(&r, "staff", "/next-steps").await["items"],
        json!([])
    );
}

#[sqlx::test]
async fn a_board_picks_the_deals_that_need_someone(db: PgPool) {
    let (r, ai) = world(&db).await;
    answer(
        &ai,
        json!([
            step(json!({"title":"{status}"})),
            step(json!({"title":"lebih"}))
        ]),
    );
    let v = generate(&r, "staff", "/next-steps", 200).await;
    // The late deal comes first, with one step each.
    assert_eq!(
        (titles(&v), &v["checked"]),
        (vec!["in_funnel", "above_funnel"], &json!(2))
    );
    {
        // Every deal is asked about on its own, and deals of other teams not at all.
        let ai = ai.lock().unwrap();
        assert_eq!(ai.asked.len(), 2);
        assert!(
            ai.asked
                .iter()
                .all(|a| a["deal"]["customer"] == "Globex" && a["max_steps"] == 1)
        );
        assert!(!json!(ai.asked).to_string().contains("commit"));
    }
    let filtered = get_steps(&r, "staff", "/next-steps?focus=overdue").await;
    assert_eq!(titles(&filtered), ["in_funnel"]);
    assert_eq!(filtered["items"][0]["deal"]["id"], "both");
    call(
        &r,
        "staff",
        "GET",
        "/next-steps?focus=nonsense",
        "",
        Value::Null,
        400,
    )
    .await;
    // Nothing matches: no call, no cost.
    let none = call(
        &r,
        "staff",
        "POST",
        "/next-steps",
        "",
        json!({"stage":"close_won"}),
        200,
    )
    .await;
    assert_eq!((&none["items"], &none["checked"]), (&json!([]), &json!(0)));
    assert_eq!(ai.lock().unwrap().asked.len(), 2);

    // One deal without an answer keeps what it had, the other is renewed. It counts as one use.
    answer(&ai, json!([step(json!({"title":"baru {status}"}))]));
    ai.lock().unwrap().down = "in_funnel";
    let v = generate(&r, "staff", "/next-steps", 200).await;
    assert_eq!(titles(&v), ["in_funnel", "baru above_funnel"]);
    let used: i64 = sqlx::query_scalar("select count(*) from ai_usage")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(used, 2);
}

#[sqlx::test]
async fn a_saved_step_becomes_a_follow_up_with_a_reminder(db: PgPool) {
    let (r, ai) = world(&db).await;
    let url = "/projects/both/next-steps";
    answer(&ai, json!([step(json!({}))]));
    let v = generate(&r, "staff", url, 200).await;
    let save = format!("/next-steps/{}/save", v["items"][0]["id"].as_str().unwrap());
    for bad in [
        json!({"summary":"","deadline":"2099-01-05"}),
        json!({"summary":"x","deadline":null}),
        json!({"summary":"x","deadline":"2099-02-31"}),
        json!({"summary":"x","deadline":"2099-01-05","deadline_time":"25:00"}),
    ] {
        call(&r, "staff", "POST", &save, "", bad, 400).await;
    }
    let today: String = sqlx::query_scalar("select day(0)")
        .fetch_one(&db)
        .await
        .unwrap();
    let body = json!({"summary":"Atur meeting","assignee":"Sales","deadline":today,"deadline_time":"14:00",
        "kind":"decision","status":"resolved","tenant_id":"other"});
    call(&r, "staff", "POST", &save, "", body.clone(), 201).await;
    call(&r, "staff", "POST", &save, "", body.clone(), 404).await;
    let saved = get_steps(&r, "staff", url).await;
    assert_eq!(saved["items"], json!([]));
    let item = &saved["saved"][0];
    assert_eq!(
        (&item["summary"], &item["deadline_time"], &item["can_edit"]),
        (&json!("Atur meeting"), &json!("14:00"), &json!(true))
    );
    let stored: (String, String, String, String) =
        sqlx::query_as("select tenant_id,kind,source,created_by from project_records")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(
        stored,
        (
            "tnt_tps1".into(),
            "action".into(),
            "ai".into(),
            "staff".into()
        )
    );
    // It belongs to the TPS side of the deal: the PS colleague does not see it.
    assert_eq!(get_steps(&r, "peer", url).await["saved"], json!([]));

    // The same step twice is refused in plain words.
    generate(&r, "staff", url, 200).await;
    let again = get_steps(&r, "staff", url).await["items"][0]["id"].clone();
    let twice = call(
        &r,
        "staff",
        "POST",
        &format!("/next-steps/{}/save", again.as_str().unwrap()),
        "",
        body,
        409,
    )
    .await;
    assert!(
        twice["error"]["message"]
            .as_str()
            .unwrap()
            .contains("sudah ada")
    );

    // The person who saved it is reminded, nobody else, and it never goes to the supervisor.
    assert!(
        due(&db, "staff")
            .await
            .contains(&row("follow_up", "both", None))
    );
    assert!(
        !due(&db, "boss")
            .await
            .iter()
            .any(|(kind, ..)| kind == "follow_up")
    );
    run(&r, "reminders").await;
    let bell = panel(&r, "staff", "inbox").await;
    assert!(kinds(&bell).contains(&("follow_up", 1)));
    let note = super::notifications::of(&bell, "follow_up");
    assert_eq!(
        (
            &note["items"][0]["excerpt"],
            &note["items"][0]["project"]["id"]
        ),
        (&json!("Atur meeting"), &json!("both"))
    );
    sql(
        &db,
        "update reminders set created_at=0 where kind='follow_up'; delete from reminders where kind<>'follow_up'",
    )
    .await;
    run(&r, "reminders").await;
    let escalated: i64 = sqlx::query_scalar(
        "select count(*) from reminders where kind='follow_up' and escalated_at is not null",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(escalated, 0);

    // Done: it leaves the list and the bell.
    let id = item["id"].as_str().unwrap();
    call(
        &r,
        "staff",
        "POST",
        &format!("/intelligence/records/{id}"),
        "",
        json!({"status":"resolved","version":item["version"]}),
        200,
    )
    .await;
    assert_eq!(get_steps(&r, "staff", url).await["saved"], json!([]));
    assert!(!kinds(&panel(&r, "staff", "inbox").await).contains(&("follow_up", 1)));
}

#[sqlx::test]
async fn a_message_reaches_the_owner_in_the_other_division(db: PgPool) {
    let (r, _) = world(&db).await;
    let send = async |deal: &str, person: &str, status| {
        call(
            &r,
            "staff",
            "POST",
            &format!("/projects/{deal}/comments"),
            "",
            json!({"body":format!("@{{{person}}} boleh cek deal reg?")}),
            status,
        )
        .await
    };
    // "peer" is in no team of "staff", but holds the PS side of this deal.
    send("both", "peer", 201).await;
    assert!(kinds(&panel(&r, "peer", "inbox").await).contains(&("mention", 1)));
    send("solo", "peer", 400).await;
    send("both", "far", 400).await;
}

#[sqlx::test]
async fn dismissed_steps_are_not_suggested_again(db: PgPool) {
    let (r, ai) = world(&db).await;
    let url = "/projects/both/next-steps";
    answer(&ai, json!([step(json!({}))]));
    let v = generate(&r, "staff", url, 200).await;
    let path = format!("/next-steps/{}", v["items"][0]["id"].as_str().unwrap());
    call(&r, "staff", "PUT", &path, "", json!({"dismissed":"x"}), 400).await;
    call(
        &r,
        "staff",
        "PUT",
        &path,
        "",
        json!({"dismissed":true}),
        200,
    )
    .await;
    assert_eq!(get_steps(&r, "staff", url).await["items"], json!([]));
    call(
        &r,
        "staff",
        "PUT",
        &path,
        "",
        json!({"dismissed":false}),
        200,
    )
    .await;
    assert_eq!(
        titles(&get_steps(&r, "staff", url).await),
        ["Minta Sales atur meeting"]
    );
    call(
        &r,
        "staff",
        "PUT",
        &path,
        "",
        json!({"dismissed":true}),
        200,
    )
    .await;
    generate(&r, "staff", url, 200).await;
    assert_eq!(
        ai.lock().unwrap().asked[1]["deal"]["rejected"],
        json!(["Minta Sales atur meeting"])
    );
}

#[sqlx::test]
async fn failures_keep_the_old_steps_and_the_allowance_is_shared(db: PgPool) {
    let (r, ai) = world(&db).await;
    let url = "/projects/both/next-steps";
    call(
        &r,
        "admin",
        "PATCH",
        "/settings",
        "",
        json!({"ai_daily_limit":5}),
        200,
    )
    .await;
    // One chat message today counts as well.
    sql(&db, "insert into chat_threads(id,personnel_id,title,created_at,updated_at) values('00000000-0000-4000-8000-000000000001','staff','x',0,0);
        insert into chat_messages(id,thread_id,role,parts_json,created_at) values('m1','00000000-0000-4000-8000-000000000001','user','[]',ms()),('m0','00000000-0000-4000-8000-000000000001','user','[]',0),('m2','00000000-0000-4000-8000-000000000001','assistant','[]',ms());").await;
    answer(&ai, json!([step(json!({}))]));
    generate(&r, "staff", url, 200).await;
    answer(&ai, json!([step(json!({"title":" "}))]));
    generate(&r, "staff", url, 502).await;
    ai.lock().unwrap().down = "all";
    generate(&r, "staff", url, 502).await;
    // Deleting a chat does not give its messages back. Yesterday's message never counted.
    let thread = "00000000-0000-4000-8000-000000000001";
    call(
        &r,
        "staff",
        "DELETE",
        &format!("/chat/threads/{thread}"),
        "",
        Value::Null,
        200,
    )
    .await;
    generate(&r, "staff", url, 502).await;
    ai.lock().unwrap().down = "";
    assert_eq!(
        titles(&get_steps(&r, "staff", url).await),
        ["Minta Sales atur meeting"]
    );
    let limited = generate(&r, "staff", url, 429).await;
    assert_eq!(limited["error"]["code"], "rate_limited");
    let usage: (i64, f64, i64) = sqlx::query_as(
        "select count(*),sum(cost_usd),sum(input_tokens)::bigint from ai_usage where personnel_id='staff' and thread_id='next-step'",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(usage, (4, 0.5, 100));
    let report = call(
        &r,
        "admin",
        "GET",
        "/settings/ai-usage",
        "",
        Value::Null,
        200,
    )
    .await;
    assert_eq!(
        report["total"]["turns"], 4,
        "the deleted message is no turn"
    );
    // Others keep their own allowance.
    answer(&ai, json!([]));
    generate(&r, "peer", url, 200).await;
}

#[sqlx::test]
async fn without_a_provider_the_button_says_so(db: PgPool) {
    let (r, _) = world(&db).await;
    sql(
        &db,
        "delete from app_settings where key='ai_provider_chain'; delete from ai_providers",
    )
    .await;
    let v = generate(&r, "staff", "/projects/both/next-steps", 409).await;
    assert!(
        v["error"]["message"]
            .as_str()
            .unwrap()
            .contains("belum diatur")
    );
    let used: i64 = sqlx::query_scalar("select count(*) from ai_usage")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(used, 0);
}

#[sqlx::test]
async fn only_admins_keep_the_addresses_of_sales(db: PgPool) {
    let r = seed(&db).await;
    let find = async || {
        call(
            &r,
            "staff",
            "GET",
            "/sales-people?q=sales",
            "",
            Value::Null,
            200,
        )
        .await[0]
            .clone()
    };
    assert!(find().await.get("email").is_none());
    let body = |email: Value| json!({"name":"Sales","email":email});
    let path = "/sales-people/s";
    call(
        &r,
        "staff",
        "PATCH",
        path,
        "",
        body(json!("a@example.invalid")),
        403,
    )
    .await;
    for bad in [
        json!("a@b"),
        json!("a b@example.invalid"),
        json!("a@example.invalid,b@example.invalid"),
        json!("a@example.invalid\nBcc: x@example.invalid"),
        json!("@example.invalid"),
        json!(5),
    ] {
        call(&r, "admin", "PATCH", path, "", body(bad), 400).await;
    }
    call(
        &r,
        "admin",
        "PATCH",
        path,
        "",
        body(json!(" Sales@Example.invalid ")),
        200,
    )
    .await;
    assert_eq!(find().await["email"], "sales@example.invalid");
    // A plain rename leaves it alone, an empty value removes it.
    call(&r, "admin", "PATCH", path, "", json!({"name":"Sales"}), 200).await;
    assert_eq!(find().await["email"], "sales@example.invalid");
    call(&r, "admin", "PATCH", path, "", body(json!("")), 200).await;
    assert!(find().await.get("email").is_none());
}

#[sqlx::test]
async fn a_provider_without_json_schemas_still_answers(db: PgPool) {
    let (r, ai) = world(&db).await;
    answer(&ai, json!([step(json!({}))]));
    ai.lock().unwrap().no_schemas = true;
    let v = generate(&r, "staff", "/projects/both/next-steps", 200).await;
    assert_eq!(titles(&v), ["Minta Sales atur meeting"]);
}
