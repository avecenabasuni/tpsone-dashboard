use crate::activities::date;
use crate::catalog::normalize;
use crate::*;
use sqlx::{Acquire, PgConnection};

mod scan;
mod workspace;
pub(crate) use workspace::{Workspace, tool_cached};

pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/google/test", post(workspace::test))
        .route("/google-import/scan", post(scan::scan))
        .route("/google-import/batches", get(list))
        .route("/google-import/batches/{id}", get(detail))
        .route("/google-import/candidates/{id}", patch(edit))
        .route("/google-import/commit", post(commit))
        .route("/google-import/skip", post(skip))
        .route("/google-import/ignore", post(ignore))
}

fn truncate(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
fn conflict(msg: &'static str) -> Error {
    Error(409, "conflict", msg, None)
}
fn address(s: &str) -> String {
    s.split_once('<')
        .and_then(|(_, v)| v.split_once('>'))
        .map(|(a, _)| a)
        .unwrap_or(s)
        .trim()
        .to_lowercase()
}
fn target(v: &Value) -> Result<&str, Error> {
    v.as_str()
        .filter(|s| matches!(*s, "activity" | "project" | "certification" | "ignore"))
        .ok_or_else(|| Error::field("target", "Tujuan tidak valid."))
}
fn fields(v: &Value) -> Result<Value, Error> {
    if !v.is_object() {
        return Err(Error::field("fields", "Isian tidak valid."));
    }
    let mut out = json!({});
    for (k, max) in [
        ("summary", 2000),
        ("customer", 200),
        ("activity_type", 60),
        ("product", 80),
        ("cert_name", 200),
        ("cert_issuer", 100),
    ] {
        out[k] = if k == "summary" && v.get(k).is_none() {
            json!("")
        } else if k != "summary" && v[k].is_null() {
            Value::Null
        } else {
            json!(
                v[k].as_str()
                    .map(str::trim)
                    .filter(|s| s.chars().count() <= max)
                    .ok_or_else(|| Error::field(k, "Teks tidak valid."))?
            )
        };
    }
    for (k, allowed) in [
        (
            "funnel_status",
            &[
                "above_funnel",
                "in_funnel",
                "commit",
                "won",
                "lost",
                "dropped",
            ][..],
        ),
        ("currency", &["IDR", "USD"]),
        ("cert_kind", &["training", "certification"]),
        (
            "cert_status",
            &["planned", "ongoing", "done", "pass", "failed"],
        ),
    ] {
        if !v[k].is_null() && !v[k].as_str().is_some_and(|s| allowed.contains(&s)) {
            return Err(Error::field(k, "Pilihan tidak valid."));
        }
        out[k] = v[k].clone();
    }
    if !v["deal_value"].is_null() && !v["deal_value"].as_i64().is_some_and(|n| n >= 0) {
        return Err(Error::field("deal_value", "Nilai deal tidak valid."));
    }
    out["deal_value"] = v["deal_value"].clone();
    if let Some(day) = v.get("date") {
        date(day.as_str().unwrap_or(""))?;
        out["date"] = day.clone()
    }
    Ok(out)
}

const BATCH: &str = r#"
SELECT jsonb_build_object('id',b.id,'from',b.from_date,'to',b.to_date,
    'sources',string_to_array(b.sources,','),'item_count',b.item_count,'created_at',b.created_at,
    'counts',jsonb_build_object(
        'pending',count(*) FILTER(WHERE c.status='pending'),
        'failed',count(*) FILTER(WHERE c.status='failed'),
        'imported',count(*) FILTER(WHERE c.status='imported'),
        'skipped',count(*) FILTER(WHERE c.status='skipped')))
FROM import_batches b LEFT JOIN import_candidates c ON c.batch_id=b.id AND c.personnel_id=b.personnel_id
WHERE b.personnel_id=$1 AND ($2::text IS NULL OR b.id=$2)
GROUP BY b.id ORDER BY b.created_at DESC LIMIT 20"#;

const CANDIDATE: &str = r#"
SELECT jsonb_build_object('id',id,'batch_id',batch_id,'source',jsonb_build_object(
    'kind',source_kind,'title',source_title,'date',source_date,'from',source_from,'link',source_link),
    'target',target,'confidence',confidence,'fields',jsonb_build_object(
        'summary','', 'customer',NULL, 'activity_type',NULL, 'product',NULL,
        'funnel_status',NULL, 'deal_value',NULL, 'currency',NULL, 'cert_name',NULL,
        'cert_issuer',NULL, 'cert_kind',NULL, 'cert_status',NULL) || fields_json::jsonb,
    'match',CASE WHEN match_id IS NOT NULL AND match_kind IS NOT NULL THEN
        jsonb_build_object('id',match_id,'kind',match_kind,'label',coalesce(match_label,'')) END,
    'status',status,'result_id',result_id,'error',error)
FROM import_candidates WHERE personnel_id=$1
    AND ($2::text IS NULL OR batch_id=$2) AND ($3::text IS NULL OR id=$3)
ORDER BY source_date DESC, id"#;

async fn list(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    let rows: Vec<Value> = sqlx::query_scalar(BATCH)
        .bind(a.id)
        .bind(None::<String>)
        .fetch_all(&db)
        .await?;
    Ok(Json(json!({"items":rows})))
}
async fn detail(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut item: Value = sqlx::query_scalar(BATCH)
        .bind(&a.id)
        .bind(&key)
        .fetch_one(&db)
        .await?;
    let rows: Vec<Value> = sqlx::query_scalar(CANDIDATE)
        .bind(&a.id)
        .bind(&key)
        .bind(None::<String>)
        .fetch_all(&db)
        .await?;
    item["candidates"] = json!(rows);
    Ok(Json(item))
}
async fn own(db: &mut PgConnection, a: &Actor, key: &str) -> Result<Value, Error> {
    Ok(
        sqlx::query_scalar(sqlx::AssertSqlSafe(format!("{CANDIDATE} FOR UPDATE")))
            .bind(&a.id)
            .bind(None::<String>)
            .bind(key)
            .fetch_one(db)
            .await?,
    )
}

async fn edit(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    if !["target", "fields", "match_project_id"]
        .iter()
        .any(|k| v.get(k).is_some())
    {
        return Err(Error::bad("Tidak ada perubahan yang dikirim."));
    }
    let mut tx = db.begin().await?;
    let mut row = own(&mut tx, &a, &key).await?;
    if row["status"] == "imported" {
        return Err(conflict("Baris ini sudah diimpor."));
    }
    let dest = target(v.get("target").unwrap_or(&row["target"]))?.to_owned();
    let mut data = row["fields"].clone();
    if let Some(patch) = v.get("fields") {
        for (k, val) in patch
            .as_object()
            .ok_or_else(|| Error::bad("Isian tidak valid."))?
        {
            data[k] = val.clone()
        }
    }
    let data = fields(&data)?;
    if let Some(project) = v.get("match_project_id") {
        row["match"] = if project.is_null() {
            Value::Null
        } else {
            sqlx::query_scalar("SELECT jsonb_build_object('kind','project','id',p.id,'label',c.name)
                FROM projects p JOIN customers c ON p.customer_id=c.id
                WHERE p.id=$1 AND p.deleted_at IS NULL AND EXISTS(
                    SELECT FROM project_divisions d WHERE d.project_id=p.id AND d.tenant_id=ANY($2) AND d.owner_id IN (SELECT radar_people($3)))")
                .bind(required(&v,"match_project_id",64)?).bind(&a.selected).bind(a.scope(None)).fetch_one(&mut *tx).await?
        };
    }
    let m = &row["match"];
    sqlx::query("UPDATE import_candidates SET target=$3,fields_json=$4,match_kind=$5,match_id=$6,match_label=$7,
        status=CASE WHEN status='failed' THEN 'pending' ELSE status END,error=NULL,updated_at=$8 WHERE id=$1 AND personnel_id=$2")
        .bind(&key).bind(&a.id).bind(dest).bind(data.to_string()).bind(m["kind"].as_str()).bind(m["id"].as_str())
        .bind(m["label"].as_str()).bind(now()).execute(&mut *tx).await?;
    let item = own(&mut tx, &a, &key).await?;
    tx.commit().await?;
    Ok(Json(item))
}

fn ids(v: &Value) -> Result<Vec<String>, Error> {
    let ids: Vec<String> =
        serde_json::from_value(v["ids"].clone()).map_err(|_| Error::bad("ID tidak valid."))?;
    if !(1..=50).contains(&ids.len()) || ids.iter().any(|k| k.is_empty() || k.chars().count() > 64)
    {
        return Err(Error::field("ids", "Pilih 1 sampai 50 baris."));
    }
    Ok(ids)
}

async fn skip(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    let keys = ids(&v)?;
    sqlx::query(
        "UPDATE import_candidates SET status='skipped',updated_at=$3
        WHERE id=ANY($1) AND personnel_id=$2 AND status IN ('pending','failed')",
    )
    .bind(&keys)
    .bind(&a.id)
    .bind(now())
    .execute(&db)
    .await?;
    Ok(Json(json!({"skipped":keys.len()})))
}

async fn ignore(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    let key = required(&v, "candidate_id", 64)?;
    let kind = required(&v, "kind", 10)?;
    let mut tx = db.begin().await?;
    let item = own(&mut tx, &a, key).await?;
    let val = match kind {
        "sender" => address(item["source"]["from"].as_str().unwrap_or("")),
        "title" => normalize(item["source"]["title"].as_str().unwrap_or("")),
        _ => return Err(Error::bad("Jenis tidak valid.")),
    };
    if val.is_empty() {
        return Err(conflict("Sumber ini tidak punya pengirim."));
    }
    sqlx::query("INSERT INTO import_ignores(id,personnel_id,kind,value,created_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING")
        .bind(id()).bind(&a.id).bind(kind).bind(&val).bind(now()).execute(&mut *tx).await?;
    sqlx::query("UPDATE import_candidates SET status='skipped',updated_at=$3 WHERE id=$1 AND personnel_id=$2 AND status<>'imported'")
        .bind(key).bind(&a.id).bind(now()).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(json!({"value":val})))
}

async fn import_one(tx: &mut PgConnection, a: &Actor, row: &Value) -> Result<Value, Error> {
    let f = fields(&row["fields"])?;
    let src = &row["source"];
    let day = f["date"]
        .as_str()
        .or_else(|| src["date"].as_str())
        .ok_or_else(|| Error::bad("Tanggal tidak valid."))?;
    let title = src["title"].as_str().unwrap_or("");
    let summary = f["summary"]
        .as_str()
        .filter(|v| !v.is_empty())
        .unwrap_or(title);
    match target(&row["target"])? {
        "activity" => {
            let team = a
                .access
                .iter()
                .filter(|t| t["role"] != "none")
                .filter_map(|t| t["id"].as_str())
                .find(|s| a.selected.iter().any(|t| t == s))
                .or_else(|| a.selected.first().map(String::as_str));
            let kind: String = sqlx::query_scalar(
                "SELECT id FROM activity_types ORDER BY (normalized_name=$1) DESC,
                (normalized_name LIKE '%meeting%') DESC,id LIMIT 1",
            )
            .bind(normalize(f["activity_type"].as_str().unwrap_or("")))
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(|| conflict("Belum ada tipe aktivitas."))?;
            let links: Vec<_> = src["link"].as_str().into_iter().collect();
            activities::insert(
                tx,
                a,
                json!({"personnel_id":a.id,"tenant_id":team,"type_id":kind,"date":day,
                "summary":summary,"evidence_links":links}),
            )
            .await
        }
        "certification" => {
            let kind = f["cert_kind"].as_str().unwrap_or("certification");
            let status = f["cert_status"].as_str().unwrap_or(if kind == "training" {
                "done"
            } else {
                "pass"
            });
            let name = f["cert_name"]
                .as_str()
                .filter(|s| !s.is_empty())
                .unwrap_or(title);
            let issuer = f["cert_issuer"]
                .as_str()
                .filter(|s| !s.is_empty())
                .unwrap_or("Lainnya");
            certifications::write_in(
                tx,
                a,
                None,
                Some(json!({"personnel_id":a.id,"kind":kind,"status":status,
                "name":truncate(name,200),"issuer":issuer,"date":day,"expiry":null})),
            )
            .await
        }
        "project" => {
            let key=row["match"]["id"].as_str().filter(|_|row["match"]["kind"]=="project")
                .ok_or_else(||conflict("Belum ada project yang cocok. Pilih project, atau buat project baru lewat Funnel."))?;
            let (notes,status):(Option<String>,String)=sqlx::query_as(
                "SELECT notes,funnel_status FROM projects p WHERE p.id=$1 AND p.deleted_at IS NULL AND EXISTS(
                     SELECT FROM project_divisions d WHERE d.project_id=p.id AND d.tenant_id=ANY($2) AND d.owner_id IN (SELECT radar_people($3))) FOR UPDATE")
                .bind(key).bind(&a.selected).bind(a.scope(None)).fetch_one(&mut *tx).await?;
            let source = if src["kind"] == "gmail" {
                "email"
            } else {
                "agenda"
            };
            let note = format!("[Import {source} {day}] {summary}");
            let text = if let Some(old) = notes.filter(|s| !s.is_empty()) {
                format!("{old}\n{note}")
            } else {
                note
            };
            let mut patch = json!({"notes":text.chars().skip(text.chars().count().saturating_sub(5000)).collect::<String>()});
            if let Some(s) = f["funnel_status"].as_str().filter(|s| *s != status) {
                patch["funnel_status"] = json!(s)
            }
            projects::write::modify(tx, a, key, patch).await
        }
        _ => Err(conflict("Baris dengan tujuan Abaikan tidak diimpor.")),
    }
}

async fn commit(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Reply {
    let mut items = vec![];
    let mut seen = std::collections::HashSet::new();
    for key in ids(&v)? {
        if !seen.insert(key.clone()) {
            continue;
        }
        // Lock and commit each candidate with its destination. A savepoint
        // isolates validation/SQL errors so a failed row remains editable.
        let mut tx = db.begin().await?;
        let row = match own(&mut tx, &a, &key).await {
            Ok(row) => row,
            Err(e) if e.0 == 404 => continue,
            Err(e) => return Err(e),
        };
        if row["status"] == "imported" {
            items.push(row);
            continue;
        }
        let (state, result, err) = if row["target"] == "ignore" {
            ("skipped", Value::Null, None)
        } else {
            let mut savepoint = tx.begin().await?;
            match import_one(&mut savepoint, &a, &row).await {
                Ok(item) => {
                    savepoint.commit().await?;
                    ("imported", item["id"].clone(), None)
                }
                Err(e) => {
                    savepoint.rollback().await?;
                    let messages =
                        e.3.as_ref()
                            .and_then(Value::as_object)
                            .into_iter()
                            .flat_map(|m| m.values())
                            .filter_map(Value::as_str);
                    let message = std::iter::once(e.2)
                        .chain(messages)
                        .collect::<Vec<_>>()
                        .join(" ");
                    ("failed", Value::Null, Some(truncate(&message, 300)))
                }
            }
        };
        sqlx::query("UPDATE import_candidates SET status=$3,result_id=$4,error=$5,updated_at=$6 WHERE id=$1 AND personnel_id=$2")
            .bind(&key).bind(&a.id).bind(state).bind(result.as_str()).bind(err).bind(now()).execute(&mut *tx).await?;
        items.push(own(&mut tx, &a, &key).await?);
        tx.commit().await?;
    }
    Ok(Json(json!({"items":items})))
}
