use super::*;

// Consistent order for worker publication, Google edits and approvals:
// candidate -> project -> proposal. A reassignment also cancels active leases.
pub(super) async fn lock_candidates(tx: &mut PgConnection, ids: &[String]) -> Result<(), Error> {
    sqlx::query(
        "select id from import_candidates where id in
      (select candidate_id from source_events where id=any($1)) order by id for update",
    )
    .bind(ids)
    .fetch_all(tx)
    .await?;
    Ok(())
}
pub(super) async fn check_sources(tx: &mut PgConnection, key: &str) -> Result<(), Error> {
    let ids: Vec<String> =
        sqlx::query_scalar("select event_id from proposal_evidence where proposal_id=$1")
            .bind(key)
            .fetch_all(&mut *tx)
            .await?;
    lock_candidates(tx, &ids).await?;
    let invalid: bool = sqlx::query_scalar(
        "select exists(select from source_events e
      join proposal_evidence pe on pe.event_id=e.id join change_proposals p on p.id=pe.proposal_id
      left join import_candidates c on c.id=e.candidate_id
      where p.id=$1 and (e.state in ('deleted','superseded','expired') or e.project_id<>p.project_id
      or e.tenant_id<>p.tenant_id or (e.source in ('gmail','calendar') and
      (c.id is null or c.personnel_id is distinct from p.owner_id or c.status='skipped'
       or c.match_kind is distinct from 'project' or c.match_id is distinct from p.project_id
       or c.association_revision is distinct from e.association_revision))))",
    )
    .bind(key)
    .fetch_one(tx)
    .await?;
    if invalid || ids.is_empty() {
        return Err(conflict("Sumber atau tujuan sudah berubah."));
    }
    Ok(())
}

pub(crate) fn closed(current: &Value) -> bool {
    matches!(
        current["funnel_status"].as_str(),
        Some("won" | "lost" | "dropped")
    )
}

pub(crate) fn funnel_conflict(
    base: &Value,
    current: &Value,
    occurred: i64,
    reviewed: &Value,
) -> bool {
    if base["funnel_revision"] != current["funnel_revision"]
        || base["customer_id"] != current["customer_id"]
    {
        return true;
    }
    reviewed != &current["funnel_revision"]
        && (occurred < current["decision_at"].as_i64().unwrap_or(0) || closed(current))
}

#[derive(PartialEq)]
pub(crate) enum Choice {
    Attach,
    Reopen,
    New,
}
pub(crate) fn choice(
    row: &Value,
    v: &Value,
    options: &[Value],
) -> Result<Option<(Choice, String)>, Error> {
    if v.get("decision").is_none() {
        return Ok(None);
    }
    let action = match v["decision"].as_str() {
        Some("attach") => Choice::Attach,
        Some("reopen") => Choice::Reopen,
        Some("new") => Choice::New,
        _ => return Err(Error::bad("Keputusan tidak valid.")),
    };
    if row["status"] != "conflict" || row["related"] != json!(options) || options.is_empty() {
        return Err(conflict(
            "Item berubah. Periksa ulang kemungkinan duplikat.",
        ));
    }
    if action == Choice::New {
        return Ok(Some((action, String::new())));
    }
    let id = required(v, "related_id", 64)?;
    if !options
        .iter()
        .any(|o| o["id"] == id && o["version"] == v["related_version"])
    {
        return Err(conflict("Item terkait berubah."));
    }
    Ok(Some((action, id.to_owned())))
}

pub(super) async fn work_matches(tx: &mut PgConnection, row: &Value) -> Result<Vec<Value>, Error> {
    Ok(sqlx::query_scalar("select jsonb_build_object('id',r.id,'version',r.version,'summary',r.summary,
         'assignee',r.assignee,'deadline',r.deadline,'deadline_time',r.deadline_time,'status',r.status)
      from project_records r where r.project_id=$1 and r.tenant_id=$2 and r.kind=$3 and (
      radar_similar(r.summary,$4) or exists(select from work_aliases w where w.record_id=r.id and radar_similar(w.summary,$4))
      or exists(select from change_proposals old where old.result_id=r.id and old.status in ('applied','noop')
        and (radar_similar(old.draft->>'summary',$4) or radar_similar(old.extraction->>'summary',$4)
          or exists(select from proposal_evidence pe join source_events e on e.id=pe.event_id
            join source_events n on (n.tenant_id,n.source,n.conversation,n.external_id)=(e.tenant_id,e.source,e.conversation,e.external_id)
            join proposal_evidence next on next.event_id=n.id where pe.proposal_id=old.id and next.proposal_id=$5))))
      order by r.id for update")
      .bind(row["project_id"].as_str()).bind(row["tenant_id"].as_str()).bind(row["draft"]["kind"].as_str())
      .bind(row["draft"]["summary"].as_str()).bind(row["id"].as_str()).fetch_all(tx).await?)
}
