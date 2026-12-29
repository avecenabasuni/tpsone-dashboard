use super::*;
use serde_json::json;
use std::collections::HashMap;

fn parse(pairs: &[(&str, &str)]) -> Result<Option<MailConfig>, String> {
    let map: HashMap<_, _> = pairs.iter().copied().collect();
    MailConfig::parse(|name| map.get(name).map(|v| v.to_string()))
}

const BASE: [(&str, &str); 3] = [
    ("RADAR_SMTP_HOST", "smtp.example.invalid"),
    ("RADAR_MAIL_FROM", "RADAR <radar@example.invalid>"),
    ("RADAR_ORIGIN", "https://radar.example.invalid"),
];

fn with(extra: &[(&'static str, &'static str)]) -> Result<Option<MailConfig>, String> {
    let mut pairs = BASE.to_vec();
    pairs.extend_from_slice(extra);
    parse(&pairs)
}

#[test]
fn email_is_off_without_a_host() {
    assert!(parse(&[]).unwrap().is_none());
    assert!(
        parse(&[("RADAR_SMTP_HOST", " "), ("RADAR_SMTP_PORT", "x")])
            .unwrap()
            .is_none()
    );
}

#[test]
fn defaults_are_encrypted_submission() {
    let config = with(&[]).unwrap().unwrap();
    assert_eq!(
        (config.port, config.security),
        (587, config::Security::StartTls)
    );
    assert!(config.login.is_none());
    let login = with(&[("RADAR_SMTP_USER", "u"), ("RADAR_SMTP_PASSWORD", "p")]);
    assert!(login.unwrap().unwrap().login.is_some());
}

#[test]
fn half_finished_setups_are_refused_with_a_reason() {
    let why = |result: Result<Option<MailConfig>, String>| result.err().unwrap();
    assert!(why(parse(&[BASE[0], BASE[2]])).contains("RADAR_MAIL_FROM is required"));
    assert!(why(with(&[("RADAR_MAIL_FROM", "nobody")])).contains("RADAR_MAIL_FROM is not"));
    assert!(why(parse(&BASE[..2])).contains("RADAR_ORIGIN must be"));
    assert!(why(with(&[("RADAR_ORIGIN", "http://localhost:5173")])).contains("RADAR_ORIGIN"));
    assert!(why(with(&[("RADAR_SMTP_PORT", "0")])).contains("RADAR_SMTP_PORT"));
    assert!(why(with(&[("RADAR_SMTP_PORT", "70000")])).contains("RADAR_SMTP_PORT"));
    assert!(why(with(&[("RADAR_SMTP_USER", "u")])).contains("RADAR_SMTP_PASSWORD"));
    assert!(why(with(&[("RADAR_SMTP_PASSWORD", "secret-value")])).contains("RADAR_SMTP_USER"));
    assert!(!why(with(&[("RADAR_SMTP_PASSWORD", "secret-value")])).contains("secret-value"));
    assert!(why(with(&[("RADAR_SMTP_SECURITY", "ssl")])).contains("starttls, tls or none"));
    assert!(why(with(&[("RADAR_SMTP_SECURITY", "none")])).contains("local test server"));
}

#[test]
fn unencrypted_delivery_is_only_for_test_hosts() {
    for host in ["localhost", "127.0.0.1", "::1", "mail", "mailpit"] {
        let config = parse(&[
            ("RADAR_SMTP_HOST", host),
            ("RADAR_SMTP_SECURITY", "none"),
            BASE[1],
        ]);
        assert!(config.is_ok(), "{host}");
    }
    let login = parse(&[
        ("RADAR_SMTP_HOST", "mailpit"),
        ("RADAR_SMTP_SECURITY", "none"),
        ("RADAR_SMTP_USER", "u"),
        ("RADAR_SMTP_PASSWORD", "p"),
        BASE[1],
    ]);
    assert!(login.err().unwrap().contains("cannot be used with a login"));
}

#[test]
fn only_the_sign_in_domain_gets_mail() {
    assert!(allowed("staff@berca.co.id"));
    assert!(allowed("Staff@BERCA.CO.ID"));
    for address in [
        "",
        "@berca.co.id",
        "staff@example.invalid",
        "staff@berca.co.id.example.invalid",
        "staff@sub.berca.co.id",
        "a@example.invalid@berca.co.id",
    ] {
        assert!(!allowed(address), "{address}");
    }
}

#[test]
fn reminders_are_escaped_counted_and_capped() {
    let mut items = vec![
        json!({"section":"overdue","project_id":"a b&c","customer":"<b>Globex</b>\n\"X\"",
        "products":"Acme, Umbra","certification":null,"due":"2026-11","person":null}),
    ];
    items.extend((0..11).map(|n| {
        json!({"section":"license","project_id":format!("p{n}"),"customer":"Initech",
        "products":null,"certification":null,"due":"2026-12-05","person":null})
    }));
    items.push(json!({"section":"escalation","kind":"certification","project_id":null,"customer":null,"products":null,
        "certification":"Cert <1>","due":"2027-01-02","person":"S"}));
    let mail = render::reminders(&items, "https://radar.example.invalid");
    assert_eq!(mail.subject, "RADAR: 13 pengingat penting");
    assert!(
        mail.html
            .contains("&lt;b&gt;Globex&lt;/b&gt; &quot;X&quot;")
    );
    assert!(!mail.html.contains("<b>Globex"));
    assert!(mail.html.contains("Cert &lt;1&gt;"));
    assert!(mail.text.contains(
        "- <b>Globex</b> \"X\"\n  Acme, Umbra\n  November 2026\n  https://radar.example.invalid/funnel?project=a+b%26c\n"
    ));
    assert!(mail.text.contains("Initech\n  5 Desember 2026"));
    assert!(mail.text.contains("- Dan 1 lainnya.\n"));
    assert!(
        mail.text
            .contains("Cert <1>\n  2 Januari 2027\n  Sertifikasi akan atau sudah berakhir\n  Milik S\n  https://radar.example.invalid/dashboard")
    );
    // Escalations come first.
    assert!(mail.text.find("Eskalasi").unwrap() < mail.text.find("Lewat target closing").unwrap());
    for part in [&mail.text, &mail.html] {
        assert!(part.contains("https://radar.example.invalid/settings?tab=notifications"));
        assert!(!part.contains("<img"));
    }
    let one = render::reminders(&items[..1], "https://radar.example.invalid");
    assert_eq!(one.subject, "RADAR: 1 pengingat penting");
    assert!(
        one.text
            .starts_with("Ada 1 hal yang perlu Anda tindak lanjuti.")
    );
}

#[test]
fn the_digest_has_counts_and_percentages_but_no_amounts() {
    let data = json!({"scope":"team","counts":{"open":4,"stale":0,"overdue":2},
        "last_week":{"created":1,"won":0,"activities":7},
        "gaps":[{"brand":"Acme & Co","currency":"IDR","target":9_000_000_000_i64,"actual":1_000_000_000_i64,"month":3},
                {"brand":"Umbra","currency":"USD","target":123456,"actual":0,"month":1}]});
    let mail = render::digest(&data, "http://localhost:5173");
    assert_eq!(mail.subject, "RADAR: ringkasan minggu ini");
    for line in [
        "Ringkasan Senin untuk tim Anda.",
        "- Deal terbuka: 4",
        "- Lewat target closing: 2",
        "- Aktivitas: 7",
        "- Acme & Co: kurang 89% dari target (Januari sampai Maret)",
        "- Umbra: kurang 100% dari target (Januari)",
        "Buka dashboard: http://localhost:5173/dashboard",
    ] {
        assert!(mail.text.contains(line), "{line}\n{}", mail.text);
    }
    assert!(mail.html.contains("Acme &amp; Co"));
    for amount in ["9000000000", "1000000000", "123456", "IDR", "USD", "Rp"] {
        assert!(!mail.text.contains(amount), "{amount}");
        assert!(!mail.html.contains(amount), "{amount}");
    }
}
