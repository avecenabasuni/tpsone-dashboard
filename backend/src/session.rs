use super::*;
#[derive(Clone)]
pub struct Actor {
    pub id: String,
    pub user: String,
    pub admin: bool,
    pub selected: Vec<String>,
    pub reach: Vec<String>,
    pub subs: Vec<String>,
    pub access: Vec<Value>,
    pub person: Value,
}
/// The division that plans and reports KPIs instead of working on deals.
pub(crate) const MARKETING: &str = "marketing";
const DENIED: &str = "Anda tidak punya akses ke tim yang dipilih.";
impl Actor {
    pub fn scope(&self, filter: Option<&str>) -> Value {
        let role = if self.admin {
            "admin"
        } else if self.person["role"] == "gm" {
            "gm"
        } else {
            "team"
        };
        json!({"role":role,"filter":filter,"ids":self.reach})
    }
    pub fn can_edit(&self, owner: &str) -> bool {
        self.admin || self.id == owner || self.subs.iter().any(|s| s == owner)
    }
    /// Every active team this person may open, whatever is selected in the top bar.
    pub fn teams(&self) -> Vec<String> {
        self.access
            .iter()
            .filter_map(|t| t["id"].as_str().map(String::from))
            .collect()
    }
    pub fn tenant(&self, v: &Value) -> Result<String, Error> {
        let t = match v.get("tenant_id") {
            None if self.selected.len() == 1 => Some(self.selected[0].as_str()),
            Some(t) => t.as_str(),
            _ => None,
        };
        t.filter(|id| self.selected.iter().any(|x| x == id))
            .map(str::to_owned)
            .ok_or(Error::field("tenant_id", "Pilih tim."))
    }
    fn without_deals(&self, team: &str) -> bool {
        self.access
            .iter()
            .any(|t| t["id"] == team && t["division"] == MARKETING)
    }
    /// The team a deal is added to. Marketing does not own deals.
    pub fn deal_tenant(&self, v: &Value) -> Result<String, Error> {
        let team = self.tenant(v)?;
        if self.without_deals(&team) {
            return Err(Error::field(
                "tenant_id",
                "Tim Marketing tidak memegang deal. Pilih tim TPS atau PS.",
            ));
        }
        Ok(team)
    }
    /// The selected teams that work on deals. Reports compare only those.
    pub fn deal_teams(&self) -> Vec<String> {
        self.selected
            .iter()
            .filter(|t| !self.without_deals(t))
            .cloned()
            .collect()
    }
    fn validate(&self, ids: Vec<String>) -> Result<Vec<String>, Error> {
        let mut out = vec![];
        for v in ids {
            let s = v.trim().to_owned();
            if s.is_empty() || s.chars().count() > 64 {
                return Err(Error::bad("Pilihan tim tidak valid."));
            }
            if !out.contains(&s) {
                out.push(s)
            }
        }
        if out.is_empty() || out.len() > 100 {
            return Err(Error::bad("Pilihan tim tidak valid."));
        }
        if out
            .iter()
            .any(|s| !self.access.iter().any(|t| t["id"] == *s))
        {
            return Err(Error::forbidden().fix(DENIED));
        }
        Ok(out)
    }
}
pub fn cookie<'a>(h: &'a HeaderMap, k: &str) -> Option<&'a str> {
    h.get("cookie")?
        .to_str()
        .ok()?
        .split(';')
        .filter_map(|s| s.trim().split_once('='))
        .find(|(name, _)| *name == k)
        .map(|(_, v)| v)
}
pub async fn load(db: &PgPool, h: &HeaderMap, ignore: bool) -> Result<Actor, Error> {
    let token = cookie(h, "radar_session").ok_or(Error::login())?;
    let p:Value=observability::database("SELECT session", sqlx::query_scalar("select to_jsonb(p) from session s join personnel p on p.user_id=s.user_id where s.token=$1 and s.expires_at>$2").bind(token).bind(now()).fetch_optional(db)).await?.ok_or(Error::login())?;
    if p["active"] != true {
        return Err(Error::login().fix("Akun Anda dinonaktifkan."));
    }
    let mut a = identify(db, p).await?;
    if !a.access.is_empty() {
        if let Some(value) = h.get("x-tenant-ids").filter(|_| !ignore) {
            a.selected = a.validate(
                value
                    .to_str()
                    .unwrap_or("")
                    .split(',')
                    .map(str::to_owned)
                    .collect(),
            )?;
        } else {
            let stored: Vec<String> = sqlx::query_scalar(
                "select tenant_id from personnel_tenant_selections where personnel_id=$1",
            )
            .bind(&a.id)
            .fetch_all(db)
            .await?;
            let all = a.teams();
            a.selected = stored.into_iter().filter(|s| all.contains(s)).collect();
            if a.selected.is_empty() {
                a.selected = all
            }
        }
    }
    Ok(a)
}
/// The rights of a person without a session, for scheduled work. Every team they may open is selected.
pub(crate) async fn acting(db: &PgPool, person: &str) -> Result<Actor, Error> {
    let p: Value = sqlx::query_scalar("select to_jsonb(p) from personnel p where id=$1 and active")
        .bind(person)
        .fetch_one(db)
        .await?;
    let mut a = identify(db, p).await?;
    a.selected = a.teams();
    Ok(a)
}
async fn identify(db: &PgPool, p: Value) -> Result<Actor, Error> {
    let admin = p["role"] == "admin";
    let gm = p["role"] == "gm";
    let id = p["id"].as_str().unwrap().to_owned();
    let access=observability::database("SELECT tenant_members", sqlx::query_scalar::<_,Value>("select jsonb_build_object('id',t.id,'name',t.name,'division',t.division,'role',case when m.is_tenant_admin then 'tenant_admin' when m.active then 'member' else 'none' end,'manage_records',can_manage,'manage_products',can_manage,'add_products',$2 or m.active is true,'can_create',true)
 from tenants t left join tenant_members m on m.tenant_id=t.id and m.active and m.personnel_id=$1
 cross join lateral (select $2 or m.is_tenant_admin is true or ($3 and m.active is true) as can_manage) rights
 where t.status='active' and ($4 or m.active) order by lower(t.name),t.id")
 .bind(&id).bind(admin).bind(gm||p["role"]=="manager").bind(admin||gm).fetch_all(db)).await?;
    let subs:Vec<String>=observability::database("SELECT personnel", sqlx::query_scalar("with recursive tree(id) as (select id from personnel where supervisor_id=$1 union select p.id from personnel p join tree t on p.supervisor_id=t.id) select id from tree where id<>$1").bind(&id).fetch_all(db)).await?;
    let reach = if admin || gm {
        // Resolve organization-wide membership inside each scoped database query.
        vec![]
    } else {
        let mut r = subs.clone();
        r.push(id.clone());
        r
    };
    Ok(Actor {
        id,
        user: p["user_id"].as_str().unwrap_or_default().into(),
        admin,
        selected: vec![],
        reach,
        subs,
        access,
        person: p,
    })
}
pub async fn authorize(
    State(db): State<PgPool>,
    mut req: Request,
    next: Next,
) -> Result<Response, Error> {
    let group = req
        .uri()
        .path()
        .trim_start_matches("/api/")
        .trim_start_matches('/')
        .split('/')
        .next()
        .unwrap_or("");
    let a = load(&db, req.headers(), group == "me").await?;
    if a.access.is_empty()
        && !matches!(
            group,
            "me" | "google"
                | "tenants"
                | "ai-providers"
                | "saved-views"
                | "targets"
                | "google-import"
        )
        && !(a.admin
            && matches!(
                group,
                "settings" | "personnel" | "divisions" | "suggestions"
            ))
    {
        return Err(Error::forbidden().fix("Anda belum terdaftar di tim mana pun."));
    }
    req.extensions_mut().insert(a);
    Ok(next.run(req).await)
}
async fn me(Extension(a): Extension<Actor>) -> Json<Value> {
    let p = &a.person;
    let admin = a.admin;
    let products = a
        .access
        .iter()
        .any(|v| v["manage_products"] == true && a.selected.iter().any(|s| v["id"] == *s));
    let response = json!({"actor":{"personnelId":a.id,"email":p["email"],"fullName":p["full_name"],"shortName":p["short_name"],"role":p["role"],"isAdmin":admin},
 "permissions":{"manageUsers":admin,"manageSettings":admin,"manageProducts":products,"manageDivisions":admin,"manageTeamRecords":admin||!a.subs.is_empty(),"mergeMasterData":admin,"manageSuggestions":admin,"manageAiProviders":admin,"manageTenants":admin,"manageActivityTypes":admin},
 "tenants":{"access":a.access,"selected":a.selected},"org":{"subordinate_ids":a.subs}});
    Json(response)
}
#[derive(serde::Deserialize)]
struct Selection {
    tenant_ids: Vec<String>,
}
async fn select(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Json(input): Json<Selection>,
) -> Reply {
    if input.tenant_ids.len() > 100 {
        return Err(Error::bad("Pilihan tim tidak valid."));
    }
    let selected = a.validate(input.tenant_ids)?;
    let mut tx = db.begin().await?;
    sqlx::query("select id from personnel where id=$1 for update")
        .bind(&a.id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("delete from personnel_tenant_selections where personnel_id=$1")
        .bind(&a.id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("insert into personnel_tenant_selections(personnel_id,tenant_id) select $1,unnest($2::text[])").bind(&a.id).bind(&selected).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Json(json!({"selected":selected})))
}
/// `connected`, `reconnect_required` or `not_connected`.
pub(crate) async fn google_status(db: &PgPool, user: &str) -> Result<String, Error> {
    let status:Option<String>=sqlx::query_scalar(r"select case when not coalesce(regexp_split_to_array(scope,'[,\s]+') @> array['https://www.googleapis.com/auth/calendar.readonly','https://www.googleapis.com/auth/gmail.readonly'],false) then 'not_connected' when coalesce(refresh_token,'')='' then 'reconnect_required' else 'connected' end from account where user_id=$1 and provider_id='google' limit 1").bind(user).fetch_optional(db).await?;
    Ok(status.unwrap_or_else(|| "not_connected".into()))
}
async fn status(State(db): State<PgPool>, Extension(a): Extension<Actor>) -> Reply {
    Ok(Json(json!({"status":google_status(&db, &a.user).await?})))
}
pub fn routes() -> Router<PgPool> {
    Router::new()
        .route("/me", get(me))
        .route("/me/tenant-selection", put(select))
        .route("/google/status", get(status))
}
