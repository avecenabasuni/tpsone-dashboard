use super::*;

fn fixture(group: usize) -> Vec<Value> {
    let groups: Vec<Vec<[String; 2]>> =
        serde_json::from_str(include_str!("dummy_chats.json")).unwrap();
    groups[group-1].iter().enumerate().map(|(i,[sender,body])|json!({
        "sender":match sender.as_str() {
            "Andi" => "6280000000001@c.us", "Budi" => "6280000000002@s.whatsapp.net",
            "Citra" => "6280000000003@c.us", "Dani" => "6280000000004@c.us",
            _ => panic!("unknown fixture sender")
        },"speaker_name":sender,"body":body,"new":true,"source":"whatsapp","occurred_at":1797943328743_i64+i as i64*60000
    })).collect()
}

fn rules(group: usize) -> Vec<Claim> {
    let events = fixture(group);
    association::split_reports(local(&events, 1800000), &events)
}

#[test]
fn natural_chat_regressions() {
    let g = rules(1);
    assert!(
        g.iter()
            .any(|c| c.index == 2 && c.draft["kind"] == "blocker")
    );
    assert!(g.iter().any(|c| c.index == 4
        && c.draft["deadline"] == "2026-12-23"
        && c.draft["deadline_time"] == "10:00"
        && c.draft["assignee"] == "Citra"));
    let g = rules(2);
    assert_eq!(g.iter().filter(|c| c.index == 0).count(), 1);
    let people: Vec<_> = g
        .iter()
        .filter(|c| c.index == 1 && c.context.contains(&2))
        .map(|c| c.draft["reported_subject"].as_str().unwrap())
        .collect();
    assert_eq!(people, ["Budi", "Citra"]);
    let g = rules(3);
    assert!(
        g.iter()
            .any(|c| c.index == 2 && c.draft["assignee"] == "Citra")
    );
    assert!(
        g.iter()
            .any(|c| c.index == 6 && c.draft["kind"] == "resolution" && c.context.contains(&4))
    );
    assert!(!rules(4).iter().any(|c| c.index == 3));
    let g = rules(5);
    assert!(g.iter().any(|c| c.index == 0 && c.context.contains(&2)));
    assert!(
        g.iter()
            .any(|c| c.index == 1 && c.draft["corrected"].is_null())
    );
    assert!(g.iter().any(|c| c.index == 3 && c.context.contains(&4)));
    let g = rules(6);
    assert!(g.iter().any(|c| c.index == 0 && c.context.contains(&1)));
    assert!(
        g.iter()
            .any(|c| c.index == 3 && c.draft["corrected"].is_null())
    );
    assert!(g.iter().any(|c| c.index == 5 && c.context.contains(&6)));
}

#[test]
fn model_output_requires_evidence() {
    let events = fixture(1);
    let input = input(&events);
    assert!(input[0].get("sender").is_none());
    assert_eq!(input[1]["speaker"], input[2]["speaker"]);
    let good = json!({"index":4,"kind":"action","context":[],"summary":events[4]["body"],"assignee":"Citra","deadline":"2030-01-01","value":null});
    let raw = json!({"items":[good,good,{"index":1,"kind":"activity","summary":"fabricated","context":[]}]});
    let claims = parse(&raw.to_string(), &events, 1800000).unwrap();
    assert_eq!(claims.len(), 1);
    assert_eq!(claims[0].draft["deadline"], "2026-12-23");
}

// Explicit opt-in only. This test never starts the RADAR server or opens a database.
#[tokio::test]
#[ignore]
async fn provider_trial() {
    let group = std::env::var("UAT_GROUP")
        .unwrap()
        .parse::<usize>()
        .unwrap();
    assert!(group <= 6);
    let url = std::env::var("UAT_BASE_URL").unwrap();
    let model = std::env::var("UAT_MODEL").unwrap();
    let mut key = String::new();
    std::io::stdin().read_line(&mut key).unwrap();
    if url == "https://fixture.invalid/v1" {
        assert!(key.trim() == "fixture-only");
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        crate::http_tests::UPSTREAM_MOCK
            .set(format!("http://{}", listener.local_addr().unwrap()))
            .unwrap();
        let app=Router::new().route("/chat/completions",post(|Json(v):Json<Value>|async move{
            assert_eq!(v["response_format"]["json_schema"]["strict"],true);
            let batch:Value=serde_json::from_str(v["messages"][1]["content"].as_str().unwrap()).unwrap();
            assert_eq!(batch.as_array().unwrap().len(),8);
            let result=json!({"items":[{"index":0,"context":[],"kind":"update","summary":batch[0]["body"],"assignee":null,"deadline":null,"value":null}]});
            Json(json!({"choices":[{"message":{"role":"assistant","content":result.to_string()},"finish_reason":"stop"}]}))
        }));
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    }
    for n in (1..=6).filter(|n| group == 0 || group == *n) {
        let events = fixture(n);
        assert!(!input(&events).to_string().contains("628000000000"));
        assert!(input(&events)[0].get("speaker_name").is_none());
        let raw = ai::extract_fixture(&url, &model, key.trim(), SYSTEM, input(&events), &schema())
            .await
            .expect("Provider gagal. Cek URL, model, API key dan dukungan JSON Schema.");
        let parsed = parse(&raw, &events, 1800000).expect("Respons AI tidak valid");
        let claims = association::split_reports(parsed, &events);
        println!("G{n}: {} usulan setelah validasi", claims.len());
        for c in claims {
            println!(
                "G{n}-{} | {} | bukti tambahan {:?} | perlu cek koreksi: {}",
                c.index + 1,
                c.draft,
                c.context.iter().map(|i| i + 1).collect::<Vec<_>>(),
                c.draft["corrected"] == true
            );
        }
    }
}

#[test]
fn whatsapp_clock_and_clarifications() {
    assert_eq!(
        deadline_time("besok pukul 15.30 WIB").as_deref(),
        Some("15:30")
    );
    assert_eq!(deadline_time("besok jam 3 sore").as_deref(), Some("15:00"));
    for quote in [
        "besok jam 25",
        "jam 3 atau jam 5",
        "jam 9 WITA",
        "besok pagi",
        "versi 2.45",
    ] {
        assert!(deadline_time(quote).is_none(), "{quote}");
    }
    let mut events = fixture(2);
    events.truncate(5); // Isolate the correction from the subsequent production request.
    let raw = json!({"items":[
        {"index":1,"summary":events[1]["body"],"kind":"update","context":[2,3]},
        {"index":2,"summary":events[2]["body"],"kind":"update","context":[1]},
        {"index":3,"summary":events[3]["body"],"kind":"update","context":[2]},
        {"index":4,"summary":events[4]["body"],"kind":"activity","context":[]}
    ]});
    let parsed = parse(&raw.to_string(), &events, 1800000).unwrap();
    let claims = association::split_reports(parsed, &events);
    assert_eq!(claims.len(), 3);
    assert_eq!(
        claims
            .iter()
            .filter(|c| c.index == 1 && c.context.contains(&2) && c.context.contains(&3))
            .count(),
        2
    );
    assert!(claims.iter().any(|c| c.index == 4));
    assert!(
        rules(3)
            .iter()
            .any(|c| c.index == 5 && c.draft["kind"] == "activity")
    );
}

#[test]
fn prefer_correction_with_both_quotes() {
    let events = fixture(5);
    let raw = json!({"items":[
        {"index":3,"summary":events[3]["body"],"kind":"activity","context":[4]},
        {"index":4,"summary":events[4]["body"],"kind":"update","context":[]}
    ]});
    let claims =
        association::split_reports(parse(&raw.to_string(), &events, 1800000).unwrap(), &events);
    assert_eq!(claims.len(), 1);
    assert_eq!(claims[0].index, 4);
    assert!(claims[0].context.contains(&3));
    assert_eq!(claims[0].draft["corrected"], true);
}

#[test]
fn non_execution_preserves_request_and_schedule() {
    let events = fixture(2);
    let raw = json!({"items":[{"index":6,"kind":"action","summary":"belum gue eksekusi kok","context":[5]}]});
    let claims =
        association::split_reports(parse(&raw.to_string(), &events, 1800000).unwrap(), &events);
    let action = claims.iter().find(|c| c.index == 5).unwrap();
    assert_eq!(action.draft["assignee"], "Budi");
    assert!(
        action.draft["summary"]
            .as_str()
            .unwrap()
            .contains("approval")
    );
    assert!(action.context.contains(&6));
    assert!(!claims.iter().any(|c| c.index == 6));
    let g = rules(3);
    let schedule = g.iter().find(|c| c.index == 1).unwrap();
    assert_eq!(schedule.draft["deadline"], "2026-12-25");
    assert_eq!(schedule.draft["deadline_time"], "15:30");
}
