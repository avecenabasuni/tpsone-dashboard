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
    let time = optional("deadline_time", 5)?;
    if let Some(t) = time
        && (deadline.is_none()
            || t.len() != 5
            || t.as_bytes()[2] != b':'
            || !t
                .bytes()
                .enumerate()
                .all(|(i, c)| i == 2 || c.is_ascii_digit())
            || &t[..2] > "23"
            || &t[3..] > "59")
    {
        return Err(Error::field(
            "deadline_time",
            "Isi tanggal dan jam WIB dalam format HH:MM.",
        ));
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
    let mut draft = json!({"kind":kind,"summary":summary,"assignee":assignee,"deadline":deadline,"value":value});
    if let Some(time) = time {
        draft["deadline_time"] = json!(time);
    }
    Ok(draft)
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
      and (e.source not in ('gmail','calendar') or exists(select from proposal_evidence x where x.proposal_id=c.id and x.event_id=e.id))
      and c.source=e.source and c.status='pending'
      and (c.extraction->>'reported_subject') is not distinct from $3
      and (e.source<>'whatsapp' or c.policy_revision is not distinct from e.policy_revision) and c.draft-'summary'=$2::jsonb-'summary'
      and radar_text(c.draft->>'summary')=radar_text($2->>'summary')
      and c.baseline->'funnel_revision'=e.baseline->'funnel_revision'
      and exists(select from proposal_evidence pe join source_events s on s.id=pe.event_id
        where pe.proposal_id=c.id and s.sender is not distinct from e.sender and s.conversation=e.conversation and abs(s.occurred_at-e.occurred_at)<86400000)
      limit 1").bind(event).bind(&draft).bind(raw["reported_subject"].as_str()).fetch_optional(&mut *tx).await?;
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
    decisions::check_sources(tx, key).await?;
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
    if v["action"] == "reconcile" && v["confirmed"] == true {
        // A withdrawn source cannot pass ordinary approval. Acknowledgement
        // changes only the review flag and keeps the accepted record intact.
        let (t,p):(String,String)=sqlx::query_as("select tenant_id,project_id from change_proposals
            where id=$1 and automatic and reconciliation and owner_id is null and tenant_id=any($2)")
            .bind(&key).bind(&a.selected).fetch_one(&mut *tx).await?;
        scope(&mut tx, &a, &t, &p, true).await?;
        let status:Option<String>=sqlx::query_scalar("update change_proposals set reconciliation=false,version=version+1,updated_at=$5
            where id=$1 and project_id=$2 and tenant_id=$3 and version=$4 and automatic and reconciliation and status in ('applied','noop') returning status")
            .bind(&key).bind(&p).bind(&t).bind(v["version"].as_i64()).bind(now()).fetch_optional(&mut *tx).await?;
        let status = status.ok_or_else(|| conflict("Riwayat berubah. Muat ulang."))?;
        audit(
            &mut tx,
            &a,
            Some(&t),
            "proposal",
            &key,
            "reconcile",
            json!({"project_id":p,"version":v["version"]}),
        )
        .await?;
        tx.commit().await?;
        return Ok(Json(json!({"status":status})));
    }
    let (row, current) = locked(&mut tx, &a, &key).await?;
    version(&row, &v)?;
    let action = required(&v, "action", 16)?;
    let status = match action {
        "approve" => apply_locked(&mut tx, &a, &key, &v, row, current, false).await?,
        "edit" | "reject" | "dismiss" | "rebase" => {
            let mut draft = row["draft"].clone();
            if action == "edit" {
                for k in [
                    "kind",
                    "summary",
                    "assignee",
                    "deadline",
                    "deadline_time",
                    "value",
                ] {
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
            if action == "rebase"
                && (row["status"] != "conflict"
                    || v["funnel_revision"] != current["funnel_revision"])
            {
                return Err(conflict("Project berubah. Muat ulang sebelum meninjau."));
            }
            if action == "rebase"
                && matches!(draft["kind"].as_str(), Some("stage" | "funnel_status"))
                && decisions::closed(&current)
                && v["change_closed"] != true
            {
                return Err(conflict("Konfirmasikan perubahan deal yang ditutup."));
            }
            let base = if action == "rebase" {
                &current
            } else {
                &row["baseline"]
            };
            sqlx::query("update change_proposals set draft=$2,status=$3,baseline=$4,
                reviewed_revision=case when $6 then ($4::jsonb->>'funnel_revision')::bigint end,
                related=null,conflict_code=null,reason=case when $3='conflict' then reason end,version=version+1,updated_at=$5 where id=$1")
                .bind(&key).bind(draft).bind(status).bind(base).bind(now()).bind(action=="rebase").execute(&mut *tx).await?;
            audit(
                &mut tx,
                &a,
                row["tenant_id"].as_str(),
                "proposal",
                &key,
                action,
                json!({"project_id":row["project_id"],"version":row["version"],"change_closed":v["change_closed"],"funnel_revision":v["funnel_revision"]}),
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
    apply_locked(tx, a, key, v, row, current, true).await
}

async fn apply_locked(
    tx: &mut PgConnection,
    a: &Actor,
    key: &str,
    v: &Value,
    row: Value,
    current: Value,
    batch: bool,
) -> Result<&'static str, Error> {
    if row["status"] == "conflict" && (row["related"].is_null() || v.get("decision").is_none()) {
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
    let mut related: Option<Vec<Value>> = None;
    let mut reason = None;
    let mut status = "applied";
    let at:i64=sqlx::query_scalar("select min(e.occurred_at) from proposal_evidence pe join source_events e on pe.event_id=e.id where pe.proposal_id=$1")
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
            } else if funnel_conflict(base, &current, at, &row["reviewed_revision"]) {
                status = "conflict";
                reason = Some(
                    "Bukti historis, project berubah, atau deal ditutup. Tinjau keputusan terbaru sebelum melanjutkan.",
                );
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
            let (person, team) = if source == "whatsapp" {
                let person = required(v, "personnel_id", 64)?;
                let team = required(v, "contribution_team", 64)?;
                if !a.can_edit(person) {
                    return Err(Error::forbidden());
                }
                scope(tx, a, team, p, true).await?;
                sqlx::query_scalar::<_,String>("select u.id from personnel u join tenant_members m on m.personnel_id=u.id
                    join tenants t on t.id=m.tenant_id where u.id=$1 and t.id=$2 and t.division in ('tps','ps')
                    and t.status='active' and u.active and m.active for share of m,t for update of u")
                    .bind(person).bind(team).fetch_one(&mut *tx).await?;
                (person, team)
            } else {
                (a.id.as_str(), t)
            };
            input["personnel_id"] = json!(person);
            input["tenant_id"] = json!(team);
            input["project_id"] = json!(p);
            let mut request = v.clone();
            request["batch"] = json!(batch);
            match activities::store(tx, a, input, Some((&row, &request))).await? {
                activities::Outcome::Created(item) => {
                    result = required(&item, "id", 64)?.to_owned()
                }
                activities::Outcome::Linked(id) => {
                    result = id;
                    status = "noop"
                }
                activities::Outcome::Review(options) => related = Some(options),
            }
            if source == "whatsapp" && related.is_none() && v["remember_sender"] == true {
                association::remember(tx, a, key, person).await?;
            }
        }
        "resolution" => {
            result = required(&d, "value", 64)?.to_owned();
            let work:Value=sqlx::query_scalar("select to_jsonb(r) from project_records r where id=$1 and project_id=$2 and tenant_id=$3 and kind in ('action','blocker') for update")
              .bind(&result).bind(p).bind(t).fetch_one(&mut *tx).await?;
            if work["status"] == "resolved" {
                status = "noop"
            } else if base["work"][&result] != work["version"]
                || (at < work["updated_at"].as_i64().unwrap_or(0)
                    && row["reviewed_revision"].is_null())
            {
                status = "conflict";
                reason = Some("Tindak lanjut berubah. Tinjau ulang.");
            } else {
                sqlx::query("update project_records set status='resolved',version=version+1,updated_at=$2 where id=$1").bind(&result).bind(now()).execute(&mut *tx).await?;
            }
        }
        _ => {
            let open = matches!(kind, "action" | "blocker");
            let options = if open {
                decisions::work_matches(tx, &row).await?
            } else {
                vec![]
            };
            use decisions::Choice;
            let selected = decisions::choice(&row, v, &options)?;
            if !options.is_empty() && selected.is_none(){
                related=Some(options);
            } else if let Some((action,target))=selected.filter(|(action,_)|*action!=Choice::New) {
                result=target;
                if action==Choice::Reopen {
                    let changed=sqlx::query("update project_records set status='open',version=version+1,updated_at=$2 where id=$1 and status='resolved'")
                        .bind(&result).bind(now()).execute(&mut *tx).await?;
                    if changed.rows_affected()!=1{return Err(conflict("Item sudah terbuka."))}
                } else {status="noop"}
            } else if !open && let Some(existing)=sqlx::query_scalar::<_,String>(
              "select r.id from project_records r join change_proposals c on c.result_id=r.id
                join proposal_evidence pe on pe.proposal_id=c.id join source_events e on e.id=pe.event_id
                where r.tenant_id=$1 and r.project_id=$2 and r.kind=$3 and radar_text(r.summary)=radar_text($4)
                and (e.occurred_at+25200000)/86400000=($5::bigint+25200000)/86400000 limit 1")
                .bind(t).bind(p).bind(kind).bind(summary).bind(at).fetch_optional(&mut *tx).await? {
                status="noop";result=existing;
            } else {
                result = id();
                sqlx::query("insert into project_records(id,tenant_id,project_id,kind,summary,assignee,deadline,source,status,created_at,updated_at,deadline_time) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11)")
                 .bind(&result).bind(t).bind(p).bind(kind).bind(summary).bind(d["assignee"].as_str()).bind(d["deadline"].as_str())
                 .bind(source).bind(if open{"open"}else{"accepted"}).bind(now()).bind(d["deadline_time"].as_str()).execute(&mut *tx).await?;
            }
        }
    }
    let code = if related.is_some() {
        status = "conflict";
        reason = Some("Kemungkinan duplikat. Tautkan bukti atau konfirmasi item berbeda.");
        Some("possible_duplicate")
    } else if status == "conflict" {
        Some("stale_baseline")
    } else {
        None
    };
    sqlx::query("update change_proposals set status=$2,result_id=$3,reason=$4,updated_at=$5,version=version+1,
       conflict_code=$6,related=$7,related_owner=$8,approved_at=case when $2<>'conflict' then $5 end where id=$1")
       .bind(key).bind(status).bind(if status=="conflict"{None}else{Some(&result)}).bind(reason).bind(now()).bind(code).bind(related.map(Value::from)).bind((kind=="activity").then_some(&a.id)).execute(&mut *tx).await?;
    audit(tx,a,Some(t),"proposal",key,status,json!({"project_id":p,"kind":kind,"personnel_id":v["personnel_id"],"contribution_team":v["contribution_team"],"decision":v["decision"],"result_id":if status=="conflict"{Value::Null}else{json!(result)},"version":row["version"],"baseline":base["funnel_revision"]})).await?;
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
pub(super) async fn record(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    let mut tx = db.begin().await?;
    let (t,p):(String,String)=sqlx::query_as("select tenant_id,project_id from project_records where id=$1 and tenant_id=any($2) and (kind in ('action','blocker') or
       (kind='update' and exists(select from change_proposals c where c.result_id=project_records.id and c.automatic and c.status='applied')))")
        .bind(&key).bind(&a.selected).fetch_one(&mut *tx).await?;
    scope(&mut tx, &a, &t, &p, true).await?;
    let old: Value =
        sqlx::query_scalar("select to_jsonb(r) from project_records r where id=$1 for update")
            .bind(&key)
            .fetch_one(&mut *tx)
            .await?;
    version(&old, &v)?;
    let mut data = old.clone();
    for k in ["summary", "assignee", "deadline", "deadline_time", "status"] {
        if let Some(x) = v.get(k) {
            data[k] = x.clone()
        }
    }
    let status = required(&data, "status", 12)?;
    if old["kind"] == "update" {
        if status != "accepted" || !data["deadline"].is_null() || !data["assignee"].is_null() {
            return Err(Error::bad("Hanya ringkasan perkembangan dapat dikoreksi."));
        }
    } else if !matches!(status, "open" | "resolved") {
        return Err(Error::bad("Status tidak valid."));
    }
    let d = validate(&data)?;
    sqlx::query("update project_records set summary=$2,assignee=$3,deadline=$4,status=$5,deadline_time=$7,version=version+1,updated_at=$6 where id=$1")
      .bind(&key).bind(d["summary"].as_str()).bind(d["assignee"].as_str()).bind(d["deadline"].as_str()).bind(status).bind(now()).bind(d["deadline_time"].as_str()).execute(&mut *tx).await?;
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

/// A follow-up that a person adds directly, outside the review of incoming updates. They are reminded
/// of it from its deadline on.
pub(crate) async fn follow_up(
    tx: &mut PgConnection,
    a: &Actor,
    t: &str,
    p: &str,
    v: &Value,
) -> Result<Value, Error> {
    scope(tx, a, t, p, true).await?;
    let mut input = v.clone();
    input["kind"] = json!("action");
    let d = validate(&input)?;
    required(&d, "deadline", 10)?;
    provenance(tx, "ai").await?;
    // The lock taken by scope() keeps two people from adding the same item at once.
    let known: bool = sqlx::query_scalar(
        "select exists(select from project_records where tenant_id=$1 and project_id=$2 and kind='action' and status='open'
         and radar_text(summary)=radar_text($3) and radar_text(coalesce(assignee,''))=radar_text(coalesce($4,'')) and deadline=$5)",
    )
    .bind(t)
    .bind(p)
    .bind(d["summary"].as_str())
    .bind(d["assignee"].as_str())
    .bind(d["deadline"].as_str())
    .fetch_one(&mut *tx)
    .await?;
    if known {
        return Err(conflict("Tindak lanjut yang sama sudah ada di deal ini."));
    }
    let key = id();
    let row: Value = sqlx::query_scalar(
        "insert into project_records as r(id,tenant_id,project_id,kind,summary,assignee,deadline,deadline_time,source,status,created_by,created_at,updated_at)
         values($1,$2,$3,'action',$4,$5,$6,$7,'ai','open',$8,$9,$9) returning to_jsonb(r)",
    )
    .bind(&key)
    .bind(t)
    .bind(p)
    .bind(d["summary"].as_str())
    .bind(d["assignee"].as_str())
    .bind(d["deadline"].as_str())
    .bind(d["deadline_time"].as_str())
    .bind(&a.id)
    .bind(now())
    .fetch_one(&mut *tx)
    .await?;
    audit(
        tx,
        a,
        Some(t),
        "project_record",
        &key,
        "create",
        json!({"after":row}),
    )
    .await?;
    Ok(row)
}
