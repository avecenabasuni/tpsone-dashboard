use crate::*;
use chrono::{Datelike, Duration, Months, NaiveDate, Utc};
use std::collections::{BTreeMap, HashSet};

pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/reports/summary", get(summary))
        .route("/reports/insights", get(insights))
        .route("/reports/monthly-won", get(monthly_won))
        .route("/reports/commercial", get(commercial))
        .route("/reports/technical", get(technical))
}

/// Licensing and commercial side of a quarter, for Product Specialists.
pub(crate) async fn commercial(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    dashboard(&db, &a, &q, include_str!("reports/commercial.sql")).await
}

/// POCs, stages and certificates of a quarter, for Technical Product Specialists.
pub(crate) async fn technical(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    dashboard(&db, &a, &q, include_str!("reports/technical.sql")).await
}

fn period(q: &Params) -> Result<(i64, i64), Error> {
    let number = |k: &str| q.get(k).and_then(|v| v.trim().parse::<i64>().ok());
    let year = number("year")
        .filter(|v| (2020..=2100).contains(v))
        .ok_or_else(|| Error::field("year", "Tahun harus antara 2020 dan 2100."))?;
    let quarter = number("quarter")
        .filter(|v| (1..=4).contains(v))
        .ok_or_else(|| Error::field("quarter", "Kuartal 1 sampai 4."))?;
    Ok((year, quarter))
}

/// The selected teams, or only those of one division when the dashboard shows a single division.
async fn teams(db: &PgPool, a: &Actor, q: &Params) -> Result<Vec<String>, Error> {
    let Some(division) = q.get("division") else {
        return Ok(a.deal_teams());
    };
    if !matches!(division.as_str(), "ps" | "tps") {
        return Err(Error::field("division", "Divisi harus ps atau tps."));
    }
    Ok(
        sqlx::query_scalar("SELECT id FROM tenants WHERE id = ANY($1) AND division = $2")
            .bind(&a.selected)
            .bind(division)
            .fetch_all(db)
            .await?,
    )
}

async fn dashboard(db: &PgPool, a: &Actor, q: &Params, sql: &'static str) -> Reply {
    let (year, quarter) = period(q)?;
    let owner = q.get("owner").map(String::as_str);
    if owner.is_some_and(|id| id.encode_utf16().count() > 64) {
        return Err(Error::field("owner", "Filter orang tidak valid."));
    }
    let scope = a.scope(owner);
    if owner.is_some() {
        let readable: bool = sqlx::query_scalar("SELECT EXISTS (SELECT radar_people($1))")
            .bind(&scope)
            .fetch_one(db)
            .await?;
        if !readable {
            return Err(Error::missing());
        }
    }
    let data = sqlx::query_scalar(sql)
        .bind(teams(db, a, q).await?)
        .bind(scope)
        .bind(year)
        .bind(quarter)
        .fetch_one(db)
        .await?;
    Ok(Json(data))
}

/// Close Won per brand and month, limited to the deals this user can read.
pub(crate) async fn monthly_won(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let year = q
        .get("year")
        .and_then(|v| v.trim().parse::<i64>().ok())
        .filter(|v| (2020..=2100).contains(v))
        .ok_or_else(|| Error::field("year", "Tahun harus antara 2020 dan 2100."))?;
    let data = sqlx::query_scalar(include_str!("reports/monthly.sql"))
        .bind(a.deal_teams())
        .bind(a.scope(None))
        .bind(year)
        .fetch_one(&db)
        .await?;
    Ok(Json(data))
}

async fn insights(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    let (year, quarter) = period(&q)?;
    let data = sqlx::query_scalar(include_str!("reports/insights.sql"))
        .bind(teams(&db, &a, &q).await?)
        .bind(a.scope(None))
        .bind(year)
        .bind(quarter)
        .fetch_one(&db)
        .await?;
    Ok(Json(data))
}

const STAGES: [(&str, &str); 8] = [
    ("presentation", "Presentation"),
    ("demo_solution", "Demo Solution"),
    ("sizing", "Sizing"),
    ("assessment", "Assessment"),
    ("poc", "POC"),
    ("tech_proposal", "Tech Proposal"),
    ("close_won", "Close Won"),
    ("close_lost", "Close Lost"),
];

#[derive(sqlx::FromRow, serde::Serialize)]
struct Team {
    id: String,
    name: String,
    #[serde(skip)]
    division: String,
}

#[derive(sqlx::FromRow)]
struct Deal {
    id: String,
    tenant_id: String,
    owner_id: String,
    short_name: String,
    customer_name: String,
    deal_value: i64,
    deal_currency: String,
    is_closed: bool,
    created_month: String,
    bundle: bool,
    #[sqlx(json)]
    stages: HashMap<String, String>,
    since_update: i32,
    poc_days: Option<i32>,
}

#[derive(sqlx::FromRow)]
struct Person {
    id: String,
    short_name: String,
    full_name: String,
    active: bool,
    role: String,
    active_teams: Vec<String>,
    cert_teams: Vec<String>,
    activity_teams: Vec<String>,
    #[sqlx(json)]
    buckets: Vec<(i32, i64)>,
    counts: Option<Value>,
    #[sqlx(json)]
    expiring: Vec<Value>,
}

fn first_day(label: &str) -> Result<NaiveDate, Error> {
    NaiveDate::parse_from_str(&format!("{label}-01"), "%Y-%m-%d")
        .ok()
        .filter(|d| d.format("%Y-%m").to_string() == label && label.len() == 7)
        .ok_or_else(|| Error::field("month", "month harus ALL atau YYYY-MM."))
}

fn weeks(start: Option<NaiveDate>, today: NaiveDate) -> (NaiveDate, Vec<Value>) {
    let monday = |d: NaiveDate| d - Duration::days(d.weekday().num_days_from_monday().into());
    let first = start
        .map(monday)
        .unwrap_or_else(|| monday(today) - Duration::weeks(11));
    let last = start
        .map(|s| s + Months::new(1) - Duration::days(1))
        .unwrap_or_else(|| monday(today) + Duration::days(6));
    let mut ranges = vec![];
    let mut day = first;
    while day <= last {
        ranges.push(json!({
            "start":day.max(start.unwrap_or(first)).to_string(),
            "end":(day+Duration::days(6)).min(last).to_string()
        }));
        day += Duration::weeks(1);
    }
    (first, ranges)
}

#[derive(Default, serde::Serialize)]
struct Breakdown {
    projects_handled: i64,
    stages: BTreeMap<&'static str, i64>,
}

impl Breakdown {
    fn empty() -> Self {
        Self {
            projects_handled: 0,
            stages: STAGES.map(|(k, _)| (k, 0)).into(),
        }
    }
    fn add(&mut self, stages: &[&'static str]) {
        self.projects_handled += 1;
        for stage in stages {
            *self.stages.entry(stage).or_default() += 1;
        }
    }
}

struct Measure<'a> {
    owners: HashMap<(&'a str, &'a str), Breakdown>,
    total: Breakdown,
    kpi: Value,
}

fn measure<'a>(projects: &[&'a Deal], month: Option<&str>) -> Measure<'a> {
    let mut seen = HashSet::new();
    let mut owners = HashMap::new();
    let mut total = Breakdown::empty();
    let (mut bundle, mut pipeline, mut idr, mut usd) = (0i64, 0i64, 0i64, 0i64);
    for p in projects {
        let events: Vec<_> = STAGES
            .iter()
            .filter_map(|&(key, _)| {
                p.stages
                    .get(key)
                    .filter(|date| month.is_none_or(|m| m == *date))
                    .map(|_| key)
            })
            .collect();
        if events.is_empty() && month.is_some_and(|m| m != p.created_month) {
            continue;
        }
        owners
            .entry((p.tenant_id.as_str(), p.owner_id.as_str()))
            .or_insert_with(Breakdown::empty)
            .add(&events);
        // Each team gets owner credit, totals count each project once.
        if !seen.insert(&p.id) {
            continue;
        }
        total.add(&events);
        bundle += i64::from(p.bundle);
        if !p.is_closed {
            pipeline += 1;
            if p.deal_currency == "IDR" {
                idr += p.deal_value
            } else {
                usd += p.deal_value
            }
        }
    }
    let won = total.stages["close_won"];
    let lost = total.stages["close_lost"];
    let kpi = json!({
        "projects_handled":total.projects_handled,
        "close_won":won, "close_lost":lost, "poc":total.stages["poc"],
        "bundle":bundle,"pipeline_count":pipeline,"pipeline_value_idr":idr,
        "pipeline_value_usd":usd,
        "win_rate":(won+lost>0).then(||won as f64/(won+lost) as f64)
    });
    Measure { owners, total, kpi }
}

fn delta(current: &Value, previous: &Value) -> Value {
    let mut result = current.clone();
    for (key, value) in result.as_object_mut().unwrap() {
        let old = &previous[key];
        *value = if key == "win_rate" {
            json!(value.as_f64().zip(old.as_f64()).map(|(x, y)| x - y))
        } else {
            json!(value.as_i64().unwrap() - old.as_i64().unwrap())
        };
    }
    result
}

fn trend(projects: &[&Deal], end: NaiveDate) -> Vec<Value> {
    (0..6)
        .rev()
        .map(|i| {
            let month = (end - Months::new(i)).format("%Y-%m").to_string();
            json!({"month":month,"kpi":measure(projects,Some(&month)).kpi})
        })
        .collect()
}

fn attention<'a>(
    projects: &[&'a Deal],
    stale_days: i64,
    poc_days: i64,
) -> (Vec<Value>, Vec<Value>, HashSet<&'a str>) {
    let mut seen = HashSet::new();
    let mut stale_ids = HashSet::new();
    let mut stale = vec![];
    let mut poc = vec![];
    for p in projects {
        if p.is_closed || !seen.insert(&p.id) {
            continue;
        }
        let row = |days: i32| {
            json!({"id":p.id,"customer_name":p.customer_name,
            "owner_id":p.owner_id,"owner_short_name":p.short_name,"days":days})
        };
        if i64::from(p.since_update) > stale_days {
            stale_ids.insert(p.id.as_str());
            stale.push(row(p.since_update));
        }
        if let Some(days) = p.poc_days.filter(|&n| i64::from(n) > poc_days) {
            poc.push(row(days));
        }
    }
    for rows in [&mut stale, &mut poc] {
        rows.sort_by_cached_key(|r| {
            (
                std::cmp::Reverse(r["days"].as_i64()),
                r["customer_name"].as_str().unwrap().to_lowercase(),
            )
        });
    }
    (stale, poc, stale_ids)
}

fn team_metrics(
    teams: &[Team],
    people: &[Person],
    projects: &[&Deal],
    month: Option<&str>,
    end: NaiveDate,
    stale: &HashSet<&str>,
) -> (Option<Vec<Value>>, Option<Vec<Value>>) {
    let by_team = (teams.len() > 1).then(|| {
        teams
            .iter()
            .map(|t| {
                let subset: Vec<_> = projects
                    .iter()
                    .copied()
                    .filter(|p| p.tenant_id == t.id)
                    .collect();
                json!({"tenant":t,"kpi":measure(&subset,month).kpi})
            })
            .collect()
    });
    let mut divisions = vec![];
    for division in ["tps", "ps"] {
        let selected: Vec<_> = teams.iter().filter(|t| t.division == division).collect();
        if selected.is_empty() || selected.len() == teams.len() {
            continue;
        }
        let ids: HashSet<_> = selected.iter().map(|t| &t.id).collect();
        let subset: Vec<_> = projects
            .iter()
            .copied()
            .filter(|p| ids.contains(&p.tenant_id))
            .collect();
        let members = people
            .iter()
            .filter(|p| p.active_teams.iter().any(|id| ids.contains(id)))
            .count();
        let count = subset
            .iter()
            .filter(|p| stale.contains(p.id.as_str()))
            .map(|p| &p.id)
            .collect::<HashSet<_>>()
            .len();
        divisions.push(
            json!({"division":division,"tenants":selected,"members":members,
            "stale":count,"kpi":measure(&subset,month).kpi,"trend":trend(&subset,end)}),
        );
    }
    (by_team, (!divisions.is_empty()).then_some(divisions))
}

fn report_tables(
    teams: &[Team],
    people: &[Person],
    current: &Measure<'_>,
    week_count: usize,
    self_id: Option<&str>,
) -> (Value, Vec<Value>, Value, Vec<Value>) {
    let total = json!({"id":"total","short_name":"TOTAL","full_name":"TOTAL","active":true});
    let mut breakdown = vec![];
    let mut series = vec![];
    let mut recap = vec![];
    let mut expiring = vec![];
    let zero = json!({"training":0,"certification":0,"training_planned":0,"training_done":0,
        "certification_planned":0,"certification_passed":0,"certification_failed":0,"ongoing":0});
    let mut sums = zero.clone();
    let empty = Breakdown::empty();
    for p in people {
        for cert in &p.expiring {
            let mut row = cert.clone();
            row["personnel_short_name"] = json!(p.short_name);
            expiring.push(row);
        }
        let info =
            json!({"id":p.id,"short_name":p.short_name,"full_name":p.full_name,"active":p.active});
        let mut included = false;
        for team in teams {
            let measures = current.owners.get(&(team.id.as_str(), p.id.as_str()));
            let active = p.active && p.active_teams.contains(&team.id);
            let historical = measures.is_some()
                || p.activity_teams.contains(&team.id)
                || (p.cert_teams.contains(&team.id) && p.counts.is_some());
            let own_report = self_id == Some(p.id.as_str());
            if (active && p.role == "staff") || (historical && (!active || own_report)) {
                let mut row = json!(measures.unwrap_or(&empty));
                row["personnel"] = info.clone();
                row["personnel"]["active_member"] = json!(active);
                row["tenant"] = json!(team);
                breakdown.push(row);
                included = true;
            }
        }
        if !included {
            continue;
        }
        let mut counts = vec![0i64; week_count];
        for &(week, n) in &p.buckets {
            if let Some(count) = counts.get_mut(week as usize) {
                *count += n;
            }
        }
        series.push(json!({"personnel_id":p.id,"short_name":p.short_name,"counts":counts}));
        let mut row = p.counts.as_ref().unwrap_or(&zero).clone();
        for (key, value) in sums.as_object_mut().unwrap() {
            *value = json!(value.as_i64().unwrap() + row[key].as_i64().unwrap());
        }
        row["personnel"] = info;
        row["tenants"] = json!(
            teams
                .iter()
                .filter(|t| p.cert_teams.contains(&t.id))
                .collect::<Vec<_>>()
        );
        recap.push(row);
    }
    expiring.sort_by(|a, b| a["expiry"].as_str().cmp(&b["expiry"].as_str()));
    sums["personnel"] = total.clone();
    let mut totals = json!(current.total);
    totals["personnel"] = total;
    (
        json!({"rows":breakdown,"total":totals}),
        series,
        json!({"rows":recap,"total":sums}),
        expiring,
    )
}

pub(crate) async fn summary(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Query(q): Query<Params>,
) -> Reply {
    summary_on(db, a, q, (Utc::now() + Duration::hours(7)).date_naive()).await
}

async fn summary_on(db: PgPool, a: Actor, q: Params, today: NaiveDate) -> Reply {
    let label = q.get("month").map(|s| s.trim()).unwrap_or("ALL");
    let month = (label != "ALL").then_some(label);
    let start = month.map(first_day).transpose()?;
    let end = start.unwrap_or(today);
    let (monday, ranges) = weeks(start, today);
    let tps = q.get("tps").map(|s| s.trim());
    if tps.is_some_and(|s| s.is_empty() || s.encode_utf16().count() > 64) {
        return Err(Error::field("tps", "Filter TPS tidak valid."));
    }
    let reach = a.scope(tps);
    let self_id = tps.filter(|&id| id == a.id);
    // Keep projects, membership, settings and certifications on one snapshot.
    let mut tx = db.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        .execute(&mut *tx)
        .await?;
    let teams = sqlx::query_as::<_, Team>(
        "SELECT t.id,t.name,t.division FROM tenants t
         WHERE t.id = ANY($1) AND t.status = 'active'
           AND ($2::text IS NULL OR EXISTS (
             SELECT 1 FROM tenant_members m
             WHERE m.tenant_id=t.id AND m.personnel_id=$2 AND m.active
           ))
         ORDER BY lower(t.name), t.id",
    )
    .bind(a.deal_teams())
    .bind(self_id)
    .fetch_all(&mut *tx)
    .await?;
    let selected: Vec<_> = teams.iter().map(|t| &t.id).collect();
    let rows = sqlx::query_as::<_, Deal>(include_str!("reports/projects.sql"))
        .bind(&selected)
        .bind(&reach)
        .bind(today.to_string())
        .fetch_all(&mut *tx)
        .await?;
    let people = sqlx::query_as::<_, Person>(include_str!("reports/people.sql"))
        .bind(&selected)
        .bind(&reach)
        .bind(month)
        .bind(today.to_string())
        .bind(monday.to_string())
        .fetch_all(&mut *tx)
        .await?;
    let settings = sqlx::query_as::<_, (String, String)>(
        "SELECT key,value_json FROM app_settings WHERE key IN ('stale_days','poc_warn_days')",
    )
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    let threshold = |key: &str, fallback: i64| {
        settings
            .iter()
            .find(|(k, _)| k == key)
            .and_then(|(_, v)| serde_json::from_str::<i64>(v).ok())
            .unwrap_or(fallback)
    };
    let projects: Vec<_> = rows.iter().collect();
    let current = measure(&projects, month);
    let previous = start.map(|d| (d - Months::new(1)).format("%Y-%m").to_string());
    let change = previous
        .as_deref()
        .map(|m| delta(&current.kpi, &measure(&projects, Some(m)).kpi));
    let funnel: Vec<_> = STAGES
        .iter()
        .map(|&(k, name)| json!({"stage":k,"label":name,"count":current.total.stages[k]}))
        .collect();
    let (stale, poc, ids) = attention(
        &projects,
        threshold("stale_days", 14),
        threshold("poc_warn_days", 30),
    );
    let (by_tenant, by_division) = team_metrics(&teams, &people, &projects, month, end, &ids);
    let (breakdown, series, cert_recap, expiring) =
        report_tables(&teams, &people, &current, ranges.len(), self_id);
    Ok(Json(json!({
        "month":label,"previous_month":previous,"kpi":current.kpi,
        "trend":trend(&projects,end),"kpi_delta":change,"funnel":funnel,
        "by_tenant":by_tenant,"by_division":by_division,"breakdown":breakdown,
        "productivity":{"weeks":ranges,"series":series},"cert_recap":cert_recap,
        "attention":{"stale":stale,"poc_too_long":poc,"expiring_certs":expiring}
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    // JavaScript has a single number type. Compare 1 and 1.0 as the same JSON value.
    fn compare(actual: &Value, expected: &Value, path: &str) {
        match (actual, expected) {
            (Value::Number(x), Value::Number(y)) => assert_eq!(x.as_f64(), y.as_f64(), "{path}"),
            (Value::Array(x), Value::Array(y)) => {
                assert_eq!(x.len(), y.len(), "{path}");
                for (i, (a, b)) in x.iter().zip(y).enumerate() {
                    compare(a, b, &format!("{path}[{i}]"));
                }
            }
            (Value::Object(x), Value::Object(y)) => {
                assert_eq!(x.len(), y.len(), "{path}: {:?} vs {:?}", x.keys(), y.keys());
                for (k, b) in y {
                    assert!(x.contains_key(k), "missing {path}.{k}");
                    compare(&x[k], b, &format!("{path}.{k}"));
                }
            }
            _ => assert_eq!(actual, expected, "{path}"),
        }
    }

    #[test]
    fn validation_and_partial_weeks() {
        for s in ["2026-00", "2026-13", "2026-1", "X", "2026-01-01"] {
            assert!(first_day(s).is_err());
        }
        let day = first_day("2026-01").unwrap();
        let (_, w) = weeks(Some(day), day);
        assert_eq!(w[0], json!({"start":"2026-01-01","end":"2026-01-04"}));
        assert_eq!(w[4], json!({"start":"2026-01-26","end":"2026-01-31"}));
        assert_eq!(weeks(None, day).1.len(), 12);
    }

    #[test]
    fn admin_activity_is_included_only_in_own_report() {
        let teams = [Team {
            id: "a".into(),
            name: "A".into(),
            division: "tps".into(),
        }];
        let people = [Person {
            id: "admin".into(),
            short_name: "Admin".into(),
            full_name: "Admin Trial".into(),
            active: true,
            role: "admin".into(),
            active_teams: vec!["a".into()],
            cert_teams: vec!["a".into()],
            activity_teams: vec!["a".into()],
            buckets: vec![(0, 3)],
            counts: Some(json!({"training":1})),
            expiring: vec![],
        }];
        let current = measure(&[], None);
        let (_, series, certs, _) = report_tables(&teams, &people, &current, 1, Some("admin"));
        assert_eq!(series[0]["counts"], json!([3]));
        assert_eq!(certs["total"]["training"], 1);
        let (_, series, _, _) = report_tables(&teams, &people, &current, 1, None);
        assert!(series.is_empty());
    }

    #[sqlx::test]
    async fn reports_respect_selected_teams_and_reach(db: PgPool) {
        sqlx::raw_sql(r#"
            INSERT INTO tenants(id,name,division,created_at,updated_at)
            VALUES ('a','A','tps',0,0), ('b','B','ps',0,0), ('c','C','ps',0,0);
            INSERT INTO personnel(id,email,full_name,short_name,role,active)
            VALUES ('o','o@test','Origin','O','staff',true), ('p','p@test','Partner','P','staff',true),
                   ('x','x@test','Former','X','staff',false), ('y','y@test','Other','Y','staff',true);
            INSERT INTO tenant_members(tenant_id,personnel_id,active,created_at,updated_at)
            VALUES ('a','o',true,0,0),('b','p',true,0,0),('a','x',false,0,1),('b','x',false,0,2);
            INSERT INTO customers(id,name,normalized_name,created_by,created_at,updated_at)
            VALUES ('customer','Customer','customer','o',0,0);
            INSERT INTO projects(id,tenant_id,customer_id,owner_id,deal_value,deal_currency,
                                 is_closed,funnel_status,target_close_month,created_by,created_at,updated_at)
            VALUES ('won','a','customer','o',400,'IDR',true,'won',NULL,'o',0,0),
                   ('open','a','customer','o',100,'USD',false,'commit','2026-01','o',1767200400000,0),
                   ('old','a','customer','o',500,'IDR',false,'in_funnel',NULL,'o',1767200399999,0),
                   ('outside','c','customer','p',800,'IDR',false,'commit','2026-01','o',1767200400000,0),
                   ('hidden','a','customer','y',900,'IDR',false,'commit','2026-01','o',1767200400000,0);
            INSERT INTO project_divisions(project_id,tenant_id,owner_id,joined_at)
            VALUES ('won','b','p',0);
            INSERT INTO project_stages(id,project_id,stage,date,created_by,created_at)
            VALUES ('stage','won','close_won','2026-01-02','o',0);
            INSERT INTO products(id,tenant_id,name) VALUES ('one','a','One'),('two','a','Two');
            INSERT INTO project_products(project_id,product_id)
            VALUES ('won','one'),('won','two'),('open','one');
            INSERT INTO product_targets(id,product_key,product_name,year,currency,months,aliases,updated_at)
            VALUES ('t','brand-one','Brand-One',2026,'IDR','{1000,0,0,0,0,0,0,0,0,0,0,0}','{one}',0);
            INSERT INTO target_rates(year,usd_idr,updated_at) VALUES (2026,16000,0);
            INSERT INTO activities(id,tenant_id,personnel_id,type,date,summary,source,created_by,created_at,updated_at)
            VALUES ('act','a','o','meeting','2026-01-04','test','manual','o',0,0);
            INSERT INTO certifications(id,personnel_id,issuer,name,kind,status,date,expiry,created_at,updated_at)
            VALUES ('cert','x','Org','Cert','certification','pass','2026-01-07',
                    '2026-05-01',0,0);
        "#).execute(&db).await.unwrap();
        let mut actor = Actor {
            id: "o".into(),
            user: "u".into(),
            admin: false,
            selected: vec!["a".into(), "b".into()],
            reach: vec!["o".into(), "p".into(), "x".into()],
            subs: vec![],
            access: vec![],
            person: json!({}),
        };
        let month = Params::from([("month".into(), "2026-01".into())]);
        let Json(r) = summary_on(
            db.clone(),
            actor.clone(),
            month.clone(),
            NaiveDate::from_ymd_opt(2026, 1, 31).unwrap(),
        )
        .await
        .unwrap();
        let expected = serde_json::from_str(include_str!("reports/reference.json")).unwrap();
        compare(&r, &expected, "report");
        assert_eq!(r["kpi"]["projects_handled"], 2);
        assert_eq!(r["kpi"]["pipeline_value_usd"], 100);
        assert_eq!(r["kpi"]["bundle"], 1);
        assert_eq!(r["kpi_delta"]["pipeline_value_idr"], -500);
        assert!(r["kpi_delta"]["win_rate"].is_null());
        assert_eq!(r["trend"][0]["month"], "2025-08");
        assert_eq!(r["breakdown"]["rows"][0]["projects_handled"], 2);
        assert_eq!(r["breakdown"]["rows"][1]["projects_handled"], 1);
        assert_eq!(r["by_tenant"][1]["kpi"]["close_won"], 1);
        assert_eq!(r["by_division"][0]["kpi"]["close_won"], 1);
        assert_eq!(r["by_division"][1]["kpi"]["close_won"], 1);
        assert_eq!(
            r["productivity"]["series"][0]["counts"],
            json!([1, 0, 0, 0, 0])
        );
        assert_eq!(
            r["cert_recap"]["rows"][2]["tenants"],
            json!([{"id":"b","name":"B"}])
        );
        assert_eq!(r["cert_recap"]["total"]["certification_passed"], 1);
        assert_eq!(r["attention"]["expiring_certs"][0]["id"], "cert");

        let quarter = Params::from([
            ("year".into(), "2026".into()),
            ("quarter".into(), "1".into()),
        ]);
        let Json(i) = insights(
            State(db.clone()),
            Extension(actor.clone()),
            Query(quarter.clone()),
        )
        .await
        .unwrap();
        assert_eq!(i["quarters"][0]["won"]["idr"], 400);
        assert_eq!(
            i["quarters"][0]["commit"],
            json!({"usd":100,"idr":1_600_000})
        );
        assert_eq!(i["funnel"][1]["count"], 1);
        assert_eq!(i["products"][0]["won"]["idr"], 200);
        assert_eq!(i["products"][0]["forecast"]["usd"], 100);
        assert_eq!(i["products"][0]["commit"], i["quarters"][0]["commit"]);
        assert_eq!(i["products"][1]["won"]["idr"], 200);
        // The catalog product "One" counts for the target "Brand-One" through its alias.
        assert_eq!(i["products"][0]["name"], "Brand-One");
        assert_eq!(i["products"][0]["target"]["idr"], 1000);
        assert_eq!(i["usd_idr_rate"], 16000);

        // The brand's own rate wins, and only works while the year has a rate.
        for (sql, idr) in [
            ("UPDATE product_targets SET usd_idr_rate=20000", 2_000_000),
            ("DELETE FROM target_rates", 0),
        ] {
            sqlx::raw_sql(sql).execute(&db).await.unwrap();
            let Json(i) = insights(
                State(db.clone()),
                Extension(actor.clone()),
                Query(quarter.clone()),
            )
            .await
            .unwrap();
            let expected = json!({"usd":100,"idr":idr});
            assert_eq!(i["quarters"][0]["commit"], expected);
            assert_eq!(i["funnel"][2]["value"], expected);
            assert_eq!(i["products"][0]["forecast"], expected);
        }

        let year = Params::from([("year".into(), "2026".into())]);
        let Json(m) = monthly_won(
            State(db.clone()),
            Extension(actor.clone()),
            Query(year.clone()),
        )
        .await
        .unwrap();
        assert_eq!(m["items"].as_array().unwrap().len(), 2);
        assert_eq!(m["items"][0]["name"], "Brand-One");
        assert_eq!(
            m["items"][0]["idr"],
            json!([200, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
        );
        assert_eq!(m["items"][1]["name"], "Two");
        let mut outsider = actor.clone();
        outsider.reach = vec!["y".into()];
        let Json(m) = monthly_won(State(db.clone()), Extension(outsider), Query(year))
            .await
            .unwrap();
        assert_eq!(m["items"], json!([]));

        actor.selected = vec!["b".into()];
        actor.reach = vec!["p".into()];
        let Json(i) = insights(State(db.clone()), Extension(actor.clone()), Query(quarter))
            .await
            .unwrap();
        assert_eq!(i["leaderboard"][0]["personnel"]["id"], "o");
        assert_eq!(i["quarters"][0]["target"]["idr"], 1000);
        let Json(r) = summary(
            State(db.clone()),
            Extension(actor.clone()),
            Query(month.clone()),
        )
        .await
        .unwrap();
        assert_eq!(r["kpi"]["projects_handled"], 1);
        assert!(r["by_division"].is_null());
        assert_eq!(r["cert_recap"]["total"]["certification"], 0);
        let mut invalid = month;
        invalid.insert("tps".into(), "x".into());
        let Json(r) = summary(State(db), Extension(actor), Query(invalid))
            .await
            .unwrap();
        assert_eq!(r["kpi"]["projects_handled"], 0);
        assert_eq!(r["breakdown"]["rows"], json!([]));
    }
}
