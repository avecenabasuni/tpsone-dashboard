-- Explicit Trial import only. One atomic statement, never part of production migrations.
DO $full$
DECLARE
    today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
    stamp bigint := floor(extract(epoch FROM now()) * 1000);
    admin_id constant text := 'trial-admin';
    ps_team text := 'trial_ps1';
    brands text[] := ARRAY['Datadog','Cisco','HPE','DELL-ISG','VMware','Nutanix','NetApp','UiPath','AWS','Palo Alto Networks'];
    solutions text[] := ARRAY['Observabilitas aplikasi','Modernisasi jaringan cabang','Pembaruan server','Konsolidasi pusat data','Virtualisasi server','Infrastruktur hyperconverged','Replikasi penyimpanan','Otomasi rekonsiliasi','Migrasi aplikasi ke cloud','Keamanan perimeter'];
    staff text[] := ARRAY['Raka Mahesa','Nina Larasati','Gilang Aditya','Maya Anindita','Yoga Pratama','Kirana Putri','Damar Wijaya','Laras Utami','Reno Arya','Sinta Dewi'];
    divisions text[] := ARRAY['div_ci','div_fsi','div_eri','div_isd','div_cme'];
    team text; person text; prod text; customer text; title text;
    pid text; tps text; ps text; sales text; tech_product text; ps_product text;
    status text; stage_name text; event_day date; expiry date; event_ms bigint;
    amount_idr bigint; b int; k int; yr int; idx int;
BEGIN
    IF NOT EXISTS (SELECT FROM pg_namespace WHERE nspname='radar_trial')
       OR NOT EXISTS (SELECT FROM personnel WHERE id=admin_id AND email='admin@trial.invalid' AND is_admin) THEN
        RAISE EXCEPTION 'Requires an initialized RADAR Trial database';
    END IF;
    LOCK TABLE projects IN SHARE ROW EXCLUSIVE MODE;
    CREATE TABLE IF NOT EXISTS trial_imports (name text PRIMARY KEY, imported_at timestamptz DEFAULT now());
    INSERT INTO trial_imports(name) VALUES ('berca-v1') ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
        RAISE NOTICE 'Data demo Berca sudah tersedia.';
        RETURN;
    END IF;

    SELECT id INTO ps_team FROM tenants WHERE division='ps' AND tenants.status='active'
        ORDER BY (id='trial_ps1') DESC, id LIMIT 1;
    IF ps_team IS NULL THEN
        ps_team := 'trial_ps1';
        INSERT INTO tenants(id,name,division,created_by,created_at,updated_at)
        VALUES (ps_team,'PS 1','ps',admin_id,stamp,stamp);
    END IF;

    FOR i IN 1..10 LOOP
        team := CASE WHEN i<=5 THEN 'tnt_tps1' ELSE ps_team END;
        person := 'demo_staff_'||i;
        INSERT INTO personnel(id,email,full_name,short_name,role)
        VALUES (person,person||'@trial.invalid',staff[i],split_part(staff[i],' ',1),'staff');
        INSERT INTO tenant_members(tenant_id,personnel_id,created_at,updated_at)
        VALUES (team,person,stamp,stamp);
    END LOOP;
    FOR i IN 1..5 LOOP
        title := (ARRAY['Dira Kusuma','Arga Bimantara','Alya Mentari','Rangga Wisesa','Tara Maharani'])[i];
        INSERT INTO sales_people(id,name,normalized_name,division_id,created_by,created_at,updated_at)
        VALUES ('demo_sales_'||i,title,lower(title),divisions[i],admin_id,stamp,stamp);
    END LOOP;
    FOR i IN 1..40 LOOP
        title := (ARRAY['Arunika','Cakrawala','Lazuardi','Senandika','Purnama','Nirmala','Samudra','Kemuning'])[1+(i-1)/5]
            ||' '||(ARRAY['Ritel','Finansial','Energi','Logistik','Digital'])[1+(i-1)%5]||' Simulasi';
        INSERT INTO customers(id,name,normalized_name,created_by,created_at,updated_at)
        VALUES ('demo_customer_'||i,'PT '||title,lower(title),admin_id,stamp,stamp);
    END LOOP;

    FOR j IN 1..array_length(brands,1) LOOP
        b := j;
        k := 1+(b-1)%5;
        tps := 'demo_staff_'||k;
        ps := 'demo_staff_'||(k+5);
        FOREACH team IN ARRAY ARRAY['tnt_tps1',ps_team] LOOP
            INSERT INTO products(id,tenant_id,name,color)
            VALUES ('demo_'||team||'_'||b,team,brands[b],
                (ARRAY['#632ca6','#0076a8','#047857','#1665aa','#475569'])[k])
            ON CONFLICT DO NOTHING;
            SELECT id INTO STRICT prod FROM products WHERE tenant_id=team AND lower(name)=lower(brands[b]) AND active;
            IF team=ps_team THEN
                ps_product := prod;
                person := ps;
            ELSE
                tech_product := prod;
                person := tps;
            END IF;
            INSERT INTO personnel_products(personnel_id,product_id,tenant_id) VALUES (person,prod,team);
        END LOOP;
        FOR y IN -1..1 LOOP
            yr := extract(year FROM today)::int+y;
            INSERT INTO product_targets(id,product_key,product_name,year,currency,months,tier,updated_at,updated_by)
            SELECT 'demo_target_'||b||'_'||yr,lower(brands[b]),brands[b],yr,'IDR',
                ARRAY(SELECT (80+b*9+m*3+y*5)*1000000::bigint FROM generate_series(1,12) m),
                1+b%3,stamp,admin_id
            WHERE NOT EXISTS (SELECT FROM product_targets t WHERE t.year=yr AND radar_brand_key(brands[b])=ANY(t.brand_keys));
        END LOOP;

        FOR i IN 0..23 LOOP
            idx := 1+(b*7+i*13)%40;
            customer := 'demo_customer_'||idx;
            sales := 'demo_sales_'||(1+(idx-1)%5);
            pid := 'demo_deal_'||b||'_'||i;
            amount_idr := (65+(b*73+i*97)%850)*1000000::bigint;
            status := CASE WHEN i<10 THEN 'won' WHEN i<13 THEN 'lost'
                           WHEN i<16 THEN 'commit' WHEN i<21 THEN 'in_funnel' ELSE 'above_funnel' END;
            stage_name := CASE WHEN status='won' THEN 'close_won' WHEN status='lost' THEN 'close_lost'
                WHEN status='commit' THEN 'tech_proposal' WHEN status='above_funnel' THEN 'presentation'
                WHEN i%2=0 THEN 'sizing' ELSE 'assessment' END;
            event_day := today - CASE WHEN i<13 THEN (i*29+b*3)%365 ELSE ((i-13)*3+b)%32 END;
            event_ms := stamp-(today-event_day)*86400000::bigint;
            INSERT INTO projects(id,project_name,tenant_id,customer_id,owner_id,sales_person_id,sales_division_id,
                deal_type,deal_value,target_close_month,current_stage,funnel_status,is_closed,
                bant_budget,bant_authority,bant_need,bant_timeline,created_by,created_at,updated_at)
            VALUES (pid,solutions[b]||' '||brands[b]||' fase '||(1+i/8),'tnt_tps1',customer,tps,sales,divisions[1+(idx-1)%5],
                CASE WHEN i IN (0,1,13,14) THEN 'renewal' ELSE 'new' END,
                amount_idr,to_char(CASE WHEN i<13 THEN event_day ELSE today+((i-13)*13+b)%125 END,'YYYY-MM'),
                stage_name,status,i<13,CASE WHEN i<21 THEN 25 ELSE 0 END,CASE WHEN i<13 THEN 25 ELSE 0 END,
                25,CASE WHEN i<21 THEN 25 ELSE 0 END,admin_id,event_ms-14*86400000,event_ms);
            INSERT INTO project_divisions(project_id,tenant_id,owner_id,joined_by,joined_at)
            VALUES (pid,ps_team,ps,admin_id,event_ms-14*86400000);
            INSERT INTO project_products(project_id,tenant_id,product_id) VALUES (pid,'tnt_tps1',tech_product);
            INSERT INTO project_stages(id,project_id,tenant_id,stage,date,created_by,created_at)
            VALUES (pid||'_stage',pid,'tnt_tps1',stage_name,event_day::text,tps,event_ms);
            INSERT INTO activities(id,project_id,tenant_id,personnel_id,type,date,summary,source,created_by,created_at,updated_at)
            VALUES (pid||'_discovery',pid,'tnt_tps1',tps,'meeting',(event_day-14)::text,
                    'Meninjau kebutuhan dan kapasitas untuk '||lower(solutions[b])||'.','manual',tps,event_ms-14*86400000,event_ms-14*86400000),
                   (pid||'_review',pid,ps_team,ps,'call',event_day::text,
                    CASE status WHEN 'won' THEN 'Pesanan diterima. Jadwal implementasi sudah disepakati.'
                        WHEN 'lost' THEN 'Customer memilih penyedia lain setelah evaluasi harga.'
                        ELSE 'Membahas opsi harga dan jadwal presentasi '||brands[b]||'.' END,'manual',ps,event_ms,event_ms);
            IF i IN (0,1,13,14) OR i BETWEEN 4 AND 9 THEN
                expiry := today+CASE WHEN i IN (0,1,13,14) THEN 2+b+i*3 ELSE ((i*19+b*7)%200)-24 END;
                INSERT INTO renewal_services(id,tenant_id,owner_id,customer_id,sales_person_id,product_id,kind,
                    contract_number,initial_end,technical_team_id,technical_owner_id,stopped)
                VALUES (pid||'_service',ps_team,ps,customer,sales,ps_product,
                    (ARRAY['principal','jsl','subscription','license','managed_services'])[1+i%5],
                    'DEMO-'||b||'-'||i,expiry,'tnt_tps1',tps,i=9);
                INSERT INTO renewal_periods(service_id,seq,starts_on,ends_on,amount,currency)
                VALUES (pid||'_service',1,(expiry-interval '1 year')::date+1,expiry,amount_idr/3,'IDR');
                INSERT INTO renewal_events(service_id,revision,actor_id,happened_at,action,detail)
                VALUES (pid||'_service',1,ps,stamp,'created',jsonb_build_object(
                    'starts_on',(expiry-interval '1 year')::date+1,'ends_on',expiry,
                    'amount',amount_idr/3,'currency','IDR'));
                IF i IN (0,1,13,14) THEN
                    UPDATE renewal_periods SET successor_id=pid,successor_full_value=true
                    WHERE service_id=pid||'_service' AND seq=1;
                    INSERT INTO renewal_quotes(project_id,sent_on,recorded_by) VALUES (pid,event_day-2,ps);
                    UPDATE renewal_services SET revision=2 WHERE id=pid||'_service';
                    INSERT INTO renewal_events(service_id,revision,actor_id,happened_at,action,detail)
                    VALUES (pid||'_service',2,ps,stamp,'link',jsonb_build_object('project_id',pid));
                END IF;
                IF i IN (0,1) THEN
                    INSERT INTO renewal_periods(service_id,seq,starts_on,ends_on,amount,currency,source_id)
                    VALUES (pid||'_service',2,expiry+1,(expiry+interval '1 year')::date,amount_idr,'IDR',pid);
                    UPDATE renewal_services SET revision=3 WHERE id=pid||'_service';
                    INSERT INTO renewal_events(service_id,revision,actor_id,happened_at,action,detail)
                    VALUES (pid||'_service',3,ps,stamp,'renewed',jsonb_build_object(
                        'starts_on',expiry+1,'ends_on',(expiry+interval '1 year')::date,
                        'amount',amount_idr,'currency','IDR'));
                END IF;
            END IF;
        END LOOP;
    END LOOP;
END;
$full$;
