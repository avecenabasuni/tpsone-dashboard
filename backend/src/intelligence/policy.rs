//! Assisted processing is a narrow delegation to the current division owner.
//! No model response can supply identity, authorization, routine or review choice.
use super::*;
use extract::Claim;
use sqlx::Connection;

#[derive(serde::Deserialize)]
struct Schedule {
    mode: String,
    interval_minutes: i32,
    window_minutes: i32,
}

fn sensitive(text: &str) -> bool {
    let lower = text.to_lowercase();
    !text.chars().all(|c| c.is_alphabetic() || c == ' ')
        || lower.split_whitespace().any(|w| {
            matches!(
                w,
                "not"
                    | "no"
                    | "never"
                    | "cancel"
                    | "cancelled"
                    | "batal"
                    | "belum"
                    | "tidak"
                    | "jangan"
                    | "maybe"
                    | "mungkin"
                    | "yesterday"
                    | "kemarin"
                    | "besok"
                    | "tomorrow"
                    | "deadline"
                    | "due"
                    | "owner"
                    | "pic"
                    | "pemilik"
                    | "assign"
                    | "reassign"
                    | "project"
                    | "proyek"
                    | "deal"
                    | "funnel"
                    | "stage"
                    | "won"
                    | "lost"
                    | "dropped"
                    | "reopen"
                    | "resolved"
                    | "closed"
                    | "harga"
                    | "anggaran"
                    | "nilai"
                    | "rp"
                    | "idr"
                    | "usd"
                    | "budget"
                    | "price"
                    | "amount"
                    | "financial"
                    | "revenue"
                    | "payment"
            )
        })
}

pub(super) async fn configure(
    tx: &mut PgConnection,
    a: &Actor,
    t: &str,
    v: &Value,
) -> Result<(), Error> {
    if v["action"] == "configure" {
        let schedule: Schedule = serde_json::from_value(v.clone())
            .map_err(|_| Error::bad("Pengaturan tidak lengkap."))?;
        if !matches!(schedule.mode.as_str(), "shadow" | "assisted")
            || !(15..=30).contains(&schedule.interval_minutes)
            || !(5..=120).contains(&schedule.window_minutes)
            || (schedule.mode == "assisted" && v["confirmed"] != true)
        {
            return Err(Error::bad(
                "Periksa interval, jendela konteks dan konfirmasi Assisted.",
            ));
        }
        if schedule.mode == "assisted" && !sqlx::query_scalar::<_,bool>(
            "select exists(select from change_proposals p join proposal_evidence pe on pe.proposal_id=p.id
             join source_events e on e.id=pe.event_id join project_sources s on s.group_id=e.conversation
             and s.tenant_id=e.tenant_id and s.project_id=e.project_id and s.provider=e.source
             join integration_connections c on c.provider=s.provider
             where p.source='whatsapp' and p.processing_mode='shadow' and p.status in ('applied','noop')
             and not p.reconciliation and e.state='processed' and e.sender_verifiable and e.ingested_at>=c.activated_at
             and e.account_scope=radar_wa_scope($1) and s.account_scope=radar_wa_scope($1) and s.enabled and s.tenant_id=any($2))")
             .bind(whatsapp::account_scope()).bind(&a.selected).fetch_one(&mut *tx).await? {
            return Err(conflict("Validasi dan setujui satu draf WhatsApp sejak aktivasi terakhir terlebih dahulu."));
        }
        sqlx::query("update integration_connections set processing_mode=$1,interval_minutes=$2,window_minutes=$3,configured_by=$4
            where provider='whatsapp'")
            .bind(schedule.mode).bind(schedule.interval_minutes).bind(schedule.window_minutes).bind(&a.id).execute(tx).await?;
        return Ok(());
    }
    let g = required(v, "group_id", 100)?;
    let p = required(v, "project_id", 64)?;
    let owner = required(v, "owner_id", 64)?;
    let entries = v["routines"]
        .as_array()
        .filter(|r| r.len() <= 30)
        .ok_or(Error::bad("Maksimal 30 rutinitas."))?;
    let sender = if entries.is_empty() {
        None
    } else {
        Some(required(v, "sender", 120)?)
    };
    for entry in entries {
        if !matches!(
            entry["kind"].as_str(),
            Some("activity" | "update" | "action" | "blocker")
        ) || sensitive(required(entry, "summary", 120)?)
        {
            return Err(Error::bad(
                "Rutinitas harus berupa teks operasional sederhana tanpa angka, tenggat atau perubahan komersial.",
            ));
        }
    }
    scope(tx, a, t, p, true).await?;
    let result=sqlx::query("update project_sources s set routine_sender=$4,routine_owner=$5,routines=$6,approved_by=$7,approved_at=$8
      where s.tenant_id=$1 and s.group_id=$2 and s.project_id=$3 and s.enabled and s.account_scope=radar_wa_scope($9) and s.provider='whatsapp'
        and exists(select from project_divisions d join tenant_members m on m.personnel_id=d.owner_id and m.tenant_id=d.tenant_id
        join personnel u on u.id=d.owner_id where d.tenant_id=$1 and d.project_id=$3 and d.owner_id=$5 and m.active and u.active)")
        .bind(t).bind(g).bind(p).bind(sender).bind(owner).bind(&v["routines"]).bind(&a.id).bind(now())
        .bind(whatsapp::account_scope()).execute(tx).await?;
    if result.rows_affected() != 1 {
        return Err(conflict("Periksa grup dan pemilik project aktif."));
    }
    Ok(())
}

pub(super) async fn load(
    tx: &mut PgConnection,
    t: &str,
    p: &str,
    g: &str,
) -> Result<Option<Value>, Error> {
    Ok(sqlx::query_scalar("select jsonb_build_object('tenant',s.tenant_id,'project',s.project_id,'group',s.group_id,
      'mode',c.processing_mode,'revision',c.policy_revision,'sender',s.routine_sender,'owner',s.routine_owner,
      'identity',radar_wa_identity(s.account_scope,s.routine_sender),
      'routines',s.routines,'configured_by',c.configured_by,'approved_by',s.approved_by)
      from project_sources s join integration_connections c using(provider)
      where s.tenant_id=$1 and s.project_id=$2 and s.group_id=$3 and s.provider='whatsapp'
      and s.account_scope=radar_wa_scope($4) and s.enabled and c.status='enabled'
      and exists(select from tenants t where t.id=s.tenant_id and t.status='active' and t.division in ('tps','ps')) for share of s,c")
      .bind(t).bind(p).bind(g).bind(whatsapp::account_scope()).fetch_optional(tx).await?)
}

// The worker acts with self-only rights. Both admin grants and current team
// membership are rechecked under lock. Losing any grant falls back to review.
async fn authorized(tx: &mut PgConnection, c: &Value) -> Result<Option<Actor>, Error> {
    let t = required(c, "tenant", 64)?;
    let actor:Option<Value>=sqlx::query_scalar("select to_jsonb(u) from personnel u
      join tenant_members m on m.personnel_id=u.id and m.tenant_id=$1
      join tenants t on t.id=m.tenant_id join project_divisions d on d.owner_id=u.id and d.tenant_id=m.tenant_id
      join personnel a on a.id=$4 join personnel b on b.id=$5
      where d.project_id=$2 and u.id=$3 and u.active and m.active and t.status='active'
      and t.division in ('tps','ps') and a.active and a.role='admin' and b.active and b.role='admin' for share of m,d,t,a,b for update of u")
      .bind(t).bind(c["project"].as_str()).bind(c["owner"].as_str()).bind(c["configured_by"].as_str())
      .bind(c["approved_by"].as_str()).fetch_optional(tx).await?;
    let Some(person) = actor else { return Ok(None) };
    let id = required(&person, "id", 64)?.to_owned();
    Ok(Some(Actor {
        id: id.clone(),
        user: person["user_id"].as_str().unwrap_or_default().into(),
        admin: false,
        selected: vec![t.to_owned()],
        reach: vec![id],
        subs: vec![],
        access: vec![],
        person: json!({"role":"staff"}),
    }))
}

fn routine(c: &Value, e: &Value, d: &Value) -> bool {
    let Some(body) = e["body"].as_str() else {
        return false;
    };
    let Some(raw) = extract::tagged(body, 0) else {
        return false;
    };
    let summary = d["summary"].as_str().unwrap_or_default();
    raw["kind"] == d["kind"]
        && raw["summary"] == d["summary"]
        && !body.contains('\n')
        && d["assignee"].is_null()
        && d["deadline"].is_null()
        && !sensitive(summary)
        && c["routines"].as_array().is_some_and(|items| {
            items.iter().any(|r| {
                r["kind"] == d["kind"]
                    && r["summary"]
                        .as_str()
                        .is_some_and(|s| s.trim().eq_ignore_ascii_case(summary))
            })
        })
}

async fn classify(
    tx: &mut PgConnection,
    c: &Value,
    current: &Value,
    e: &Value,
    d: &Value,
) -> Result<&'static str, Error> {
    let kind = required(d, "kind", 32)?;
    let text = required(d, "summary", 2000)?;
    let t = c["tenant"].as_str();
    let p = c["project"].as_str();
    if matches!(kind, "stage" | "funnel_status") {
        if (kind == "stage"
            && current["stages"]
                .as_array()
                .is_some_and(|s| s.contains(&d["value"])))
            || current["funnel_status"] == d["value"]
        {
            return Ok("duplicate");
        }
        return Ok(
            if decisions::closed(current)
                || e["baseline"]["funnel_revision"] != current["funnel_revision"]
            {
                "contradiction"
            } else {
                "funnel"
            },
        );
    }
    if kind == "resolution" {
        return Ok("resolution");
    }
    let occurred = e["occurred_at"].as_i64().unwrap_or_default();
    if occurred < current["decision_at"].as_i64().unwrap_or_default()
        || now() - occurred > 3_600_000
        || (occurred + 25_200_000) / 86_400_000 != (now() + 25_200_000) / 86_400_000
    {
        return Ok("historical");
    }
    if decisions::closed(current)
        || e["baseline"]["customer_id"] != current["customer_id"]
        || e["baseline"]["funnel_revision"] != current["funnel_revision"]
    {
        return Ok("contradiction");
    }
    let related:Option<String>=sqlx::query_scalar("select case when r.status='resolved' then 'contradiction'
        when r.kind=$4 and radar_text(r.summary)=radar_text($3) and r.version=1 and r.assignee is null and r.deadline is null then 'duplicate'
        else 'work_change' end from project_records r where r.project_id=$1 and r.tenant_id=$2 and r.kind in ('action','blocker')
        and (radar_similar(r.summary,$3) or exists(select from work_aliases w where w.record_id=r.id and radar_similar(w.summary,$3)))
        order by (r.status='resolved') desc,r.version desc limit 1")
        .bind(p).bind(t).bind(text).bind(kind).fetch_optional(&mut *tx).await?;
    if let Some(found) = related {
        return Ok(match found.as_str() {
            "duplicate" => "duplicate",
            "contradiction" => "contradiction",
            _ => "work_change",
        });
    }
    if kind == "update" {
        let previous:Option<i64>=sqlx::query_scalar("select max(r.version) from project_records r
           where r.project_id=$1 and r.tenant_id=$2 and r.kind='update' and
           (radar_similar(r.summary,$3) or exists(select from work_aliases w where w.record_id=r.id and radar_similar(w.summary,$3)))
           and (r.created_at+25200000)/86400000=($4::bigint+25200000)/86400000")
            .bind(p).bind(t).bind(text).bind(occurred).fetch_one(&mut *tx).await?;
        if let Some(v) = previous {
            return Ok(if v > 1 { "work_change" } else { "duplicate" });
        }
    }
    if kind == "activity" {
        let existing: bool = sqlx::query_scalar(
            "select exists(select from activities a where a.project_id=$1 and a.tenant_id=$2
            and a.date=$3 and radar_similar(a.summary,$4))",
        )
        .bind(p)
        .bind(t)
        .bind(d["value"].as_str())
        .bind(text)
        .fetch_one(&mut *tx)
        .await?;
        if existing {
            return Ok("duplicate");
        }
    }
    Ok(match kind {
        "activity" => "activity",
        "action" => "action",
        "blocker" => "blocker",
        "update" => "progress",
        _ => "review",
    })
}

// Repeat discussion is evidence, not a new task. Only attach to an unchanged
// record produced under this same grant. Approximate text matches never qualify.
async fn recurring(
    tx: &mut PgConnection,
    c: &Value,
    a: &Actor,
    key: &str,
    d: &Value,
    at: i64,
) -> Result<bool, Error> {
    let ids:Vec<String>=sqlx::query_scalar("select distinct old.result_id from change_proposals old
        join proposal_evidence pe on pe.proposal_id=old.id join source_events e on e.id=pe.event_id
        where old.project_id=$1 and old.tenant_id=$2 and old.applied_by=$3 and old.policy_revision=$4
        and old.automatic and old.status='applied' and not old.reconciliation
        and old.draft->>'kind'=$5 and radar_text(old.draft->>'summary')=radar_text($6)
        and e.conversation=$7 and e.sender=$8 and e.state in ('processing','processed')
        and (e.occurred_at+25200000)/86400000=($9::bigint+25200000)/86400000")
        .bind(c["project"].as_str()).bind(c["tenant"].as_str()).bind(&a.id).bind(c["revision"].as_i64())
        .bind(d["kind"].as_str()).bind(d["summary"].as_str()).bind(c["group"].as_str()).bind(c["sender"].as_str())
        .bind(at).fetch_all(&mut *tx).await?;
    let [id] = ids.as_slice() else {
        return Ok(false);
    };
    let activity = d["kind"] == "activity";
    let sql = if activity {
        "select id from activities where id=$1 and project_id=$2 and tenant_id=$3 and review_revision=1 for update"
    } else {
        "select id from project_records where id=$1 and project_id=$2 and tenant_id=$3 and status in ('open','accepted') and version=1 for update"
    };
    if sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(id)
        .bind(c["project"].as_str())
        .bind(c["tenant"].as_str())
        .fetch_optional(&mut *tx)
        .await?
        .is_none()
    {
        return Ok(false);
    }
    if activity {
        sqlx::query("insert into activity_evidence(activity_id,event_id) select $1,event_id from proposal_evidence where proposal_id=$2 on conflict do nothing")
          .bind(id).bind(key).execute(&mut *tx).await?;
    }
    sqlx::query(
        "update change_proposals set status='noop',automatic=true,applied_by=$2,result_id=$3,
        approved_at=$4,updated_at=$4,version=version+1 where id=$1",
    )
    .bind(key)
    .bind(&a.id)
    .bind(id)
    .bind(now())
    .execute(&mut *tx)
    .await?;
    provenance(tx, "whatsapp").await?;
    audit(
        tx,
        a,
        c["tenant"].as_str(),
        "proposal",
        key,
        "noop",
        json!({"result_id":id,"decision":"attach","automatic":true,"revision":c["revision"]}),
    )
    .await?;
    Ok(true)
}

fn normalized_words(text: &str) -> String {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

fn correction(text: &str) -> bool {
    let padded = format!(" {text} ");
    [
        "cancel",
        "cancelled",
        "canceled",
        "batal",
        "dibatalkan",
        "batalkan",
        "tidak jadi",
        "jangan",
        "belum",
        "blm",
        "ralat",
        "ga jadi",
        "gak jadi",
        "ga ikut",
        "cuma join",
        "not done",
        "not completed",
        "not finished",
        "correction",
        "koreksi",
        "instead",
        "wrong project",
        "salah grup",
    ]
    .iter()
    .any(|term| padded.contains(&format!(" {term} ")))
}

fn topic(text: &str) -> Vec<&str> {
    text.split_whitespace()
        .filter(|w| {
            !matches!(
                *w,
                "i" | "saya"
                    | "gue"
                    | "aku"
                    | "sudah"
                    | "udah"
                    | "telah"
                    | "selesai"
                    | "done"
                    | "completed"
                    | "finished"
                    | "activity"
                    | "action"
                    | "update"
                    | "blocker"
                    | "progress"
                    | "cancel"
                    | "cancelled"
                    | "canceled"
                    | "batal"
                    | "dibatalkan"
                    | "batalkan"
                    | "tidak"
                    | "jadi"
                    | "jangan"
                    | "belum"
                    | "blm"
                    | "ralat"
                    | "eh"
                    | "review"
                    | "cek"
                    | "test"
                    | "not"
                    | "correction"
                    | "koreksi"
                    | "instead"
                    | "wrong"
                    | "project"
                    | "salah"
                    | "grup"
                    | "yang"
                    | "itu"
                    | "tadi"
                    | "the"
                    | "is"
                    | "ya"
                    | "masih"
                    | "dan"
                    | "and"
                    | "untuk"
                    | "for"
                    | "di"
                    | "on"
                    | "ini"
                    | "please"
                    | "tolong"
            )
        })
        .collect()
}

// A correction can be an untagged follow-up. Keep explicit evidence links,
// match named work across speakers, and scope bare retractions to the preceding
// message or the speaker's most recent message. Never taint an entire window.
pub(super) fn correction_index(events: &[Value], claim: &Claim) -> Option<usize> {
    let anchor = &events[claim.index];
    let summary = claim.draft["summary"].as_str().unwrap_or("");
    let original = anchor["body"].as_str().unwrap_or("");
    let line = association::claim_line(original, summary);
    let subject = association::subject(line).map(normalized_words);
    let normalized = normalized_words(summary);
    let work = topic(&normalized);
    for (i, event) in events.iter().enumerate() {
        let body = event["body"].as_str().unwrap_or("");
        for raw in body.lines() {
            let text = normalized_words(raw);
            if !correction(&text) {
                continue;
            }
            if claim.context.contains(&i)
                || (i == claim.index && (line.is_empty() || line == raw.trim()))
            {
                return Some(i);
            }
            // First-person statements by different people refer to different work.
            if association::speaker_claim(line)
                && event["sender"] != anchor["sender"]
                && matches!(
                    text.split_whitespace().next(),
                    Some("i" | "saya" | "aku" | "gue")
                )
            {
                continue;
            }
            let terms = topic(&text);
            let follow_up = text.starts_with("eh ralat")
                || text.starts_with("ralat ")
                || text.starts_with("eh blm")
                || text.starts_with("eh bentar") && text.contains("cuma join");
            let related = terms.is_empty()
                || (follow_up
                    && (event["sender"] == anchor["sender"] || text.contains("cuma join")));
            if related
                && (i == claim.index
                    || i == claim.index + 1
                    || (i > claim.index
                        && event["sender"] == anchor["sender"]
                        && !events[claim.index + 1..i]
                            .iter()
                            .any(|e| e["sender"] == anchor["sender"])))
            {
                return Some(i);
            }
            if terms.iter().any(|word| {
                work.contains(word)
                    && !subject
                        .as_ref()
                        .is_some_and(|s| s.split_whitespace().any(|w| w == *word))
            }) {
                return Some(i);
            }
        }
    }
    None
}

// A correction can arrive after the first processing slice. Keep committed
// work, but surface the new evidence and invalidate stale review versions.
pub(super) async fn late_corrections(tx: &mut PgConnection, events: &[Value]) -> Result<(), Error> {
    if !events.iter().any(|e| {
        e["new"] == true && correction(&normalized_words(e["body"].as_str().unwrap_or("")))
    }) {
        return Ok(());
    }
    let previous: Vec<_> = events
        .iter()
        .filter(|e| e["new"] == false)
        .filter_map(|e| e["id"].as_str())
        .collect();
    if previous.is_empty() {
        return Ok(());
    }
    let rows:Vec<(String,String,Value)>=sqlx::query_as(
        "select c.id,e.id,c.draft from change_proposals c join proposal_evidence pe on pe.proposal_id=c.id
        join source_events e on e.id=pe.event_id where e.id=any($1) and c.extraction->>'anchor'=e.id
        and c.source='whatsapp' and (c.status in ('pending','conflict') or (c.automatic and c.status in ('applied','noop')))
        order by c.id for update of c").bind(&previous).fetch_all(&mut *tx).await?;
    for (key, anchor, draft) in rows {
        let Some(index) = events.iter().position(|e| e["id"] == anchor) else {
            continue;
        };
        let claim = Claim {
            index,
            draft,
            context: vec![],
        };
        let Some(j) = correction_index(events, &claim) else {
            continue;
        };
        if j <= index || events[j]["new"] != true {
            continue;
        }
        let added=sqlx::query("insert into proposal_evidence(proposal_id,event_id) values($1,$2) on conflict do nothing")
            .bind(&key).bind(events[j]["id"].as_str()).execute(&mut *tx).await?;
        if added.rows_affected() == 1 {
            sqlx::query("update change_proposals set version=version+1,updated_at=$2,classification='contradiction',
            review_reason='contradiction',reason='Ada ralat baru. Periksa bukti dan pelaksana.',
            extraction=extraction||jsonb_build_object('contextual',true),related=null,
            reconciliation=reconciliation or automatic,
            status=case when status='pending' then 'conflict' else status end where id=$1")
            .bind(key).bind(now()).execute(&mut *tx).await?;
        }
    }
    Ok(())
}

pub(super) struct Batch<'a> {
    pub id: &'a str,
    pub project: &'a Value,
    pub events: &'a [Value],
    pub claims: &'a [Claim],
}

pub(super) async fn publish(
    tx: &mut PgConnection,
    c: &Value,
    Batch {
        id: batch,
        project: current,
        events,
        claims,
    }: Batch<'_>,
    claim: &Claim,
    ids: &[String],
) -> Result<(), Error> {
    let e = &events[claim.index];
    let d = &claim.draft;
    let mut category = classify(tx, c, current, e, d).await?;
    let opposite = claims.iter().any(|other| {
        other.draft["kind"] != d["kind"]
            && (other.draft["summary"] == d["summary"]
                || (other.draft["kind"] == "resolution" && other.context.contains(&claim.index)))
    });
    if opposite || d["corrected"] == true {
        category = "contradiction";
    }
    if c["project_conflict"] == true {
        category = "project_conflict";
    }
    let mut extraction = d.clone();
    extraction["anchor"] = json!(ids[0]);
    extraction["contextual"] = json!(!claim.context.is_empty());
    let key = propose(tx, &ids[0], ids, &extraction).await?;
    let mode = if c["mode"] == "assisted"
        && e["captured_mode"] == "assisted"
        && c["revision"] == e["policy_revision"]
    {
        "assisted"
    } else {
        "shadow"
    };
    let reason = if mode == "shadow" {
        Some("shadow")
    } else if !matches!(
        category,
        "activity" | "progress" | "action" | "blocker" | "duplicate"
    ) {
        Some(category)
    } else if c["owner"].is_null()
        || c["sender"] != e["sender"]
        || e["sender"] == "unknown"
        || (!e["identity"].is_null() && e["identity"] != c["owner"])
        || (!c["identity"].is_null() && c["identity"] != c["owner"])
    {
        Some("sender")
    } else if (d["kind"] == "activity"
        && !association::speaker_claim(e["body"].as_str().unwrap_or("")))
        || !claim.context.is_empty()
        || e["revision"] != 0
        || e["occurred_at"].as_i64() > e["ingested_at"].as_i64()
        || e["baseline"]["revision"] != current["revision"]
        || !routine(c, e, d)
    {
        Some("unverified")
    } else {
        None
    };
    let version: i64 = sqlx::query_scalar(
        "update change_proposals set processing_mode=$2,classification=$3,review_reason=$4,
        batch_id=$5,policy_revision=$6 where id=$1 returning version",
    )
    .bind(&key)
    .bind(mode)
    .bind(category)
    .bind(reason)
    .bind(batch)
    .bind(e["policy_revision"].as_i64())
    .fetch_one(&mut *tx)
    .await?;
    if reason.is_some() || version != 1 {
        return Ok(());
    }
    let Some(a) = authorized(tx, c).await? else {
        sqlx::query("update change_proposals set review_reason='sender' where id=$1")
            .bind(&key)
            .execute(tx)
            .await?;
        return Ok(());
    };
    if category == "duplicate" {
        scope(
            tx,
            &a,
            required(c, "tenant", 64)?,
            required(c, "project", 64)?,
            true,
        )
        .await?;
        decisions::check_sources(tx, &key).await?;
        if !recurring(
            tx,
            c,
            &a,
            &key,
            d,
            e["occurred_at"].as_i64().unwrap_or_default(),
        )
        .await?
        {
            sqlx::query("update change_proposals set review_reason='duplicate' where id=$1")
                .bind(&key)
                .execute(tx)
                .await?;
        }
        return Ok(());
    }
    // A domain validation failure is an exception for a reviewer, never a
    // partially committed batch. The approval service retains its own checks.
    let mut save = tx.begin().await?;
    match review::apply(
        &mut save,
        &a,
        &key,
        &json!({"personnel_id":a.id,"contribution_team":c["tenant"]}),
    )
    .await
    {
        Ok(status) => {
            let applied = matches!(status, "applied" | "noop");
            sqlx::query("update change_proposals set automatic=$2,applied_by=$3,review_reason=case when $2 then null else 'work_change' end where id=$1")
                .bind(&key).bind(applied).bind(applied.then_some(&a.id)).execute(&mut *save).await?;
            audit(&mut save,&a,c["tenant"].as_str(),"proposal",&key,"policy",json!({"batch":batch,"revision":c["revision"],"status":status,"authorized_by":c["configured_by"],"routine_by":c["approved_by"]})).await?;
            save.commit().await?;
        }
        Err(_) => {
            save.rollback().await?;
            sqlx::query("update change_proposals set review_reason='validation' where id=$1")
                .bind(&key)
                .execute(tx)
                .await?;
        }
    }
    Ok(())
}
