use super::*;

pub(super) fn validate(v: &Value) -> Result<Value, Error> {
    let kind = required(v, "kind", 32)?;
    let summary = required(v, "summary", 2000)?;
    let optional = |k: &str, n| {
        if v[k].is_null() || v[k] == "" {
            Ok(None)
        } else {
            required(v, k, n).map(Some)
        }
    };
    let assignee = optional("assignee", 120)?;
    let deadline = optional("deadline", 10)?;
    if let Some(s) = deadline {
        activities::date(s)?;
    }
    let value = match kind {
        "activity" => {
            let day = required(v, "value", 10)?;
            activities::date(day)?;
            Some(day)
        }
        "stage"
            if v["value"]
                .as_str()
                .is_some_and(|s| projects::stages::KEYS.contains(&s)) =>
        {
            v["value"].as_str()
        }
        "funnel_status"
            if v["value"]
                .as_str()
                .is_some_and(|s| projects::stages::STATUSES.contains(&s)) =>
        {
            v["value"].as_str()
        }
        "resolution" => optional("value", 64)?,
        "action" | "blocker" | "update" | "decision" | "dependency" | "milestone" => None,
        _ => return Err(Error::bad("Jenis atau nilai usulan tidak valid.")),
    };
    Ok(json!({"kind":kind,"summary":summary,"assignee":assignee,"deadline":deadline,"value":value}))
}

// Callers hold the canonical project lock. Multiple messages can support a single draft.
pub(crate) async fn propose(
    tx: &mut PgConnection,
    event: &str,
    ids: &[String],
    raw: &Value,
) -> Result<String, Error> {
    let draft = validate(raw)?;
    let existing:Option<String>=sqlx::query_scalar("select c.id from change_proposals c join source_events e on e.id=$1
      where c.project_id=e.project_id and c.tenant_id=e.tenant_id and c.owner_id is not distinct from e.owner_id
      and c.source=e.source and c.status='pending' and c.draft-'summary'=$2::jsonb-'summary'
      and radar_text(c.draft->>'summary')=radar_text($2->>'summary')
      and c.baseline->'funnel_revision'=e.baseline->'funnel_revision'
      and exists(select from proposal_evidence pe join source_events s on s.id=pe.event_id
        where pe.proposal_id=c.id and s.conversation=e.conversation and abs(s.occurred_at-e.occurred_at)<86400000)
      limit 1").bind(event).bind(&draft).fetch_optional(&mut *tx).await?;
    let key = if let Some(k) = existing {
        // A reviewer must see any newly attached evidence before confirming.
        sqlx::query("update change_proposals set version=version+1,updated_at=$2 where id=$1 and exists(select from unnest($3::text[]) e where not exists(select from proposal_evidence pe where pe.event_id=e and pe.proposal_id=$1))")
            .bind(&k).bind(now()).bind(ids).execute(&mut *tx).await?;
        k
    } else {
        let key = id();
        sqlx::query("insert into change_proposals(id,tenant_id,project_id,owner_id,source,baseline,extraction,draft,created_at,updated_at,status)
          select $1,tenant_id,project_id,owner_id,source,baseline,$3,$4,$5,$5,'pending' from source_events where id=$2")
          .bind(&key).bind(event).bind(raw).bind(&draft).bind(now()).execute(&mut *tx).await?;
        key
    };
    for k in ids {
        sqlx::query("insert into proposal_evidence(proposal_id,event_id) values($1,$2) on conflict do nothing")
          .bind(&key).bind(k).execute(&mut *tx).await?;
    }
    Ok(key)
}
fn version(row: &Value, v: &Value) -> Result<(), Error> {
    if row["version"] != v["version"] {
        return Err(conflict("Data berubah. Muat ulang sebelum meninjau."));
    }
    Ok(())
}
async fn locked(tx: &mut PgConnection, a: &Actor, key: &str) -> Result<(Value, Value), Error> {
    let (t,p):(String,String)=sqlx::query_as("select tenant_id,project_id from change_proposals where id=$1 and tenant_id=any($2) and (owner_id is null or owner_id=$3)")
      .bind(key).bind(&a.selected).bind(&a.id).fetch_one(&mut *tx).await?;
    let current = scope(tx, a, &t, &p, true).await?;
    let row: Value =
        sqlx::query_scalar("select to_jsonb(c) from change_proposals c where id=$1 for update")
            .bind(key)
            .fetch_one(tx)
            .await?;
    if row["status"] != "pending" && row["status"] != "conflict" {
        return Err(conflict("Usulan sudah diproses."));
    }
    Ok((row, current))
}
pub(super) async fn review(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    let mut tx = db.begin().await?;
    let (row, current) = locked(&mut tx, &a, &key).await?;
    version(&row, &v)?;
    let action = required(&v, "action", 16)?;
    let status = match action {
        "approve" => apply(&mut tx, &a, &key, &v).await?,
        "edit" | "reject" | "dismiss" | "rebase" => {
            let mut draft = row["draft"].clone();
            if action == "edit" {
                for k in ["kind", "summary", "assignee", "deadline", "value"] {
                    if let Some(x) = v.get(k) {
                        draft[k] = x.clone()
                    }
                }
                draft = validate(&draft)?;
            }
            let status = match action {
                "reject" => "rejected",
                "dismiss" => "dismissed",
                "rebase" => "pending",
                _ if row["status"] == "conflict" => "conflict",
                _ => "pending",
            };
            let base = if action == "rebase" {
                &current
            } else {
                &row["baseline"]
            };
            sqlx::query("update change_proposals set draft=$2,status=$3,baseline=$4,reason=case when $3='conflict' then reason end,version=version+1,updated_at=$5 where id=$1")
                .bind(&key).bind(draft).bind(status).bind(base).bind(now()).execute(&mut *tx).await?;
            audit(
                &mut tx,
                &a,
                row["tenant_id"].as_str(),
                "proposal",
                &key,
                action,
                json!({"project_id":row["project_id"],"version":row["version"]}),
            )
            .await?;
            status
        }
        _ => return Err(Error::bad("Tindakan tidak valid.")),
    };
    tx.commit().await?;
    Ok(Json(json!({"status":status})))
}

// Only this service applies inbox proposals. Never accept an arbitrary project patch.
pub(crate) async fn apply(
    tx: &mut PgConnection,
    a: &Actor,
    key: &str,
    v: &Value,
) -> Result<&'static str, Error> {
    let (row, current) = locked(tx, a, key).await?;
    if row["status"] == "conflict" {
        return Err(conflict("Tinjau perubahan dan perbarui acuan dahulu."));
    }
    let t = required(&row, "tenant_id", 64)?;
    let p = required(&row, "project_id", 64)?;
    let source = required(&row, "source", 24)?;
    let d = validate(&row["draft"])?;
    let kind = required(&d, "kind", 32)?;
    let summary = required(&d, "summary", 2000)?;
    let base = &row["baseline"];
    let value = &d["value"];
    provenance(tx, source).await?;
    let mut result = p.to_owned();
    let mut reason = None;
    let mut status = "applied";
    let at:i64=sqlx::query_scalar("select max(e.occurred_at) from proposal_evidence pe join source_events e on pe.event_id=e.id where pe.proposal_id=$1")
        .bind(key).fetch_one(&mut *tx).await?;
    match kind {
        "funnel_status" | "stage" => {
            if v["confirmed"] != true {
                return Err(Error::bad("Konfirmasi perubahan funnel atau stage."));
            }
            let mut stages = current["stages"].as_array().unwrap().clone();
            if (kind == "stage" && stages.contains(value))
                || (kind == "funnel_status" && current["funnel_status"] == *value)
            {
                status = "noop"
            } else if base["funnel_revision"] != current["funnel_revision"] {
                status = "conflict";
                reason = Some("Funnel atau stage berubah sejak usulan dibuat.");
            } else {
                let patch = if kind == "stage" {
                    if stages.iter().any(|k| k == "close_won" || k == "close_lost") {
                        return Err(conflict("Project sudah ditutup."));
                    }
                    stages.push(value.clone());
                    json!({"stage_keys":stages})
                } else {
                    json!({"funnel_status":value})
                };
                projects::write::modify(tx, a, p, patch).await?;
            }
        }
        "activity" => {
            let day = required(&d, "value", 10)?;
            let typ = activity_type(tx, v["type_id"].as_str()).await?;
            let mut input = json!({"date":day,"summary":summary,"type_id":typ});
            if matches!(source, "gmail" | "calendar") && v["evidence_links"].is_array() {
                input["evidence_links"] = v["evidence_links"].clone();
            }
            let (id, duplicate) = activity(tx, a, t, p, input).await?;
            result = id;
            if duplicate {
                status = "noop"
            }
        }
        "resolution" => {
            result = required(&d, "value", 64)?.to_owned();
            let work:Value=sqlx::query_scalar("select to_jsonb(r) from project_records r where id=$1 and project_id=$2 and tenant_id=$3 and kind in ('action','blocker') for update")
              .bind(&result).bind(p).bind(t).fetch_one(&mut *tx).await?;
            if work["status"] == "resolved" {
                status = "noop"
            } else if base["work"][&result] != work["version"] {
                status = "conflict";
                reason = Some("Tindak lanjut berubah. Tinjau ulang.");
            } else {
                sqlx::query("update project_records set status='resolved',version=version+1,updated_at=$2 where id=$1").bind(&result).bind(now()).execute(&mut *tx).await?;
            }
        }
        _ => {
            let open = matches!(kind, "action" | "blocker");
            let existing:Option<String>=sqlx::query_scalar("select r.id from project_records r where tenant_id=$1 and project_id=$2 and kind=$3
               and radar_text(summary)=radar_text($4) and radar_text(assignee) is not distinct from radar_text($5) and deadline is not distinct from $6
               and (status='open' or exists(select from change_proposals c join proposal_evidence pe on pe.proposal_id=c.id
                 join source_events e on e.id=pe.event_id where c.result_id=r.id and (e.occurred_at/86400000=$7::bigint/86400000 or (r.status='resolved' and $7<=r.updated_at)))) limit 1")
              .bind(t).bind(p).bind(kind).bind(summary).bind(d["assignee"].as_str()).bind(d["deadline"].as_str()).bind(at).fetch_optional(&mut *tx).await?;
            if let Some(id) = existing {
                result = id;
                status = "noop"
            } else if open && sqlx::query_scalar::<_,bool>("select exists(select from project_records r
              join change_proposals old on old.result_id=r.id and old.status='applied'
              where r.tenant_id=$1 and r.project_id=$2 and r.kind=$3 and old.draft->>'kind'=$3
              and radar_text(old.draft->>'summary')=radar_text($4)
              and old.draft->>'assignee' is not distinct from $5 and old.draft->>'deadline' is not distinct from $6
              and r.status='open' and r.version>1 and ($7::jsonb->'work'->>r.id)::bigint is distinct from r.version)")
                .bind(t).bind(p).bind(kind).bind(summary).bind(d["assignee"].as_str()).bind(d["deadline"].as_str())
                .bind(base).fetch_one(&mut *tx).await?{
                status="conflict";
                reason=Some("Item terkait telah dikoreksi. Periksa tindak lanjut sebelum membuat yang baru.");
            } else {
                result = id();
                sqlx::query("insert into project_records(id,tenant_id,project_id,kind,summary,assignee,deadline,source,status,created_at,updated_at) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)")
                 .bind(&result).bind(t).bind(p).bind(kind).bind(summary).bind(d["assignee"].as_str()).bind(d["deadline"].as_str())
                 .bind(source).bind(if open{"open"}else{"accepted"}).bind(now()).execute(&mut *tx).await?;
            }
        }
    }
    sqlx::query("update change_proposals set status=$2,result_id=$3,reason=$4,updated_at=$5,version=version+1 where id=$1")
       .bind(key).bind(status).bind(if status=="conflict"{None}else{Some(&result)}).bind(reason).bind(now()).execute(&mut *tx).await?;
    audit(tx,a,Some(t),"proposal",key,status,json!({"project_id":p,"kind":kind,"result_id":result,"version":row["version"],"baseline":base["funnel_revision"]})).await?;
    Ok(status)
}
pub(crate) async fn activity_type(
    tx: &mut PgConnection,
    selected: Option<&str>,
) -> Result<String, Error> {
    if let Some(k) = selected {
        return Ok(k.to_owned());
    }
    Ok(sqlx::query_scalar(
        "select id from activity_types order by (normalized_name like '%meeting%') desc,id limit 1",
    )
    .fetch_one(tx)
    .await?)
}
pub(crate) async fn activity(
    tx: &mut PgConnection,
    a: &Actor,
    t: &str,
    p: &str,
    mut v: Value,
) -> Result<(String, bool), Error> {
    let old:Option<String>=sqlx::query_scalar("select id from activities where tenant_id=$1 and project_id=$2 and personnel_id=$3 and date=$4 and radar_text(summary)=radar_text($5) limit 1 for update")
        .bind(t).bind(p).bind(&a.id).bind(v["date"].as_str()).bind(v["summary"].as_str()).fetch_optional(&mut *tx).await?;
    if let Some(k) = old {
        return Ok((k, true));
    }
    v["personnel_id"] = json!(a.id);
    v["tenant_id"] = json!(t);
    v["project_id"] = json!(p);
    let res = activities::insert(tx, a, v).await?;
    Ok((required(&res, "id", 64)?.to_owned(), false))
}

pub(super) async fn record(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    let mut tx = db.begin().await?;
    let (t,p):(String,String)=sqlx::query_as("select tenant_id,project_id from project_records where id=$1 and tenant_id=any($2) and kind in ('action','blocker')")
        .bind(&key).bind(&a.selected).fetch_one(&mut *tx).await?;
    scope(&mut tx, &a, &t, &p, true).await?;
    let old: Value =
        sqlx::query_scalar("select to_jsonb(r) from project_records r where id=$1 for update")
            .bind(&key)
            .fetch_one(&mut *tx)
            .await?;
    version(&old, &v)?;
    let mut data = old.clone();
    for k in ["summary", "assignee", "deadline", "status"] {
        if let Some(x) = v.get(k) {
            data[k] = x.clone()
        }
    }
    let status = required(&data, "status", 12)?;
    if !matches!(status, "open" | "resolved") {
        return Err(Error::bad("Status tidak valid."));
    }
    let d = validate(&data)?;
    sqlx::query("update project_records set summary=$2,assignee=$3,deadline=$4,status=$5,version=version+1,updated_at=$6 where id=$1")
      .bind(&key).bind(d["summary"].as_str()).bind(d["assignee"].as_str()).bind(d["deadline"].as_str()).bind(status).bind(now()).execute(&mut *tx).await?;
    audit(
        &mut tx,
        &a,
        Some(&t),
        "project_record",
        &key,
        "update",
        json!({"before":old,"after":data}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"ok":true})))
}
