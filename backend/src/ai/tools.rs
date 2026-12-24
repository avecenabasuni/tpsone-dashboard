use crate::*;

pub(super) fn text<'a>(v: &'a Value, key: &str, max: usize) -> Result<Option<&'a str>, Error> {
    v.get(key)
        .map(|s| {
            s.as_str()
                .map(str::trim)
                .filter(|s| s.chars().count() <= max)
                .ok_or(Error::bad("Teks tidak valid."))
        })
        .transpose()
}
pub(super) fn count(v: &Value, k: &str, max: i64, default: i64) -> Result<i64, Error> {
    if let Some(n) = v.get(k) {
        n.as_i64()
            .filter(|n| (1..=max).contains(n))
            .ok_or_else(|| Error::field(k, "Jumlah tidak valid."))
    } else {
        Ok(default)
    }
}
fn chart(v: &Value) -> Result<Value, Error> {
    let kind = required(v, "type", 10)?;
    let unit = text(v, "unit", 10)?.unwrap_or("number");
    if !matches!(kind, "bar" | "line" | "area" | "pie" | "table")
        || !matches!(unit, "number" | "idr" | "usd" | "percent")
    {
        return Err(Error::bad("Tipe grafik atau satuan tidak dikenal."));
    }
    let cats = v["categories"]
        .as_array()
        .filter(|x| (1..=40).contains(&x.len()))
        .ok_or(Error::bad("Isi 1 sampai 40 kategori."))?;
    let names = cats
        .iter()
        .map(|n| {
            n.as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 60)
                .ok_or(Error::bad("Kategori tidak valid."))
        })
        .collect::<Result<Vec<_>, _>>()?;
    let series = v["series"]
        .as_array()
        .filter(|x| (1..=5).contains(&x.len()))
        .ok_or(Error::bad("Isi 1 sampai 5 seri."))?;
    if kind == "pie" && series.len() != 1 {
        return Err(Error::bad("Pie hanya untuk satu seri."));
    }
    let mut data = vec![];
    for s in series {
        let values = s["values"]
            .as_array()
            .filter(|x| x.len() == names.len())
            .ok_or(Error::bad(
                "Jumlah nilai setiap seri harus sama dengan jumlah kategori.",
            ))?;
        if values.iter().any(|v| !v.is_null() && !v.is_number()) {
            return Err(Error::bad("Nilai seri harus angka atau null."));
        }
        data.push(json!({"name":required(s,"name",40)?,"values":values}));
    }
    let mut spec = json!({"type":kind,"title":required(v,"title",120)?,"categories":names,"series":data,"unit":unit});
    if let Some(desc) = text(v, "description", 300)? {
        spec["description"] = json!(desc)
    }
    if let Some(stack) = v.get("stacked") {
        spec["stacked"] = json!(
            stack
                .as_bool()
                .ok_or(Error::bad("stacked harus boolean."))?
        )
    }
    Ok(json!({"ok":true,"chart":spec}))
}

/// Steps for the visual plan in the chat. The model names the deals only; everything shown about them
/// is read here, for this person.
async fn steps(db: &PgPool, a: &Actor, v: &Value) -> Result<Value, Error> {
    /// Per step. The rest is only counted: refusing them costs the model whole rounds.
    const DEALS: usize = 5;
    let items = v["steps"]
        .as_array()
        .filter(|x| (1..=6).contains(&x.len()))
        .ok_or(Error::bad("Isi 1 sampai 6 langkah."))?;
    let mut seen: std::collections::HashMap<&str, Value> = Default::default();
    let mut steps = vec![];
    for item in items {
        let priority = required(item, "priority", 10)?;
        if !matches!(priority, "now" | "week" | "later") {
            return Err(Error::bad("Prioritas harus now, week, atau later."));
        }
        let ids = match &item["project_ids"] {
            Value::Null => &[][..],
            ids => ids
                .as_array()
                .filter(|x| x.len() <= 40)
                .ok_or(Error::bad("Maksimal 40 deal per langkah."))?,
        };
        let mut deals: Vec<Value> = vec![];
        for key in ids.iter().take(DEALS) {
            let key = key.as_str().ok_or(Error::bad("project_ids harus teks."))?;
            if !seen.contains_key(key) {
                let Json(p) = projects::detail(
                    State(db.clone()),
                    Extension(a.clone()),
                    Path(key.to_owned()),
                )
                .await
                .map_err(|e| match e.0 {
                    404 => Error::bad("Ada deal yang tidak ditemukan. Pakai id dari hasil tool."),
                    _ => e,
                })?;
                seen.insert(key, deal(&p));
            }
            if deals.iter().all(|d| d["id"] != key) {
                deals.push(seen[key].clone());
            }
        }
        steps.push(json!({
            "action": required(item, "action", 120)?,
            "reason": text(item, "reason", 240)?.filter(|s| !s.is_empty()),
            "priority": priority,
            "deals": deals,
            "more": ids.len().saturating_sub(DEALS),
        }));
    }
    Ok(json!({"ok":true,"plan":{"title":required(v,"title",100)?,"steps":steps}}))
}
fn deal(p: &Value) -> Value {
    let products: Vec<&Value> = p["products"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|r| &r["name"])
        .collect();
    let mut out = json!({"id":p["id"],"customer":p["customer"]["name"],"products":products,"owner":p["owner"]["short_name"]});
    for k in [
        "current_stage",
        "is_closed",
        "deal_value",
        "deal_currency",
        "target_close_month",
        "days_since_update",
        "poc_end",
        "poc_result",
    ] {
        out[k] = p[k].clone()
    }
    overdue(p, &mut out);
    out
}
/// What is late today. Models compare dates unreliably, so the server does it.
fn overdue(p: &Value, out: &mut Value) {
    let today = (chrono::Utc::now() + chrono::Duration::hours(7))
        .date_naive()
        .to_string();
    let open = p["is_closed"] != true;
    let before = |key: &str, limit: &str| open && p[key].as_str().is_some_and(|d| d < limit);
    out["target_close_overdue"] = json!(before("target_close_month", &today[..7]));
    out["poc_overdue"] = json!(before("poc_end", &today) && p["poc_result"].is_null());
}

pub(super) fn project(p: &Value, tool: &str) -> Value {
    let mut out = json!({"id":p["id"],"customer":p["customer"]["name"],"current_stage":p["current_stage"],"funnel_status":p["funnel_status"]});
    if tool != "search_projects" {
        out["is_closed"] = p["is_closed"].clone();
        out["stages"] = json!(
            p["stages"]
                .as_array()
                .unwrap()
                .iter()
                .map(|s| json!({"stage":s["stage"],"date":s["date"]}))
                .collect::<Vec<_>>()
        );
    }
    if tool == "add_stage" {
        return out;
    }
    out["tps"] = p["owner"]["short_name"].clone();
    out["products"] = json!(
        p["products"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| &r["name"])
            .collect::<Vec<_>>()
    );
    for k in [
        "deal_value",
        "deal_currency",
        "target_close_month",
        "last_update",
        "days_since_update",
        "poc_start",
        "poc_end",
        "poc_result",
    ] {
        out[k] = p[k].clone()
    }
    overdue(p, &mut out);
    let divisions = p["divisions"].as_array().unwrap();
    if tool == "search_projects" {
        out["origin_team"] = p["tenant"]["name"].clone();
        out["is_stale"] = p["is_stale"].clone();
        out["shared_with"] = json!(
            divisions
                .iter()
                .filter(|d| d["is_origin"] != true)
                .map(|d| &d["tenant"]["name"])
                .collect::<Vec<_>>()
        );
    } else {
        out["sales"] = p["sales_person"]["name"].clone();
        out["sales_division"] = p["sales_division"]["code"].clone();
        out["divisions"]=json!(divisions.iter().map(|d|json!({"team":d["tenant"]["name"],"division":d["division"],"owner":d["owner"]["short_name"],"origin":d["is_origin"]})).collect::<Vec<_>>());
        for k in [
            "is_bundle",
            "bant_total",
            "priority",
            "poc_decision",
            "aging_poc",
            "notes",
        ] {
            out[k] = p[k].clone()
        }
    }
    out
}

async fn recent(db: &PgPool, a: &Actor, v: &Value, tps: Option<&String>) -> Result<Value, Error> {
    let today = (chrono::Utc::now() + chrono::Duration::hours(7)).date_naive();
    let from = text(v, "from", 10)?
        .map(activities::date)
        .transpose()?
        .unwrap_or(today);
    let to = text(v, "to", 10)?
        .map(activities::date)
        .transpose()?
        .unwrap_or(from);
    if to < from || to > today || (to - from).num_days() >= 31 {
        return Err(Error::bad(
            "Rentang tanggal tidak valid atau lebih dari 31 hari.",
        ));
    }
    let mut result:Value=sqlx::query_scalar(r#"
 with team as (
 select p.id,p.short_name,lower(p.email) email,p.full_name from personnel p
 where p.active and p.id IN (SELECT radar_people($1)) and ($3 or p.role<>'admin')
 and exists(select 1 from tenant_members m where m.personnel_id=p.id and m.tenant_id=any($2) and m.active)
 ), changes as (
 select actor_personnel_id id,entity,max(at) last_at,count(*) total,count(*) filter(where source='ai') via_ai,
 jsonb_build_object('create',count(*) filter(where action='create'),'delete',count(*) filter(where action='delete'),'update',count(*) filter(where action in ('update','merge'))) counts
 from audit_log l
 where l.actor_personnel_id IN (SELECT radar_people($1)) and ($4::text is null or l.actor_personnel_id=$4)
 and at>=extract(epoch from ($5::text::date::timestamp at time zone 'Asia/Jakarta'))*1000
 and at<extract(epoch from (($6::text::date+1)::timestamp at time zone 'Asia/Jakarta'))*1000
 and ((entity in ('project','project_stage','activity') and l.tenant_id=any($2))
 or (entity='certification' and exists(select 1 from tenant_members m where m.personnel_id=l.actor_personnel_id and m.active and m.tenant_id=any($2))))
 group by actor_personnel_id,entity
 ), people as (
 select c.id,coalesce(t.short_name,'(nonaktif)') tps,t.email,sum(c.total) total,sum(c.via_ai) via_ai,
 jsonb_object_agg(c.entity,c.counts) by_entity, to_char(to_timestamp(max(c.last_at)/1000.0) at time zone 'Asia/Jakarta','YYYY-MM-DD HH24:MI') last_change_at
 from changes c left join team t on t.id=c.id group by c.id,t.short_name,t.email
 )
 select jsonb_build_object('people',coalesce((select jsonb_agg(to_jsonb(p)-'id' order by last_change_at desc) from people p),'[]'),
 'no_changes',coalesce((select jsonb_agg(short_name order by full_name) from team where id not in (select id from people)),'[]'))
 "#).bind(a.scope(None)).bind(&a.selected).bind(a.admin).bind(tps).bind(from.to_string()).bind(to.to_string()).fetch_one(db).await?;
    if tps.is_some() {
        result.as_object_mut().unwrap().remove("no_changes");
    }
    result["ok"] = json!(true);
    result["from"] = json!(from.to_string());
    result["to"] = json!(to.to_string());
    result["entities"] = json!(["project", "project_stage", "activity", "certification"]);
    Ok(result)
}

async fn activity_list(db: &PgPool, a: &Actor, v: &Value, mut q: Params) -> Result<Value, Error> {
    let today = (chrono::Utc::now() + chrono::Duration::hours(7)).date_naive();
    let to = text(v, "to", 10)?
        .map(activities::date)
        .transpose()?
        .unwrap_or(today);
    let from = text(v, "from", 10)?
        .map(activities::date)
        .transpose()?
        .unwrap_or(to - chrono::Duration::days(30));
    if to < from || (to - from).num_days() > 92 {
        return Err(Error::bad(
            "Rentang tanggal tidak valid atau lebih dari 92 hari.",
        ));
    }
    let limit = count(v, "limit", 50, 20)? as usize;
    q.insert("from".into(), from.to_string());
    q.insert("to".into(), to.to_string());
    let Json(r) = activities::list(State(db.clone()), Extension(a.clone()), Query(q)).await?;
    let all = r["items"].as_array().cloned().unwrap_or_default();
    let items = all
        .iter()
        .take(limit)
        .map(|x| {
            json!({"id":x["id"],"date":x["date"],"tps":x["personnel"]["short_name"],"type":x["type"]["name"],"team":x["tenant"]["name"],
                "summary":x["summary"].as_str().unwrap_or("").chars().take(300).collect::<String>()})
        })
        .collect::<Vec<_>>();
    Ok(
        json!({"ok":true,"from":from.to_string(),"to":to.to_string(),"truncated":all.len()>limit,"activities":items}),
    )
}

async fn run(db: &PgPool, a: &Actor, name: &str, v: &Value) -> Result<Value, Error> {
    if !v.is_object() {
        return Err(Error::bad("Input tidak valid."));
    }
    if name == "show_chart" {
        return chart(v);
    }
    if name == "show_steps" {
        return steps(db, a, v).await;
    }
    if name == "target_summary" {
        return super::targets::summary(db, a, v).await;
    }
    if super::writes::is_write_tool(name) && name != "add_stage" {
        return super::writes::run(db, a, name, v).await;
    }
    if matches!(name, "get_project" | "add_stage") {
        let key = required(v, "project_id", 64)?;
        let Json(p) = if name == "add_stage" {
            // The caller resolves the approval against the stored proposal before dispatch.
            text(v, "reason", 300)?;
            projects::stages::add_approved(
                db,
                a,
                key,
                required(v, "stage", 32)?,
                required(v, "date", 10)?,
                &v["baseline"],
            )
            .await?
        } else {
            projects::detail(
                State(db.clone()),
                Extension(a.clone()),
                Path(key.to_owned()),
            )
            .await?
        };
        return Ok(json!({"ok":true,"project":project(&p,name)}));
    }
    let mut q = Params::new();
    if let Some(email) = text(v, "tps_email", 200)?.filter(|s| !s.is_empty()) {
        let person:String=sqlx::query_scalar("select p.id from personnel p join tenant_members m on m.personnel_id=p.id where lower(p.email)=lower($1) and p.id IN (SELECT radar_people($2)) and m.tenant_id=any($3) and p.active and m.active and ($4 or p.role<>'admin') limit 1").bind(email).bind(a.scope(None)).bind(&a.selected).bind(a.admin).fetch_optional(db).await?.ok_or(Error::missing().fix("TPS tidak ditemukan di tim aktif."))?;
        q.insert("tps".into(), person);
    }
    match name {
        "recent_changes" => recent(db, a, v, q.get("tps")).await,
        "list_activities" => activity_list(db, a, v, q).await,
        "search_projects" => {
            let status = text(v, "status", 20)?.unwrap_or("open");
            if status != "all" {
                q.insert("status".into(), status.to_string());
            }
            if status == "needs_update" {
                q.insert("sort".into(), "stale_desc".into());
            }
            q.insert("page_size".into(), count(v, "limit", 20, 10)?.to_string());
            for (k, max) in [("q", 200), ("stage", 32)] {
                if let Some(val) = text(v, k, max)? {
                    q.insert(k.into(), val.to_string());
                }
            }
            if let Some(product) = text(v, "product", 100)?.filter(|s| !s.is_empty()) {
                let pid:String=sqlx::query_scalar("select id from products where lower(name)=lower($1) and active and tenant_id=any($2) order by name,id limit 1").bind(product).bind(&a.selected).fetch_optional(db).await?.ok_or(Error::missing().fix("Produk tidak ditemukan."))?;
                q.insert("product".into(), pid);
            }
            let Json(result) =
                projects::list(State(db.clone()), Extension(a.clone()), Query(q)).await?;
            let projects = result["items"]
                .as_array()
                .unwrap()
                .iter()
                .map(|p| project(p, name))
                .collect::<Vec<_>>();
            Ok(json!({"ok":true,"total":result["total"],"projects":projects}))
        }
        "funnel_summary" | "cert_summary" => {
            q.insert(
                "month".into(),
                text(v, "month", 7)?.unwrap_or("ALL").to_uppercase(),
            );
            let Json(r) =
                reports::summary(State(db.clone()), Extension(a.clone()), Query(q.clone())).await?;
            if name == "funnel_summary" {
                return Ok(
                    json!({"ok":true,"month":r["month"],"kpi":r["kpi"],"kpi_delta":r["kpi_delta"],"funnel":r["funnel"],"breakdown":r["breakdown"]}),
                );
            }
            let days = count(v, "expiring_within_days", 365, 90)?;
            let sql = format!(
                "select jsonb_build_object('id',item->'id','tps',item#>'{{personnel,short_name}}','name',item->'name','issuer',item->'issuer','expiry',item->'expiry','status',item->'status') from ({}) cert where item->>'expiry' between (now() at time zone 'Asia/Jakarta')::date::text and ((now() at time zone 'Asia/Jakarta')::date+$13::integer)::text order by item->>'expiry' limit 20",
                certifications::VIEW
            );
            let expiring: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
                .bind(&a.selected)
                .bind(a.scope(None))
                .bind(false)
                .bind(&a.id)
                .bind(a.admin)
                .bind(&a.subs)
                .bind(None::<String>)
                .bind(q.get("tps"))
                .bind(None::<String>)
                .bind(None::<String>)
                .bind(None::<String>)
                .bind(None::<String>)
                .bind(days as i32)
                .fetch_all(db)
                .await?;
            Ok(json!({"ok":true,"cert_recap":r["cert_recap"],"expiring":expiring}))
        }
        _ => Err(Error::bad("Tool tidak dikenal.")),
    }
}
/// Model-facing error shape. A shared-deal link conflict gets its own code so the model can explain it.
pub(super) fn failure(e: &Error) -> Value {
    let fields = e.3.as_ref().and_then(Value::as_object);
    if fields
        .and_then(|o| o.get("link"))
        .is_some_and(|v| v == "link_required")
    {
        return json!({"ok":false,"code":"link_required","message":"Sudah ada deal dengan customer dan produk yang sama di divisi lain. Minta pengguna memilih: gabung ke deal itu lewat halaman Funnel, atau minta kamu membuat deal terpisah (link \"new\")."});
    }
    let message = fields
        .and_then(|obj| obj.values().next())
        .and_then(Value::as_str)
        .unwrap_or(e.2);
    json!({"ok":false,"code":e.1,"message":message})
}
pub async fn execute(db: &PgPool, a: &Actor, name: &str, input: &Value) -> Result<Value, Error> {
    match run(db, a, name, input).await {
        Ok(v) => Ok(v),
        Err(e) => {
            let mut out = failure(&e);
            if name == "show_chart" {
                out["code"] = json!("invalid_chart");
            }
            Ok(out)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn chart_limits() {
        let mut spec = json!({"type":"pie","title":" Sales ","categories":["x"],"series":[{"name":"a","values":[1]}]});
        let out = chart(&spec).unwrap();
        assert_eq!(out["chart"]["unit"], "number");
        assert_eq!(out["chart"]["title"], "Sales");
        spec["categories"] = json!(["a", "b"]);
        assert!(chart(&spec).is_err());
        spec["series"] = json!([{"name":"a","values":[1,null]},{"name":"b","values":[2,4]}]);
        assert!(chart(&spec).is_err());
        spec["type"] = json!("line");
        assert!(chart(&spec).is_ok());
    }
    #[sqlx::test]
    async fn a_plan_shows_deals_from_the_database(db: PgPool) {
        let a = projects::tests::setup(&db).await;
        let p = projects::tests::deal(&db, &a).await;
        let key = &p["id"];
        let plan = async |steps: Value| {
            execute(
                &db,
                &a,
                "show_steps",
                &json!({"title":" Next action ","steps":steps}),
            )
            .await
            .unwrap()
        };
        let step = json!({"action":"Isi hasil POC","priority":"now","project_ids":[key,key],"customer":"Karangan AI"});
        let out =
            plan(json!([step, {"action":"Hubungi sales","priority":"later","reason":" "}])).await;
        assert_eq!(out["plan"]["title"], "Next action", "{out}");
        let steps = out["plan"]["steps"].as_array().unwrap();
        let deals = steps[0]["deals"].as_array().unwrap();
        assert_eq!(deals.len(), 1);
        assert_eq!(
            (
                &deals[0]["id"],
                &deals[0]["customer"],
                &deals[0]["products"]
            ),
            (key, &json!("ABC"), &json!(["Demo"]))
        );
        assert!(!out.to_string().contains("Karangan AI"));
        assert_eq!(
            (&steps[1]["deals"], &steps[1]["reason"]),
            (&json!([]), &Value::Null)
        );
        for bad in [
            json!([]),
            json!([{"action":"x","priority":"soon"}]),
            json!([{"action":"","priority":"now"}]),
            json!([{"action":"x","priority":"now","project_ids":["not-visible"]}]),
        ] {
            assert_eq!(plan(bad.clone()).await["ok"], false, "{bad}");
        }
        // More deals than fit are counted, not refused.
        let out = plan(json!([{"action":"x","priority":"now","project_ids":vec![key; 7]}])).await;
        assert_eq!(out["plan"]["steps"][0]["more"], 2, "{out}");
    }
    #[test]
    fn the_server_decides_what_is_late() {
        let late = |changes: Value| {
            let mut p = json!({"is_closed":false,"target_close_month":null,"poc_end":null,"poc_result":null});
            for (k, v) in changes.as_object().unwrap() {
                p[k] = v.clone();
            }
            let mut out = json!({});
            overdue(&p, &mut out);
            (
                out["target_close_overdue"] == true,
                out["poc_overdue"] == true,
            )
        };
        let today = (chrono::Utc::now() + chrono::Duration::hours(7)).date_naive();
        let yesterday = today.pred_opt().unwrap().to_string();
        let month = today.to_string()[..7].to_owned();
        assert_eq!(late(json!({})), (false, false));
        assert_eq!(
            late(json!({"target_close_month":month,"poc_end":today.to_string()})),
            (false, false)
        );
        assert_eq!(
            late(json!({"target_close_month":"2020-01","poc_end":yesterday})),
            (true, true)
        );
        assert_eq!(
            late(json!({"poc_end":yesterday,"poc_result":"success"})),
            (false, false)
        );
        assert_eq!(
            late(json!({"target_close_month":"2020-01","poc_end":yesterday,"is_closed":true})),
            (false, false)
        );
    }
    #[sqlx::test]
    async fn scoped_tools(db: PgPool) {
        let a = projects::tests::setup(&db).await;
        let p = projects::tests::deal(&db, &a).await;
        let key = &p["id"];
        let result = execute(
            &db,
            &a,
            "search_projects",
            &json!({"tps_email":"OWNER@example.org","q":"ABC","product":"demo"}),
        )
        .await
        .unwrap();
        assert_eq!(result["total"], 1, "{result}");
        assert_eq!(result["projects"][0]["products"], json!(["Demo"]));
        let result = execute(&db, &a, "get_project", &json!({"project_id":key}))
            .await
            .unwrap();
        assert_eq!(result["project"]["customer"], "ABC");
        let result = execute(&db, &a, "get_project", &json!({"project_id":"not-visible"}))
            .await
            .unwrap();
        assert_eq!(result["code"], "not_found");
        for name in ["cert_summary", "funnel_summary"] {
            let out = execute(&db, &a, name, &json!({})).await.unwrap();
            assert_eq!(out["ok"], true, "{name} {out}");
        }
        let input = json!({"project_id":key,"date":(chrono::Utc::now()+chrono::Duration::hours(7)).date_naive().to_string(),"stage":"tech_proposal","baseline":p["funnel_revision"],"reason":"do not persist me"});
        let result = execute(&db, &a, "add_stage", &input).await.unwrap();
        assert_eq!(
            result["project"]["current_stage"], "tech_proposal",
            "{result}"
        );
        let result = execute(&db, &a, "add_stage", &input).await.unwrap();
        assert_eq!(result["ok"], true);
        let mut stale = input.clone();
        stale["stage"] = json!("close_won");
        let result = execute(&db, &a, "add_stage", &stale).await.unwrap();
        assert_eq!(result["code"], "conflict");
        let out = execute(&db, &a, "recent_changes", &json!({}))
            .await
            .unwrap();
        assert_eq!(out["people"][0]["via_ai"], 1, "{out}");
        assert_eq!(out["no_changes"], json!([]));
        let out = execute(
            &db,
            &a,
            "recent_changes",
            &json!({"tps_email":"partner@example.org"}),
        )
        .await
        .unwrap();
        assert_eq!(out["code"], "not_found");
    }
}
