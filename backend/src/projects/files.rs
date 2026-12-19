use super::*;
use axum::extract::Multipart;

// Limit concurrent buffered bodies. Download permits travel with the response bytes.
static TRANSFERS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(8);
struct FileBody {
    data: Vec<u8>,
    _permit: tokio::sync::SemaphorePermit<'static>,
}
impl AsRef<[u8]> for FileBody {
    fn as_ref(&self) -> &[u8] {
        &self.data
    }
}
fn reserve() -> Result<tokio::sync::SemaphorePermit<'static>, Error> {
    TRANSFERS
        .try_acquire()
        .map_err(|_| Error(503, "busy", "Silakan coba unggah atau unduh lagi.", None))
}
const LIMIT: usize = 10 * 1024 * 1024;
fn name_and_mime(raw: &str, data: &[u8]) -> Result<(String, &'static str), Error> {
    let name:String=raw.rsplit(['/', '\\']).next().unwrap_or_default().chars()
 .filter(|c|!c.is_control()&&!matches!(*c,'\u{200b}'..='\u{200f}'|'\u{2028}'..='\u{202e}'|'\u{2060}'..='\u{206f}'|'\u{feff}')).collect();
    let name = name
        .trim()
        .trim_start_matches('.')
        .replace(['"', '<', '>', ':', '|', '?', '*'], "_");
    let bad = || Error::field("file", "Tipe atau isi file tidak valid.");
    let (stem, ext) = name.rsplit_once('.').ok_or_else(bad)?;
    if stem.is_empty() || data.is_empty() || data.len() > LIMIT {
        return Err(Error::field("file", "File kosong atau melebihi 10 MB."));
    }
    let zip = data.starts_with(b"PK\x03\x04");
    let text = !data.iter().take(16).any(|&b| b == 0);
    let mime = match ext.to_ascii_lowercase().as_str() {
        "pdf" if data.starts_with(b"%PDF-") => "application/pdf",
        "docx" if zip => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "xlsx" if zip => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pptx" if zip => {
            "application/vnd.openxmlformats-officedocument.presentationml.presentation"
        }
        "png" if data.starts_with(b"\x89PNG\r\n\x1a\n") => "image/png",
        "jpg" | "jpeg" if data.starts_with(b"\xff\xd8\xff") => "image/jpeg",
        "txt" if text => "text/plain",
        "csv" if text => "text/csv",
        _ => return Err(bad()),
    };
    Ok((
        format!(
            "{}.{}",
            stem.chars().take(119 - ext.len()).collect::<String>(),
            ext
        ),
        mime,
    ))
}
async fn items(
    conn: &mut PgConnection,
    a: &Actor,
    key: &str,
    file: Option<&str>,
) -> Result<Vec<Value>, Error> {
    Ok(sqlx::query_scalar("select jsonb_build_object('id',f.id,'file_name',file_name,'content_type',content_type,'size',size,'created_at',f.created_at,'uploader',jsonb_build_object('id',p.id,'full_name',p.full_name),'can_delete',$2 or p.id=$3) from project_attachments f join personnel p on f.uploader_personnel_id=p.id where f.project_id=$1 and f.deleted_at is null and ($4::text is null or f.id=$4) order by f.created_at desc").bind(key).bind(a.admin).bind(&a.id).bind(file).fetch_all(conn).await?)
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
pub(super) async fn upload(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path(key): Path<String>,
    form: Result<Multipart, axum::extract::multipart::MultipartRejection>,
) -> Result<(StatusCode, Json<Value>), Error> {
    // Reject inaccessible deals before buffering the upload. Recheck under the write lock below.
    {
        let mut conn = db.acquire().await?;
        one(&mut conn, &a, &key).await?;
    }
    let bad = || Error::field("file", "Unggah satu file, maksimal 10 MB.");
    let _transfer = reserve()?;
    let mut form = form.map_err(|_| bad())?;
    let f = form
        .next_field()
        .await
        .map_err(|_| bad())?
        .filter(|f| f.name() == Some("file"))
        .ok_or_else(bad)?;
    let filename = f.file_name().ok_or_else(bad)?.to_owned();
    let data = f.bytes().await.map_err(|_| bad())?;
    if form.next_field().await.map_err(|_| bad())?.is_some() {
        return Err(bad());
    }
    let (name, mime) = name_and_mime(&filename, &data)?;
    let mut tx = db.begin().await?;
    let p = lock(&mut tx, &a, &key, false).await?;
    let n: i64 = sqlx::query_scalar(
        "select count(*) from project_attachments where project_id=$1 and deleted_at is null",
    )
    .bind(&key)
    .fetch_one(&mut *tx)
    .await?;
    if n >= 50 {
        return Err(conflict("Satu deal maksimal 50 lampiran."));
    }
    let file = id();
    sqlx::query("insert into project_attachments(id,project_id,uploader_personnel_id,file_name,content_type,size,storage_key,created_at) values($1,$2,$3,$4,$5,$6,$1,$7)").bind(&file).bind(&key).bind(&a.id).bind(&name).bind(mime).bind(data.len() as i64).bind(now()).execute(&mut *tx).await?;
    sqlx::query("insert into project_attachment_bytes(attachment_id,content) values($1,$2)")
        .bind(&file)
        .bind(data.as_ref())
        .execute(&mut *tx)
        .await?;
    audit(
        &mut tx,
        &a,
        Some(field(&p["tenant"], "id")?),
        "project_attachment",
        &file,
        "create",
        json!({"project_id":key,"file_name":name,"size":data.len()}),
    )
    .await?;
    let item = items(&mut tx, &a, &key, Some(&file))
        .await?
        .pop()
        .ok_or(Error::missing())?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(item)))
}
pub(super) async fn download(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path((key, file)): Path<(String, String)>,
) -> Result<Response, Error> {
    let mut conn = db.acquire().await?;
    one(&mut conn, &a, &key).await?;
    let permit = reserve()?;
    let (name,mime,bytes):(String,String,Vec<u8>)=sqlx::query_as("select f.file_name,f.content_type,b.content from project_attachments f join project_attachment_bytes b on b.attachment_id=f.id where f.id=$1 and f.project_id=$2 and f.deleted_at is null").bind(file).bind(key).fetch_one(&mut *conn).await?;
    let ascii: String = name
        .chars()
        .map(|c| {
            if c.is_ascii() && !c.is_control() && !matches!(c, '"' | '\\') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let escaped = name
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect::<String>();
    Ok((
        [
            ("content-type", mime),
            ("content-length", bytes.len().to_string()),
            (
                "content-disposition",
                format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{escaped}"),
            ),
            ("x-content-type-options", "nosniff".into()),
            (
                "content-security-policy",
                "sandbox; default-src 'none'".into(),
            ),
            ("cache-control", "private, no-store".into()),
        ],
        axum::body::Bytes::from_owner(FileBody {
            data: bytes,
            _permit: permit,
        }),
    )
        .into_response())
}
pub(super) async fn remove(
    State(db): State<PgPool>,
    Extension(a): Extension<Actor>,
    Path((key, file)): Path<(String, String)>,
) -> Reply {
    let mut tx = db.begin().await?;
    let p = lock(&mut tx, &a, &key, false).await?;
    let f = items(&mut tx, &a, &key, Some(&file))
        .await?
        .pop()
        .ok_or(Error::missing())?;
    if f["can_delete"] != true {
        return Err(Error::forbidden());
    }
    sqlx::query("update project_attachments set deleted_at=$1 where id=$2 and project_id=$3")
        .bind(now())
        .bind(&file)
        .bind(&key)
        .execute(&mut *tx)
        .await?;
    sqlx::query("delete from project_attachment_bytes where attachment_id=$1")
        .bind(&file)
        .execute(&mut *tx)
        .await?;
    audit(
        &mut tx,
        &a,
        Some(field(&p["tenant"], "id")?),
        "project_attachment",
        &file,
        "delete",
        json!({"project_id":key,"file_name":f["file_name"]}),
    )
    .await?;
    tx.commit().await?;
    Ok(Json(json!({"id":file})))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn files_require_valid_content() {
        assert!(name_and_mime("wrong.pdf", b"text").is_err());
        assert!(name_and_mime("empty.txt", b"").is_err());
        assert_eq!(
            name_and_mime("../safe.pdf", b"%PDF-test").unwrap(),
            ("safe.pdf".to_owned(), "application/pdf")
        );
    }
}
