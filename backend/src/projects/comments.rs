use super::*;

async fn items(
    conn: &mut PgConnection,
    a: &Actor,
    key: &str,
    cid: Option<&str>,
) -> Result<Vec<Value>, Error> {
    Ok(sqlx::query_scalar("select jsonb_build_object('id',c.id,'body',c.body,'author',jsonb_build_object('id',u.id,'full_name',u.full_name,'short_name',u.short_name),
 'mentions',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'full_name',p.full_name) order by x.n) from jsonb_array_elements_text(c.mentions_json::jsonb) with ordinality x(pid,n) join personnel p on p.id=x.pid),'[]'),
 'created_at',c.created_at,'edited',c.updated_at>c.created_at,'can_edit',u.id=$2,'can_delete',u.id=$2 or $3)
 from project_comments c join personnel u on u.id=c.author_personnel_id where c.project_id=$1 and c.deleted_at is null and ($4::text is null or c.id=$4) order by c.created_at,c.id limit 500").bind(key).bind(&a.id).bind(a.admin).bind(cid).fetch_all(conn).await?)
}
pub(super) async fn list(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut conn = db.acquire().await?;
    one(&mut conn, &a, &key).await?;
    Ok(Json(json!({"items":items(&mut conn,&a,&key,None).await?})))
}
async fn mutate(
    db: PgPool,
    a: Actor,
    key: String,
    cid: Option<String>,
    input: Option<Value>,
) -> Reply {
    let mut tx = db.begin().await?;
    let p = lock(&mut tx, &a, &key, false).await?;
    let action = if cid.is_none() {
        "create"
    } else if input.is_none() {
        "delete"
    } else {
        "update"
    };
    let mut told = vec![];
    if let Some(c) = cid.as_deref() {
        let current = items(&mut tx, &a, &key, Some(c))
            .await?
            .pop()
            .ok_or(Error::missing())?;
        if current[if action == "delete" {
            "can_delete"
        } else {
            "can_edit"
        }] != true
        {
            return Err(Error::forbidden());
        }
        // An edit tells only the colleagues it adds.
        told = current["mentions"].as_array().cloned().unwrap_or_default();
    }
    let cid = cid.unwrap_or_else(id);
    let res = if let Some(v) = input {
        let body=v["body"].as_str().map(str::trim).filter(|s|!s.is_empty()&&s.chars().count()<=2000&&!s.chars().any(|c|(c.is_control()&&!matches!(c,'\n'|'\r'|'\t'))||matches!(c,'\u{200b}'..='\u{200f}'|'\u{2028}'..='\u{202e}'|'\u{2060}'..='\u{206f}'|'\u{feff}'))).ok_or(Error::field("body","Komentar tidak valid."))?;
        let mut mentions = vec![];
        for s in body.split("@{").skip(1) {
            if let Some((pid, _)) = s.split_once('}')
                && (1..=64).contains(&pid.len())
                && pid
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
                && !mentions.contains(&pid)
            {
                mentions.push(pid)
            }
        }
        if mentions.len() > 10 {
            return Err(Error::field("body", "Maksimal 10 mention."));
        }
        let access: Vec<&str> = a.access.iter().filter_map(|t| t["id"].as_str()).collect();
        // People of the author's teams, and everyone who holds this deal: on a shared deal that
        // includes the owner in the other division.
        let valid: i64 = sqlx::query_scalar(
            "select count(*) from personnel p where p.active and p.id=any($1) and (
               exists(select from tenant_members m where m.personnel_id=p.id and m.active and m.tenant_id=any($2) and ($3 or p.role<>'admin'))
               or exists(select from project_divisions d where d.project_id=$4 and d.owner_id=p.id))",
        )
        .bind(&mentions)
        .bind(access)
        .bind(a.admin)
        .bind(&key)
        .fetch_one(&mut *tx)
        .await?;
        if valid as usize != mentions.len() {
            return Err(Error::field("body", "Orang yang disebut tidak ditemukan."));
        }
        if action == "create" {
            sqlx::query("insert into project_comments(id,project_id,body,mentions_json,author_personnel_id,created_at,updated_at) values($1,$2,$3,$4,$5,$6,$6)").bind(&cid).bind(&key).bind(body).bind(json!(mentions).to_string()).bind(&a.id).bind(now()).execute(&mut *tx).await?;
        } else {
            sqlx::query("update project_comments set body=$3,mentions_json=$4,updated_at=greatest(created_at+1,$5) where id=$1 and project_id=$2").bind(&cid).bind(&key).bind(body).bind(json!(mentions).to_string()).bind(now()).execute(&mut *tx).await?;
        }
        for person in mentions {
            if !told.iter().any(|m| m["id"] == person) {
                notifications::tell(&mut tx, &a, person, "mention", &cid).await?;
            }
        }
        items(&mut tx, &a, &key, Some(&cid))
            .await?
            .pop()
            .ok_or(Error::missing())?
    } else {
        sqlx::query("update project_comments set deleted_at=$1 where project_id=$2 and id=$3")
            .bind(now())
            .bind(&key)
            .bind(&cid)
            .execute(&mut *tx)
            .await?;
        json!({"id":cid})
    };
    audit(
        &mut tx,
        &a,
        Some(field(&p["tenant"], "id")?),
        "project_comment",
        &cid,
        action,
        json!({"project_id":key}),
    )
    .await?;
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
    Ok((StatusCode::CREATED, mutate(db, a, k, None, Some(v)).await?))
}
pub(super) async fn change(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path((k, c)): Path<(String, String)>,
    Json(v): Json<Value>,
) -> Reply {
    nonempty(&v)?;
    mutate(db, a, k, Some(c), Some(v)).await
}
pub(super) async fn remove(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path((k, c)): Path<(String, String)>,
) -> Reply {
    mutate(db, a, k, Some(c), None).await
}
pub(super) async fn history(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
) -> Reply {
    let mut conn = db.acquire().await?;
    one(&mut conn, &a, &key).await?;
    let items: Vec<Value> = sqlx::query_scalar(include_str!("history.sql"))
        .bind(key)
        .fetch_all(&mut *conn)
        .await?;
    Ok(Json(json!({"items":items})))
}
pub(crate) async fn add(db: &PgPool, a: &Actor, key: &str, body: &str) -> Reply {
    mutate(
        db.clone(),
        a.clone(),
        key.to_owned(),
        None,
        Some(json!({"body":body})),
    )
    .await
}
