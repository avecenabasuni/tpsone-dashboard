use super::*;
pub(crate) const KEYS: &[&str] = &[
    "presentation",
    "demo_solution",
    "sizing",
    "assessment",
    "poc",
    "tech_proposal",
    "close_won",
    "close_lost",
];
pub(crate) const STATUSES: &[&str] = &[
    "above_funnel",
    "in_funnel",
    "commit",
    "won",
    "lost",
    "dropped",
];
fn group(stage: &str) -> &'static str {
    match stage {
        "sizing" | "assessment" | "poc" => "in_funnel",
        "tech_proposal" => "commit",
        "close_won" => "won",
        "close_lost" => "lost",
        _ => "above_funnel",
    }
}
fn close(stage: &str) -> bool {
    matches!(stage, "close_won" | "close_lost")
}

fn derive(status: &str, prev: Option<&str>, next: Option<&str>) -> String {
    let next_group = next.map(group).unwrap_or("above_funnel");
    if next.is_some_and(close) || matches!(status, "won" | "lost") {
        return next_group.into();
    }
    if status == "dropped" || next.is_none() || prev.is_some_and(|s| group(s) == next_group) {
        return status.into();
    }
    if prev.is_none()
        && STATUSES.iter().position(|s| *s == status)
            > STATUSES.iter().position(|s| *s == next_group)
    {
        return status.into();
    }
    next_group.into()
}

// Keep original event IDs/dates on form edits. All changes are part of the caller's transaction.
pub(super) async fn sync(
    conn: &mut PgConnection,
    a: &Actor,
    p: &Value,
    patch: &Value,
) -> Result<(), Error> {
    let key = field(p, "id")?;
    let tenant = field(&p["tenant"], "id")?;
    let manual = patch
        .get("funnel_status")
        .filter(|v| **v != p["funnel_status"])
        .map(|v| {
            v.as_str()
                .filter(|s| STATUSES.contains(s))
                .ok_or(Error::field("funnel_status", "Status tidak valid."))
        })
        .transpose()?;
    let mut wanted = match patch.get("stage_keys") {
        None => p["stages"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v["stage"].as_str().unwrap())
            .collect::<Vec<_>>(),
        Some(v) => v
            .as_array()
            .filter(|arr| arr.len() <= 8)
            .ok_or(Error::bad("Daftar stage tidak valid."))?
            .iter()
            .map(|v| {
                v.as_str()
                    .filter(|s| KEYS.contains(s))
                    .ok_or(Error::field("stage_keys", "Stage tidak dikenal."))
            })
            .collect::<Result<Vec<_>, _>>()?,
    };
    if wanted.contains(&"close_won") && wanted.contains(&"close_lost") {
        return Err(Error::field("stage_keys", "Pilih satu stage penutup."));
    }
    if let Some(status) = manual {
        wanted.retain(|s| !close(s));
        match status {
            "won" => wanted.push("close_won"),
            "lost" => wanted.push("close_lost"),
            _ => (),
        }
    }
    let mut events = p["stages"].as_array().unwrap().clone();
    events.retain(|s| wanted.contains(&s["stage"].as_str().unwrap()));
    let closed = events
        .iter()
        .any(|e| e["stage"].as_str().is_some_and(close));
    for name in wanted {
        if !events.iter().any(|s| s["stage"] == name) {
            if closed && !close(name) {
                return Err(conflict("Hapus stage penutup dulu sebelum menambah stage."));
            }
            events.push(json!({"id":id(),"stage":name,"date":today()}))
        }
    }
    if manual.is_none() && events == *p["stages"].as_array().unwrap() {
        return Ok(());
    }
    apply(conn, a, key, tenant, p, events, manual).await
}

async fn apply(
    conn: &mut PgConnection,
    a: &Actor,
    key: &str,
    tenant: &str,
    p: &Value,
    mut events: Vec<Value>,
    manual: Option<&str>,
) -> Result<(), Error> {
    events.sort_by_key(|v| {
        (
            v["date"].as_str().unwrap().to_owned(),
            KEYS.iter().position(|k| *k == v["stage"]),
        )
    });
    let latest = events.last().and_then(|e| e["stage"].as_str());
    if events.iter().any(|v| close(v["stage"].as_str().unwrap())) && !latest.is_some_and(close) {
        return Err(conflict(
            "Tanggal penutup tidak boleh mendahului stage lain.",
        ));
    }
    let status = manual.map(String::from).unwrap_or_else(|| {
        derive(
            p["funnel_status"].as_str().unwrap_or("above_funnel"),
            p["current_stage"].as_str(),
            latest,
        )
    });
    let prev = p["stages"].as_array().unwrap();
    for removed in prev
        .iter()
        .filter(|e| !events.iter().any(|s| e["id"] == s["id"]))
    {
        let eid = field(removed, "id")?;
        sqlx::query("delete from project_stages where project_id=$1 and id=$2")
            .bind(key)
            .bind(eid)
            .execute(&mut *conn)
            .await?;
        audit(
            conn,
            a,
            Some(tenant),
            "project_stage",
            eid,
            "delete",
            json!({"snapshot":{"project_id":key,"stage":removed["stage"],"date":removed["date"]}}),
        )
        .await?;
    }
    for e in &events {
        let eid = field(e, "id")?;
        let stage = field(e, "stage")?;
        let day = field(e, "date")?;
        date(day)?;
        if day > today().as_str() {
            return Err(Error::field("date", "Tanggal tidak boleh di masa depan."));
        }
        let old = prev.iter().find(|s| s["id"] == e["id"]);
        if old == Some(e) {
            continue;
        }
        if let Some(old) = old {
            sqlx::query("update project_stages set date=$1 where project_id=$2 and id=$3")
                .bind(day)
                .bind(key)
                .bind(eid)
                .execute(&mut *conn)
                .await?;
            audit(conn,a,Some(tenant),"project_stage",eid,"update",json!({"project_id":key,"stage":stage,"before":{"date":old["date"]},"after":{"date":day}})).await?;
        } else {
            sqlx::query("insert into project_stages(id,project_id,stage,date,created_by,created_at,tenant_id) values($1,$2,$3,$4,$5,$6,$7)").bind(eid).bind(key).bind(stage).bind(day).bind(&a.id).bind(now()).bind(tenant).execute(&mut *conn).await?;
            audit(
                conn,
                a,
                Some(tenant),
                "project_stage",
                eid,
                "create",
                json!({"project_id":key,"stage":stage,"date":day}),
            )
            .await?;
        }
    }
    sqlx::query("update projects set current_stage=$2, funnel_status=$3,is_closed=$3 in ('won','lost','dropped'),dropped_on=case when $3='dropped' then coalesce(dropped_on,$4) end,updated_at=$5 where id=$1")
 .bind(key).bind(latest).bind(status).bind(today()).bind(now()).execute(conn).await?;
    Ok(())
}

async fn mutate(
    db: PgPool,
    a: Actor,
    key: String,
    sid: Option<String>,
    input: Option<Value>,
    approved_ai: bool,
) -> Reply {
    let mut tx = db.begin().await?;
    let p = lock(&mut tx, &a, &key, true).await?;
    let mut events = p["stages"].as_array().unwrap().clone();
    let event_id = id();
    if approved_ai {
        let v = input.as_ref().ok_or_else(Error::forbidden)?;
        if events.iter().any(|e| e["stage"] == v["stage"]) {
            return Ok(Json(p));
        }
        if v["baseline"].as_i64().is_none() || v["baseline"] != p["funnel_revision"] {
            return Err(conflict("Stage atau funnel berubah. Buat usulan baru."));
        }
    }
    if let Some(sid) = sid {
        let i = events
            .iter()
            .position(|v| v["id"] == sid)
            .ok_or(Error::missing())?;
        if let Some(v) = input {
            events[i]["date"] = json!(field(&v, "date")?);
        } else {
            events.remove(i);
        }
    } else if let Some(v) = input {
        let stage = field(&v, "stage")?;
        if !KEYS.contains(&stage) {
            return Err(Error::bad("Stage tidak dikenal."));
        }
        if events
            .iter()
            .any(|e| e["stage"] == stage || close(e["stage"].as_str().unwrap()))
        {
            return Err(conflict("Stage sudah tercatat atau project sudah ditutup."));
        }
        let day = if v.get("date").is_some() {
            field(&v, "date")?.to_owned()
        } else {
            today()
        };
        events.push(json!({"id":event_id,"stage":stage,"date":day}));
    }
    apply(
        &mut tx,
        &a,
        &key,
        field(&p["tenant"], "id")?,
        &p,
        events,
        None,
    )
    .await?;
    if approved_ai {
        sqlx::query("update audit_log set source='ai' where entity='project_stage' and entity_id=$1 and action='create' and actor_personnel_id=$2").bind(&event_id).bind(&a.id).execute(&mut *tx).await?;
    }
    let res = one(&mut tx, &a, &key).await?;
    renewals::sync(&mut tx, &a, &res, &Value::Null).await?;
    tx.commit().await?;
    Ok(Json(res))
}
pub(super) async fn create(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(k): Path<String>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    Ok((
        StatusCode::CREATED,
        mutate(db, a, k, None, Some(v), false).await?,
    ))
}
pub(crate) async fn add_approved(
    db: &PgPool,
    a: &Actor,
    key: &str,
    stage: &str,
    day: &str,
    baseline: &Value,
) -> Reply {
    mutate(
        db.clone(),
        a.clone(),
        key.to_owned(),
        None,
        Some(json!({"stage":stage,"date":day,"baseline":baseline})),
        true,
    )
    .await
}
pub(super) async fn change(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path((k, s)): Path<(String, String)>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    mutate(db, a, k, Some(s), Some(v), false).await
}
pub(super) async fn remove(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path((k, s)): Path<(String, String)>,
) -> Reply {
    mutate(db, a, k, Some(s), None, false).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn manual_status_and_closures() {
        assert_eq!(derive("commit", None, Some("presentation")), "commit");
        assert_eq!(
            derive("commit", Some("presentation"), Some("poc")),
            "in_funnel"
        );
        assert_eq!(
            derive("dropped", Some("presentation"), Some("poc")),
            "dropped"
        );
        assert_eq!(derive("dropped", None, Some("close_lost")), "lost");
        assert_eq!(
            derive("won", Some("close_won"), Some("demo_solution")),
            "above_funnel"
        );
    }
}
