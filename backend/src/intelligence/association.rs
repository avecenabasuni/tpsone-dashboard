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
    if extract::completed_reset(body) {
        return true;
    }
    let lower = body.trim().to_lowercase();
    [
        "i completed ",
        "i finished ",
        "saya sudah ",
        "saya telah ",
        "gue sudah ",
        "gue udah ",
        "gua udah ",
        "gue udh ",
        "gua udh ",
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
    let body = body
        .rsplit_once(',')
        .filter(|(intro, _)| intro.to_lowercase().contains("titip update"))
        .map_or(body, |(_, fact)| fact.trim());
    let lower = body.to_ascii_lowercase();
    [
        " sudah ",
        " telah ",
        " udah ",
        " udh ",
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
pub(super) fn split_reports(
    mut claims: Vec<extract::Claim>,
    events: &[Value],
) -> Vec<extract::Claim> {
    let mut result = vec![];
    let mut clarifications = Vec::new();
    // Models sometimes omit a corrected joint report or downgrade it to an
    // update. Reuse the same evidence validator before resolving its actors.
    for (i, pair) in events.windows(2).enumerate() {
        let body = pair[0]["body"].as_str().unwrap_or("");
        let reply = pair[1]["body"].as_str().unwrap_or("");
        if pair[0]["new"] != true
            || body.contains('\n')
            || !reply.contains("cuma join")
            || !subject(body).is_some_and(|s| s.contains(" dan ") || s.contains(" & "))
            || ![
                "gue sama ",
                "gua sama ",
                "aku sama ",
                "saya dan ",
                "gue dan ",
            ]
            .iter()
            .any(|phrase| reply.contains(phrase))
        {
            continue;
        }
        if let Some(raw) = extract::tagged(body, i)
            && let Some(mut draft) = extract::ground(raw, &pair[0], "rules")
            && draft["kind"] == "activity"
        {
            let mut context = vec![i + 1];
            claims.retain(|c| {
                if c.index != i || !matches!(c.draft["kind"].as_str(), Some("update" | "activity"))
                {
                    return true;
                }
                for j in &c.context {
                    if !context.contains(j) {
                        context.push(*j);
                    }
                }
                false
            });
            draft["corrected"] = json!(true);
            draft["assignee"] = json!(subject(body));
            claims.push(extract::Claim {
                index: i,
                context,
                draft,
            });
        }
    }
    // A reply that execution has not started is evidence on the preceding
    // named instruction, even when the model emitted only the reply.
    for (i, pair) in events.windows(2).enumerate() {
        let body = pair[0]["body"].as_str().unwrap_or("");
        let Some(speaker) = pair[1]["speaker_name"].as_str() else {
            continue;
        };
        if pair[0]["new"] != true || body.contains('\n') || !non_execution(&pair[1]) {
            continue;
        }
        let Some((name, _)) = body.split_once(" nanti lanjut ") else {
            continue;
        };
        let name = name
            .rsplit(['.', ',', '!'])
            .next()
            .unwrap_or("")
            .trim()
            .trim_start_matches('@');
        if !name.eq_ignore_ascii_case(speaker) {
            continue;
        }
        let raw = json!({"kind":"action","summary":body,"assignee":name});
        if let Some(draft) = extract::ground(raw, &pair[0], "rules") {
            claims.retain(|c| {
                c.index != i || !matches!(c.draft["kind"].as_str(), Some("update" | "action"))
            });
            claims.push(extract::Claim {
                index: i,
                context: vec![i + 1],
                draft,
            });
        }
    }
    claims.sort_by_key(|c| c.index);
    // If both versions were extracted, keep the correction as the visible
    // quote and attach the original as evidence, never two opposing updates.
    let mut superseded = Vec::new();
    for c in &claims {
        if !matches!(c.draft["kind"].as_str(), Some("activity" | "update")) {
            continue;
        }
        let current = &events[c.index];
        let original = current["body"].as_str().unwrap_or("");
        if original.contains('\n')
            || !extract::tagged(original, c.index).is_some_and(|d| d["kind"] == "activity")
        {
            continue;
        }
        if let Some(j) = policy::correction_index(events, c)
            && j > c.index
            && events[j]["sender"] == current["sender"]
            && let Some(body) = events[j]["body"].as_str()
            && !body.contains('\n')
            && retraction(body)
            && claims.iter().any(|other| {
                other.index == j
                    && matches!(other.draft["kind"].as_str(), Some("update" | "blocker"))
            })
        {
            superseded.push((c.index, j));
        }
    }
    for mut claim in claims {
        if superseded.iter().any(|&(i, _)| i == claim.index)
            && matches!(claim.draft["kind"].as_str(), Some("activity" | "update"))
        {
            continue;
        }
        for &(i, j) in &superseded {
            if claim.index == j && !claim.context.contains(&i) {
                claim.context.push(i);
            }
        }
        // Keep the corrective message visible to reviewers even when it has no
        // standalone extractable fact. A contextual proposal cannot auto-apply.
        if let Some(j) = policy::correction_index(events, &claim) {
            claim.draft["corrected"] = json!(true);
            if j != claim.index && !claim.context.contains(&j) {
                claim.context.push(j);
            }
        }
        // A subsequent explicit retraction is evidence, not a second progress
        // record or a completed activity. Preserve the original quote for review.
        if claim.draft["kind"] == "activity" {
            for &j in &claim.context {
                if j <= claim.index || events[j]["sender"] != events[claim.index]["sender"] {
                    continue;
                }
                let correction = events[j]["body"]
                    .as_str()
                    .unwrap_or("")
                    .trim()
                    .to_lowercase();
                if retraction(&correction) {
                    claim.draft["kind"] = json!("update");
                    claim.draft["value"] = Value::Null;
                    claim.draft["assignee"] = Value::Null;
                    claim.draft["corrected"] = json!(true);
                }
            }
        }
        if claim.draft["kind"] == "action"
            && let Some(next) = events.get(claim.index + 1)
            && let Some(speaker) = next["speaker_name"].as_str()
            && claim.draft["assignee"]
                .as_str()
                .is_some_and(|a| a.eq_ignore_ascii_case(speaker))
            && non_execution(next)
        {
            if !claim.context.contains(&(claim.index + 1)) {
                claim.context.push(claim.index + 1);
            }
            clarifications.push(claim.index + 1);
        }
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
            // A participant explicitly correcting a joint report can supply
            // their own name and one partner. Never infer a silent attendee.
            if names.len() > 1
                && let Some(next) = events.get(claim.index + 1)
                && let Some(sender) = next["speaker_name"]
                    .as_str()
                    .or_else(|| next["sender"].as_str())
                && names.iter().any(|n| n.eq_ignore_ascii_case(sender))
                && let Some(reply) = next["body"].as_str()
                && let Some(tail) = [
                    "gue sama ",
                    "gua sama ",
                    "aku sama ",
                    "saya dan ",
                    "gue dan ",
                ]
                .iter()
                .find_map(|intro| reply.split_once(intro).map(|(_, tail)| tail))
                && let Some((partner, observer)) = tail.split_once(',')
                && [
                    "cuma join",
                    "hanya ikut meeting",
                    "cuma nyimak",
                    "ga ikut",
                    "tidak ikut",
                ]
                .iter()
                .any(|phrase| observer.contains(phrase))
                && names.iter().any(|n| {
                    observer
                        .trim()
                        .strip_prefix(n)
                        .is_some_and(|rest| rest.starts_with(' '))
                        && !n.eq_ignore_ascii_case(sender)
                })
                && !partner.trim().is_empty()
                && partner.chars().all(|c| c.is_alphabetic() || c == ' ')
            {
                names = vec![sender, partner.trim()];
                // Fold attribution-only messages into the evidence on each activity.
                if observer
                    .trim()
                    .split_once(' ')
                    .is_some_and(|(_, rest)| spectator(rest))
                    && !reply.contains([';', '\n'])
                {
                    clarifications.push(claim.index + 1);
                    if let Some(reply) = events.get(claim.index + 2)
                        && spectator(reply["body"].as_str().unwrap_or(""))
                    {
                        clarifications.push(claim.index + 2);
                        if !claim.context.contains(&(claim.index + 2)) {
                            claim.context.push(claim.index + 2);
                        }
                    }
                }
                claim.draft["corrected"] = json!(true);
                if !claim.context.contains(&(claim.index + 1)) {
                    claim.context.push(claim.index + 1);
                }
            }
            names.sort_unstable();
            names.dedup();
            if (1..=6).contains(&names.len()) {
                for name in names {
                    let mut draft = claim.draft.clone();
                    draft["reported_subject"] = json!(name);
                    if !draft["assignee"].is_null() {
                        draft["assignee"] = json!(name);
                    }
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
    result.retain(|c| !clarifications.contains(&c.index));
    result
}

fn non_execution(e: &Value) -> bool {
    let text = e["body"].as_str().unwrap_or("").trim().to_lowercase();
    let text = text
        .strip_prefix("siap, ")
        .unwrap_or(&text)
        .trim_end_matches(['.', '!']);
    matches!(
        text.strip_suffix(" kok").unwrap_or(text),
        "belum gue eksekusi" | "belum saya eksekusi" | "belum dieksekusi"
    )
}

fn retraction(body: &str) -> bool {
    let text = body.trim().to_lowercase();
    text == "batal"
        || (text.starts_with("eh ralat") || text.starts_with("koreksi,"))
            && (text.contains("belum ") || text.contains("blm "))
}

fn spectator(body: &str) -> bool {
    let lower = body.to_lowercase();
    let words = lower
        .trim_matches(['.', '!', ' '])
        .split_whitespace()
        .map(|word| word.trim_end_matches(','))
        .collect::<Vec<_>>();
    words.iter().any(|w| matches!(*w, "nyimak" | "join"))
        && words.iter().all(|w| {
            matches!(
                *w,
                "iya"
                    | "ya"
                    | "gue"
                    | "gua"
                    | "saya"
                    | "aku"
                    | "cuma"
                    | "hanya"
                    | "join"
                    | "call"
                    | "meeting"
                    | "nyimak"
                    | "ga"
                    | "gak"
                    | "tidak"
                    | "ikut"
                    | "testing"
                    | "test"
                    | "doang"
            )
        })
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
        let named = item["reported_subject"]
            .as_str()
            .or_else(|| item["assignee"].as_str())
            .or_else(|| subject(body));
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
                "gue follow up ",
                "gua follow up ",
                "gue kirim besok",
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
        item["sender_conflict"] = json!(known == Some(""));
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
        let item_is_whatsapp = item["source"] == "whatsapp";
        if let Some(events) = item["evidence"].as_array_mut() {
            for e in events {
                let event = e.as_object_mut().unwrap();
                if !a.admin && item_is_whatsapp {
                    event.remove("sender");
                }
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
    let (account,sender,body,known):(String,String,String,Option<String>)=sqlx::query_as(
        "select e.account_scope,e.sender,e.body,radar_event_identity(e) from source_events e join proposal_evidence pe on pe.event_id=e.id
         join change_proposals c on c.id=pe.proposal_id where c.id=$1 and e.id=c.extraction->>'anchor'
         and e.source='whatsapp' and e.sender_verifiable and e.state='processed' and e.sender not in ('','unknown') for share of e")
        .bind(key).fetch_one(&mut *tx).await?;
    if known.as_deref().is_some_and(|id| id != person) {
        return Err(conflict("Identitas pengirim berbeda dari data personnel."));
    }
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
