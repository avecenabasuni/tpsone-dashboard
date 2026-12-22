//! Monday summary per person. Counts come from the dashboard reports, so they match what opens on click.
use crate::*;
use chrono::{Datelike, Duration, NaiveDate, Weekday};

/// Sends the summary of this week to everyone who does not have it yet. Returns the number sent.
pub(super) async fn send(db: &PgPool, today: NaiveDate) -> Result<i64, Error> {
    let monday = today.week(Weekday::Mon).first_day();
    let week = monday.to_string();
    let people: Vec<String> = sqlx::query_scalar(
        "select p.id from personnel p where p.active
         and (p.role in ('admin','gm') or exists(select from tenant_members m join tenants t on t.id=m.tenant_id
              where m.personnel_id=p.id and m.active and t.status='active'))
         and not exists(select from notification_preferences n where n.personnel_id=p.id and 'digest'=any(n.muted))
         and not exists(select from notifications n where n.personnel_id=p.id and n.kind='digest' and n.data->>'week'=$1)
         order by p.id",
    )
    .bind(&week)
    .fetch_all(db)
    .await?;
    let mut sent = 0;
    for person in people {
        let a = session::acting(db, &person).await?;
        let Some(mut data) = compose(db, &a, monday).await? else {
            continue;
        };
        data["week"] = json!(week);
        let mut tx = db.begin().await?;
        let key = id();
        let added = sqlx::query(
            "insert into notifications(id,personnel_id,kind,data,created_at) values($1,$2,'digest',$3,$4)
             on conflict do nothing",
        )
        .bind(&key)
        .bind(&person)
        .bind(data)
        .bind(now())
        .execute(&mut *tx)
        .await?
        .rows_affected();
        if added == 0 {
            continue;
        }
        // One summary at a time: last week's is no longer news.
        sqlx::query(
            "update notifications set read_at=$2 where personnel_id=$1 and kind='digest' and read_at is null and id<>$3",
        )
        .bind(&person)
        .bind(now())
        .bind(&key)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        sent += 1;
    }
    Ok(sent)
}

fn has(a: &Actor, division: &str) -> bool {
    a.access.iter().any(|t| t["division"] == division)
}

/// `None` when there is nothing to report: no open deals, nothing due and no activity.
pub(crate) async fn compose(
    db: &PgPool,
    a: &Actor,
    monday: NaiveDate,
) -> Result<Option<Value>, Error> {
    if a.selected.is_empty() {
        return Ok(None);
    }
    let company = a.admin || a.person["role"] == "gm";
    let scope = match (company, a.subs.is_empty()) {
        (true, _) => "company",
        (false, false) => "team",
        (false, true) => "self",
    };
    let (counts, people) = counts(db, a, monday, None).await?;
    let past: Value = sqlx::query_scalar(include_str!("last_week.sql"))
        .bind(&a.selected)
        .bind(a.scope(None))
        .bind((monday - Duration::days(7)).to_string())
        .bind(monday.to_string())
        .fetch_one(db)
        .await?;
    let quiet = |v: &Value| {
        v.as_object()
            .is_none_or(|o| o.values().all(|n| n.as_i64().unwrap_or(0) == 0))
    };
    if quiet(&counts) && quiet(&past) {
        return Ok(None);
    }
    let mut data = json!({"scope": scope, "counts": counts, "last_week": past, "gaps": gaps(db, a, scope, monday).await?});
    if scope == "team" {
        data["people"] = people;
    }
    if company && has(a, "ps") && has(a, "tps") {
        let mut divisions = vec![];
        for division in ["ps", "tps"] {
            let (counts, _) = self::counts(db, a, monday, Some(division)).await?;
            divisions.push(json!({"division": division, "counts": counts}));
        }
        data["divisions"] = json!(divisions);
    }
    Ok(Some(data))
}

/// Licensing figures for people with a PS team, technical figures for those with a TPS team.
async fn counts(
    db: &PgPool,
    a: &Actor,
    monday: NaiveDate,
    division: Option<&str>,
) -> Result<(Value, Value), Error> {
    let mut q = Params::from([
        ("year".into(), monday.year().to_string()),
        ("quarter".into(), monday.quarter().to_string()),
    ]);
    if let Some(division) = division {
        q.insert("division".into(), division.into());
    }
    let wants = |name: &str| has(a, name) && division.is_none_or(|d| d == name);
    let Json(technical) =
        reports::technical(State(db.clone()), Extension(a.clone()), Query(q.clone())).await?;
    let mut counts = json!({
        "open": technical["kpi"]["open"],
        "stale": technical["kpi"]["needs_update"],
    });
    if wants("tps") {
        counts["poc"] = technical["kpi"]["poc_attention"].clone();
        counts["certification"] = technical["kpi"]["certs_expiring"].clone();
    }
    let mut late = std::collections::HashMap::new();
    if wants("ps") {
        let Json(commercial) =
            reports::commercial(State(db.clone()), Extension(a.clone()), Query(q)).await?;
        let kpi = &commercial["kpi"];
        counts["overdue"] = kpi["overdue"]["count"].clone();
        counts["deal_reg"] = kpi["unregistered"]["count"].clone();
        counts["closing"] = kpi["closing"]["count"].clone();
        counts["license"] = json!(
            commercial["renewals"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|b| b["count"].as_i64())
                .sum::<i64>()
        );
        for p in commercial["people"].as_array().into_iter().flatten() {
            if let Some(key) = p["personnel"]["id"].as_str() {
                late.insert(key.to_owned(), p["overdue"].as_i64().unwrap_or(0));
            }
        }
    }
    // The colleagues with the most work waiting, for supervisors and managers.
    let mut people: Vec<Value> = technical["people"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|p| p["personnel"]["id"] != a.id)
        .map(|p| {
            let key = p["personnel"]["id"].as_str().unwrap_or_default();
            json!({"id": key, "short_name": p["personnel"]["short_name"],
                "stale": p["needs_update"], "overdue": late.get(key).copied().unwrap_or(0)})
        })
        .collect();
    let weight = |p: &Value| p["stale"].as_i64().unwrap_or(0) + p["overdue"].as_i64().unwrap_or(0);
    people.retain(|p| weight(p) > 0);
    people.sort_by_key(|p| std::cmp::Reverse(weight(p)));
    people.truncate(5);
    Ok((counts, json!(people)))
}

/// The three brands furthest behind their company target, up to the last month with a DQ report.
/// Staff see only brands they hold.
async fn gaps(db: &PgPool, a: &Actor, scope: &str, monday: NaiveDate) -> Result<Value, Error> {
    Ok(sqlx::query_scalar(include_str!("gaps.sql"))
        .bind(i64::from(monday.year()))
        .bind((scope == "self").then_some(&a.id))
        .fetch_one(db)
        .await?)
}
