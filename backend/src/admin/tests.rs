use super::*;

async fn fixture(db: &PgPool) -> Actor {
    sqlx::raw_sql("INSERT INTO personnel(id,email,full_name,short_name,role,is_admin)
        VALUES ('admin','admin@berca.co.id','Admin','A','admin',true),
               ('lead','lead@berca.co.id','Lead','L','manager',false);
        INSERT INTO products(id,tenant_id,name) VALUES ('one','tnt_tps1','One'),('two','tnt_tps1','Two');")
        .execute(db).await.unwrap();
    Actor {
        id: "admin".into(),
        user: "a".into(),
        admin: true,
        selected: vec!["tnt_tps1".into()],
        reach: vec![],
        subs: vec![],
        access: vec![],
        person: json!({}),
    }
}

#[sqlx::test]
async fn personnel_and_assignment_guards(db: PgPool) {
    // GET and POST /personnel come from two routers and must compose.
    let _app = crate::app(db.clone());
    let a = fixture(&db).await;
    let state = State(db.clone());
    let actor = Extension(a.clone());
    let staff = json!({"role":"staff","email":" Staff@BERCA.CO.ID ","supervisor_id":"lead",
        "full_name":"Staff","short_name":"S","tenant_id":"tnt_tps1","product_ids":["one","one"]});
    let (_, Json(person)) = personnel::create(state.clone(), actor.clone(), Json(staff))
        .await
        .unwrap();
    let pid = person["id"].as_str().unwrap().to_owned();
    assert_eq!(person["email"], "staff@berca.co.id");
    assert_eq!(person["product_ids"], json!(["one"]));
    assert_eq!(person["supervisor_id"], "lead");
    for (key, patch, code) in [
        ("admin", json!({"active":false}), 409),
        ("lead", json!({"role":"staff"}), 400),
        ("lead", json!({"supervisor_id":pid}), 400),
        (&pid, json!({"supervisor_id":pid}), 400),
        (&pid, json!({"email":"someone@example.com"}), 400),
        (&pid, json!({"product_ids":[]}), 400),
    ] {
        assert_eq!(
            personnel::update(state.clone(), actor.clone(), Path(key.into()), Json(patch))
                .await
                .unwrap_err()
                .0,
            code
        );
    }
    let mut user = a.clone();
    user.id = pid.clone();
    user.admin = false;
    assert_eq!(
        tenants::list(state.clone(), Extension(user.clone()))
            .await
            .unwrap_err()
            .0,
        403
    );
    for (products, status) in [
        (json!([]), 400),
        (json!(["missing"]), 400),
        (json!(["two"]), 200),
    ] {
        let response = members::assign(
            state.clone(),
            Extension(user.clone()),
            Path(pid.clone()),
            Json(json!({"product_ids":products})),
        )
        .await;
        if status == 200 {
            assert_eq!(response.unwrap().0["product_ids"], products);
        } else {
            assert_eq!(response.unwrap_err().0, status)
        }
    }
    let Json(updated) = members::update(
        state.clone(),
        actor.clone(),
        Path(("tnt_tps1".into(), pid.clone())),
        Json(json!({"is_tenant_admin":true})),
    )
    .await
    .unwrap();
    assert_eq!(updated["is_tenant_admin"], true);
    let Json(after) = personnel::update(
        state.clone(),
        actor.clone(),
        Path(pid.clone()),
        Json(json!({"active":false})),
    )
    .await
    .unwrap();
    assert_eq!(after["active"], false);
    assert_eq!(after["memberships"][0]["active"], false);
    assert_eq!(after["memberships"][0]["is_tenant_admin"], false);
    assert_eq!(after["product_ids"], json!([]));
    let Json(m) = members::list(state, actor, Path("tnt_tps1".into()))
        .await
        .unwrap();
    assert_eq!(m[0]["active"], false);
    assert!(m[0]["updated_at"].as_i64() > updated["updated_at"].as_i64());
}

#[sqlx::test]
async fn archived_team_reactivation_and_guarded_delete(db: PgPool) {
    let actor = Extension(fixture(&db).await);
    let state = State(db.clone());
    let (_, Json(team)) = tenants::create(
        state.clone(),
        actor.clone(),
        Json(json!({"name":"A","division":"ps"})),
    )
    .await
    .unwrap();
    let key = team["id"].as_str().unwrap().to_owned();
    let path = || Path(key.clone());
    let Json(renamed) = tenants::rename(
        state.clone(),
        actor.clone(),
        path(),
        Json(json!({"name":"B"})),
    )
    .await
    .unwrap();
    assert_eq!(renamed["division"], "ps");
    sqlx::query("INSERT INTO products(id,name,tenant_id) VALUES ('three','Three',$1)")
        .bind(&key)
        .execute(&db)
        .await
        .unwrap();
    let (_,Json(person))=personnel::create(state.clone(),actor.clone(),Json(json!({
        "role":"staff","email":"test@berca.co.id","full_name":"Staff","short_name":"S","tenant_id":key,"product_ids":["three"]
    }))).await.unwrap();
    let add = || Json(json!({"personnel_id":person["id"],"product_ids":["one"]}));
    let tps = || Path("tnt_tps1".into());
    assert_eq!(
        members::create(state.clone(), actor.clone(), tps(), add())
            .await
            .unwrap_err()
            .0,
        409
    );
    let Json(active) = tenants::list(state.clone(), actor.clone()).await.unwrap();
    assert_eq!(active[0]["active_member_count"], 1);
    let correct = || Json(json!({"confirm_name":"B"}));
    assert_eq!(
        tenants::remove(state.clone(), actor.clone(), path(), correct())
            .await
            .unwrap_err()
            .0,
        409
    );
    let Json(_) = tenants::archive(state.clone(), actor.clone(), path())
        .await
        .unwrap();
    let (_, Json(added)) = members::create(state.clone(), actor.clone(), tps(), add())
        .await
        .unwrap();
    assert_eq!(added["product_ids"], json!(["one"]));
    let Json(preview) = tenants::preview_reactivation(state.clone(), actor.clone(), path())
        .await
        .unwrap();
    assert_eq!(preview["deactivations"][0]["active_in"]["id"], "tnt_tps1");
    let Json(restored) = tenants::reactivate(state.clone(), actor.clone(), path())
        .await
        .unwrap();
    assert_eq!(restored["active_member_count"], 0);
    let Json(old) = members::list(state.clone(), actor.clone(), path())
        .await
        .unwrap();
    assert_eq!(old[0]["products"], json!([]));
    let Json(_) = tenants::archive(state.clone(), actor.clone(), path())
        .await
        .unwrap();
    let Json(preview) = tenants::preview_delete(state.clone(), actor.clone(), path())
        .await
        .unwrap();
    assert_eq!(preview["counts"]["memberships"], 1);
    assert_eq!(preview["counts"]["products"], 1);
    let wrong = Json(json!({"confirm_name":"B "}));
    assert_eq!(
        tenants::remove(state.clone(), actor.clone(), path(), wrong)
            .await
            .unwrap_err()
            .0,
        400
    );
    sqlx::query("INSERT INTO personnel_products(tenant_id,personnel_id,product_id) VALUES ('tnt_tps1','lead','three')")
        .execute(&db).await.unwrap();
    assert_eq!(
        tenants::remove(state.clone(), actor.clone(), path(), correct())
            .await
            .unwrap_err()
            .0,
        409
    );
    let Json(unchanged) = tenants::preview_delete(state.clone(), actor.clone(), path())
        .await
        .unwrap();
    assert_eq!(unchanged, preview);
    sqlx::query("DELETE FROM personnel_products WHERE personnel_id='lead' AND product_id='three'")
        .execute(&db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO certifications(id,personnel_id,issuer,product_id,name,kind,status,date,created_at,updated_at)
        VALUES ('cert','lead','Issuer','three','Cert','certification','pass','2026-01-01',0,0)")
        .execute(&db).await.unwrap();
    let Json(deleted) = tenants::remove(state, actor, path(), correct())
        .await
        .unwrap();
    assert_eq!(deleted["id"], key);
    let counts:Value=sqlx::query_scalar("SELECT changes_json::jsonb->'counts' FROM audit_log WHERE entity_id=$1 AND action='delete' AND tenant_id IS NULL")
        .bind(&key).fetch_one(&db).await.unwrap();
    assert_eq!(counts["products"], 1);
    assert_eq!(counts["certifications_product_cleared"], 1);
    let product: Option<String> =
        sqlx::query_scalar("SELECT product_id FROM certifications WHERE id='cert'")
            .fetch_one(&db)
            .await
            .unwrap();
    assert!(product.is_none());
    let survivor: String = sqlx::query_scalar("SELECT product_id FROM personnel_products")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(survivor, "one");
}
