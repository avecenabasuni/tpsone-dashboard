//! Messages as plain text and simple HTML. No images and nothing that tracks the reader.
use serde_json::Value;

/// Items listed per section; the rest is only counted.
const LISTED: usize = 10;
const MONTHS: [&str; 12] = [
    "Januari",
    "Februari",
    "Maret",
    "April",
    "Mei",
    "Juni",
    "Juli",
    "Agustus",
    "September",
    "Oktober",
    "November",
    "Desember",
];
const SECTIONS: [(&str, &str); 7] = [
    ("contract", "Kontrak yang perlu ditindaklanjuti"),
    ("escalation", "Eskalasi dari tim Anda"),
    ("overdue", "Lewat target closing"),
    ("license", "Lisensi akan atau sudah berakhir"),
    ("renewal", "Deal siap dibuatkan renewal"),
    ("poc", "POC lewat jadwal"),
    ("certification", "Sertifikasi akan atau sudah berakhir"),
];
/// What is late, for escalations: their section mixes every kind.
const ESCALATED: [(&str, &str); 8] = [
    ("contract", "Kontrak belum ditautkan ke deal renewal"),
    ("overdue", "Lewat target closing"),
    ("license", "Lisensi akan atau sudah berakhir"),
    ("renewal", "Renewal belum dibuat"),
    ("deal_reg", "Belum deal registration"),
    ("poc", "POC belum ditindak"),
    ("stale", "Lama tidak diupdate"),
    ("certification", "Sertifikasi akan atau sudah berakhir"),
];
const COUNTS: [(&str, &str); 8] = [
    ("open", "Deal terbuka"),
    ("stale", "Perlu diupdate"),
    ("overdue", "Lewat target closing"),
    ("closing", "Target closing kuartal ini"),
    ("deal_reg", "Belum deal registration"),
    ("license", "Lisensi akan berakhir"),
    ("poc", "POC perlu perhatian"),
    ("certification", "Sertifikasi akan berakhir"),
];

pub struct Rendered {
    pub subject: String,
    pub text: String,
    pub html: String,
}

struct Line {
    text: String,
    link: Option<String>,
}

struct Section {
    title: &'static str,
    lines: Vec<Line>,
}

struct Letter {
    subject: String,
    intro: String,
    sections: Vec<Section>,
    button: (&'static str, String),
    reason: &'static str,
}

/// `items` are the rows of `reminders.sql`, at least one.
pub fn reminders(items: &[Value], origin: &str) -> Rendered {
    let sections = SECTIONS
        .iter()
        .filter_map(|(key, title)| {
            let found: Vec<&Value> = items.iter().filter(|i| i["section"] == *key).collect();
            let mut lines: Vec<Line> = found.iter().take(LISTED).map(|i| item(i, origin)).collect();
            if found.len() > LISTED {
                lines.push(plain_line(format!("Dan {} lainnya.", found.len() - LISTED)));
            }
            (!lines.is_empty()).then_some(Section { title, lines })
        })
        .collect();
    write(
        Letter {
            subject: format!("RADAR: {} pengingat penting", items.len()),
            intro: format!("Ada {} hal yang perlu Anda tindak lanjuti.", items.len()),
            sections,
            button: ("Buka RADAR", format!("{origin}/dashboard")),
            reason: "Anda menerima email ini karena pengingat lewat email aktif di akun Anda.",
        },
        origin,
    )
}

/// `data` is the weekly summary as the panel stores it.
pub fn digest(data: &Value, origin: &str) -> Rendered {
    let counts = COUNTS
        .iter()
        .filter_map(|(key, label)| {
            let count = data["counts"][key].as_i64()?;
            Some(plain_line(format!("{label}: {count}")))
        })
        .collect();
    let past = &data["last_week"];
    let number = |key: &str| past[key].as_i64().unwrap_or(0);
    let mut sections = vec![
        Section {
            title: "Perlu perhatian",
            lines: counts,
        },
        Section {
            title: "Minggu lalu",
            lines: vec![
                plain_line(format!("Deal baru: {}", number("created"))),
                plain_line(format!("Deal menang: {}", number("won"))),
                plain_line(format!("Aktivitas: {}", number("activities"))),
            ],
        },
    ];
    let gaps: Vec<Line> = data["gaps"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(gap)
        .collect();
    if !gaps.is_empty() {
        sections.push(Section {
            title: "Brand paling jauh dari target",
            lines: gaps,
        });
    }
    write(
        Letter {
            subject: "RADAR: ringkasan minggu ini".into(),
            intro: match data["scope"].as_str() {
                Some("company") => "Ringkasan Senin untuk seluruh perusahaan.",
                Some("team") => "Ringkasan Senin untuk tim Anda.",
                _ => "Ringkasan Senin untuk pekerjaan Anda.",
            }
            .into(),
            sections,
            button: ("Buka dashboard", format!("{origin}/dashboard")),
            reason: "Anda menerima email ini karena ringkasan mingguan lewat email aktif di akun Anda.",
        },
        origin,
    )
}

pub fn test(origin: &str) -> Rendered {
    write(
        Letter {
            subject: "RADAR: email percobaan".into(),
            intro: "Pengaturan email RADAR sudah berfungsi.".into(),
            sections: vec![],
            button: ("Buka RADAR", format!("{origin}/dashboard")),
            reason: "Anda menerima email ini karena meminta email percobaan.",
        },
        origin,
    )
}

fn plain_line(text: String) -> Line {
    Line { text, link: None }
}

/// Brand gap in percent only: amounts never leave the application.
fn gap(g: &Value) -> Option<Line> {
    let (target, actual) = (g["target"].as_f64()?, g["actual"].as_f64()?);
    let month = MONTHS.get(g["month"].as_u64()?.checked_sub(1)? as usize)?;
    let short = ((target - actual) / target * 100.0).round();
    let period = if *month == MONTHS[0] {
        month.to_string()
    } else {
        format!("Januari sampai {month}")
    };
    Some(plain_line(format!(
        "{}: kurang {short}% dari target ({period})",
        clean(g["brand"].as_str()?)
    )))
}

fn item(i: &Value, origin: &str) -> Line {
    let text = |key: &str| i[key].as_str().map(clean).filter(|s| !s.is_empty());
    let mut parts: Vec<String> = [text("customer"), text("products"), text("certification")]
        .into_iter()
        .flatten()
        .collect();
    parts.extend(text("due").map(|due| date(&due)));
    if i["section"] == "escalation" {
        let late = ESCALATED.iter().find(|(kind, _)| i["kind"] == *kind);
        parts.extend(late.map(|(_, label)| label.to_string()));
    }
    parts.extend(text("person").map(|name| format!("Milik {name}")));
    let link = match i["project_id"].as_str() {
        Some(project) => {
            reqwest::Url::parse_with_params(&format!("{origin}/funnel"), [("project", project)])
                .map_or_else(|_| format!("{origin}/funnel"), String::from)
        }
        None if i["service_id"].is_string() => reqwest::Url::parse_with_params(
            &format!("{origin}/renewals"),
            [("contract", i["service_id"].as_str().unwrap_or_default())],
        )
        .map_or_else(|_| format!("{origin}/renewals"), String::from),
        None => format!("{origin}/dashboard"),
    };
    Line {
        text: parts.join("\n  "),
        link: Some(link),
    }
}

/// `2026-12-22` as "22 Desember 2026" and `2026-12` as "Desember 2026".
fn date(value: &str) -> String {
    let mut parts = value.split('-');
    let (Some(year), Some(month)) = (parts.next(), parts.next()) else {
        return value.into();
    };
    let Some(month) = month
        .parse::<usize>()
        .ok()
        .and_then(|m| MONTHS.get(m.checked_sub(1)?))
    else {
        return value.into();
    };
    match parts.next().and_then(|d| d.parse::<u8>().ok()) {
        Some(day) => format!("{day} {month} {year}"),
        None => format!("{month} {year}"),
    }
}

/// Keeps a stored name on its own line.
fn clean(value: &str) -> String {
    value
        .split(|c: char| c.is_whitespace() || crate::targets::invisible(c))
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

fn escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn write(letter: Letter, origin: &str) -> Rendered {
    let settings = format!("{origin}/settings?tab=notifications");
    let (label, url) = &letter.button;
    let mut text = format!("{}\n", letter.intro);
    let mut html = format!(
        "<!doctype html><html lang=\"id\"><head><meta charset=\"utf-8\">\
         <meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"></head>\
         <body style=\"margin:0;padding:16px;background:#ffffff;color:#1f2937;\
         font:16px/1.5 Arial,sans-serif\"><div style=\"max-width:560px;margin:0 auto\">\
         <p>{}</p>",
        escape(&letter.intro)
    );
    for section in &letter.sections {
        text.push_str(&format!("\n{}\n", section.title));
        html.push_str(&format!(
            "<h2 style=\"font-size:16px;margin:24px 0 8px\">{}</h2>\
             <ul style=\"margin:0;padding-left:20px\">",
            escape(section.title)
        ));
        for line in &section.lines {
            text.push_str(&format!("- {}\n", line.text));
            let words = escape(&line.text).replace("\n  ", "<br>");
            match &line.link {
                Some(link) => {
                    text.push_str(&format!("  {link}\n"));
                    html.push_str(&format!(
                        "<li style=\"margin-bottom:8px\"><a href=\"{}\" style=\"color:#1d4ed8\">{words}</a></li>",
                        escape(link)
                    ));
                }
                None => html.push_str(&format!("<li style=\"margin-bottom:4px\">{words}</li>")),
            }
        }
        html.push_str("</ul>");
    }
    text.push_str(&format!(
        "\n{label}: {url}\n\n{}\nAtur email: {settings}\n",
        letter.reason
    ));
    html.push_str(&format!(
        "<p style=\"margin:24px 0\"><a href=\"{}\" style=\"display:inline-block;padding:12px 20px;\
         background:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:6px\">{label}</a></p>\
         <p style=\"font-size:13px;color:#6b7280\">{} <a href=\"{}\" style=\"color:#6b7280\">Atur email</a>.</p>\
         </div></body></html>",
        escape(url),
        letter.reason,
        escape(&settings)
    ));
    Rendered {
        subject: letter.subject,
        text,
        html,
    }
}
