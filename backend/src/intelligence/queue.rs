use super::*;
use tokio::time::{Duration, sleep};

// Claim a bounded conversation slice. No database locks span a provider request.
pub(crate) async fn process(db: &PgPool) -> Result<bool, Error> {
    let Some(batch) = claim_batch(db).await.inspect_err(|_| {
        observability::job_failed("intelligence.claim", "claim_failed");
    })?
    else {
        return Ok(false);
    };
    observability::operation("intelligence.process_job", async {
        process_batch(db, batch).await.inspect_err(|_| {
            observability::job_failed("intelligence.process_job", "processing_failed")
        })
    })
    .await
}

async fn claim_batch(db: &PgPool) -> Result<Option<LeasedBatch>, Error> {
    let mut tx = db.begin().await?;
    let start = now();
    let live = whatsapp::enabled();
    let first: Option<(String, String, String, String, i64,i32)> = sqlx::query_as(
        "select e.tenant_id,e.project_id,e.source,e.conversation,e.occurred_at,
       coalesce((select window_minutes from integration_connections c where c.provider=e.source),15) from source_events e
       join projects p on p.id=e.project_id and p.deleted_at is null
       join project_divisions d on d.project_id=p.id and d.tenant_id=e.tenant_id
       join tenants t on t.id=d.tenant_id and t.status='active'
       where e.state in ('queued','processing') and e.available_at<=$1 and e.body is not null
       and not exists(select from source_events busy where busy.state='processing' and busy.available_at>$1
         and (busy.tenant_id,busy.project_id,busy.source,busy.conversation)=(e.tenant_id,e.project_id,e.source,e.conversation))
       and (e.source<>'whatsapp' or ($2 and t.division in ('tps','ps') and exists(
         select from project_sources s join integration_connections c using(provider)
         where s.tenant_id=e.tenant_id and s.project_id=e.project_id and s.group_id=e.conversation
         and s.provider=e.source and s.account_scope=radar_wa_scope($3) and e.account_scope=radar_wa_scope($3) and s.enabled and c.status='enabled')))
       order by e.available_at,e.occurred_at,e.id limit 1 for update of e skip locked",
    )
    .bind(start)
    .bind(live)
    .bind(whatsapp::account_scope())
    .fetch_optional(&mut *tx)
    .await?;
    let Some((t, p, source, conversation, stamp, minutes)) = first else {
        return Ok(None);
    };
    if source == "whatsapp" {
        // Serialize claims for a conversation only while obtaining a lease.
        // No locks are held during extraction or between processing windows.
        let locked: bool =
            sqlx::query_scalar("select pg_try_advisory_xact_lock(hashtextextended($1,0))")
                .bind(&conversation)
                .fetch_one(&mut *tx)
                .await?;
        if !locked
            || sqlx::query_scalar::<_, bool>(
                "select exists(select from source_events where tenant_id=$1 and project_id=$2
            and source='whatsapp' and conversation=$3 and state='processing' and available_at>$4)",
            )
            .bind(&t)
            .bind(&p)
            .bind(&conversation)
            .bind(start)
            .fetch_one(&mut *tx)
            .await?
        {
            return Ok(None);
        }
    }
    let window = i64::from(minutes) * 60_000;
    let token = id();
    let ids:Vec<String>=sqlx::query_scalar("update source_events set lease=$1,attempts=attempts+1,state='processing',available_at=$2+150000::bigint
      where id in(select id from source_events where tenant_id=$3 and project_id=$4 and source=$5 and conversation=$6
      and state in ('queued','processing') and available_at<=$2 and body is not null
      and (source<>'whatsapp' or account_scope=radar_wa_scope($9))
      and occurred_at between $7::bigint-$8::bigint and $7+$8
      order by available_at,occurred_at,id limit 12 for update skip locked) returning id")
      .bind(&token).bind(start).bind(&t).bind(&p).bind(&source).bind(&conversation).bind(stamp).bind(window).bind(whatsapp::account_scope()).fetch_all(&mut *tx).await?;
    let events:Vec<Value>=sqlx::query_scalar("select jsonb_build_object('id',id,'body',body,'sender',sender,'identity',identity,'verifiable',sender_verifiable,'occurred_at',occurred_at,'source',source,'new',id=any($1),
      'captured_mode',captured_mode,'policy_revision',policy_revision,'revision',revision,'baseline',baseline,'ingested_at',ingested_at)
      from (select *,radar_event_identity(se) as identity from source_events se where tenant_id=$2 and project_id=$3 and source=$4 and conversation=$5
        and (source<>'whatsapp' or account_scope=radar_wa_scope($8))
        and (id=any($1) or (state='processed' and occurred_at between $6::bigint-$7::bigint and $6+$7))
        and body is not null order by (id=any($1)) desc,abs(occurred_at-$6),occurred_at,id limit 24) x order by occurred_at,ingested_at,id")
      .bind(&ids).bind(&t).bind(&p).bind(&source).bind(&conversation).bind(stamp).bind(window).bind(whatsapp::account_scope()).fetch_all(&mut *tx).await?;
    tx.commit().await?;
    // Trace leased work only. Empty polls should not generate traces.
    let batch = LeasedBatch {
        tenant: t,
        project: p,
        source,
        conversation,
        window,
        token,
        ids,
        events,
    };
    Ok(Some(batch))
}

struct LeasedBatch {
    tenant: String,
    project: String,
    source: String,
    conversation: String,
    window: i64,
    token: String,
    ids: Vec<String>,
    events: Vec<Value>,
}

async fn process_batch(db: &PgPool, batch: LeasedBatch) -> Result<bool, Error> {
    let LeasedBatch {
        tenant: t,
        project: p,
        source,
        conversation,
        window,
        token,
        ids,
        mut events,
    } = batch;
    if source == "whatsapp" {
        whatsapp::resolve_lids(db, &mut events, &token).await?;
    }
    let outcome =
        observability::operation("intelligence.extract", extract::run(db, &events, window)).await;
    let mut tx = db.begin().await?;
    let config = if source == "whatsapp" {
        let Some(mut config) = policy::load(&mut tx, &t, &p, &conversation).await? else {
            sqlx::query(
                "update source_events set state='queued',lease=null,available_at=$2 where lease=$1",
            )
            .bind(&token)
            .bind(now())
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;
            return Ok(true);
        };
        // A group approval never authorizes a switch to a different customer.
        // Consider the bounded conversation, without sending the directory to AI.
        let context = events
            .iter()
            .filter_map(|e| e["body"].as_str())
            .collect::<Vec<_>>()
            .join(" ");
        let conflict:bool=sqlx::query_scalar("select exists(select from customers c
            join projects other on other.customer_id=c.id and other.deleted_at is null
            join projects mapped on mapped.id=$1 and mapped.customer_id<>c.id
            where length(trim(c.name))>=3 and strpos(' '||radar_text($2)||' ',' '||radar_text(c.name)||' ')>0)")
            .bind(&p).bind(context).fetch_one(&mut *tx).await?;
        config["project_conflict"] = json!(conflict);
        Some(config)
    } else {
        None
    };
    decisions::lock_candidates(&mut tx, &ids).await?;
    sqlx::query_scalar::<_, String>(
        "select id from projects where id=$1 and deleted_at is null for update",
    )
    .bind(&p)
    .fetch_one(&mut *tx)
    .await?;
    let claimed:Vec<String>=sqlx::query_scalar("select id from source_events where lease=$1 and id=any($2) and project_id=$3 and state='processing' for update")
        .bind(&token).bind(&ids).bind(&p).fetch_all(&mut *tx).await?;
    let context_ids: Vec<_> = events
        .iter()
        .filter(|e| e["new"] == false)
        .filter_map(|e| e["id"].as_str())
        .collect();
    let valid_context=sqlx::query("select id from source_events where id=any($1) and project_id=$2 and state='processed' and body is not null for share")
        .bind(&context_ids).bind(&p).fetch_all(&mut *tx).await?;
    let mut extraction_failed = false;
    if claimed.len() != ids.len() || valid_context.len() != context_ids.len() {
        sqlx::query("update source_events set state='queued',lease=null,available_at=$2 where lease=$1 and state='processing'").bind(&token).bind(now()).execute(&mut *tx).await?;
    } else if let Ok(claims) = outcome {
        let current =
            observability::operation("intelligence.load_baseline", baseline(&mut tx, &p, &t))
                .await?;
        let claims = if source == "whatsapp" {
            policy::late_corrections(&mut tx, &events).await?;
            let people = association::directory(&mut tx, &p).await?;
            for event in &mut events {
                if let Some(person) = people.iter().find(|u| u["id"] == event["identity"]) {
                    event["speaker_name"] = person["short"].clone();
                }
            }
            association::split_reports(claims, &events)
        } else {
            claims
        };
        for claim in &claims {
            let event = &events[claim.index];
            let key = required(event, "id", 64)?;
            let mut evidence = vec![key.to_owned()];
            for &i in &claim.context {
                evidence.push(required(&events[i], "id", 64)?.to_owned());
            }
            if let Some(config) = &config {
                policy::publish(
                    &mut tx,
                    config,
                    policy::Batch {
                        id: &token,
                        project: &current,
                        events: &events,
                        claims: &claims,
                    },
                    claim,
                    &evidence,
                )
                .await?;
            } else {
                propose(&mut tx, key, &evidence, &claim.draft).await?;
            }
        }
        sqlx::query(
            "update source_events set state='processed',lease=null,batch_id=$1,processed_at=$3 where lease=$1 and id=any($2)",
        )
        .bind(&token)
        .bind(&ids)
        .bind(now())
        .execute(&mut *tx)
        .await?;
    } else {
        extraction_failed = true;
        sqlx::query(
            "update source_events set state=case when attempts>=3 then 'failed' else 'queued' end,
          available_at=$2::bigint+attempts*30000,lease=null where lease=$1 and id=any($3)",
        )
        .bind(&token)
        .bind(now())
        .bind(&ids)
        .execute(&mut *tx)
        .await?;
        if source == "whatsapp" {
            sqlx::query("update integration_connections set last_error='Ekstraksi gagal. Periksa provider dan coba lagi.' where provider='whatsapp'").execute(&mut *tx).await?;
        }
    }
    tx.commit().await?;
    if extraction_failed {
        observability::job_failed("intelligence.process_job", "extraction_failed");
    }
    Ok(true)
}

// Keep opaque deduplication keys, never keep a revoked/expired message in a draft.
pub(super) enum Redaction {
    Expired,
    Purged,
    Revised,
}
pub(super) async fn redact(
    tx: &mut PgConnection,
    ids: &[String],
    cause: Redaction,
) -> Result<(), Error> {
    let reason = match cause {
        Redaction::Expired => "Bukti kedaluwarsa.",
        Redaction::Purged => "Bukti dihapus.",
        Redaction::Revised => "Sumber diubah atau ditarik.",
    };
    // A surviving citation still needs a fresh human review.
    sqlx::query("update change_proposals c set version=version+1,extraction=null,reason=$2,updated_at=$3
        where status in ('pending','conflict') and coalesce(extraction->>'contextual','false')<>'true'
        and exists(select from proposal_evidence pe where pe.proposal_id=c.id and pe.event_id=any($1))")
        .bind(ids).bind(reason).bind(now()).execute(&mut *tx).await?;
    sqlx::query("delete from proposal_evidence pe using change_proposals c
       where c.id=pe.proposal_id and c.status in ('pending','conflict') and pe.event_id=any($1) and coalesce(c.extraction->>'contextual','false')<>'true'
       and exists(select from proposal_evidence x join source_events e on e.id=x.event_id
         where x.proposal_id=c.id and not (x.event_id=any($1)) and e.state='processed' and e.body is not null)")
        .bind(ids).execute(&mut *tx).await?;
    sqlx::query("update change_proposals set extraction=null,reason=$2,version=version+1,updated_at=$3,
      reconciliation=reconciliation or (status in ('applied','noop') and $4),
      related=null,
      draft=case when status in ('applied','noop') then draft else jsonb_build_object('kind',draft->'kind','summary',$2::text,'assignee',null,'deadline',null,'value',null) end,
      status=case when status in ('pending','conflict') then 'dismissed' else status end
      where id in(select proposal_id from proposal_evidence where event_id=any($1))")
      .bind(ids).bind(reason).bind(now()).bind(matches!(cause,Redaction::Revised)).execute(&mut *tx).await?;
    sqlx::query("update source_events set sender=null,captured_sender_id=null,body=null,lease=null,state=case when state in ('superseded','deleted') then state else 'expired' end where id=any($1)").bind(ids).execute(tx).await?;
    Ok(())
}
async fn expire(db: &PgPool) -> Result<(), Error> {
    let mut tx = db.begin().await?;
    let cutoff = now() - 30 * 86400000_i64;
    let ids:Vec<String>=sqlx::query_scalar("select id from source_events where body is not null and ingested_at<$1 limit 2000 for update skip locked")
       .bind(cutoff).fetch_all(&mut *tx).await?;
    if !ids.is_empty() {
        redact(&mut tx, &ids, Redaction::Expired).await?
    }
    sqlx::query("update import_candidates set source_excerpt=null where created_at<$1 and source_excerpt is not null").bind(cutoff).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}
pub async fn worker(db: PgPool) {
    let mut next = 0;
    loop {
        if now() >= next {
            let _ = observability::job("intelligence.expire", expire(&db)).await;
            next = now() + 3600000;
        }
        match process(&db).await {
            Ok(true) => continue,
            Ok(false) => sleep(Duration::from_secs(3)).await,
            Err(_) => sleep(Duration::from_secs(15)).await,
        }
    }
}
