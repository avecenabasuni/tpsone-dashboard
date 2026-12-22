//! Suggestions never confer access. Only current project divisions are eligible.
use super::*;

pub(super) async fn directory(tx: &mut PgConnection, project: &str) -> Result<Vec<Value>, Error> {
    Ok(sqlx::query_scalar("select jsonb_build_object('id',u.id,'name',u.full_name,'short',u.short_name,
        'email',u.email,'team',t.id,'label',t.name,'owner',d.owner_id)
        from project_divisions d join tenants t on t.id=d.tenant_id
        join tenant_members m on m.tenant_id=t.id join personnel u on u.id=m.personnel_id
        where d.project_id=$1 and t.status='active' and t.division in ('tps','ps') and u.active and m.active
        order by t.name,u.full_name,u.id").bind(project).fetch_all(tx).await?)
}

fn matches_name(person: &Value, name: &str) -> bool {
    ["name", "short", "email"].iter().any(|k| {
        person[k].as_str().is_some_and(|v| {
            !v.trim().is_empty()
                && v.trim()
                    .eq_ignore_ascii_case(name.trim().trim_start_matches('@'))
        })
    })
}

pub(super) fn speaker_claim(body: &str) -> bool {
    let lower = body.trim().to_lowercase();
    [
        "i completed ",
        "i finished ",
        "saya sudah ",
        "saya telah ",
        "gue sudah ",
        "gue udah ",
        "aku sudah ",
    ]
    .iter()
    .any(|k| lower.starts_with(k))
}

// Only grammatical subjects count. A mention in the object of a sentence is not a performer.
pub(super) fn subject(body: &str) -> Option<&str> {
    let body = match body.split_once(':') {
        Some((tag, rest))
            if matches!(
                tag.trim().to_ascii_lowercase().as_str(),
                "done" | "completed" | "selesai" | "action" | "plan" | "update" | "progress"
            ) =>
        {
            rest.trim()
        }
        _ => body,
    };
    let lower = body.to_ascii_lowercase();
    [
        " sudah ",
        " telah ",
        " udah ",
        " completed ",
        " finished ",
        " akan ",
        " will ",
    ]
    .iter()
    .filter_map(|k| lower.find(k))
    .min()
    .map(|n| body[..n].trim())
}

pub(super) fn claim_line<'a>(body: &'a str, summary: &str) -> &'a str {
    let mut lines = body.lines().filter(|line| line.contains(summary));
    match (lines.next(), lines.next()) {
        (Some(line), None) => line.trim(),
        _ => "",
    }
}

// Separate joint reports into individually reviewable drafts. The subject is
// copied from evidence. No AI-provided personnel ID is ever trusted.
pub(super) fn split_reports(claims: Vec<extract::Claim>, events: &[Value]) -> Vec<extract::Claim> {
    let mut result = vec![];
    for claim in claims {
        let body = events[claim.index]["body"].as_str().unwrap_or("");
        let line = claim_line(body, claim.draft["summary"].as_str().unwrap_or(""));
        if claim.draft["kind"] == "activity"
            && !speaker_claim(line)
            && let Some(names) = subject(line)
        {
            let normalized = names
                .replace(" dan ", ",")
                .replace(" and ", ",")
                .replace(" & ", ",");
            let mut names = normalized
                .split(',')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>();
            names.sort_unstable();
            names.dedup();
            if (1..=6).contains(&names.len()) {
                for name in names {
                    let mut draft = claim.draft.clone();
                    draft["reported_subject"] = json!(name);
                    result.push(extract::Claim {
                        index: claim.index,
                        context: claim.context.clone(),
                        draft,
                    });
                }
                continue;
            }
        }
        result.push(claim);
    }
    result
}

pub(super) async fn enrich(db: &PgPool, a: &Actor, items: &mut [Value]) -> Result<(), Error> {
    let mut tx = db.begin().await?;
    let mut directories = HashMap::new();
    for item in items.iter_mut().filter(|i| {
        i["source"] == "whatsapp" && matches!(i["status"].as_str(), Some("pending" | "conflict"))
    }) {
        let p = required(item, "project_id", 64)?.to_owned();
        if !directories.contains_key(&p) {
            directories.insert(p.clone(), directory(&mut tx, &p).await?);
        }
        let people = &directories[&p];
        let Some(event) = item["evidence"]
            .as_array()
            .and_then(|events| events.iter().find(|e| e["anchor"] == true))
        else {
            continue;
        };
        let sender = event["sender"].as_str().unwrap_or("");
        let full = event["body"].as_str().unwrap_or("").trim();
        let body = claim_line(full, item["summary"].as_str().unwrap_or(""));
        let named = item["reported_subject"].as_str().or_else(|| subject(body));
        let reported = item["reported_subject"].clone();
        let known = event["identity"].as_str();
        let visible = |u: &&Value| {
            a.selected.iter().any(|t| u["team"] == *t)
                && a.can_edit(u["owner"].as_str().unwrap_or(""))
                && a.can_edit(u["id"].as_str().unwrap_or(""))
        };
        let speakers: Vec<_> = people
            .iter()
            .filter(|u| known.map_or_else(|| matches_name(u, sender), |id| u["id"] == id))
            .collect();
        let first_person = speaker_claim(body)
            || [
                "saya akan ",
                "gue akan ",
                "i will ",
                "saya sedang ",
                "i am working on ",
            ]
            .iter()
            .any(|s| body.to_lowercase().starts_with(s));
        let mut matches = if first_person {
            speakers.clone()
        } else {
            people
                .iter()
                .filter(|u| named.is_some_and(|name| matches_name(u, name)))
                .collect()
        };
        let choice = |u: &Value| json!({"personnel_id":u["id"],"tenant_id":u["team"],"label":format!("{} · {}",u["name"].as_str().unwrap(),u["label"].as_str().unwrap())});
        let remember = a.admin
            && known.is_none()
            && event["can_bind"] == true
            && !full.contains('\n')
            && speaker_claim(body)
            && !sender.is_empty()
            && sender != "unknown";
        let speaker = if let [u] = speakers.as_slice()
            && visible(u)
        {
            choice(u)
        } else {
            Value::Null
        };
        let suggested = if matches.len() == 1 && visible(&matches[0]) {
            choice(matches.remove(0))
        } else {
            Value::Null
        };
        item["reported_contributor"] = reported;
        item["speaker"] = speaker;
        item["suggested"] = suggested;
        item["remember_allowed"] = json!(remember);
        if item["kind"] == "activity" {
            item["contributors"] = json!(
                people
                    .iter()
                    .filter(visible)
                    .map(choice)
                    .collect::<Vec<_>>()
            );
        }
    }
    for item in items {
        item.as_object_mut().unwrap().remove("reported_subject");
        if let Some(events) = item["evidence"].as_array_mut() {
            for e in events {
                let event = e.as_object_mut().unwrap();
                for k in ["identity", "can_bind", "anchor"] {
                    event.remove(k);
                }
            }
        }
    }
    tx.commit().await?;
    Ok(())
}

pub(super) async fn remember(
    tx: &mut PgConnection,
    a: &Actor,
    key: &str,
    person: &str,
) -> Result<(), Error> {
    if !a.admin {
        return Err(Error::forbidden());
    }
    let (account,sender,body):(String,String,String)=sqlx::query_as(
        "select e.account_scope,e.sender,e.body from source_events e join proposal_evidence pe on pe.event_id=e.id
         join change_proposals c on c.id=pe.proposal_id where c.id=$1 and e.id=c.extraction->>'anchor'
         and e.source='whatsapp' and e.sender_verifiable and e.state='processed' and e.sender not in ('','unknown') for share of e")
        .bind(key).fetch_one(&mut *tx).await?;
    if body.contains('\n') || !speaker_claim(&body) {
        return Err(Error::bad("Pengirim bukan pelaksana yang dikonfirmasi."));
    }
    let result=sqlx::query("insert into whatsapp_identities(account_scope,sender,personnel_id,confirmed_by,confirmed_at)
        values($1,$2,$3,$4,$5) on conflict(account_scope,sender) do update set confirmed_at=$5,confirmed_by=$4
        where whatsapp_identities.personnel_id=$3")
        .bind(account).bind(sender).bind(person).bind(&a.id).bind(now()).execute(tx).await?;
    if result.rows_affected() != 1 {
        return Err(conflict("Identitas pengirim sudah berubah."));
    }
    Ok(())
}
