use super::*;
use axum::response::sse::Event;
use std::{collections::BTreeMap, convert::Infallible};

pub(super) type Sender = tokio::sync::mpsc::Sender<Result<Event, Infallible>>;
pub(super) async fn send(out: &Sender, chunk: Value) {
    let _ = out.send(Ok(Event::default().data(chunk.to_string()))).await;
}
static COOLDOWN: LazyLock<Mutex<HashMap<String, i64>>> = LazyLock::new(Default::default);
static TOOLS: LazyLock<Value> =
    LazyLock::new(|| serde_json::from_str(include_str!("tools.json")).unwrap());

fn anthropic(messages: &[Value]) -> Vec<Value> {
    let mut out = Vec::new();
    for msg in messages {
        if msg["role"] == "tool" {
            out.push(json!({"role":"user","content":[{"type":"tool_result","tool_use_id":msg["tool_call_id"],"content":msg["content"]}]}));
        } else if let Some(calls) = msg["tool_calls"].as_array() {
            let mut blocks = Vec::new();
            if let Some(s) = msg["content"].as_str().filter(|s| !s.is_empty()) {
                blocks.push(json!({"type":"text","text":s}));
            }
            for c in calls {
                let input: Value =
                    serde_json::from_str(c["function"]["arguments"].as_str().unwrap_or("{}"))
                        .unwrap_or(json!({}));
                blocks.push(json!({"type":"tool_use","id":c["id"],"name":c["function"]["name"],"input":input}));
            }
            out.push(json!({"role":"assistant","content":blocks}));
        } else {
            out.push(msg.clone())
        }
    }
    out
}
fn request(
    p: &Provider,
    system: &str,
    messages: &[Value],
    stream: bool,
    zdr: bool,
    schema: Option<&Value>,
    json_only: bool,
) -> Result<reqwest::RequestBuilder, Error> {
    let (url, mut body) = if p.kind == "anthropic" {
        let mut v = json!({"system":system,"messages":anthropic(messages),"max_tokens":8192});
        if stream {
            v["tools"]=Value::Array(TOOLS.as_array().unwrap().iter().map(|t|{
 let f=&t["function"];json!({"name":f["name"],"description":f["description"],"input_schema":f["parameters"]})
 }).collect());
        }
        if let Some(schema) = schema {
            v["tools"] = json!([{"name":"classification","description":"Return the classified items","input_schema":schema}]);
            v["tool_choice"] = json!({"type":"tool","name":"classification"});
        }
        ("messages", v)
    } else {
        let mut all = vec![json!({"role":"system","content":system})];
        all.extend_from_slice(messages);
        let mut v = json!({"messages":all});
        if stream {
            v["tools"] = TOOLS.clone();
            v["stream_options"] = json!({"include_usage":true})
        }
        if let Some(schema) = schema.filter(|_| json_only) {
            v["messages"][0]["content"] = json!(format!(
                "{system}\n\nReturn only one JSON object that follows this JSON Schema:\n{schema}"
            ));
            v["response_format"] = json!({"type":"json_object"});
        } else if let Some(schema) = schema {
            v["response_format"] = json!({"type":"json_schema","json_schema":{"name":"classification","strict":true,"schema":schema}});
        }
        if p.is_deepseek() {
            // It thinks unless told not to, and then refuses tool rounds without its reasoning.
            v["thinking"] = json!({"type":"disabled"});
        }
        if p.kind == "builtin" {
            v["usage"] = json!({"include":true});
            v["provider"] = json!({"data_collection":"deny"});
            if zdr {
                v["provider"]["zdr"] = json!(true)
            }
        }
        ("chat/completions", v)
    };
    body["model"] = json!(p.model);
    body["stream"] = json!(stream);
    p.credentials(client()?.post(format!("{}/{url}", p.base())).json(&body))
}

#[derive(Default)]
struct Call {
    id: String,
    name: String,
    args: String,
}
#[derive(Default)]
struct Answer {
    text: String,
    calls: BTreeMap<u64, Call>,
    input: i64,
    output: i64,
    cost: f64,
    ended: bool,
}
impl Answer {
    fn consume(&mut self, v: &Value) -> Result<String, Error> {
        if v.get("error").is_some_and(|e| !e.is_null()) {
            return Err(FAILURE);
        }
        let usage = if v["message"]["usage"].is_object() {
            &v["message"]["usage"]
        } else {
            &v["usage"]
        };
        self.input = usage["input_tokens"]
            .as_i64()
            .or(usage["prompt_tokens"].as_i64())
            .unwrap_or(self.input);
        self.output = usage["output_tokens"]
            .as_i64()
            .or(usage["completion_tokens"].as_i64())
            .unwrap_or(self.output);
        self.cost = usage["cost"].as_f64().unwrap_or(self.cost);
        let choice = &v["choices"][0];
        let delta = if choice["message"].is_object() {
            &choice["message"]
        } else {
            &choice["delta"]
        };
        let mut text = delta["content"].as_str().unwrap_or("").to_owned();
        for (i, part) in delta["tool_calls"]
            .as_array()
            .into_iter()
            .flatten()
            .enumerate()
        {
            let c = self
                .calls
                .entry(part["index"].as_u64().unwrap_or(i as u64))
                .or_default();
            c.id.push_str(part["id"].as_str().unwrap_or(""));
            c.name
                .push_str(part["function"]["name"].as_str().unwrap_or(""));
            c.args
                .push_str(part["function"]["arguments"].as_str().unwrap_or(""));
        }
        let index = v["index"].as_u64().unwrap_or(0);
        match v["type"].as_str() {
            Some("content_block_start") if v["content_block"]["type"] == "tool_use" => {
                let block = &v["content_block"];
                let c = self.calls.entry(index).or_default();
                c.id = block["id"].as_str().unwrap_or("").into();
                c.name = block["name"].as_str().unwrap_or("").into();
            }
            Some("content_block_delta") => {
                if let Some(s) = v["delta"]["partial_json"].as_str() {
                    self.calls.entry(index).or_default().args.push_str(s);
                }
                text.push_str(v["delta"]["text"].as_str().unwrap_or(""));
            }
            Some("message_stop") => self.ended = true,
            Some("message") => {
                for b in v["content"].as_array().into_iter().flatten() {
                    if b["type"] == "tool_use" && b["name"] == "classification" {
                        text.push_str(&b["input"].to_string());
                    } else {
                        text.push_str(b["text"].as_str().unwrap_or(""))
                    }
                }
                self.ended = true
            }
            _ => {}
        }
        if !choice["finish_reason"].is_null() || choice["message"].is_object() {
            self.ended = true
        }
        self.text.push_str(&text);
        Ok(text)
    }
    fn finish(self, p: &Provider) -> Result<Value, Error> {
        if !self.ended || self.text.is_empty() && self.calls.is_empty() {
            return Err(FAILURE);
        }
        let mut calls = vec![];
        for (_, c) in self.calls {
            if c.id.is_empty() || c.name.is_empty() {
                return Err(FAILURE);
            }
            calls.push(json!({"id":c.id,"type":"function","function":{"name":c.name,"arguments":if c.args.is_empty(){"{}".into()}else{c.args}}}));
        }
        let model = if p.kind == "builtin" {
            p.model.clone()
        } else {
            format!("{}:{}", p.kind, p.model)
        };
        Ok(
            json!({"text":self.text,"calls":calls,"input":self.input,"output":self.output,"cost":self.cost,"label":p.name,"model":model}),
        )
    }
}
async fn read(
    mut res: reqwest::Response,
    answer: &mut Answer,
    out: Option<&Sender>,
) -> Result<(), Error> {
    const MAX_RESPONSE_BYTES: usize = 8_388_608;
    if out.is_none()
        || res
            .headers()
            .get("content-type")
            .is_some_and(|v| v.as_bytes().starts_with(b"application/json"))
    {
        let mut bytes = Vec::new();
        while let Some(chunk) = res.chunk().await.map_err(|_| FAILURE)? {
            if bytes.len().saturating_add(chunk.len()) > MAX_RESPONSE_BYTES {
                return Err(FAILURE);
            }
            bytes.extend_from_slice(&chunk);
        }
        answer.consume(&serde_json::from_slice::<Value>(&bytes).map_err(|_| FAILURE)?)?;
        if let Some(tx) = out.filter(|_| !answer.text.is_empty()) {
            text_events(tx, &answer.text).await
        }
        return Ok(());
    }
    let tx = out.unwrap();
    let key = id();
    let mut buf = vec![];
    let mut started = false;
    let mut total = 0usize;
    'stream: while let Some(bytes) = res.chunk().await.map_err(|_| FAILURE)? {
        total = total.saturating_add(bytes.len());
        if total > MAX_RESPONSE_BYTES {
            return Err(FAILURE);
        }
        buf.extend_from_slice(&bytes);
        if buf.len() > MAX_RESPONSE_BYTES {
            return Err(FAILURE);
        }
        while let Some(index) = buf.iter().position(|&b| b == b'\n') {
            let line: Vec<_> = buf.drain(..=index).collect();
            let Some(data) = std::str::from_utf8(&line)
                .map_err(|_| FAILURE)?
                .trim()
                .strip_prefix("data:")
            else {
                continue;
            };
            if data.trim() == "[DONE]" {
                answer.ended = true;
                break 'stream;
            }
            let delta = answer.consume(&serde_json::from_str(data).map_err(|_| FAILURE)?)?;
            if !delta.is_empty() {
                if !started {
                    send(tx, json!({"type":"text-start","id":key})).await;
                    started = true
                }
                send(tx, json!({"type":"text-delta","id":key,"delta":delta})).await;
            }
        }
    }
    if started {
        send(tx, json!({"type":"text-end","id":key})).await
    }
    Ok(())
}
pub(super) async fn text_events(tx: &Sender, s: &str) {
    let key = id();
    for v in [
        json!({"type":"text-start","id":key}),
        json!({"type":"text-delta","id":key,"delta":s}),
        json!({"type":"text-end","id":key}),
    ] {
        send(tx, v).await
    }
}
pub(super) async fn attempt(
    providers: &[Provider],
    system: &str,
    messages: &[Value],
    out: Option<&Sender>,
    zdr: bool,
    schema: Option<&Value>,
) -> Result<Value, Error> {
    // Bound one inference including fallback and schema retries. Do not cancel tool writes.
    tokio::time::timeout(Duration::from_secs(150), async {
        let mut order: Vec<_> = providers.iter().collect();
        {
            let cooldown = COOLDOWN.lock().unwrap();
            order.sort_by_key(|p| cooldown.get(&p.id).is_some_and(|&d| d > now()));
        }
        for (index, p) in order.into_iter().enumerate() {
            if index > 0 {
                observability::warn("ai", "retry");
            }
            // Some compatible providers know JSON output but no JSON schemas, and refuse the request.
            let mut json_only = false;
            let response = loop {
                let req = request(p, system, messages, out.is_some(), zdr, schema, json_only)?;
                let response = observability::outbound_until(
                    observability::provider(&p.kind),
                    "POST",
                    req,
                    Some(Duration::from_secs(30)),
                )
                .await;
                let refused = response
                    .as_ref()
                    .is_ok_and(|r| matches!(r.status().as_u16(), 400 | 422));
                if json_only || !refused || schema.is_none() || p.kind != "openai_compatible" {
                    break response;
                }
                json_only = true;
            };
            if let Ok(res) = response {
                if res.status().is_success() {
                    let mut answer = Answer::default();
                    let result =
                        observability::operation("ai.response.read", read(res, &mut answer, out))
                            .await;
                    if result.is_ok()
                        && answer.ended
                        && (!answer.text.is_empty() || !answer.calls.is_empty())
                    {
                        COOLDOWN.lock().unwrap().remove(&p.id);
                        return answer.finish(p);
                    }
                    if !answer.text.is_empty() || !answer.calls.is_empty() {
                        return Err(FAILURE);
                    }
                } else if !matches!(res.status().as_u16(), 401 | 403 | 408 | 429 | 500..=599) {
                    continue;
                }
            }
            COOLDOWN
                .lock()
                .unwrap()
                .insert(p.id.clone(), now() + 120000);
        }
        Err(FAILURE)
    })
    .await
    .map_err(|_| FAILURE)?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn rejects_accumulated_stream_and_json_over_limit() {
        use axum::{Router, routing::get};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let app = Router::new()
            .route(
                "/stream",
                get(|| async {
                    let line = format!(
                        "data: {{\"choices\":[{{\"delta\":{{\"content\":\"{}\"}}}}]}}\n",
                        "x".repeat(1024)
                    );
                    ([("content-type", "text/event-stream")], line.repeat(8200))
                }),
            )
            .route("/json", get(|| async { "x".repeat(8_388_609) }));
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let client = reqwest::Client::new();
        let (tx, mut rx) = tokio::sync::mpsc::channel(100);
        tokio::spawn(async move { while rx.recv().await.is_some() {} });
        let res = client
            .get(format!("http://{addr}/stream"))
            .send()
            .await
            .unwrap();
        assert!(read(res, &mut Answer::default(), Some(&tx)).await.is_err());
        let res = client
            .get(format!("http://{addr}/json"))
            .send()
            .await
            .unwrap();
        assert!(read(res, &mut Answer::default(), None).await.is_err());
    }
    fn provider(kind: &str, base: &str) -> Provider {
        Provider {
            id: "p".into(),
            name: "p".into(),
            kind: kind.into(),
            model: "m".into(),
            base_url: Some(base.into()),
            api_key_hint: String::new(),
            api_key_sealed: auth::seal("fixture-secret", true).unwrap(),
            updated_at: 0,
        }
    }
    fn body(p: &Provider, stream: bool, schema: Option<&Value>, json_only: bool) -> Value {
        let req = request(p, "system", &[], stream, false, schema, json_only)
            .unwrap()
            .build()
            .unwrap();
        serde_json::from_slice(req.body().unwrap().as_bytes().unwrap()).unwrap()
    }
    #[test]
    fn without_schema_support_the_schema_goes_into_the_prompt() {
        let schema = json!({"type":"object","required":["items"]});
        let v = body(
            &provider("openai_compatible", "https://example.invalid"),
            false,
            Some(&schema),
            true,
        );
        assert_eq!(v["response_format"], json!({"type":"json_object"}));
        let prompt = v["messages"][0]["content"].as_str().unwrap();
        assert!(prompt.starts_with("system") && prompt.contains(&schema.to_string()));
        assert!(v.get("thinking").is_none());
    }
    #[test]
    fn deepseek_answers_without_thinking() {
        for (base, off) in [
            ("https://api.deepseek.com", true),
            ("https://api.deepseek.com/v1", true),
            ("https://api.deepseek.com.example.invalid", false),
        ] {
            let v = body(&provider("openai_compatible", base), true, None, false);
            assert_eq!(v["thinking"]["type"] == "disabled", off, "{base}");
        }
    }
    #[test]
    fn classification_request_enforces_schema_for_both_provider_types() {
        let schema =
            json!({"type":"object","properties":{"items":{"type":"array"}},"required":["items"]});
        for kind in ["openai_compatible", "anthropic"] {
            let provider = provider(kind, "https://example.invalid");
            let body = body(&provider, false, Some(&schema), false);
            if kind == "anthropic" {
                assert_eq!(body["tool_choice"]["name"], "classification");
                assert_eq!(body["tools"][0]["input_schema"], schema);
                let mut answer = Answer::default();
                answer.consume(&json!({"type":"message","content":[{"type":"tool_use","name":"classification","input":{"items":[]}}]})).unwrap();
                assert_eq!(answer.text, "{\"items\":[]}");
            } else {
                assert_eq!(body["response_format"]["json_schema"]["schema"], schema);
            }
        }
    }
    #[test]
    fn streamed_calls_and_cost() {
        let mut a = Answer::default();
        for s in [
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"get_project","arguments":"{"}}]}}]}"#,
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"}"}}]},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":30,"cost":0.01}}"#,
        ] {
            a.consume(&serde_json::from_str(s).unwrap()).unwrap();
        }
        assert!(a.ended);
        assert_eq!(a.input, 30);
        assert_eq!(a.calls[&0].args, "{}");
        assert_eq!(a.cost, 0.01);
    }
    #[test]
    fn anthropic_deltas() {
        let mut a = Answer::default();
        a.consume(&json!({"type":"message_start","message":{"usage":{"input_tokens":20}}}))
            .unwrap();
        a.consume(&json!({"type":"content_block_delta","delta":{"text":"Halo"}}))
            .unwrap();
        a.consume(&json!({"type":"message_delta","usage":{"output_tokens":3}}))
            .unwrap();
        assert_eq!((a.text, a.input, a.output), ("Halo".to_owned(), 20, 3));
    }
}
