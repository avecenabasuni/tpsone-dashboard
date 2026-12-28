//! Queueing and delivery against a small SMTP stand-in. All data is synthetic.
use super::*;
use crate::mail::{self, Mail, MailConfig};
use std::sync::{Arc, Mutex};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

#[derive(Clone)]
struct Smtp {
    port: u16,
    /// The reply to every recipient.
    reply: Arc<Mutex<&'static str>>,
    received: Arc<Mutex<Vec<String>>>,
}

impl Smtp {
    async fn start() -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let smtp = Self {
            port: listener.local_addr().unwrap().port(),
            reply: Arc::new(Mutex::new("250 OK")),
            received: Default::default(),
        };
        let server = smtp.clone();
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                tokio::spawn(server.clone().session(stream));
            }
        });
        smtp
    }

    async fn session(self, stream: tokio::net::TcpStream) {
        let (read, mut write) = stream.into_split();
        let mut lines = BufReader::new(read).lines();
        write.write_all(b"220 test\r\n").await.unwrap();
        let mut data: Option<String> = None;
        while let Ok(Some(line)) = lines.next_line().await {
            let reply = if let Some(body) = data.as_mut() {
                if line != "." {
                    body.push_str(&line);
                    body.push('\n');
                    continue;
                }
                self.received.lock().unwrap().push(data.take().unwrap());
                "250 OK"
            } else if line.starts_with("RCPT") {
                *self.reply.lock().unwrap()
            } else if line == "DATA" {
                data = Some(String::new());
                "354 go"
            } else {
                "250 OK"
            };
            if write
                .write_all(format!("{reply}\r\n").as_bytes())
                .await
                .is_err()
            {
                return;
            }
        }
    }

    fn answer(&self, reply: &'static str) {
        *self.reply.lock().unwrap() = reply;
    }

    /// Received messages with the transfer encoding of the body undone, enough for ASCII checks.
    fn messages(&self) -> Vec<String> {
        let received = self.received.lock().unwrap();
        received
            .iter()
            .map(|m| m.replace("=\n", "").replace("=3D", "="))
            .collect()
    }
}

fn settings(port: u16) -> MailConfig {
    let port = port.to_string();
    MailConfig::parse(|name| match name {
        "RADAR_SMTP_HOST" => Some("127.0.0.1".into()),
        "RADAR_SMTP_PORT" => Some(port.clone()),
        "RADAR_SMTP_SECURITY" => Some("none".into()),
        "RADAR_MAIL_FROM" => Some("RADAR <radar@berca.co.id>".into()),
        _ => None,
    })
    .unwrap()
    .unwrap()
}

/// The router with email on, and everyone on the office domain.
async fn office(db: &PgPool, port: u16) -> Router {
    let _ = seed(db).await;
    sql(db, "update personnel set email=id||'@berca.co.id';").await;
    let mail = Mail::new(Some(settings(port)));
    app_with_mail(db.clone(), mail)
}

async fn queue(db: &PgPool, day: &str) -> i64 {
    mail::queue_reminders(db, day.parse().unwrap())
        .await
        .unwrap()
}

async fn send(db: &PgPool, smtp: &Smtp) {
    mail::deliver(db, &settings(smtp.port)).await.unwrap();
}

async fn outbox(db: &PgPool) -> Vec<(String, String, String, i32)> {
    sqlx::query_as(
        "select personnel_id,kind,state,attempts from email_outbox order by personnel_id,created_at",
    )
    .fetch_all(db)
    .await
    .unwrap()
}

fn row(person: &str, kind: &str, state: &str, attempts: i32) -> (String, String, String, i32) {
    (person.into(), kind.into(), state.into(), attempts)
}

const DEALS: &str = "insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,target_close_month,license_end,deal_reg) values
    ('late','ps','peer','c','peer',ms(),0,'above_funnel',month(-1),null,null),
    ('far-off','ps','peer','c','peer',ms(),0,'commit',null,day(80),null);";

#[sqlx::test]
async fn one_email_per_occurrence_of_important_items(db: PgPool) {
    let smtp = Smtp::start().await;
    let r = office(&db, smtp.port).await;
    sql(&db, DEALS).await;
    run(&r, "reminders").await;
    assert_eq!(queue(&db, "2026-12-21").await, 1);
    assert_eq!(queue(&db, "2026-12-21").await, 0, "once a day");
    assert_eq!(queue(&db, "2026-12-22").await, 0, "nothing new since");
    send(&db, &smtp).await;
    send(&db, &smtp).await;
    assert_eq!(outbox(&db).await, [row("peer", "reminders", "sent", 1)]);
    let messages = smtp.messages();
    assert_eq!(messages.len(), 1);
    let message = &messages[0];
    assert!(message.contains("To: peer@berca.co.id"));
    assert!(message.contains("Subject: RADAR: 1 pengingat penting"));
    assert!(message.contains("text/plain") && message.contains("text/html"));
    assert!(message.contains("/funnel?project=late"));
    assert!(
        !message.contains("project=far-off"),
        "80 days and deal registration can wait"
    );

    // A new item is mailed on its own; what was mailed before is not repeated.
    sql(&db, "insert into projects(id,tenant_id,owner_id,customer_id,created_by,created_at,updated_at,funnel_status,target_close_month)
        values ('second','ps','peer','c','peer',ms(),0,'above_funnel',month(-2));").await;
    run(&r, "reminders").await;
    assert_eq!(queue(&db, "2026-12-23").await, 1);
    send(&db, &smtp).await;
    let second = &smtp.messages()[1];
    assert!(second.contains("project=second") && !second.contains("project=late"));
}

#[sqlx::test]
async fn resolved_read_and_hidden_items_are_skipped(db: PgPool) {
    let smtp = Smtp::start().await;
    let r = office(&db, smtp.port).await;
    sql(&db, DEALS).await;
    run(&r, "reminders").await;
    let requeue = async || {
        sql(&db, "delete from email_outbox;").await;
        assert_eq!(queue(&db, "2026-12-21").await, 1);
    };
    for change in [
        "update projects set target_close_month=month(1) where id='late';",
        "update notifications set read_at=ms();",
        "update notifications set snoozed_until=ms()+3600000;",
        "update tenant_members set active=false where personnel_id='peer';",
        "update personnel set email='peer@example.invalid' where id='peer';",
        "update personnel set active=false where id='peer';",
    ] {
        requeue().await;
        sqlx::raw_sql(change).execute(&db).await.unwrap();
        send(&db, &smtp).await;
        assert_eq!(
            outbox(&db).await,
            [row("peer", "reminders", "skipped", 1)],
            "{change}"
        );
        sql(
            &db,
            "update projects set target_close_month=month(-1) where id='late';
            update notifications set read_at=null,snoozed_until=null;
            update tenant_members set active=true where personnel_id='peer';
            update personnel set email='peer@berca.co.id',active=true where id='peer';",
        )
        .await;
    }
    assert!(smtp.messages().is_empty());
}

#[sqlx::test]
async fn mutes_and_switches_stop_email(db: PgPool) {
    let smtp = Smtp::start().await;
    let r = office(&db, smtp.port).await;
    sql(&db, DEALS).await;
    run(&r, "reminders").await;
    let save = async |body: Value| {
        call(
            &r,
            "peer",
            "PUT",
            "/notifications/preferences",
            "",
            body,
            200,
        )
        .await
    };
    let v = save(json!({"muted":["overdue"]})).await;
    assert_eq!(
        (
            &v["email_digest"],
            &v["email_reminders"],
            &v["email_available"]
        ),
        (&json!(true), &json!(true), &json!(true))
    );
    assert_eq!(queue(&db, "2026-12-21").await, 0, "muted kind");
    save(json!({"muted":[],"email_reminders":false})).await;
    assert_eq!(queue(&db, "2026-12-21").await, 0, "switched off");
    let v = save(json!({"muted":[]})).await;
    assert_eq!(v["email_reminders"], false, "an old client changes nothing");
    call(
        &r,
        "peer",
        "PUT",
        "/notifications/preferences",
        "",
        json!({"muted":[],"email_digest":"no"}),
        400,
    )
    .await;
    save(json!({"muted":[],"email_reminders":true})).await;
    sql(
        &db,
        "update personnel set email='peer@example.invalid' where id='peer';",
    )
    .await;
    assert_eq!(queue(&db, "2026-12-21").await, 0, "outside the domain");
    assert!(outbox(&db).await.is_empty());
}

#[sqlx::test]
async fn the_supervisor_is_mailed_about_escalations(db: PgPool) {
    let smtp = Smtp::start().await;
    let r = office(&db, smtp.port).await;
    sql(&db, DEALS).await;
    run(&r, "reminders").await;
    sql(
        &db,
        "update reminders set created_at=ms()-8*86400000::bigint;",
    )
    .await;
    run(&r, "reminders").await;
    queue(&db, "2026-12-21").await;
    send(&db, &smtp).await;
    let messages = smtp.messages();
    let boss = messages
        .iter()
        .find(|m| m.contains("To: boss@berca.co.id"))
        .unwrap();
    assert!(boss.contains("Eskalasi dari tim Anda") && boss.contains("project=late"));
    // The missing deal registration of the other deal is named, so the supervisor knows what is late.
    assert!(boss.contains("project=far-off") && boss.contains("Belum deal registration"));
}

#[sqlx::test]
async fn temporary_failures_are_retried_and_permanent_ones_are_not(db: PgPool) {
    let smtp = Smtp::start().await;
    let r = office(&db, smtp.port).await;
    sql(&db, DEALS).await;
    run(&r, "reminders").await;
    queue(&db, "2026-12-21").await;
    let due = async || sql(&db, "update email_outbox set available_at=0;").await;
    let wait = async || -> i64 {
        sqlx::query_scalar("select available_at from email_outbox")
            .fetch_one(&db)
            .await
            .unwrap()
    };
    smtp.answer("451 try later");
    for (attempts, minutes) in [(1, 5), (2, 30)] {
        send(&db, &smtp).await;
        assert_eq!(
            outbox(&db).await,
            [row("peer", "reminders", "queued", attempts)]
        );
        let delay = wait().await - now();
        assert!((delay - minutes * 60_000).abs() < 30_000, "{delay}");
        send(&db, &smtp).await;
        assert_eq!(outbox(&db).await[0].3, attempts, "not before its time");
        due().await;
    }
    send(&db, &smtp).await;
    assert_eq!(outbox(&db).await, [row("peer", "reminders", "failed", 3)]);

    // A lost email does not count as sent: its items go into the next one.
    assert_eq!(queue(&db, "2026-12-22").await, 1);
    smtp.answer("550 no such user");
    send(&db, &smtp).await;
    assert_eq!(outbox(&db).await[1], row("peer", "reminders", "failed", 1));

    // A server that stopped while sending leaves a lease; after the last attempt the row is closed.
    sql(
        &db,
        "update email_outbox set state='queued',attempts=3,available_at=0;",
    )
    .await;
    send(&db, &smtp).await;
    assert!(outbox(&db).await.iter().all(|row| row.2 == "failed"));
    sql(&db, "update email_outbox set state='queued',attempts=0,available_at=0,created_at=ms()-3*86400000::bigint;").await;
    send(&db, &smtp).await;
    assert!(outbox(&db).await.iter().all(|row| row.2 == "failed"));
    assert!(smtp.messages().is_empty());
}

#[sqlx::test]
async fn at_most_twenty_messages_at_a_time(db: PgPool) {
    let smtp = Smtp::start().await;
    let _ = office(&db, smtp.port).await;
    sql(
        &db,
        "insert into email_outbox(id,personnel_id,kind,dedupe_key,available_at,created_at)
        select 'm'||n,'peer','reminders','m'||n,0,ms() from generate_series(1,23) n;",
    )
    .await;
    send(&db, &smtp).await;
    let left: i64 = sqlx::query_scalar("select count(*) from email_outbox where state='queued'")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(left, 3);
}

#[sqlx::test]
async fn the_monday_summary_is_mailed_once(db: PgPool) {
    let smtp = Smtp::start().await;
    let r = office(&db, smtp.port).await;
    sql(&db, DEALS).await;
    call(
        &r,
        "boss",
        "PUT",
        "/notifications/preferences",
        "",
        json!({"muted":[],"email_digest":false}),
        200,
    )
    .await;
    assert!(run(&r, "digest").await >= 3);
    run(&r, "digest").await;
    let rows = outbox(&db).await;
    assert!(rows.iter().all(|row| row.1 == "digest"));
    assert!(rows.iter().any(|row| row.0 == "peer"));
    assert!(!rows.iter().any(|row| row.0 == "boss"), "switched off");
    let mut per_person: Vec<_> = rows.iter().map(|row| &row.0).collect();
    per_person.dedup();
    assert_eq!(per_person.len(), rows.len());

    sql(
        &db,
        "update tenant_members set active=false where personnel_id='peer';",
    )
    .await;
    send(&db, &smtp).await;
    let rows = outbox(&db).await;
    assert!(rows.iter().any(|row| row.0 == "peer" && row.2 == "skipped"));
    let messages = smtp.messages();
    assert!(!messages.is_empty());
    assert!(
        messages
            .iter()
            .all(|m| m.contains("Subject: RADAR: ringkasan minggu ini")
                && m.contains("/dashboard")
                && !m.contains("To: peer@"))
    );
}

#[sqlx::test]
async fn test_email_and_figures_are_for_admins(db: PgPool) {
    let smtp = Smtp::start().await;
    let r = office(&db, smtp.port).await;
    let test = async |r: &Router, actor: &str, status: u16| {
        call(
            r,
            actor,
            "POST",
            "/automation/test-email",
            "",
            json!({}),
            status,
        )
        .await
    };
    test(&r, "staff", 403).await;
    test(&r, "", 401).await;
    assert_eq!(test(&r, "admin", 200).await["sent"], true);
    assert!(smtp.messages()[0].contains("To: admin@berca.co.id"));
    assert!(smtp.messages()[0].contains("Subject: RADAR: email percobaan"));
    smtp.answer("550 admin@berca.co.id unknown");
    let failed = test(&r, "admin", 502).await;
    assert_eq!(failed["error"]["message"], "Server email menolak pesan.");
    sql(
        &db,
        "update personnel set email='admin@example.invalid' where id='admin';",
    )
    .await;
    test(&r, "admin", 400).await;

    let email =
        call(&r, "admin", "GET", "/automation", "", Value::Null, 200).await["email"].clone();
    assert_eq!(
        email,
        json!({"configured":true,"queued":0,"failed":0,"last_sent_at":null})
    );

    let off = app(db.clone());
    test(&off, "admin", 409).await;
    let v = call(
        &off,
        "staff",
        "GET",
        "/notifications/preferences",
        "",
        Value::Null,
        200,
    )
    .await;
    assert_eq!(v["email_available"], false);
    sql(&db, DEALS).await;
    run(&off, "reminders").await;
    run(&off, "digest").await;
    assert!(outbox(&db).await.is_empty(), "nothing is queued while off");
}

#[sqlx::test]
async fn smtp_management(db: PgPool) {
    let smtp = Smtp::start().await;
    let server = office(&db, smtp.port).await;
    let r = app(db.clone());
    let path = "/automation/smtp";
    let probe = "/automation/smtp/test";
    let body = json!({"revision":0,"enabled":true,"host":"127.0.0.1","port":smtp.port,
        "security":"none","username":"","from":"RADAR <radar@berca.co.id>"});
    for (method, url) in [("GET", path), ("POST", path), ("POST", probe)] {
        call(&r, "staff", method, url, "", body.clone(), 403).await;
        call(&r, "", method, url, "", body.clone(), 401).await;
    }
    assert_eq!(
        call(&r, "admin", "GET", path, "", Value::Null, 200).await["source"],
        "none"
    );
    call(&r, "admin", "POST", probe, "", body.clone(), 200).await;
    assert!(smtp.messages().is_empty());
    let saved = call(&r, "admin", "POST", path, "", body.clone(), 200).await;
    assert_eq!(saved["revision"], 1);
    assert!(saved.get("password").is_none());
    let secret: String = sqlx::query_scalar("select encrypted_config from smtp_settings")
        .fetch_one(&db)
        .await
        .unwrap();
    assert!(!secret.contains("berca.co.id"));
    assert!(auth::open(&secret, false).is_err());
    assert!(auth::open(&secret, true).is_err());
    call(&r, "admin", "POST", path, "", body.clone(), 409).await;
    let mut bad = body.clone();
    bad["revision"] = json!(1);
    bad["port"] = json!(0);
    call(&r, "admin", "POST", path, "", bad.clone(), 400).await;
    let closed = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    bad["port"] = json!(closed.local_addr().unwrap().port());
    drop(closed);
    call(&r, "admin", "POST", path, "", bad, 502).await;
    let fresh = app(db.clone());
    assert_eq!(
        call(&fresh, "admin", "GET", path, "", Value::Null, 200).await,
        saved
    );
    call(
        &fresh,
        "admin",
        "POST",
        "/automation/test-email",
        "",
        json!({}),
        200,
    )
    .await;
    assert_eq!(smtp.messages().len(), 1);
    assert_eq!(
        call(
            &fresh,
            "staff",
            "GET",
            "/notifications/preferences",
            "",
            Value::Null,
            200
        )
        .await["email_available"],
        true
    );
    assert_eq!(
        call(&server, "admin", "GET", path, "", Value::Null, 200).await["source"],
        "server"
    );
    call(&server, "admin", "POST", path, "", body.clone(), 409).await;
    call(&server, "admin", "POST", probe, "", body, 409).await;
    call(&server, "admin", "POST", probe, "", json!({}), 200).await;
    let off = call(
        &r,
        "admin",
        "POST",
        path,
        "",
        json!({"revision":1,"enabled":false}),
        200,
    )
    .await;
    assert_eq!(off["enabled"], false);
    call(
        &fresh,
        "admin",
        "POST",
        "/automation/test-email",
        "",
        json!({}),
        409,
    )
    .await;
    let audit: Vec<String> =
        sqlx::query_scalar("select changes_json from audit_log where entity='smtp_settings'")
            .fetch_all(&db)
            .await
            .unwrap();
    assert!(audit.len() >= 6);
    assert!(
        audit
            .iter()
            .all(|s| !s.contains("berca.co.id") && !s.contains("127.0.0.1"))
    );
}
