use super::*;

#[derive(Serialize, Deserialize, Clone, sqlx::FromRow)]
pub(super) struct Provider {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub model: String,
    pub base_url: Option<String>,
    pub api_key_hint: String,
    pub updated_at: i64,
    #[serde(skip)]
    pub api_key_sealed: String,
}
impl Provider {
    fn view(&self, priority: Option<usize>) -> Value {
        let mut item = json!(self);
        item["priority"] = json!(priority);
        item
    }
    pub fn base(&self) -> &str {
        #[cfg(test)]
        if let Some(url) = crate::http_tests::UPSTREAM_MOCK.get() {
            return url;
        }
        self.base_url
            .as_deref()
            .unwrap_or("https://api.anthropic.com/v1")
    }
    pub fn is_deepseek(&self) -> bool {
        self.base_url
            .as_deref()
            .and_then(|url| reqwest::Url::parse(url).ok())
            .is_some_and(|url| url.host_str() == Some("api.deepseek.com"))
    }
    pub fn credentials(
        &self,
        req: reqwest::RequestBuilder,
    ) -> Result<reqwest::RequestBuilder, Error> {
        let key = if self.kind == "builtin" {
            auth::config("OPENROUTER_API_KEY")?
        } else {
            auth::open(&self.api_key_sealed, true)?
        };
        Ok(if self.kind == "anthropic" {
            req.header("x-api-key", key)
                .header("anthropic-version", "2023-06-01")
        } else {
            req.bearer_auth(key)
        })
    }
}
#[derive(Serialize, Deserialize)]
pub(super) struct Chain {
    pub order: Vec<String>,
    pub builtin_fallback: bool,
}
async fn read(db: &mut sqlx::PgConnection) -> Result<Chain, Error> {
    let stored: Option<String> =
        sqlx::query_scalar("select value_json from app_settings where key='ai_provider_chain'")
            .fetch_optional(&mut *db)
            .await?;
    if let Some(c) = stored.and_then(|s| serde_json::from_str(&s).ok()) {
        return Ok(c);
    }
    let prev: Option<String> =
        sqlx::query_scalar("select value_json from app_settings where key='ai_provider_id'")
            .fetch_optional(db)
            .await?;
    let order: Vec<_> = prev
        .and_then(|s| serde_json::from_str::<String>(&s).ok())
        .filter(|s| !s.is_empty())
        .into_iter()
        .collect();
    Ok(Chain {
        builtin_fallback: order.is_empty(),
        order,
    })
}
async fn save(db: &mut sqlx::PgConnection, a: &Actor, c: &Chain) -> Result<(), Error> {
    sqlx::query("insert into app_settings(key,value_json,updated_by,updated_at) values('ai_provider_chain',$1,$2,$3) on conflict(key) do update set value_json=excluded.value_json, updated_by=excluded.updated_by,updated_at=excluded.updated_at").bind(json!(c).to_string()).bind(&a.id).bind(now()).execute(db).await?;
    Ok(())
}
async fn resolve(db: &PgPool) -> Result<(Chain, Vec<Provider>), Error> {
    let mut conn = db.acquire().await?;
    let mut c = read(&mut conn).await?;
    let mut rows = sqlx::query_as::<_, Provider>("select * from ai_providers order by name")
        .fetch_all(&mut *conn)
        .await?;
    c.order.retain(|k| rows.iter().any(|p| p.id == *k));
    rows.sort_by_key(|p| {
        c.order
            .iter()
            .position(|k| *k == p.id)
            .unwrap_or(usize::MAX)
    });
    Ok((c, rows))
}
pub(super) async fn candidates(db: &PgPool, settings: &Value) -> Result<Vec<Provider>, Error> {
    let (c, mut rows) = resolve(db).await?;
    rows.truncate(c.order.len());
    rows.retain(|p| {
        let readable = auth::open(&p.api_key_sealed, true).is_ok();
        if !readable {
            crate::observability::warn("ai", "unreadable_key");
        }
        readable
    });
    if let Some(model) = settings["ai_model"].as_str().filter(|_| {
        (c.order.is_empty() || c.builtin_fallback) && auth::config("OPENROUTER_API_KEY").is_ok()
    }) {
        rows.push(Provider {
            id: "builtin".into(),
            name: "OpenRouter bawaan".into(),
            kind: "builtin".into(),
            model: model.into(),
            base_url: Some("https://openrouter.ai/api/v1".into()),
            api_key_hint: String::new(),
            api_key_sealed: String::new(),
            updated_at: 0,
        })
    }
    if rows.is_empty() {
        return Err(Error(
            409,
            "conflict",
            if c.order.is_empty() {
                "Model AI belum diatur. Admin dapat mengaktifkan provider melalui Pengaturan → Integrasi → Kelola API & AI."
            } else {
                "API key provider tidak terbaca. Admin dapat memeriksanya melalui Pengaturan → Integrasi → Kelola API & AI."
            },
            None,
        ));
    }
    Ok(rows)
}
pub(super) async fn list(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    admin(&a)?;
    let (c, rows) = resolve(&db).await?;
    let settings = preferences::load(&db).await?;
    let views: Vec<_> = rows
        .iter()
        .enumerate()
        .map(|(i, r)| r.view((i < c.order.len()).then_some(i + 1)))
        .collect();
    Ok(Json(
        json!({"providers":views,"builtin":{"configured":!settings["ai_model"].is_null() && auth::config("OPENROUTER_API_KEY").is_ok(),"model":settings["ai_model"],"fallback":c.builtin_fallback}}),
    ))
}
pub(super) async fn order(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(c): Json<Chain>,
) -> Reply {
    admin(&a)?;
    let mut tx = db.begin().await?;
    sqlx::query("lock table ai_providers in share row exclusive mode")
        .execute(&mut *tx)
        .await?;
    if c.order.len() > 10
        || sqlx::query_scalar::<_, i64>("select count(*) from ai_providers where id=any($1)")
            .bind(&c.order)
            .fetch_one(&mut *tx)
            .await?
            != c.order.len() as i64
    {
        return Err(Error::field("order", "Urutan provider tidak valid."));
    }
    let prev = read(&mut tx).await?;
    save(&mut tx, &a, &c).await?;
    audit(
        &mut tx,
        &a,
        None,
        "setting",
        "ai_provider_chain",
        "update",
        json!({"before":prev,"after":c}),
    )
    .await?;
    tx.commit().await?;
    list(State(db), Extension(a)).await
}
pub(super) async fn create(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(v): Json<Value>,
) -> Result<(StatusCode, Json<Value>), Error> {
    nonempty(&v)?;
    Ok((StatusCode::CREATED, write(db, a, None, v).await?))
}
pub(super) async fn edit(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(k): Path<String>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    write(db, a, Some(k), v).await
}
async fn write(db: PgPool, a: Actor, k: Option<String>, v: Value) -> Reply {
    admin(&a)?;
    let mut tx = db.begin().await?;
    let edit = k.is_some();
    let k = k.unwrap_or_else(id);
    let old = if edit {
        Some(
            sqlx::query_as::<_, Provider>("select * from ai_providers where id=$1 for update")
                .bind(&k)
                .fetch_one(&mut *tx)
                .await?,
        )
    } else {
        None
    };
    let mut n = old
        .as_ref()
        .map(|r| r.view(None))
        .unwrap_or_else(|| json!({"kind":v["kind"]}));
    for f in ["name", "model", "base_url"] {
        if let Some(x) = v.get(f) {
            n[f] = x.clone()
        }
    }
    let kind = required(&n, "kind", 32)?;
    if !matches!(kind, "anthropic" | "openai_compatible") {
        return Err(Error::field("kind", "Jenis provider tidak dikenal."));
    }
    let base = if n["base_url"].is_null() && kind == "anthropic" {
        None
    } else {
        let url = required(&n, "base_url", 300)?.trim_end_matches('/');
        if !reqwest::Url::parse(url).is_ok_and(|u| {
            u.scheme() == "https"
                && u.has_host()
                && u.username().is_empty()
                && u.password().is_none()
                && u.query().is_none()
                && u.fragment().is_none()
        }) {
            return Err(Error::field("base_url", "Base URL tidak valid."));
        }
        Some(url)
    };
    let (sealed, hint) = if let Some(p) = old
        .as_ref()
        .filter(|_| v.get("api_key").is_none() || v["api_key"] == "")
    {
        if p.base_url.as_deref() != base {
            return Err(Error::field(
                "api_key",
                "Masukkan kembali API key untuk alamat provider yang baru.",
            ));
        }
        (p.api_key_sealed.clone(), p.api_key_hint.clone())
    } else {
        let key = required(&v, "api_key", 500)?;
        let len = key.chars().count();
        if len < 8 {
            return Err(Error::field("api_key", "API key terlalu pendek."));
        }
        (
            auth::seal(key, true)?,
            format!("…{}", key.chars().skip(len - 4).collect::<String>()),
        )
    };
    let row=sqlx::query_as::<_,Provider>("insert into ai_providers(id,name,kind,base_url,model,api_key_sealed,api_key_hint,created_at,updated_at,updated_by) values($1,$2,$3,$4,$5,$6,$7,$8,$8,$9) on conflict(id) do update set name=excluded.name,base_url=excluded.base_url,model=excluded.model,api_key_sealed=excluded.api_key_sealed,api_key_hint=excluded.api_key_hint,updated_at=excluded.updated_at,updated_by=excluded.updated_by returning *")
 .bind(&k).bind(required(&n,"name",60)?).bind(kind).bind(base).bind(required(&n,"model",200)?).bind(sealed).bind(hint).bind(now()).bind(&a.id).fetch_one(&mut *tx).await?;
    audit(
        &mut tx,
        &a,
        None,
        "ai_provider",
        &k,
        if edit { "update" } else { "create" },
        json!({"before":old,"after":row}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(row.view(None)))
}
pub(super) async fn remove(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(k): Path<String>,
) -> Reply {
    admin(&a)?;
    let mut tx = db.begin().await?;
    sqlx::query("lock table ai_providers in share row exclusive mode")
        .execute(&mut *tx)
        .await?;
    let row = sqlx::query_as::<_, Provider>("delete from ai_providers where id=$1 returning *")
        .bind(&k)
        .fetch_one(&mut *tx)
        .await?;
    let mut c = read(&mut tx).await?;
    if c.order.contains(&k) {
        c.order.retain(|s| s != &k);
        save(&mut tx, &a, &c).await?;
    }
    audit(
        &mut tx,
        &a,
        None,
        "ai_provider",
        &k,
        "delete",
        json!({"snapshot":row}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"id":k})))
}
pub(super) async fn test(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(k): Path<String>,
) -> Reply {
    admin(&a)?;
    let p = sqlx::query_as::<_, Provider>("select * from ai_providers where id=$1")
        .bind(k)
        .fetch_one(&db)
        .await?;
    let result = probe(&p).await;
    let ok = result
        .as_ref()
        .is_ok_and(|response| response.0["ok"] == true);
    let mut conn = db.acquire().await?;
    audit(
        &mut conn,
        &a,
        None,
        "ai_provider",
        &p.id,
        "test_connection",
        json!({"ok":ok}),
    )
    .await?;
    result
}

pub(crate) async fn connectivity(db: &PgPool) -> Result<bool, Error> {
    let settings = preferences::load(db).await?;
    let (chain, _) = resolve(db).await?;
    if chain.order.is_empty() && settings["ai_model"].is_null() {
        return Ok(false);
    }
    let providers = candidates(db, &settings).await?;
    let primary = providers.first().ok_or(FAILURE)?;
    if chain.order.first().is_some_and(|id| id != &primary.id)
        || probe(primary).await?.0["ok"] != true
    {
        return Err(FAILURE);
    }
    Ok(true)
}

async fn probe(p: &Provider) -> Reply {
    let path = if p.kind == "anthropic" {
        "/models?limit=100"
    } else {
        "/models"
    };

    let fail = |message: String| Ok(Json(json!({"ok":false,"models":[],"message":message})));
    let Ok(req) = p.credentials(client()?.get(format!("{}{path}", p.base()))) else {
        return fail("API key tidak terbaca. Simpan kembali API key provider.".into());
    };
    let Ok(response) = observability::outbound(
        observability::provider(&p.kind),
        "GET",
        req.timeout(Duration::from_secs(10)),
    )
    .await
    else {
        return fail("Provider tidak bisa dihubungi. Periksa base URL dan koneksi.".into());
    };
    let code = response.status();
    if matches!(code.as_u16(), 401 | 403) {
        return fail("API key ditolak provider (401/403).".into());
    }
    if !code.is_success() {
        return fail(format!("Provider membalas HTTP {}.", code.as_u16()));
    }
    let Ok(body) = catalogue(response).await else {
        return fail(
            "Daftar model tidak valid atau tidak lengkap. Periksa alamat provider dan coba lagi."
                .into(),
        );
    };
    let models: Vec<_> = body["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| v["id"].as_str())
        .filter(|id| !id.is_empty() && id.len() <= 500)
        .take(100)
        .collect();
    let message = if models.is_empty() {
        "Terhubung. Daftar model tidak tersedia dari provider ini.".into()
    } else if models.contains(&p.model.as_str()) {
        format!("Terhubung. Model {} tersedia.", p.model)
    } else {
        format!(
            "Terhubung, tapi model {} tidak ada di daftar provider. Periksa nama model.",
            p.model
        )
    };
    Ok(Json(json!({"ok":true,"models":models,"message":message})))
}

#[cfg(test)]
mod candidate_tests {
    use super::*;

    #[sqlx::test]
    async fn rotated_secret_skips_unreadable_provider_and_respects_fallback(db: PgPool) {
        let sealed = auth::seal("valid-fixture-key", true).unwrap();
        sqlx::query("insert into ai_providers(id,name,kind,model,base_url,api_key_hint,api_key_sealed,created_at,updated_at) values ('bad','Bad','openai_compatible','m','https://example.invalid','', $1,0,0),('good','Good','openai_compatible','m','https://example.invalid','', $2,0,0)")
            .bind("rotated-secret-ciphertext").bind(sealed).execute(&db).await.unwrap();
        let write_chain = |fallback: bool| {
            sqlx::query("insert into app_settings(key,value_json,updated_at) values('ai_provider_chain',$1,0) on conflict(key) do update set value_json=excluded.value_json")
            .bind(json!({"order":["bad","good"],"builtin_fallback":fallback}).to_string()).execute(&db)
        };
        write_chain(false).await.unwrap();
        let rows = candidates(&db, &json!({"ai_model":"builtin-model"}))
            .await
            .unwrap();
        assert_eq!(
            rows.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(),
            vec!["good"]
        );
        write_chain(true).await.unwrap();
        let rows = candidates(&db, &json!({"ai_model":"builtin-model"}))
            .await
            .unwrap();
        assert_eq!(
            rows.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(),
            vec!["good", "builtin"]
        );
    }
}
