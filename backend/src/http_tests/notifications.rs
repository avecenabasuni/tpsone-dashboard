//! Reminders, escalation, events and weekly summaries through the router. All data is synthetic.
use super::*;

mod backups;
mod email;

/// `day(n)` is today plus n days in Jakarta, `month(n)` the month n months from now. "staff" works in
/// the TPS team, "peer" in the PS team, "boss" leads both and "far" works in a third team.
pub(super) async fn seed(db: &PgPool) -> Router {
    let router = fixture(db).await;
    sqlx::raw_sql(r#"
        create function day(n int) returns text language sql as
            $$ select ((now() at time zone 'Asia/Jakarta')::date + n)::text $$;
        create function month(n int) returns text language sql as
            $$ select to_char((now() at time zone 'Asia/Jakarta') + make_interval(months => n), 'YYYY-MM') $$;
        create function ms() returns bigint language sql as
            $$ select (extract(epoch from now()) * 1000)::bigint $$;
        insert into tenants(id,name,division,created_at,updated_at)
        values ('ps','Licensing','ps',0,0), ('other','Other','tps',0,0);
        insert into "user"(id,email,name) values ('w','peer@example.invalid','Peer'),('b','boss@example.invalid','Boss'),('f','far@example.invalid','Far');
        insert into personnel(id,email,full_name,short_name,role,user_id) values
            ('peer','peer@example.invalid','Peer','P','staff','w'),
            ('boss','boss@example.invalid','Boss','B','spv','b'),
            ('far','far@example.invalid','Far','F','staff','f');
        update personnel set supervisor_id='boss' where id in ('staff','peer');
        insert into session(id,user_id,token,expires_at,updated_at) values
            ('w','w','peer',4102444800000,0),('b','b','boss',4102444800000,0),('f','f','far',4102444800000,0);
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at)
        values ('ps','peer',0,0), ('other','far',0,0), ('ps','boss',0,0), ('tnt_tps1','boss',0,0);
        insert into customers(id,name,normalized_name,created_by,created_at,updated_at)
        values ('c','Globex','globex','staff',0,0);
        insert into sales_people(id,name,normalized_name,division_id,created_by,created_at,updated_at)
        values ('s','Sales','sales','div_ci','staff',0,0);
        insert into products(id,name,tenant_id) values ('pt','Acme','tnt_tps1'),('pp','Acme','ps');
    "#).execute(db).await.unwrap();
    router
}

pub(super) async fn sql(db: &PgPool, text: &'static str) {
    sqlx::raw_sql(text).execute(db).await.unwrap();
}

pub(super) async fn run(r: &Router, job: &str) -> i64 {
    let v = call(
        r,
        "admin",
        "POST",
        "/automation/run",
        "",
        json!({ "job": job }),
        200,
    )
    .await;
    v["created"].as_i64().unwrap()
}

pub(super) async fn panel(r: &Router, actor: &str, tab: &str) -> Value {
    call(
        r,
        actor,
        "GET",
        &format!("/notifications?tab={tab}"),
        "",
        Value::Null,
        200,
    )
    .await
}

async fn unread(r: &Router, actor: &str) -> i64 {
    let v = call(
        r,
        actor,
        "GET",
        "/notifications/count",
        "",
        Value::Null,
        200,
    )
    .await;
    v["unread"].as_i64().unwrap()
}

pub(super) fn kinds(v: &Value) -> Vec<(&str, i64)> {
    let mut out: Vec<_> = v["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| (n["kind"].as_str().unwrap(), n["total"].as_i64().unwrap()))
        .collect();
    out.sort();
    out
}

pub(super) fn of<'a>(v: &'a Value, kind: &str) -> &'a Value {
    v["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|n| n["kind"] == kind)
        .unwrap()
}

pub(super) async fn due(db: &PgPool, person: &str) -> Vec<(String, String, Option<String>)> {
    sqlx::query_as("select kind,subject,state from radar_due(array[$1]) order by 1,2,3")
        .bind(person)
        .fetch_all(db)
        .await
        .unwrap()
}

pub(super) fn row(
    kind: &str,
    subject: &str,
    state: Option<&str>,
) -> (String, String, Option<String>) {
    (kind.into(), subject.into(), state.map(Into::into))
}

#[sqlx::test]
async fn each_division_gets_its_own_reminders(db: PgPool) {
    let _ = seed(&db).await;
    sql(&db, r#"
        insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,current_stage,
            is_closed,target_close_month,deal_reg,license_end,poc_start,poc_end) values
        -- Both divisions work on "both": licensing matters go to PS, the POC goes to TPS.
        ('both','tnt_tps1','staff','c','staff',ms(),0,'in_funnel','poc',false,month(-1),null,null,day(-5),day(-1)),
        -- Only a TPS team: a passed target close still needs someone, a deal registration does not.
        ('tps','tnt_tps1','staff','c','staff',ms(),0,'in_funnel','sizing',false,month(-1),null,null,null,null),
        ('lic','ps','peer','c','peer',ms(),0,'commit',null,false,month(1),'REG-1',day(45),null,null),
        ('won','ps','peer','c','peer',ms(),0,'won','close_won',true,null,null,day(10),null,null),
        ('lost','ps','peer','c','peer',ms(),0,'lost','close_lost',true,month(-1),null,day(10),null,null),
        ('gone','ps','peer','c','peer',ms(),0,'commit',null,false,month(-1),null,day(10),null,null),
        ('old','ps','peer','c','peer',0,0,'above_funnel',null,false,month(0),null,null,null,null),
        ('soon','tnt_tps1','staff','c','staff',ms(),0,'in_funnel','poc',false,month(1),'R',null,day(-2),day(2));
        update projects set deleted_at=1 where id='gone';
        insert into project_stages(id,project_id,tenant_id,stage,date,created_by,created_at)
            select 'poc-'||id,id,tenant_id,'poc',poc_start,owner_id,0 from projects where current_stage='poc';
        insert into project_divisions(project_id,tenant_id,owner_id,joined_at) values ('both','ps','peer',0);
        insert into certifications(id,personnel_id,issuer,name,kind,status,date,expiry,created_at,updated_at) values
        ('soon','staff','Acme','Expert','certification','pass',day(-300),day(20),0,0),
        ('renewed','staff','Acme','Pro','certification','pass',day(-300),day(5),0,0),
        ('newer','staff','ACME','pro','certification','pass',day(-3),day(700),0,0),
        ('failed','staff','Acme','Master','certification','fail',day(-300),day(5),0,0);
    "#).await;
    assert_eq!(
        due(&db, "staff").await,
        [
            row("certification", "soon", Some("30")),
            row("overdue", "tps", None),
            row("poc", "both", Some("overdue")),
            row("poc", "soon", Some("soon")),
        ]
    );
    assert_eq!(
        due(&db, "peer").await,
        [
            row("deal_reg", "both", None),
            row("license", "lic", Some("60")),
            row("overdue", "both", None),
            row("renewal", "won", Some("30")),
            row("stale", "old", None),
        ]
    );
    // Someone who left the team, and a team that was archived, get nothing.
    sql(
        &db,
        "update tenant_members set active=false where personnel_id='peer';",
    )
    .await;
    assert!(due(&db, "peer").await.is_empty());
    sql(
        &db,
        "update tenants set status='archived' where id='tnt_tps1';",
    )
    .await;
    assert_eq!(
        due(&db, "staff").await,
        [row("certification", "soon", Some("30"))]
    );
}

#[sqlx::test]
async fn reminders_follow_the_deal(db: PgPool) {
    let r = seed(&db).await;
    sql(&db, "insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,target_close_month)
        values ('one','ps','peer','c','peer',ms(),0,'above_funnel',month(-1)),('two','ps','peer','c','peer',ms(),0,'above_funnel',month(-2));").await;
    assert_eq!(run(&r, "reminders").await, 2);
    assert_eq!(run(&r, "reminders").await, 0, "nothing is reported twice");
    let list = panel(&r, "peer", "inbox").await;
    assert_eq!(kinds(&list), [("overdue", 1), ("overdue", 1)]);
    let two = list["items"]
        .as_array()
        .unwrap()
        .iter()
        .find(|n| n["items"][0]["project"]["id"] == "two")
        .unwrap();
    let item = &two["items"][0];
    assert_eq!(
        (&item["project"]["id"], &item["project"]["customer"]),
        (&json!("two"), &json!("Globex"))
    );
    assert_eq!(item["project"]["tenant_id"], "ps");
    assert_eq!(unread(&r, "peer").await, 2);
    call(
        &r,
        "peer",
        "POST",
        "/notifications/read",
        "",
        json!({"ids":[two["id"]]}),
        200,
    )
    .await;
    assert_eq!(unread(&r, "peer").await, 1);
    let remaining = panel(&r, "peer", "unread").await;
    assert_eq!(kinds(&remaining), [("overdue", 1)]);
    assert_eq!(remaining["items"][0]["items"][0]["project"]["id"], "one");
    for other in ["staff", "far", "boss", "admin"] {
        assert_eq!(unread(&r, other).await, 0, "{other}");
    }

    // Fixing the deal clears the item at once, without waiting for the next morning.
    let next: String = sqlx::query_scalar("select month(2)")
        .fetch_one(&db)
        .await
        .unwrap();
    let last: String = sqlx::query_scalar("select month(-1)")
        .fetch_one(&db)
        .await
        .unwrap();
    let patch = async |id: &str, month: &str| {
        let body = json!({ "target_close_month": month });
        call(
            &r,
            "peer",
            "PATCH",
            &format!("/projects/{id}"),
            "ps",
            body,
            200,
        )
        .await
    };
    patch("two", &next).await;
    assert_eq!(kinds(&panel(&r, "peer", "inbox").await), [("overdue", 1)]);
    patch("one", &next).await;
    assert_eq!(unread(&r, "peer").await, 0);
    assert_eq!(panel(&r, "peer", "inbox").await["items"], json!([]));
    assert_eq!(run(&r, "reminders").await, 0);

    // The same month passing again is a new occurrence.
    patch("one", &last).await;
    assert_eq!(run(&r, "reminders").await, 1);
    assert_eq!(unread(&r, "peer").await, 1);

    // Losing access to the deal also hides its notification.
    sql(&db, "update tenant_members set active=false where personnel_id='peer' and tenant_id='ps';
        insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values('other','peer',0,0);").await;
    assert_eq!(unread(&r, "peer").await, 0);
}

#[sqlx::test]
async fn read_snooze_and_mute(db: PgPool) {
    let r = seed(&db).await;
    sql(&db, "insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,target_close_month)
        values ('one','ps','peer','c','peer',ms(),0,'in_funnel',month(-1));").await;
    run(&r, "reminders").await;
    let list = panel(&r, "peer", "inbox").await;
    assert_eq!(kinds(&list), [("deal_reg", 1), ("overdue", 1)]);
    let overdue = of(&list, "overdue")["id"].as_str().unwrap().to_owned();
    let snooze = format!("/notifications/{overdue}/snooze");
    // Nobody can touch another person's notifications.
    call(&r, "staff", "POST", &snooze, "", json!({"days":1}), 404).await;
    let v = call(
        &r,
        "staff",
        "POST",
        "/notifications/read",
        "",
        json!({"ids":[overdue]}),
        200,
    )
    .await;
    assert_eq!(v["updated"], 0);
    call(&r, "peer", "POST", &snooze, "", json!({"days":2}), 400).await;
    call(
        &r,
        "peer",
        "POST",
        "/notifications/read",
        "",
        json!({"ids":[]}),
        400,
    )
    .await;
    call(
        &r,
        "peer",
        "GET",
        "/notifications?tab=nope",
        "",
        Value::Null,
        400,
    )
    .await;

    let v = call(&r, "peer", "POST", &snooze, "", json!({"days":1}), 200).await;
    let until = v["snoozed_until"].as_i64().unwrap();
    assert_eq!(until % 86_400_000, 0, "07:00 in Jakarta is midnight UTC");
    assert!(until > now() && until - now() <= 36 * 3_600_000);
    assert_eq!(kinds(&panel(&r, "peer", "inbox").await), [("deal_reg", 1)]);
    let snoozed = panel(&r, "peer", "snoozed").await;
    assert_eq!(
        (kinds(&snoozed), &snoozed["snoozed"]),
        (vec![("overdue", 1)], &json!(1))
    );
    // Reading everything leaves a snoozed notification for later.
    call(
        &r,
        "peer",
        "POST",
        "/notifications/read",
        "",
        json!({"all":true}),
        200,
    )
    .await;
    assert_eq!(unread(&r, "peer").await, 0);
    assert_eq!(kinds(&panel(&r, "peer", "unread").await), []);
    sql(
        &db,
        "update notifications set snoozed_until=ms()-1 where snoozed_until is not null;",
    )
    .await;
    assert_eq!(kinds(&panel(&r, "peer", "unread").await), [("overdue", 1)]);

    let mute = async |v: Value, status: u16| {
        call(
            &r,
            "peer",
            "PUT",
            "/notifications/preferences",
            "",
            json!({ "muted": v }),
            status,
        )
        .await
    };
    mute(json!(["nope"]), 400).await;
    mute(json!("overdue"), 400).await;
    assert_eq!(
        mute(json!(["overdue"]), 200).await["muted"],
        json!(["overdue"])
    );
    let saved = call(
        &r,
        "peer",
        "GET",
        "/notifications/preferences",
        "",
        Value::Null,
        200,
    )
    .await;
    assert_eq!(saved["muted"], json!(["overdue"]));
    sql(&db, "insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,target_close_month)
        values ('two','ps','peer','c','peer',ms(),0,'above_funnel',month(-1));").await;
    assert_eq!(run(&r, "reminders").await, 1);
    assert_eq!(
        of(&panel(&r, "peer", "inbox").await, "overdue")["total"],
        1,
        "the muted deal is not added"
    );
}

#[sqlx::test]
async fn supervisor_hears_about_items_left_for_a_week(db: PgPool) {
    let r = seed(&db).await;
    sql(&db, "insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,target_close_month,license_end,deal_reg) values
        ('late','ps','peer','c','peer',ms(),0,'above_funnel',month(-1),null,null),
        ('lic','ps','peer','c','peer',ms(),0,'commit',null,day(80),'R'),
        ('mine','tnt_tps1','staff','c','staff',ms(),0,'above_funnel',month(-1),null,null);").await;
    // Muting hides the reminder from its owner but not the delay from the supervisor.
    call(
        &r,
        "staff",
        "PUT",
        "/notifications/preferences",
        "",
        json!({"muted":["overdue"]}),
        200,
    )
    .await;
    assert_eq!(run(&r, "reminders").await, 3);
    assert_eq!(unread(&r, "staff").await, 0);
    assert_eq!(unread(&r, "boss").await, 0);
    sql(
        &db,
        "update reminders set created_at=ms()-6*86400000::bigint;",
    )
    .await;
    run(&r, "reminders").await;
    assert_eq!(unread(&r, "boss").await, 0, "six days is still fine");
    sql(
        &db,
        "update reminders set created_at=ms()-7*86400000::bigint-1000;",
    )
    .await;
    run(&r, "reminders").await;
    let list = panel(&r, "boss", "inbox").await;
    assert_eq!(
        kinds(&list),
        [("escalation", 1), ("escalation", 1)],
        "a licence at 80 days is not late"
    );
    let mut who: Vec<_> = list["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| {
            assert_eq!(n["priority"], "urgent");
            let i = &n["items"][0];
            (
                i["person"]["short_name"].as_str().unwrap(),
                i["kind"].as_str().unwrap(),
                i["project"]["id"].as_str().unwrap(),
            )
        })
        .collect();
    who.sort();
    assert_eq!(who, [("P", "overdue", "late"), ("S", "overdue", "mine")]);
    call(
        &r,
        "boss",
        "POST",
        "/notifications/read",
        "",
        json!({"all":true}),
        200,
    )
    .await;
    run(&r, "reminders").await;
    assert_eq!(unread(&r, "boss").await, 0, "escalated once");
    // Without membership in the PS team the supervisor cannot open that deal, so it is not listed.
    sql(
        &db,
        "update tenant_members set active=false where personnel_id='boss' and tenant_id='ps';",
    )
    .await;
    assert_eq!(
        kinds(&panel(&r, "boss", "inbox").await),
        [("escalation", 1)]
    );

    let set = async |days: Value, status: u16| {
        call(
            &r,
            "admin",
            "PATCH",
            "/automation",
            "",
            json!({ "escalate_days": days }),
            status,
        )
        .await
    };
    set(json!(0), 400).await;
    assert_eq!(set(json!(14), 200).await["escalate_days"], 14);
}

#[sqlx::test]
async fn mentions_and_hand_overs(db: PgPool) {
    let r = seed(&db).await;
    sql(&db, "insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values('ps','far',0,0);
        insert into personnel_products(personnel_id,product_id,tenant_id) values('far','pp','ps');").await;
    let body = json!({"tenant_id":"tnt_tps1","customer_id":"c","sales_person_id":"s","owner_id":"staff","product_ids":["pt"]});
    let deal = call(&r, "admin", "POST", "/projects", "", body.clone(), 201).await;
    let key = deal["id"].as_str().unwrap().to_owned();
    let list = panel(&r, "staff", "inbox").await;
    assert_eq!(kinds(&list), [("assigned", 1)]);
    assert_eq!(
        of(&list, "assigned")["items"][0]["person"]["short_name"],
        "A"
    );
    call(&r, "staff", "POST", "/projects", "", json!({"tenant_id":"tnt_tps1","customer_id":"c","sales_person_id":"s","product_ids":["pt"]}), 201).await;
    assert_eq!(
        kinds(&panel(&r, "staff", "inbox").await),
        [("assigned", 1)],
        "own deals are no news"
    );

    // "boss" reads the deal through the team.
    let comments = format!("/projects/{key}/comments");
    let c = call(
        &r,
        "staff",
        "POST",
        &comments,
        "",
        json!({"body":"@{boss} dan @{staff}, tolong cek"}),
        201,
    )
    .await;
    assert_eq!(unread(&r, "boss").await, 1);
    assert_eq!(
        kinds(&panel(&r, "staff", "inbox").await),
        [("assigned", 1)],
        "nobody is told about their own comment"
    );
    let list = panel(&r, "boss", "inbox").await;
    let item = &of(&list, "mention")["items"][0];
    assert_eq!(item["excerpt"], "@B dan @S, tolong cek");
    assert_eq!(
        (&item["person"]["short_name"], &item["project"]["id"]),
        (&json!("S"), &json!(key))
    );
    call(
        &r,
        "boss",
        "POST",
        "/notifications/read",
        "",
        json!({"all":true}),
        200,
    )
    .await;
    let comment = format!("{comments}/{}", c["id"].as_str().unwrap());
    call(
        &r,
        "staff",
        "PATCH",
        &comment,
        "",
        json!({"body":"@{boss} sudah beres"}),
        200,
    )
    .await;
    assert_eq!(unread(&r, "boss").await, 0, "an edit does not notify again");
    call(&r, "staff", "DELETE", &comment, "", Value::Null, 200).await;
    assert_eq!(panel(&r, "boss", "inbox").await["items"], json!([]));

    // A colleague of the same team who cannot open the deal does not learn about it.
    sql(&db, "insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values('tnt_tps1','peer',0,0);").await;
    call(
        &r,
        "staff",
        "POST",
        &comments,
        "",
        json!({"body":"@{peer} info"}),
        201,
    )
    .await;
    assert_eq!(unread(&r, "peer").await, 0);

    // Handing the deal over tells the new owner, and the old one no longer sees it.
    call(
        &r,
        "admin",
        "PATCH",
        &format!("/projects/{key}"),
        "",
        json!({"owner_id":"peer"}),
        200,
    )
    .await;
    assert_eq!(
        kinds(&panel(&r, "peer", "inbox").await),
        [("assigned", 1), ("mention", 1)]
    );
    assert_eq!(panel(&r, "staff", "inbox").await["items"], json!([]));
}

#[sqlx::test]
async fn monday_summary_matches_each_role(db: PgPool) {
    let r = seed(&db).await;
    sql(&db, r#"
        insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,target_close_month,current_stage,poc_start,poc_end) values
        ('one','ps','peer','c','peer',ms(),0,'in_funnel',month(-4),null,null,null),
        ('two','tnt_tps1','staff','c','staff',0,0,'in_funnel',null,'poc',day(-9),day(-2));
        insert into target_rates(year,usd_idr,updated_at) values (extract(year from date_trunc('week', now() at time zone 'Asia/Jakarta'))::bigint,10000,0);
        insert into product_targets(id,product_key,product_name,year,currency,months,actuals,updated_at) select x.k,x.k,x.n,
            extract(year from date_trunc('week', now() at time zone 'Asia/Jakarta'))::bigint,x.c,array_fill(x.t,array[12]),array_prepend(x.a,array_fill(0::bigint,array[11])),0
            from (values ('acme','Acme','USD',100::bigint,40::bigint),('umbra','Umbra','IDR',9000000,1000000),('done','Done','USD',10,10)) x(k,n,c,t,a);
        insert into personnel_products(personnel_id,product_id,tenant_id) values ('staff','pt','tnt_tps1');
    "#).await;
    let (first, second) = tokio::join!(run(&r, "digest"), run(&r, "digest"));
    assert_eq!(
        first + second,
        4,
        "one each, and \"far\" has nothing to report"
    );
    assert_eq!(run(&r, "digest").await, 0, "once a week");
    let digest =
        async |actor: &str| of(&panel(&r, actor, "inbox").await, "digest")["digest"].clone();

    let staff = digest("staff").await;
    assert_eq!(staff["scope"], "self");
    assert_eq!(
        staff["counts"],
        json!({"open":1,"stale":1,"poc":1,"certification":0})
    );
    assert_eq!(
        staff["gaps"],
        json!([{"brand":"Acme","currency":"USD","target":100,"actual":40,"month":1}]),
        "only own brands"
    );
    let peer = digest("peer").await;
    assert_eq!(
        peer["counts"],
        json!({"open":1,"stale":0,"overdue":1,"deal_reg":1,"closing":0,"license":0})
    );
    assert_eq!(peer["gaps"], json!([]));

    let boss = digest("boss").await;
    assert_eq!(
        (&boss["scope"], &boss["counts"]["open"]),
        (&json!("team"), &json!(2))
    );
    let names: Vec<_> = boss["people"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| p["short_name"].as_str().unwrap())
        .collect();
    assert_eq!(names.len(), 2);
    let brands: Vec<_> = boss["gaps"]
        .as_array()
        .unwrap()
        .iter()
        .map(|g| g["brand"].clone())
        .collect();
    assert_eq!(
        brands,
        ["Umbra", "Acme"],
        "ranked in one currency, brands on target left out"
    );

    let admin = digest("admin").await;
    assert_eq!(admin["scope"], "company");
    assert_eq!(admin["divisions"][0]["counts"]["overdue"], 1);
    assert_eq!(admin["divisions"][1]["counts"]["poc"], 1);

    // Stored figures do not outlive the role they were made for.
    sql(
        &db,
        "update personnel set role='staff',is_admin=false where id='admin';
              insert into tenant_members(tenant_id,personnel_id,created_at,updated_at) values ('tnt_tps1','admin',0,0);
              update personnel set supervisor_id=null where supervisor_id='boss';",
    )
    .await;
    for (actor, kept) in [("admin", 0), ("boss", 0), ("staff", 1)] {
        let list = panel(&r, actor, "inbox").await;
        let digests = list["items"].as_array().unwrap().iter();
        let count = digests.filter(|n| n["kind"] == "digest").count();
        assert_eq!(count, kept, "{actor}");
    }
}

#[sqlx::test]
async fn automation_is_for_admins(db: PgPool) {
    let r = seed(&db).await;
    for actor in ["staff", "boss"] {
        call(&r, actor, "GET", "/automation", "", Value::Null, 403).await;
        call(
            &r,
            actor,
            "PATCH",
            "/automation",
            "",
            json!({"escalate_days":3}),
            403,
        )
        .await;
        call(
            &r,
            actor,
            "POST",
            "/automation/run",
            "",
            json!({"job":"reminders"}),
            403,
        )
        .await;
    }
    call(&r, "", "GET", "/notifications", "", Value::Null, 401).await;
    call(
        &r,
        "admin",
        "POST",
        "/automation/run",
        "",
        json!({"job":"nope"}),
        400,
    )
    .await;
    let v = call(&r, "admin", "GET", "/automation", "", Value::Null, 200).await;
    assert_eq!(
        (&v["escalate_days"], &v["jobs"][0]["name"]),
        (&json!(7), &json!("reminders"))
    );
    assert_eq!(v["jobs"][0]["last"], Value::Null);
    run(&r, "reminders").await;
    let v = call(&r, "admin", "GET", "/automation", "", Value::Null, 200).await;
    assert_eq!(v["jobs"][0]["last"]["run_key"], "manual");
}

#[sqlx::test]
async fn pages_never_skip_notifications_of_the_same_moment(db: PgPool) {
    let r = seed(&db).await;
    sql(&db, r#"insert into notifications(id,personnel_id,kind,data,created_at)
        select 'n'||lpad(g::text,3,'0'),'peer','digest',jsonb_build_object('week',g),ms() from generate_series(1,65) g;"#).await;
    let mut seen = std::collections::HashSet::new();
    let mut next = String::new();
    for size in [30, 30, 5] {
        let url = format!("/notifications?tab=inbox{next}");
        let page = call(&r, "peer", "GET", &url, "", Value::Null, 200).await;
        let items = page["items"].as_array().unwrap();
        assert_eq!(items.len(), size);
        seen.extend(items.iter().map(|n| n["id"].as_str().unwrap().to_owned()));
        next = format!("&before={}", page["next"].as_str().unwrap_or("end"));
    }
    assert_eq!((seen.len(), next.as_str()), (65, "&before=end"));
    // A lower-priority, newer digest must not hide an older overdue deal on page one.
    sql(&db, "insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,target_close_month)
        values ('late','ps','peer','c','peer',ms(),0,'above_funnel',month(-1));").await;
    run(&r, "reminders").await;
    sql(
        &db,
        "update notifications set created_at=1 where kind='overdue';",
    )
    .await;
    let first = panel(&r, "peer", "inbox&sort=priority").await;
    assert_eq!(first["items"][0]["kind"], "overdue");
    assert_eq!(first["items"][1]["priority"], "info");
    let cursor = first["next"].as_str().unwrap();
    let second = panel(&r, "peer", &format!("inbox&sort=priority&before={cursor}")).await;
    assert_eq!(second["items"].as_array().unwrap().len(), 30);
    assert!(
        second["items"]
            .as_array()
            .unwrap()
            .iter()
            .all(|n| !first["items"].as_array().unwrap().contains(n))
    );
    let filtered = panel(&r, "peer", "inbox&priority=attention").await;
    assert_eq!(kinds(&filtered), [("overdue", 1)]);
    assert_eq!(filtered["unread"], 66);
    for bad in ["7", "x_y", "_"] {
        let url = format!("/notifications?before={bad}");
        call(&r, "peer", "GET", &url, "", Value::Null, 400).await;
    }
}
