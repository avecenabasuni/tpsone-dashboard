use super::*;
use axum::response::{
    Sse,
    sse::{Event, KeepAlive},
};
use model::{Sender, send};
use tokio_stream::wrappers::ReceiverStream;

const STALE: Error = Error(409, "conflict", "Usulan ini sudah tidak berlaku.", None);
pub(super) fn routes() -> Router<PgPool> {
    Router::new()
        .route("/chat", post(chat))
        .route("/chat/threads", get(threads))
        .route("/chat/threads/{key}", get(thread).delete(remove_thread))
}
async fn threads(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    let rows=sqlx::query_scalar::<_,Value>("select to_jsonb(t)-'personnel_id' from chat_threads t where personnel_id=$1 order by updated_at desc,id desc limit 50").bind(&a.id).fetch_all(&db).await?;
    Ok(Json(json!(rows)))
}
async fn owned(conn: &mut sqlx::PgConnection, a: &Actor, key: &str) -> Result<Value, Error> {
    if key.len() != 36 || uuid::Uuid::parse_str(key).is_err() {
        return Err(Error::field("id", "ID thread tidak valid."));
    }
    let mut row: Value =
        sqlx::query_scalar("select to_jsonb(t) from chat_threads t where id=$1 for update")
            .bind(key)
            .fetch_one(conn)
            .await?;
    if row["personnel_id"] != a.id {
        return Err(Error::forbidden().fix("Thread ini bukan milik Anda."));
    }
    row.as_object_mut().unwrap().remove("personnel_id");
    Ok(row)
}
async fn thread(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut tx = db.begin().await?;
    let mut item = owned(&mut tx, &a, &key).await?;
    item["messages"]=json!(sqlx::query_scalar::<_,Value>("select jsonb_build_object('id',id,'role',role,'parts',parts_json::jsonb) from chat_messages where thread_id=$1 order by created_at,id").bind(key).fetch_all(&mut *tx).await?);
    tx.commit().await?;
    Ok(Json(item))
}
async fn remove_thread(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut tx = db.begin().await?;
    owned(&mut tx, &a, &key).await?;
    sqlx::query("delete from chat_messages where thread_id=$1")
        .bind(&key)
        .execute(&mut *tx)
        .await?;
    sqlx::query("delete from chat_threads where id=$1 and personnel_id=$2")
        .bind(&key)
        .bind(&a.id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(Json(json!({"ok":true})))
}
fn user_parts(v: &Value) -> Result<(String, Vec<Value>), Error> {
    let invalid = Error::bad("Pesan tidak valid.");
    if v["role"] != "user" {
        return Err(invalid);
    }
    required(v, "id", 100)?;
    let mut text = String::new();
    let mut parts = vec![];
    for part in v["parts"]
        .as_array()
        .ok_or(Error::bad("Pesan tidak valid."))?
    {
        if part["type"] != "text" {
            return Err(invalid);
        }
        let s = part["text"]
            .as_str()
            .ok_or(Error::bad("Pesan tidak valid."))?;
        text.push_str(s);
        parts.push(json!({"type":"text","text":s}));
    }
    if !(1..=4000).contains(&text.encode_utf16().count()) {
        return Err(invalid);
    }
    Ok((text.trim().chars().take(60).collect(), parts))
}
fn decide(parts: &mut [Value], v: &Value) -> Result<(), Error> {
    let decisions = v
        .as_array()
        .filter(|d| (1..=4).contains(&d.len()))
        .ok_or(Error::bad("Input tidak valid"))?;
    let mut ids = std::collections::HashSet::new();
    for d in decisions {
        let k = required(d, "approval_id", 200)?;
        if !ids.insert(k) {
            return Err(Error::field("approvals", "Approval ganda."));
        }
        let approved = d["approved"]
            .as_bool()
            .ok_or(Error::bad("Input tidak valid"))?;
        let part = parts
            .iter_mut()
            .find(|p| {
                p["state"] == "approval-requested"
                    && p["type"] == "tool-add_stage"
                    && p["approval"]["id"] == k
                    && p["approval"]["isAutomatic"] != true
            })
            .ok_or(STALE)?;
        part["state"] = json!("approval-responded");
        part["approval"]["approved"] = json!(approved);
        if let Some(reason) = d["reason"].as_str() {
            if reason.len() > 200 {
                return Err(Error::bad("Alasan terlalu panjang."));
            }
            part["approval"]["reason"] = json!(reason);
        }
    }
    if parts.iter().any(|p| p["state"] == "approval-requested") {
        return Err(Error::field(
            "approvals",
            "Semua usulan di pesan terakhir harus dijawab.",
        ));
    }
    Ok(())
}
type Message = (String, String, Value);
async fn prepare(
    db: &PgPool,
    a: &Actor,
    key: &str,
    v: &Value,
    limit: i64,
) -> Result<(Vec<Message>, Option<Message>), Error> {
    let mut tx = db.begin().await?;
    let approval = v.get("approvals").is_some();
    if !approval {
        let (title, parts) = user_parts(&v["message"])?;
        sqlx::query("select id from personnel where id=$1 for update")
            .bind(&a.id)
            .execute(&mut *tx)
            .await?;
        let count:i64=sqlx::query_scalar("select count(*) from chat_messages m join chat_threads t on m.thread_id=t.id where t.personnel_id=$1 and m.role='user' and (to_timestamp(m.created_at/1000.0) at time zone 'Asia/Jakarta')::date=(now() at time zone 'Asia/Jakarta')::date").bind(&a.id).fetch_one(&mut *tx).await?;
        if count >= limit {
            return Err(Error(
                429,
                "rate_limited",
                "Batas harian AI sudah tercapai. Coba lagi besok.",
                None,
            ));
        }
        sqlx::query("insert into chat_threads(id,personnel_id,title,created_at,updated_at) values($1,$2,$3,$4,$4) on conflict(id) do nothing").bind(key).bind(&a.id).bind(if title.is_empty(){"Chat baru"}else{&title}).bind(now()).execute(&mut *tx).await?;
        owned(&mut tx, a, key).await?;
        sqlx::query("insert into chat_messages(id,thread_id,role,parts_json,created_at) select $1,$2,'user',$3,$4 where not coalesce((select role='user' and parts_json::jsonb=$3::text::jsonb from chat_messages where thread_id=$2 order by created_at desc,id desc limit 1),false)").bind(id()).bind(key).bind(json!(parts).to_string()).bind(now()).execute(&mut *tx).await?;
    } else {
        owned(&mut tx, a, key).await?;
    }
    let mut messages=sqlx::query_as::<_,Message>("select id,role,parts_json::jsonb from chat_messages where thread_id=$1 order by created_at desc,id desc limit 20").bind(key).fetch_all(&mut *tx).await?;
    messages.reverse();
    let continuation = if approval {
        let mut msg = messages.pop().filter(|m| m.1 == "assistant").ok_or(STALE)?;
        decide(msg.2.as_array_mut().ok_or(STALE)?, &v["approvals"])?;
        sqlx::query("update chat_messages set parts_json=$2 where id=$1")
            .bind(&msg.0)
            .bind(msg.2.to_string())
            .execute(&mut *tx)
            .await?;
        Some(msg)
    } else {
        None
    };
    sqlx::query("update chat_threads set updated_at=$2 where id=$1")
        .bind(key)
        .bind(now())
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok((messages, continuation))
}
fn history(parts: &[Value], role: &str, out: &mut Vec<Value>) {
    for part in parts {
        if part["type"] == "text" && !part["text"].as_str().unwrap_or("").is_empty() {
            out.push(json!({"role":role,"content":part["text"]}));
        }
        if let Some(name) = part["type"]
            .as_str()
            .and_then(|s| s.strip_prefix("tool-"))
            .filter(|_| {
                matches!(
                    part["state"].as_str(),
                    Some("output-available" | "output-denied")
                )
            })
        {
            let call = json!({"id":part["toolCallId"],"type":"function","function":{"name":name,"arguments":part["input"].to_string()}});
            out.push(json!({"role":"assistant","content":null,"tool_calls":[call]}));
            out.push(json!({"role":"tool","tool_call_id":part["toolCallId"],"content":part["output"].to_string()}));
        }
    }
}
async fn prompt(db: &PgPool, a: &Actor) -> Result<String, Error> {
    let people=sqlx::query_scalar::<_,Value>(r#"select jsonb_build_object('name',p.full_name,'short',p.short_name,'email',p.email,'role',p.role,
 'teams',array_agg(t.name order by t.name),'products',(select array_agg(s.name order by s.name) from products s join personnel_products l on s.id=l.product_id where l.personnel_id=p.id and s.active and s.tenant_id=any($1)))
 from personnel p join tenant_members m on m.personnel_id=p.id join tenants t on t.id=m.tenant_id
 where p.active and m.active and t.id=any($1) and p.id IN (SELECT radar_people($2)) and ($3 or p.role<>'admin') group by p.id order by p.full_name"#).bind(&a.selected).bind(a.scope(None)).bind(a.admin).fetch_all(db).await?;
    let teams: Vec<_> = a
        .access
        .iter()
        .filter(|t| a.selected.iter().any(|s| t["id"] == *s))
        .map(|v| v["name"].clone())
        .collect();
    let p = &a.person;
    let actor =
        json!({"name":p["full_name"],"email":p["email"],"short":p["short_name"],"role":p["role"]});
    Ok(include_str!("prompt.txt").replace("${describeStages()}","presentation, demo_solution, sizing, assessment, poc, tech_proposal, close_won, close_lost")
 .replace("${input.today}",&(chrono::Utc::now()+chrono::Duration::hours(7)).date_naive().to_string())
 .replace("${describeActor(input.actor)}",&actor.to_string()).replace("${selectedTenantNames(input.tenants)}",&json!(teams).to_string()).replace("${describeTeam(input.team)}",&json!(people).to_string()))
}
#[derive(Default)]
struct Budget {
    google: u64,
    db: u64,
    reads: u64,
    reserved_tokens: std::collections::HashSet<String>,
    workspace: std::collections::HashMap<String, google::Workspace>,
}
impl Budget {
    fn reserve(&mut self, a: &Actor, name: &str, input: &Value) -> Option<Value> {
        let google = matches!(name, "search_email" | "read_email" | "list_events");
        let mut cost = match name {
            "get_project" => 4,
            "search_projects" => 5,
            "add_stage" => 7,
            "funnel_summary" => 2,
            "cert_summary" => 3,
            "recent_changes" => 1,
            _ if google => 0,
            _ => 0,
        };
        let mut adjusted = input.clone();
        let mut owner = None;
        let mut google_cost = 0;
        if google {
            let email = input["person_email"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| a.person["email"].as_str().unwrap_or(""));
            let key = email.to_lowercase();
            let token = u64::from(!self.reserved_tokens.contains(&key));
            if !email.eq_ignore_ascii_case(a.person["email"].as_str().unwrap_or("")) {
                cost = 1 + 3 * token;
            }
            let available = 24u64.saturating_sub(self.google).saturating_sub(token);
            google_cost = if name == "search_email" {
                let requested = input.get("max").and_then(Value::as_u64).unwrap_or(8);
                if (input.get("max").is_none() || input["max"].as_u64().is_some())
                    && (1..=8).contains(&requested)
                {
                    let count = requested.min(available.saturating_sub(1));
                    if count == 0 {
                        return None;
                    }
                    adjusted["max"] = json!(count);
                    1 + count + token
                } else {
                    1 + requested.min(8) + token
                }
            } else {
                1 + token
            };
            owner = Some(key);
        }
        let reads = u64::from(name == "read_email");
        if self.db + cost > 20 || self.google + google_cost > 24 || self.reads + reads > 3 {
            return None;
        }
        self.db += cost;
        self.google += google_cost;
        self.reads += reads;
        if let Some(key) = owner {
            self.reserved_tokens.insert(key);
        }
        Some(adjusted)
    }
    async fn run(&mut self, db: &PgPool, a: &Actor, name: &str, input: &Value) -> Value {
        let Some(adjusted) = self.reserve(a, name, input) else {
            return json!({"ok":false,"code":"budget_exhausted","message":"Batas panggilan tool tercapai."});
        };
        let google = matches!(name, "search_email" | "read_email" | "list_events");
        let result = if google {
            google::tool_cached(db, a, name, &adjusted, &mut self.workspace).await
        } else {
            tools::execute(db, a, name, input).await
        };
        result.unwrap_or_else(|e| json!({"ok":false,"code":e.1,"message":e.2}))
    }
}
#[derive(Default)]
struct Usage {
    input: i64,
    output: i64,
    cost: f64,
    models: Vec<String>,
    labels: Vec<String>,
}
struct Turn {
    db: PgPool,
    a: Actor,
    key: String,
    mid: String,
    continuation: bool,
    parts: Vec<Value>,
    usage: Usage,
}
impl Turn {
    async fn run(
        &mut self,
        tx: &Sender,
        providers: &[Provider],
        mut messages: Vec<Value>,
        system: &str,
        zdr: bool,
    ) -> Result<(), Error> {
        let mut budget = Budget::default();
        send(tx, json!({"type":"start","messageId":self.mid})).await;
        if self.continuation {
            for part in &mut self.parts {
                if part["state"] != "approval-responded" || part["type"] != "tool-add_stage" {
                    continue;
                }
                let call = &part["toolCallId"].clone();
                if part["approval"]["approved"] == true {
                    let output = budget
                        .run(&self.db, &self.a, "add_stage", &part["input"])
                        .await;
                    part["state"] = json!("output-available");
                    part["output"] = output.clone();
                    send(
                        tx,
                        json!({"type":"tool-output-available","toolCallId":call,"output":output}),
                    )
                    .await;
                } else {
                    part["state"] = json!("output-denied");
                    part["output"] = json!({"ok":false,"message":"Ditolak pengguna."});
                    send(tx, json!({"type":"tool-output-denied","toolCallId":call})).await;
                }
            }
            history(&self.parts, "assistant", &mut messages);
        }
        for _ in 0..8 {
            send(tx, json!({"type":"start-step"})).await;
            let result = model::attempt(providers, system, &messages, Some(tx), zdr, None).await?;
            self.usage.input += result["input"].as_i64().unwrap_or_default();
            self.usage.output += result["output"].as_i64().unwrap_or_default();
            self.usage.cost += result["cost"].as_f64().unwrap_or_default();
            let label = result["label"].as_str().unwrap_or("").to_owned();
            if !self.usage.labels.contains(&label) {
                self.usage.labels.push(label);
                self.usage
                    .models
                    .push(result["model"].as_str().unwrap_or("").to_owned());
            }
            let calls = result["calls"].as_array().ok_or(FAILURE)?;
            let text = &result["text"];
            if text != "" {
                self.parts
                    .push(json!({"type":"text","text":text,"state":"done"}))
            }
            if !calls.is_empty() {
                messages.push(json!({"role":"assistant","content":text,"tool_calls":calls}));
            }
            let mut pending = 0;
            for call in calls {
                let name = call["function"]["name"].as_str().ok_or(FAILURE)?;
                let input: Value =
                    serde_json::from_str(call["function"]["arguments"].as_str().unwrap_or("{}"))
                        .map_err(|_| FAILURE)?;
                let cid = &call["id"];
                send(tx,json!({"type":"tool-input-available","toolCallId":cid,"toolName":name,"input":input})).await;
                let mut part =
                    json!({"type":format!("tool-{name}"),"toolCallId":cid,"input":input});
                if name == "add_stage" {
                    if pending >= 4 {
                        return Err(FAILURE);
                    }
                    // Persist a server-derived baseline with the immutable approval input.
                    let project = required(&input, "project_id", 64)?;
                    let Json(current) = projects::detail(
                        State(self.db.clone()),
                        Extension(self.a.clone()),
                        Path(project.to_owned()),
                    )
                    .await?;
                    part["input"]["baseline"] = current["funnel_revision"].clone();
                    let approval = id();
                    pending += 1;
                    part["state"] = json!("approval-requested");
                    part["approval"] = json!({"id":approval});
                    send(tx,json!({"type":"tool-approval-request","toolCallId":cid,"approvalId":approval})).await;
                } else {
                    let output = budget.run(&self.db, &self.a, name, &input).await;
                    part["state"] = json!("output-available");
                    part["output"] = output.clone();
                    messages.push(
                        json!({"role":"tool","tool_call_id":cid,"content":output.to_string()}),
                    );
                    send(
                        tx,
                        json!({"type":"tool-output-available","toolCallId":cid,"output":output}),
                    )
                    .await;
                }
                self.parts.push(part);
            }
            send(tx, json!({"type":"finish-step"})).await;
            if calls.is_empty() || pending > 0 {
                break;
            }
        }
        Ok(())
    }
    async fn save(&self, success: bool) -> Result<(), Error> {
        let mut tx = self.db.begin().await?;
        owned(&mut tx, &self.a, &self.key).await?;
        if !self.parts.is_empty() && (success || self.continuation) {
            let parts = json!(self.parts).to_string();
            if self.continuation {
                sqlx::query("update chat_messages set parts_json=$3 where id=$1 and thread_id=$2")
                    .bind(&self.mid)
                    .bind(&self.key)
                    .bind(parts)
                    .execute(&mut *tx)
                    .await?;
            } else {
                sqlx::query("insert into chat_messages(id,thread_id,role,parts_json,created_at) values($1,$2,'assistant',$3,$4)").bind(&self.mid).bind(&self.key).bind(parts).bind(now()).execute(&mut *tx).await?;
            }
            sqlx::query("update chat_threads set updated_at=$2 where id=$1")
                .bind(&self.key)
                .bind(now())
                .execute(&mut *tx)
                .await?;
        }
        sqlx::query("insert into ai_usage(id,personnel_id,thread_id,model,input_tokens,output_tokens,cost_usd,at) values($1,$2,$3,$4,$5,$6,$7,$8)").bind(id()).bind(&self.a.id).bind(&self.key).bind(self.usage.models.join(" > ")).bind(self.usage.input).bind(self.usage.output).bind(self.usage.cost).bind(now()).execute(&mut *tx).await?;
        tx.commit().await?;
        Ok(())
    }
}
async fn chat(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<Response, Error> {
    let key = required(&v, "thread_id", 36)?.to_owned();
    uuid::Uuid::parse_str(&key).map_err(|_| Error::bad("thread_id harus UUID."))?;
    if v.get("approvals").is_none() {
        user_parts(&v["message"])?;
    }
    let settings = preferences::load(&db).await?;
    let providers = candidates(&db, &settings).await?;
    let system = prompt(&db, &a).await?;
    let (rows, prev) = prepare(
        &db,
        &a,
        &key,
        &v,
        settings["ai_daily_limit"].as_i64().unwrap_or(50),
    )
    .await?;
    let mut messages = Vec::new();
    for (_, role, parts) in rows.into_iter().skip_while(|m| m.1 != "user") {
        if let Some(p) = parts.as_array() {
            history(p, &role, &mut messages)
        }
    }
    let continuation = prev.is_some();
    let (mid, parts) = prev
        .map(|m| (m.0, m.2.as_array().cloned().unwrap_or_default()))
        .unwrap_or_else(|| (id(), Vec::new()));
    let mut turn = Turn {
        db,
        a,
        key,
        mid,
        continuation,
        parts,
        usage: Usage::default(),
    };
    let (tx, rx) = tokio::sync::mpsc::channel(128);
    tokio::spawn(async move {
        let result = turn
            .run(
                &tx,
                &providers,
                messages,
                &system,
                settings["ai_zdr_only"] == true,
            )
            .await;
        let saved = turn.save(result.is_ok()).await;
        if result.is_err() || saved.is_err() {
            send(&tx, json!({"type":"error","errorText":FAILURE.2})).await
        } else {
            send(
                &tx,
                json!({"type":"finish","messageMetadata":{"answered_by":turn.usage.labels}}),
            )
            .await;
        }
        let _ = tx.send(Ok(Event::default().data("[DONE]"))).await;
    });
    Ok((
        [
            ("x-vercel-ai-ui-message-stream", "v1"),
            ("x-accel-buffering", "no"),
        ],
        Sse::new(ReceiverStream::new(rx))
            .keep_alive(KeepAlive::default())
            .into_response(),
    )
        .into_response())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn google_budget_reuses_token_and_shrinks_last_search() {
        let actor = Actor {
            id: "a".into(),
            user: "u".into(),
            admin: false,
            selected: vec![],
            reach: vec![],
            subs: vec![],
            access: vec![],
            person: json!({"email":"me@example.org"}),
        };
        let mut b = Budget::default();
        let request = json!({"query":"meeting", "max":8});
        assert_eq!(
            b.reserve(&actor, "search_email", &request).unwrap()["max"],
            8
        );
        assert_eq!(b.google, 10);
        assert_eq!(
            b.reserve(&actor, "search_email", &request).unwrap()["max"],
            8
        );
        assert_eq!(b.google, 19);
        assert_eq!(
            b.reserve(&actor, "search_email", &request).unwrap()["max"],
            4
        );
        assert_eq!(b.google, 24);
        assert!(b.reserve(&actor, "search_email", &request).is_none());
        assert_eq!(b.db, 0);
    }
    #[test]
    fn decisions_are_bound_to_server_input() {
        let mut p = vec![
            json!({"type":"tool-add_stage","state":"approval-requested","input":{"project_id":"original"},"approval":{"id":"one"}}),
        ];
        let d = json!([{"approval_id":"one","approved":true,"input":{"project_id":"replacement"}}]);
        decide(&mut p, &d).unwrap();
        assert_eq!(p[0]["input"]["project_id"], "original");
        assert_eq!(decide(&mut p, &d).unwrap_err().0, 409);
    }
}
