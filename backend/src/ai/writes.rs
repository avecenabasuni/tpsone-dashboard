//! AI write tools. Every write goes through the same service functions (and therefore the same
//! scope checks, validation and audit trail) as the REST routes, always with the caller's `Actor`.
//! Nothing here trusts ids or names from the model: they are resolved inside the actor's scope.
use super::tools::{project, text};
use crate::*;

/// Tools that always need an explicit user approval before they run.
pub(super) const APPROVAL_TOOLS: &[&str] = &["add_stage", "update_project", "create_project"];
/// Low-risk writes that run immediately, unless the turn is tainted (see `Budget::tainted`).
pub(super) const AUTO_WRITES: &[&str] = &["log_activity", "add_comment"];
/// Tools whose output carries content written by outsiders (prompt-injection carriers).
pub(super) const UNTRUSTED_TOOLS: &[&str] = &["search_email", "read_email", "list_events"];
/// Reads whose output is structured only (ids, enums, numbers, dates, master-data names). Every
/// other read taints the conversation: deny by default, so a new tool is untrusted until listed.
pub(super) const STRUCTURED_READS: &[&str] = &[
    "search_projects",
    "funnel_summary",
    "target_summary",
    "recent_changes",
    "show_chart",
    "show_steps",
];
/// Reads that are structured except for free-text fields people wrote (deal notes, activity
/// summaries): they taint only when such a field is non-empty.
pub(super) const FREE_TEXT_TOOLS: &[&str] = &["get_project", "list_activities"];

/// True when a tool output may carry text written by people other than the model (a possible
/// prompt injection), so later auto writes must be approved.
pub(super) fn taints(name: &str, output: &Value) -> bool {
    if UNTRUSTED_TOOLS.contains(&name) {
        return true;
    }
    if is_write_tool(name) || STRUCTURED_READS.contains(&name) {
        return false;
    }
    if FREE_TEXT_TOOLS.contains(&name) {
        return carries_free_text(output);
    }
    true
}

fn carries_free_text(output: &Value) -> bool {
    fn walk(v: &Value) -> bool {
        match v {
            Value::Object(o) => o.iter().any(|(k, x)| {
                (matches!(k.as_str(), "notes" | "summary")
                    && x.as_str().is_some_and(|s| !s.trim().is_empty()))
                    || walk(x)
            }),
            Value::Array(a) => a.iter().any(walk),
            _ => false,
        }
    }
    walk(output)
}

pub(super) fn is_write_tool(name: &str) -> bool {
    APPROVAL_TOOLS.contains(&name) || AUTO_WRITES.contains(&name)
}

/// Ordinary deal fields the project PATCH supports. Ownership, team membership, funnel status,
/// products, stages and everything destructive are deliberately absent.
const UPDATE_FIELDS: &[(&str, &str)] = &[
    ("notes", "Catatan / Next Step"),
    ("deal_value", "Nilai Deal"),
    ("deal_currency", "Mata Uang"),
    ("target_close_month", "Target Close (bulan)"),
    ("deal_type", "Tipe Deal"),
    ("distributor", "Distributor"),
    ("deal_reg", "Deal Registration"),
    ("poc_start", "POC Mulai"),
    ("poc_end", "POC Selesai"),
    ("poc_result", "Hasil POC"),
    ("bant_budget", "BANT - Budget"),
    ("bant_authority", "BANT - Authority"),
    ("bant_need", "BANT - Need"),
    ("bant_timeline", "BANT - Timeline"),
];
const CREATE_FIELDS: &[&str] = &[
    "deal_value",
    "deal_currency",
    "target_close_month",
    "deal_type",
    "distributor",
    "deal_reg",
    "notes",
];

struct Done {
    preview: Value,
    receipt: Value,
    project: Option<Value>,
}

fn show(v: &Value) -> String {
    match v {
        Value::Null => "-".into(),
        Value::String(s) => s.clone(),
        Value::Bool(b) => if *b { "Ya" } else { "Tidak" }.into(),
        other => other.to_string(),
    }
}
fn clip(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_owned()
    } else {
        format!("{}...", s.chars().take(max).collect::<String>())
    }
}
fn no_change() -> Error {
    Error(
        409,
        "no_change",
        "Nilai yang diusulkan sama dengan data saat ini.",
        None,
    )
}
fn tenant(a: &Actor, v: &Value) -> Result<String, Error> {
    if let Some(name) = text(v, "team", 100)?.filter(|s| !s.is_empty()) {
        return a
            .access
            .iter()
            .filter(|t| a.selected.iter().any(|s| t["id"] == *s))
            .find(|t| {
                t["name"]
                    .as_str()
                    .is_some_and(|n| n.eq_ignore_ascii_case(name))
            })
            .and_then(|t| t["id"].as_str())
            .map(str::to_owned)
            .ok_or(Error::field("team", "Tim tidak ditemukan di tim terpilih."));
    }
    a.tenant(&json!({})).map_err(|_| {
        Error::field(
            "team",
            "Beberapa tim sedang dipilih: isi field team dengan nama tim.",
        )
    })
}
async fn visible(db: &PgPool, a: &Actor, key: &str) -> Result<Value, Error> {
    let Json(p) = projects::detail(
        State(db.clone()),
        Extension(a.clone()),
        Path(key.to_owned()),
    )
    .await?;
    Ok(p)
}
async fn finish(tx: sqlx::Transaction<'_, sqlx::Postgres>, commit: bool) -> Result<(), Error> {
    if commit {
        tx.commit().await?;
    } else {
        tx.rollback().await?;
    }
    Ok(())
}

async fn update_project(db: &PgPool, a: &Actor, v: &Value, commit: bool) -> Result<Done, Error> {
    let key = required(v, "project_id", 64)?;
    text(v, "reason", 300)?;
    let changes = v["changes"]
        .as_object()
        .filter(|o| !o.is_empty())
        .ok_or(Error::field("changes", "Isi minimal satu perubahan."))?;
    let mut clean = serde_json::Map::new();
    for (k, x) in changes {
        if !UPDATE_FIELDS.iter().any(|(f, _)| f == k) {
            return Err(Error::field(
                "changes",
                "Field itu tidak boleh diubah oleh AI. Arahkan pengguna ke UI.",
            ));
        }
        clean.insert(k.clone(), x.clone());
    }
    let before = visible(db, a, key).await?;
    let mut tx = db.begin().await?;
    let after = projects::write::modify(&mut tx, a, key, Value::Object(clean)).await?;
    let mut rows: Vec<Value> = UPDATE_FIELDS
        .iter()
        .filter(|(f, _)| before[*f] != after[*f])
        .map(|(f, label)| json!({"field":f,"label":label,"before":before[*f],"after":after[*f]}))
        .collect();
    if before["priority"] != after["priority"] {
        rows.push(json!({"field":"priority","label":"Prioritas (otomatis dari BANT)","before":before["priority"],"after":after["priority"]}));
    }
    if rows.is_empty() {
        return Err(no_change());
    }
    finish(tx, commit).await?;
    let customer = before["customer"]["name"].clone();
    let detail = rows
        .iter()
        .map(|r| {
            format!(
                "{}: {} -> {}",
                show(&r["label"]),
                show(&r["before"]),
                show(&r["after"])
            )
        })
        .collect::<Vec<_>>()
        .join("; ");
    Ok(Done {
        preview: json!({"title":format!("Ubah deal {}",show(&customer)),"project_id":key,"customer":customer,"changes":rows}),
        receipt: json!({"title":format!("Deal {} diperbarui",show(&customer)),"detail":clip(&detail,400),"project_id":key}),
        project: Some(project(&after, "add_stage")),
    })
}

async fn create_project(db: &PgPool, a: &Actor, v: &Value, commit: bool) -> Result<Done, Error> {
    let t = tenant(a, v)?;
    let customer = required(v, "customer", 120)?;
    let customer_id: String =
        sqlx::query_scalar("select id from customers where normalized_name=$1")
            .bind(catalog::normalize(customer))
            .fetch_optional(db)
            .await?
            .ok_or(Error::field(
                "customer",
                "Customer belum ada di master data. Minta pengguna menambahkannya lewat UI.",
            ))?;
    let names = v["products"]
        .as_array()
        .filter(|p| (1..=20).contains(&p.len()))
        .ok_or(Error::field("products", "Isi 1 sampai 20 nama produk."))?;
    let mut product_ids = vec![];
    for n in names {
        let name = n
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.chars().count() <= 100)
            .ok_or(Error::field("products", "Nama produk tidak valid."))?;
        let pid: String = sqlx::query_scalar("select id from products where radar_product_key(name)=radar_product_key($1) and active and tenant_id=$2 order by lower(name)=lower($1) desc,name,id limit 1").bind(name).bind(&t).fetch_optional(db).await?.ok_or(Error::field("products", "Produk tidak ditemukan di tim ini."))?;
        if !product_ids.contains(&pid) {
            product_ids.push(pid);
        }
    }
    let sales = required(v, "sales_person", 100)?;
    let found: Vec<String> =
        sqlx::query_scalar("select id from sales_people where normalized_name=$1 limit 2")
            .bind(catalog::normalize(sales))
            .fetch_all(db)
            .await?;
    let [sales_id] = found.as_slice() else {
        return Err(Error::field(
            "sales_person",
            if found.is_empty() {
                "Sales tidak ditemukan di master data."
            } else {
                "Nama sales ada di beberapa divisi; minta pengguna memilih lewat UI."
            },
        ));
    };
    let mut body = json!({"tenant_id":t,"customer_id":customer_id,"sales_person_id":sales_id,"product_ids":product_ids});
    if a.admin || !a.subs.is_empty() {
        let email = text(v, "owner", 200)?
            .filter(|s| !s.is_empty())
            .ok_or(Error::field("owner", "Isi owner dengan email TPS."))?;
        let owner: String = sqlx::query_scalar("select id from personnel where lower(email)=lower($1) and active and id IN (SELECT radar_people($2))").bind(email).bind(a.scope(None)).fetch_optional(db).await?.ok_or(Error::field("owner", "Owner tidak ditemukan di tim."))?;
        body["owner_id"] = json!(owner);
    }
    for k in CREATE_FIELDS {
        if let Some(x) = v.get(*k) {
            body[*k] = x.clone();
        }
    }
    if let Some(stage) = text(v, "stage", 32)?.filter(|s| !s.is_empty()) {
        if matches!(stage, "close_won" | "close_lost") {
            return Err(Error::field(
                "stage",
                "Stage penutup tidak bisa dipakai saat membuat deal.",
            ));
        }
        body["stage_keys"] = json!([stage]);
    }
    // Joining another division's deal (and seeing its details) stays a human decision in the UI.
    body["link"] = match v.get("link") {
        None => json!("none"),
        Some(link) if link == "new" => json!("new"),
        Some(_) => return Err(Error::field("link", "link hanya boleh \"new\".")),
    };
    let mut tx = db.begin().await?;
    let res = projects::write::insert(&mut tx, a, body).await?;
    finish(tx, commit).await?;
    let joined = res["joined"] == true;
    let name = show(&res["customer"]["name"]);
    let money = format!(
        "{} {}",
        show(&res["deal_currency"]),
        show(&res["deal_value"])
    );
    let products = res["products"]
        .as_array()
        .map(|p| {
            p.iter()
                .map(|x| show(&x["name"]))
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_default();
    let mut fields = vec![
        json!({"label":"Customer","value":name}),
        json!({"label":"Tim","value":show(&res["tenant"]["name"])}),
        json!({"label":"Produk","value":products}),
        json!({"label":"Sales","value":show(&res["sales_person"]["name"])}),
        json!({"label":"Nilai Deal","value":money}),
    ];
    for (role, label) in [
        ("tps", "PIC Technical (TPS)"),
        ("ps", "PIC Commercial (PS)"),
    ] {
        if let Some(d) = res["divisions"]
            .as_array()
            .and_then(|ds| ds.iter().find(|d| d["division"] == role))
        {
            fields.push(json!({"label":label,"value":show(&d["owner"]["full_name"])}));
        }
    }
    for (label, k) in [
        ("Target Close (bulan)", "target_close_month"),
        ("Tipe Deal", "deal_type"),
        ("Distributor", "distributor"),
        ("Deal Registration", "deal_reg"),
        ("Stage Awal", "current_stage"),
        ("Catatan", "notes"),
    ] {
        if !res[k].is_null() {
            fields.push(json!({"label":label,"value":clip(&show(&res[k]),300)}));
        }
    }
    let title = if joined {
        format!("Gabung ke deal bersama {name}")
    } else {
        format!("Buat deal baru {name}")
    };
    Ok(Done {
        preview: json!({"title":title,"customer":name,"fields":fields}),
        receipt: json!({"title":if joined {format!("Bergabung ke deal bersama {name}")} else {format!("Deal baru {name} dibuat")},"detail":products,"project_id":res["id"]}),
        project: Some(project(&res, "add_stage")),
    })
}

async fn log_activity(db: &PgPool, a: &Actor, v: &Value, commit: bool) -> Result<Done, Error> {
    let date = required(v, "date", 10)?;
    let title = required(v, "title", 120)?;
    let notes = text(v, "notes", 1500)?.filter(|s| !s.is_empty());
    let minutes = v
        .get("duration_minutes")
        .map(|d| {
            d.as_i64()
                .filter(|n| (1..=1440).contains(n))
                .ok_or(Error::field("duration_minutes", "Durasi tidak valid."))
        })
        .transpose()?;
    let kind = required(v, "activity_type", 64)?;
    let (type_id, type_name): (String, String) = sqlx::query_as("select id,name from activity_types where id=$1 or normalized_name=$2 order by id=$1 desc limit 1").bind(kind).bind(catalog::normalize(kind)).fetch_optional(db).await?.ok_or(Error::field("activity_type", "Tipe aktivitas tidak dikenal."))?;
    let mut summary = title.to_owned();
    if let Some(n) = notes {
        summary = format!("{summary}\n{n}");
    }
    if let Some(m) = minutes {
        summary = format!("{summary}\nDurasi: {m} menit");
    }
    // Always the acting user: a model-supplied personnel is never read.
    let body = json!({"tenant_id":tenant(a,v)?,"personnel_id":a.id,"type_id":type_id,"date":date,"summary":summary});
    let mut tx = db.begin().await?;
    let item = activities::insert(&mut tx, a, body).await?;
    finish(tx, commit).await?;
    Ok(Done {
        preview: json!({"title":"Catat aktivitas","fields":[
            {"label":"Tanggal","value":date},{"label":"Tipe","value":type_name},{"label":"Ringkasan","value":clip(&summary,400)}]}),
        receipt: json!({"title":"Aktivitas dicatat","detail":clip(&format!("{type_name} - {date} - {title}"),300),"activity_id":item["id"]}),
        project: None,
    })
}

async fn add_comment(db: &PgPool, a: &Actor, v: &Value, commit: bool) -> Result<Done, Error> {
    let key = required(v, "project_id", 64)?;
    let body = v["body"]
        .as_str()
        .map(str::trim)
        .filter(|s| {
            !s.is_empty()
                && s.chars().count() <= 2000
                && !s.contains("@{")
                && !s
                    .chars()
                    .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
        })
        .ok_or(Error::field(
            "body",
            "Komentar tidak valid (kosong, lebih dari 2000 karakter, atau berisi mention).",
        ))?;
    let p = visible(db, a, key).await?;
    if commit {
        let _ = projects::comments::add(db, a, key, body).await?;
    }
    let customer = p["customer"]["name"].clone();
    Ok(Done {
        preview: json!({"title":format!("Komentar di {}",show(&customer)),"project_id":key,"customer":customer,"fields":[{"label":"Komentar","value":body}]}),
        receipt: json!({"title":format!("Komentar ditambahkan di {}",show(&customer)),"detail":clip(body,200),"project_id":key}),
        project: None,
    })
}

async fn apply(db: &PgPool, a: &Actor, name: &str, v: &Value, commit: bool) -> Result<Done, Error> {
    if !v.is_object() {
        return Err(Error::bad("Input tidak valid."));
    }
    match name {
        "update_project" => update_project(db, a, v, commit).await,
        "create_project" => create_project(db, a, v, commit).await,
        "log_activity" => log_activity(db, a, v, commit).await,
        "add_comment" => add_comment(db, a, v, commit).await,
        _ => Err(Error::bad("Tool tidak dikenal.")),
    }
}

/// Executes a write for real (after approval, or directly for an auto tool).
pub(super) async fn run(db: &PgPool, a: &Actor, name: &str, v: &Value) -> Result<Value, Error> {
    let done = apply(db, a, name, v, true).await?;
    let mut out = json!({"ok":true,"receipt":done.receipt});
    if let Some(p) = done.project {
        out["project"] = p;
    }
    Ok(out)
}

/// Validates the call exactly like `run` would and returns the preview shown on the approval card.
/// Nothing is persisted: the work happens in a transaction that is rolled back.
pub(super) async fn preview(db: &PgPool, a: &Actor, name: &str, v: &Value) -> Result<Value, Error> {
    Ok(apply(db, a, name, v, false).await?.preview)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::projects::tests::{actor, deal, setup};

    #[test]
    fn tool_allowlist_is_exact() {
        let tools: Value = serde_json::from_str(include_str!("tools.json")).unwrap();
        let mut names: Vec<_> = tools
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["function"]["name"].as_str().unwrap())
            .collect();
        names.sort_unstable();
        assert_eq!(
            names,
            [
                "add_comment",
                "add_stage",
                "cert_summary",
                "create_project",
                "funnel_summary",
                "get_project",
                "list_activities",
                "list_events",
                "log_activity",
                "read_email",
                "recent_changes",
                "search_email",
                "search_projects",
                "show_chart",
                "show_steps",
                "target_summary",
                "update_project",
            ]
        );
        for n in APPROVAL_TOOLS.iter().chain(AUTO_WRITES) {
            assert!(names.contains(n));
        }
    }

    #[sqlx::test]
    async fn update_validates_scope_and_allowlist(db: PgPool) {
        let a = setup(&db).await;
        let p = deal(&db, &a).await;
        let key = p["id"].as_str().unwrap();
        for forbidden in [
            json!({"owner_id":"x"}),
            json!({"funnel_status":"won"}),
            json!({"sales_person_id":"s"}),
            json!({"product_ids":["pa"]}),
            json!({"customer_id":"c"}),
            json!({"tenant_id":"b"}),
        ] {
            let e = preview(
                &db,
                &a,
                "update_project",
                &json!({"project_id":key,"changes":forbidden}),
            )
            .await
            .unwrap_err();
            assert_eq!(e.0, 400, "{forbidden}");
        }
        let input = json!({"project_id":key,"changes":{"notes":"Kirim proposal","deal_value":500,"deal_currency":"USD"},"preview":{"title":"spoofed"}});
        let pv = preview(&db, &a, "update_project", &input).await.unwrap();
        assert_eq!(pv["customer"], "ABC");
        assert_eq!(pv["changes"].as_array().unwrap().len(), 3);
        // Previewing must not persist anything.
        let now = visible(&db, &a, key).await.unwrap();
        assert_eq!(now["notes"], p["notes"]);
        let out = run(&db, &a, "update_project", &input).await.unwrap();
        assert_eq!(out["ok"], true);
        assert_eq!(out["receipt"]["project_id"], key);
        let now = visible(&db, &a, key).await.unwrap();
        assert_eq!(now["notes"], "Kirim proposal");
        assert_eq!(now["owner"]["id"], p["owner"]["id"]);
        let e = preview(&db, &a, "update_project", &input)
            .await
            .unwrap_err();
        assert_eq!(e.1, "no_change");
    }

    #[sqlx::test]
    async fn other_tenant_project_is_out_of_scope(db: PgPool) {
        let a = setup(&db).await;
        let p = deal(&db, &a).await;
        let key = p["id"].as_str().unwrap();
        let partner = Actor {
            id: "unassigned".into(),
            selected: vec!["b".into()],
            reach: vec!["unassigned".into()],
            access: vec![json!({"id":"b"})],
            ..a.clone()
        };
        for name in ["update_project", "add_comment"] {
            let input = json!({"project_id":key,"changes":{"notes":"hi"},"body":"hi"});
            assert_eq!(
                preview(&db, &partner, name, &input).await.unwrap_err().0,
                404,
                "{name}"
            );
            assert_eq!(
                run(&db, &partner, name, &input).await.unwrap_err().0,
                404,
                "{name}"
            );
        }
    }

    #[sqlx::test]
    async fn create_project_resolves_names_and_audits_as_ai(db: PgPool) {
        let a = setup(&db).await;
        let input = json!({"customer":"PT ABC","products":["demo"],"sales_person":"Sales","deal_value":1000,"deal_currency":"IDR","stage":"presentation"});
        let pv = preview(&db, &a, "create_project", &input).await.unwrap();
        assert_eq!(pv["customer"], "ABC");
        let count = |db: PgPool| async move {
            sqlx::query_scalar::<_, i64>("select count(*) from projects")
                .fetch_one(&db)
                .await
                .unwrap()
        };
        assert_eq!(count(db.clone()).await, 0);
        let out = AI_THREAD
            .scope("t1".into(), run(&db, &a, "create_project", &input))
            .await
            .unwrap();
        assert_eq!(out["ok"], true, "{out}");
        assert_eq!(count(db.clone()).await, 1);
        let ai: i64 = sqlx::query_scalar("select count(*) from audit_log where source='ai' and entity='project' and action='create' and changes_json::jsonb->>'ai_thread'='t1'").fetch_one(&db).await.unwrap();
        assert_eq!(ai, 1);
        for bad in [
            json!({"customer":"Nope","products":["demo"],"sales_person":"Sales"}),
            json!({"customer":"ABC","products":["nope"],"sales_person":"Sales"}),
            json!({"customer":"ABC","products":["demo"],"sales_person":"Nobody"}),
            json!({"customer":"ABC","products":["demo"],"sales_person":"Sales","stage":"close_won"}),
        ] {
            assert_eq!(
                preview(&db, &a, "create_project", &bad)
                    .await
                    .unwrap_err()
                    .0,
                400,
                "{bad}"
            );
        }
    }

    #[sqlx::test]
    async fn create_project_accepts_another_spelling(db: PgPool) {
        let a = setup(&db).await;
        crate::projects::tests::two_spellings(&db).await;
        let input = json!({"customer":"ABC","products":["Acme Storage"],"sales_person":"Sales"});
        let out = run(&db, &a, "create_project", &input).await.unwrap();
        assert_eq!(out["receipt"]["detail"], "Acme ISG", "{out}");
    }

    #[test]
    fn taint_is_deny_by_default() {
        assert!(taints(
            "get_project",
            &json!({"ok":true,"project":{"notes":"hi"}})
        ));
        assert!(!taints(
            "get_project",
            &json!({"ok":true,"project":{"notes":" "}})
        ));
        assert!(taints(
            "list_activities",
            &json!({"activities":[{"summary":"x"}]})
        ));
        assert!(!taints("list_activities", &json!({"activities":[]})));
        for structured in STRUCTURED_READS {
            assert!(!taints(structured, &json!({"ok":true,"notes":"x"})));
        }
        for name in UNTRUSTED_TOOLS
            .iter()
            .chain(&["cert_summary", "some_new_tool"])
        {
            assert!(taints(name, &json!({"ok":true})), "{name}");
        }
        assert!(!taints(
            "update_project",
            &json!({"ok":true,"receipt":{"detail":"x"}})
        ));
    }

    #[sqlx::test]
    async fn create_project_never_joins_a_shared_deal(db: PgPool) {
        let a = setup(&db).await;
        deal(&db, &a).await;
        let partner = actor("b", "x");
        let joined = |db: PgPool| async move {
            sqlx::query_scalar::<_, i64>(
                "select count(*) from project_divisions where tenant_id='b'",
            )
            .fetch_one(&db)
            .await
            .unwrap()
        };
        let input = json!({"customer":"ABC","products":["demo"],"sales_person":"Sales"});
        let err = preview(&db, &partner, "create_project", &input)
            .await
            .unwrap_err();
        assert_eq!(super::super::tools::failure(&err)["code"], "link_required");
        let out = run(&db, &partner, "create_project", &input).await;
        assert!(out.is_err_and(|e| e.0 == 409));
        // The original opportunity already has its PS. No extra link was made.
        assert_eq!(joined(db.clone()).await, 1);
        let separate =
            json!({"customer":"ABC","products":["demo"],"sales_person":"Sales","link":"new"});
        let out = run(&db, &partner, "create_project", &separate)
            .await
            .unwrap();
        assert_eq!(out["ok"], true, "{out}");
        assert_ne!(out["receipt"]["title"], "Bergabung ke deal bersama ABC");
        assert_eq!(joined(db.clone()).await, 2);
    }

    #[sqlx::test]
    async fn log_activity_is_always_for_the_actor(db: PgPool) {
        let a = setup(&db).await;
        let input = json!({"date":"2026-01-05","activity_type":"meeting","title":"Sync","notes":"detail","duration_minutes":30,"personnel_id":"x"});
        let out = AI_THREAD
            .scope("t".into(), run(&db, &a, "log_activity", &input))
            .await
            .unwrap();
        assert_eq!(out["ok"], true, "{out}");
        let (who, source, summary): (String, String, String) = sqlx::query_as("select a.personnel_id,l.source,a.summary from activities a join audit_log l on l.entity_id=a.id").fetch_one(&db).await.unwrap();
        assert_eq!((who.as_str(), source.as_str()), ("o", "ai"));
        assert!(summary.contains("Durasi: 30 menit"));
        let future = json!({"date":"2999-01-01","activity_type":"meeting","title":"x"});
        assert_eq!(
            run(&db, &a, "log_activity", &future).await.unwrap_err().0,
            400
        );
        let unknown = json!({"date":"2026-01-05","activity_type":"bogus","title":"x"});
        assert_eq!(
            run(&db, &a, "log_activity", &unknown).await.unwrap_err().0,
            400
        );
    }

    #[sqlx::test]
    async fn add_comment_rejects_mentions(db: PgPool) {
        let a = setup(&db).await;
        let p = deal(&db, &a).await;
        let key = p["id"].as_str().unwrap();
        let bad = json!({"project_id":key,"body":"hi @{x}"});
        assert_eq!(run(&db, &a, "add_comment", &bad).await.unwrap_err().0, 400);
        let ok = json!({"project_id":key,"body":"Follow up besok"});
        let out = run(&db, &a, "add_comment", &ok).await.unwrap();
        assert_eq!(out["receipt"]["project_id"], key);
    }
}
