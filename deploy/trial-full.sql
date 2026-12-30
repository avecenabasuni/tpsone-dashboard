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
    fresh boolean;
    tech_team text := 'tnt_tps1';
    original_ps text;
    first_names text[] := ARRAY['Aditya','Mira','Fajar','Nadia','Farah','Bagas','Intan','Bayu','Ayu','Bima'];
    surnames text[] := ARRAY['Santoso','Pratiwi','Wijaya','Utomo','Halim','Kurnia','Anggara','Lestari'];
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
    fresh := FOUND;
    <<portfolio>>
    BEGIN
    INSERT INTO trial_imports(name) VALUES ('berca-v2') ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
        EXIT portfolio;
    END IF;

    SELECT id INTO ps_team FROM tenants WHERE division='ps' AND tenants.status='active'
        ORDER BY (id='trial_ps1') DESC, id LIMIT 1;
    IF ps_team IS NULL THEN
        ps_team := 'trial_ps1';
        INSERT INTO tenants(id,name,division,created_by,created_at,updated_at)
        VALUES (ps_team,'PS 1','ps',admin_id,stamp,stamp);
    END IF;

    original_ps := ps_team;
    IF fresh THEN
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

    END IF;

    brands := brands || ARRAY['HP Inc','HPE Aruba','DELL-CSG','Hitachi Vantara','Cohesity',
        'New Relic','CyberArk','Omnissa','Fortinet','Veeam','Microsoft','Lenovo','Oracle',
        'Red Hat','Sophos','MicroStrategy','TIBCO','Huawei','Intel','AMD'];
    solutions := solutions || ARRAY['Pembaruan laptop','Wi-Fi kampus','Workstation desain','Penyimpanan data',
        'Pemulihan data','Pemantauan layanan','Pengamanan akun istimewa','Desktop virtual','Firewall cabang',
        'Pencadangan server','Kolaborasi kantor','Pengadaan perangkat','Migrasi database','Platform kontainer',
        'Keamanan endpoint','Analitik data','Integrasi aplikasi','Jaringan kampus','Komputasi edge','Komputasi server'];

    FOR n IN 1..8 LOOP
        team := (ARRAY['tnt_tps1',original_ps,'demo_tps2','demo_ps2','demo_tps3','demo_ps3','demo_mkt1','demo_mkt2'])[n];
        IF n>2 THEN
            INSERT INTO tenants(id,name,division,created_by,created_at,updated_at)
            VALUES (team,(ARRAY['TPS 2','PS 2','TPS 3','PS 3','Marketing 1','Marketing 2'])[n-2],
                CASE WHEN n>6 THEN 'marketing' WHEN n%2=1 THEN 'tps' ELSE 'ps' END,admin_id,stamp,stamp);
        END IF;
        FOR m IN 0..CASE WHEN n<=2 THEN 0 ELSE 10 END LOOP
            person := 'demo_member_'||n||'_'||m;
            title := first_names[1+(m+n)%10]||' '||surnames[n]||CASE WHEN m=10 THEN ' Putra' ELSE '' END;
            INSERT INTO personnel(id,email,full_name,short_name,role,supervisor_id)
            VALUES (person,person||'@trial.invalid',title,split_part(title,' ',1),
                CASE WHEN m=0 THEN 'manager' ELSE 'staff' END,CASE WHEN m>0 THEN 'demo_member_'||n||'_0' END);
            INSERT INTO tenant_members(tenant_id,personnel_id,is_tenant_admin,created_at,updated_at)
            VALUES (team,person,m=0,stamp,stamp);
            IF n>6 AND m>0 THEN
                -- Marketing activities belong to the team and have no deal.
                INSERT INTO activities(id,tenant_id,personnel_id,type,date,summary,source,created_by,created_at,updated_at)
                SELECT person||'_activity_'||q,team,person,
                    (ARRAY['meeting','presentation','email'])[1+q%3],(today-(q*28+m%5))::text,
                    (ARRAY['Menyiapkan webinar bersama principal ','Mempresentasikan program partner ',
                        'Mengirim materi kampanye '])[1+q%3]||brands[1+(m+n+q)%30]||'.',
                    'manual',person,stamp-(q*28+m%5)*86400000::bigint,stamp-(q*28+m%5)*86400000::bigint
                FROM generate_series(0,11) q;
                FOR y IN -1..1 LOOP
                    yr := extract(year FROM today)::int+y;
                    pid := person||'_kpi_'||yr;
                    INSERT INTO kpi_items(id,tenant_id,year,code,position,category,objective,goal,title,measurement,
                        unit,pic_name,pic_id,months,updated_at,updated_by)
                    VALUES (pid,team,yr,'M.'||m,m,'Customer','Menjangkau calon customer','Meningkatkan partisipasi',
                        (ARRAY['Webinar produk','Prospek terverifikasi','Demo bersama partner','Artikel solusi','Acara customer'])[1+(m-1)%5],
                        'Jumlah per bulan','unit',title,person,array_fill(3+m,ARRAY[12]),stamp,admin_id);
                    INSERT INTO kpi_results(kpi_id,month,value,note,updated_at,updated_by)
                    SELECT pid,q,(m+q+n)%9+m-1,'Rekap kegiatan simulasi',stamp,person
                    FROM generate_series(1,12) q WHERE make_date(yr,q,1)<=today;
                END LOOP;
            END IF;
        END LOOP;
    END LOOP;

    FOR i IN 6..30 LOOP
        title := first_names[1+i%10]||' '||(ARRAY['Nugroho','Suryani','Maulana'])[1+(i-6)/10];
        INSERT INTO sales_people(id,name,normalized_name,division_id,created_by,created_at,updated_at)
        VALUES ('demo_sales_'||i,title,lower(title),divisions[1+(i-1)%5],admin_id,stamp,stamp);
    END LOOP;
    FOR i IN 41..200 LOOP
        title := (ARRAY['Lintas','Citra','Surya','Mitra','Bumi','Rimba','Pelita','Tirta'])[1+(i-41)/20]
            ||' '||(ARRAY['Sentosa','Prima','Jaya','Mandiri'])[1+((i-41)/5)%4]
            ||' '||(ARRAY['Ritel','Finansial','Energi','Logistik','Digital'])[1+(i-1)%5]||' Simulasi';
        INSERT INTO customers(id,name,normalized_name,created_by,created_at,updated_at)
        VALUES ('demo_customer_'||i,'PT '||title,lower(title),admin_id,stamp,stamp);
    END LOOP;

    FOR j IN 1..array_length(brands,1) LOOP
        b := j;
        -- Leave the original ten brands untouched on upgrade.
        IF b<=10 AND NOT fresh THEN CONTINUE; END IF;
        k := 1+(b-1)%5;
        tps := 'demo_staff_'||k;
        ps := 'demo_staff_'||(k+5);
        IF b>10 THEN
            tech_team := CASE WHEN b<=20 THEN 'demo_tps2' ELSE 'demo_tps3' END;
            ps_team := CASE WHEN b<=20 THEN 'demo_ps2' ELSE 'demo_ps3' END;
            tps := 'demo_member_'||CASE WHEN b<=20 THEN 3 ELSE 5 END||'_'||(1+(b-1)%10);
            ps := 'demo_member_'||CASE WHEN b<=20 THEN 4 ELSE 6 END||'_'||(1+(b-1)%10);
        END IF;
        FOREACH team IN ARRAY ARRAY[tech_team,ps_team] LOOP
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
        IF b>10 THEN
            INSERT INTO certifications(id,personnel_id,issuer,product_id,name,kind,status,date,expiry,created_at,updated_at)
            SELECT 'demo_cert_'||b||'_'||q,CASE WHEN q<=3 THEN tps ELSE ps END,brands[b],
                CASE WHEN q<=3 THEN tech_product ELSE ps_product END,
                brands[b]||CASE WHEN q<=3 THEN ' Technical' ELSE ' Sales' END||' Simulasi '||q,
                CASE WHEN q IN (1,2,4) THEN 'certification' ELSE 'training' END,
                (ARRAY['pass','failed','ongoing','pass','done','planned'])[q],
                (today+CASE WHEN q=6 THEN b ELSE -q*20 END)::text,
                CASE WHEN q IN (1,4) THEN (today+b*5+q*20-90)::text END,stamp,stamp
            FROM generate_series(1,6) q;
        END IF;
        FOR y IN -1..1 LOOP
            yr := extract(year FROM today)::int+y;
            INSERT INTO product_targets(id,product_key,product_name,year,currency,months,tier,updated_at,updated_by)
            SELECT 'demo_target_'||b||'_'||yr,lower(brands[b]),brands[b],yr,'IDR',
                ARRAY(SELECT (80+b*9+m*3+y*5)*1000000::bigint FROM generate_series(1,12) m),
                1+b%3,stamp,admin_id
            WHERE NOT EXISTS (SELECT FROM product_targets t WHERE t.year=yr AND radar_brand_key(brands[b])=ANY(t.brand_keys));
        END LOOP;

        -- Each new brand adds 63 deals, 214 activities and 20 services.
        FOR i IN 0..(CASE WHEN b<=10 THEN 23 ELSE 62 END) LOOP
            idx := 1+(b*7+i*13)%(CASE WHEN b<=10 THEN 40 ELSE 200 END);
            customer := 'demo_customer_'||idx;
            sales := 'demo_sales_'||(1+(idx-1)%(CASE WHEN b<=10 THEN 5 ELSE 30 END));
            pid := 'demo_deal_'||b||'_'||i;
            amount_idr := (65+(b*73+i*97)%850)*1000000::bigint;
            status := CASE WHEN i<10 THEN 'won' WHEN i<13 THEN 'lost'
                           WHEN i<16 THEN 'commit' WHEN i<21 THEN 'in_funnel' ELSE 'above_funnel' END;
            IF b>10 AND i>=16 THEN
                status := (ARRAY['above_funnel','in_funnel','commit','won','lost','dropped','in_funnel'])[1+i%7];
            END IF;
            stage_name := CASE WHEN status='won' THEN 'close_won' WHEN status='lost' THEN 'close_lost'
                WHEN status='commit' THEN 'tech_proposal' WHEN status='above_funnel' THEN 'presentation'
                WHEN b>10 AND i%4=1 THEN 'poc' WHEN b>10 AND i%4=3 THEN 'demo_solution' WHEN i%2=0 THEN 'sizing' ELSE 'assessment' END;
            event_day := today - CASE WHEN i<13 THEN (i*29+b*3)%365 ELSE ((i-13)*3+b)%32 END;
            IF b>10 THEN
                event_day := today - CASE WHEN status IN ('won','lost','dropped') THEN (i*37+b*17)%540 ELSE (i*17+b)%90 END;
                IF i IN (0,1) THEN event_day := today-((b*11+i*37)%180); END IF;
                IF i IN (13,14,15) THEN event_day := today-(b+i)%7; END IF;
            END IF;
            event_ms := stamp-(today-event_day)*86400000::bigint;
            INSERT INTO projects(id,project_name,tenant_id,customer_id,owner_id,sales_person_id,sales_division_id,
                deal_type,deal_value,target_close_month,current_stage,funnel_status,is_closed,
                bant_budget,bant_authority,bant_need,bant_timeline,created_by,created_at,updated_at)
            VALUES (pid,solutions[b]||' '||brands[b]||' fase '||(1+i/8),tech_team,customer,tps,sales,divisions[1+(idx-1)%5],
                CASE WHEN i IN (0,1,13,14) THEN 'renewal' ELSE 'new' END,
                amount_idr,to_char(CASE WHEN status IN ('won','lost','dropped') THEN event_day ELSE today+((i-13)*13+b)%125 END,'YYYY-MM'),
                stage_name,status,status IN ('won','lost','dropped'),CASE WHEN i<21 THEN 25 ELSE 0 END,CASE WHEN i<13 THEN 25 ELSE 0 END,
                25,CASE WHEN i<21 THEN 25 ELSE 0 END,admin_id,event_ms-14*86400000,event_ms);
            INSERT INTO project_divisions(project_id,tenant_id,owner_id,joined_by,joined_at)
            VALUES (pid,ps_team,ps,admin_id,event_ms-14*86400000);
            INSERT INTO project_products(project_id,tenant_id,product_id) VALUES (pid,tech_team,tech_product);
            INSERT INTO project_stages(id,project_id,tenant_id,stage,date,created_by,created_at)
            VALUES (pid||'_stage',pid,tech_team,stage_name,event_day::text,tps,event_ms);
            INSERT INTO activities(id,project_id,tenant_id,personnel_id,type,date,summary,source,created_by,created_at,updated_at)
            VALUES (pid||'_discovery',pid,tech_team,tps,'meeting',(event_day-14)::text,
                    'Meninjau kebutuhan dan kapasitas untuk '||lower(solutions[b])||'.','manual',tps,event_ms-14*86400000,event_ms-14*86400000),
                   (pid||'_review',pid,ps_team,ps,'call',event_day::text,
                    CASE status WHEN 'won' THEN 'Pesanan diterima. Jadwal implementasi sudah disepakati.'
                        WHEN 'dropped' THEN 'Customer menunda pengadaan sampai anggaran tersedia.'
                        WHEN 'lost' THEN 'Customer memilih penyedia lain setelah evaluasi harga.'
                        ELSE 'Membahas opsi harga dan jadwal presentasi '||brands[b]||'.' END,'manual',ps,event_ms,event_ms);
            IF b>10 THEN
                IF stage_name='poc' THEN
                    UPDATE projects SET poc_start=event_day::text,poc_end=(event_day+21)::text WHERE id=pid;
                END IF;
                IF status='dropped' THEN
                    UPDATE projects SET dropped_on=event_day::text WHERE id=pid;
                END IF;
                INSERT INTO activities(id,project_id,tenant_id,personnel_id,type,date,summary,source,created_by,created_at,updated_at)
                SELECT pid||'_follow_'||q,pid,tech_team,tps,
                    CASE WHEN q=1 THEN 'presentation' ELSE 'email' END,(event_day-12+q*3)::text,
                    CASE WHEN q=1 THEN 'Presentasi solusi '||brands[b]||' untuk tim customer.'
                         ELSE 'Mengirim rincian kapasitas dan kebutuhan implementasi.' END,
                    'manual',tps,event_ms-(12-q*3)*86400000,event_ms-(12-q*3)*86400000
                FROM generate_series(1,CASE WHEN i<25 THEN 2 ELSE 1 END) q;
            END IF;
            IF b>10 AND i IN (13,14,15) THEN
                INSERT INTO project_comments(id,project_id,author_personnel_id,body,mentions_json,created_at,updated_at)
                VALUES (pid||'_comment',pid,ps,'Mohon cek periode penawaran '||brands[b]||' sebelum dikirim.',
                    CASE WHEN i=13 AND b<=20 THEN jsonb_build_array(admin_id)::text ELSE '[]' END,stamp-b*60000,stamp-b*60000);
                IF i=13 AND b<=20 THEN
                    INSERT INTO notifications(id,personnel_id,kind,created_at,read_at,snoozed_until)
                    VALUES (pid||'_notice',admin_id,'mention',stamp-b*60000,
                        CASE WHEN b<=13 THEN stamp END,CASE WHEN b=20 THEN stamp+3600000 END);
                    INSERT INTO reminders(id,personnel_id,kind,subject,milestone,actor_id,notification_id,created_at)
                    VALUES (pid||'_mention',admin_id,'mention',pid||'_comment','',ps,pid||'_notice',stamp-b*60000);
                END IF;
                INSERT INTO project_records(id,tenant_id,project_id,kind,summary,deadline,source,status,created_at,updated_at,created_by)
                VALUES (pid||'_record',tech_team,pid,(ARRAY['action','blocker','decision'])[i-12],
                    (ARRAY['Konfirmasi kapasitas dengan customer.','Menunggu persetujuan anggaran.','Ruang lingkup disepakati.'])[i-12],
                    CASE WHEN i<>15 THEN (today+b%10-2)::text END,'manual',
                    CASE WHEN i=15 THEN 'accepted' ELSE 'open' END,stamp,stamp,admin_id);
                IF i=13 THEN
                    INSERT INTO next_steps(id,personnel_id,project_id,position,kind,title,reason,due,revision,created_at)
                    SELECT pid||'_next',admin_id,pid,0,'task','Tinjau penawaran '||brands[b],
                        'Pastikan harga sesuai dengan kapasitas terbaru.',(today+b%7)::text,p.revision,stamp
                    FROM projects p WHERE p.id=pid;
                ELSIF i=14 THEN
                    title := 'Jadwalkan pembahasan anggaran '||brands[b]||' bersama customer.';
                    INSERT INTO source_events(id,tenant_id,project_id,owner_id,source,conversation,external_id,revision,
                        sender,body,occurred_at,ingested_at,baseline,state,available_at)
                    SELECT pid||'_event',tech_team,pid,admin_id,'manual',admin_id,pid||'_event',1,
                        admin_id,title,stamp,stamp,radar_baseline(p)||jsonb_build_object('work',jsonb_build_object(pid||'_record',1)),
                        'processed',stamp FROM projects p WHERE p.id=pid;
                    INSERT INTO change_proposals(id,tenant_id,project_id,owner_id,source,baseline,extraction,draft,created_at,updated_at,status)
                    SELECT pid||'_proposal',tech_team,pid,admin_id,'manual',e.baseline,d,d,stamp,stamp,'pending'
                    FROM source_events e CROSS JOIN LATERAL (SELECT jsonb_build_object('kind','action','summary',e.body,
                        'deadline',today+b%7+1,'assignee',NULL,'value',NULL) AS d) draft_data WHERE e.id=pid||'_event';
                    INSERT INTO proposal_evidence(proposal_id,event_id) VALUES (pid||'_proposal',pid||'_event');
                END IF;
            END IF;
            IF i IN (0,1,13,14) OR i BETWEEN 4 AND 9 OR (b>10 AND (i IN (2,3,10,11,12) OR i BETWEEN 15 AND 19)) THEN
                expiry := today+CASE WHEN i IN (0,1,13,14) THEN 2+b+i*3 ELSE ((i*19+b*7)%200)-24 END;
                IF b>10 THEN
                    expiry := CASE WHEN i IN (0,1) THEN event_day+14
                        WHEN i IN (13,14) THEN today+7+(b*i)%80
                        WHEN i<13 THEN make_date(extract(year FROM today)::int,1,1)+(i*31+b*11)%365
                        ELSE today+((b*19+i*41)%365) END;
                END IF;
                INSERT INTO renewal_services(id,tenant_id,owner_id,customer_id,sales_person_id,product_id,kind,
                    contract_number,initial_end,technical_team_id,technical_owner_id,stopped)
                VALUES (pid||'_service',ps_team,ps,customer,sales,ps_product,
                    (ARRAY['principal','jsl','subscription','license','managed_services','other'])[1+i%(CASE WHEN b<=10 THEN 5 ELSE 6 END)],
                    'DEMO-'||b||'-'||i,expiry,tech_team,tps,i=9);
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
    END portfolio;

    INSERT INTO trial_imports(name) VALUES ('berca-org-v1') ON CONFLICT DO NOTHING;
    IF FOUND THEN
        INSERT INTO personnel(id,email,full_name,short_name,role)
        VALUES ('demo_gm','demo_gm@trial.invalid','Ratna Kusuma','Ratna','gm');
        INSERT INTO tenant_members(tenant_id,personnel_id,created_at,updated_at)
        SELECT DISTINCT tenant_id,'demo_gm',stamp,stamp FROM tenant_members
        WHERE personnel_id ~ '^demo_member_[1-8]_0$' AND active;

        UPDATE personnel SET supervisor_id='demo_gm',updated_at=stamp
        WHERE id ~ '^demo_member_[1-8]_0$' AND role='manager' AND supervisor_id IS NULL
          AND email=id||'@trial.invalid' AND active;
        UPDATE personnel a SET supervisor_id=b.id,updated_at=stamp
        FROM personnel b JOIN tenant_members bm ON bm.personnel_id=b.id AND bm.active
        WHERE a.role='staff' AND a.active AND a.supervisor_id IS NULL
          AND b.role='manager' AND b.active AND b.email=b.id||'@trial.invalid'
          AND b.id=CASE
              WHEN a.id='trial_tps' AND a.email='tps@trial.invalid' THEN 'demo_member_1_0'
              WHEN a.id='trial_ps' AND a.email='ps@trial.invalid' THEN 'demo_member_2_0'
              WHEN a.email=a.id||'@trial.invalid' AND a.id ~ '^demo_staff_[1-5]$' THEN 'demo_member_1_0'
              WHEN a.email=a.id||'@trial.invalid' AND a.id ~ '^demo_staff_([6-9]|10)$' THEN 'demo_member_2_0'
          END
          AND EXISTS (SELECT FROM tenant_members am WHERE am.personnel_id=a.id
                      AND am.tenant_id=bm.tenant_id AND am.active);
    END IF;

    -- DQ is a separate monthly series from Close Won. Only fill untouched seed rows.
    INSERT INTO trial_imports(name) VALUES ('berca-dq-v1') ON CONFLICT DO NOTHING;
    IF FOUND THEN
        UPDATE product_targets t SET actuals=ARRAY(
            SELECT CASE WHEN make_date(t.year::int,m,1)>today THEN 0
                ELSE t.months[m] * (57 + (split_part(t.id,'_',3)::int*17 + t.year)%64
                    + (m*13+t.year)%23) / 100 END
            FROM generate_series(1,12) m ORDER BY m
        ), updated_at=stamp
        WHERE t.id ~ '^demo_target_[0-9]+_[0-9]{4}$' AND t.updated_by=admin_id
          AND t.currency='IDR' AND 0=ALL(t.actuals)
          AND EXISTS (SELECT FROM trial_imports i WHERE i.name IN ('berca-v1','berca-v2')
                      AND floor(extract(epoch FROM i.imported_at)*1000)=t.updated_at);

        INSERT INTO target_rates(year,usd_idr,updated_at,updated_by)
        SELECT DISTINCT t.year,16000,stamp,admin_id FROM product_targets t
        WHERE t.id ~ '^demo_target_[0-9]+_[0-9]{4}$'
        ON CONFLICT (year) DO NOTHING;
    END IF;

    INSERT INTO trial_imports(name) VALUES ('berca-personal-v1') ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN RETURN; END IF;
    tech_team := 'tnt_tps1';
    -- Historical ownership only. Active assignments remain with staff.
    FOR i IN 0..11 LOOP
        b := 1+i%3;
        SELECT id INTO prod FROM products WHERE tenant_id=tech_team AND active AND lower(name)=lower(brands[b]);
        IF prod IS NULL THEN CONTINUE; END IF;
        event_day := (today - make_interval(months => i/3))::date;
        event_ms := floor(extract(epoch FROM ((event_day+time '09:00') AT TIME ZONE 'Asia/Jakarta'))*1000);
        pid := 'demo_personal_'||i;
        status := CASE WHEN i%4=2 THEN 'lost' ELSE 'won' END;
        stage_name := 'close_'||status;
        INSERT INTO projects(id,project_name,tenant_id,customer_id,owner_id,sales_person_id,sales_division_id,
            deal_type,deal_value,target_close_month,current_stage,funnel_status,is_closed,created_by,created_at,updated_at)
        SELECT pid,solutions[b]||' '||brands[b]||' cabang '||(i+1),tech_team,c.id,admin_id,
            s.id,divisions[b],'new',(35+i*7)*1000000,to_char(event_day,'YYYY-MM'),stage_name,status,true,
            admin_id,event_ms-604800000,event_ms
        FROM customers c,sales_people s WHERE c.id='demo_customer_'||(i+1) AND s.id='demo_sales_'||b;
        IF NOT FOUND THEN CONTINUE; END IF;
        INSERT INTO project_products(project_id,tenant_id,product_id) VALUES (pid,tech_team,prod);
        INSERT INTO project_stages(id,project_id,tenant_id,stage,date,created_by,created_at)
        VALUES (pid||'_stage',pid,tech_team,stage_name,event_day::text,admin_id,event_ms);
        INSERT INTO activities(id,project_id,tenant_id,personnel_id,type,date,summary,source,created_by,created_at,updated_at)
        VALUES (pid||'_meeting',pid,tech_team,admin_id,'meeting',(event_day-7)::text,
            'Meninjau kapasitas untuk '||brands[b]||'.','manual',admin_id,event_ms-604800000,event_ms-604800000),
            (pid||'_call',pid,tech_team,admin_id,'call',event_day::text,
            CASE WHEN status='won' THEN 'Mengonfirmasi pesanan ' ELSE 'Mencatat alasan pembatalan ' END||brands[b]||'.',
            'manual',admin_id,event_ms,event_ms);
        IF i%3<>2 THEN
            INSERT INTO certifications(id,personnel_id,issuer,product_id,name,kind,status,date,expiry,created_at,updated_at)
            VALUES (pid||'_cert',admin_id,brands[b],prod,brands[b]||' Simulasi Modul '||(1+i/3),
                CASE WHEN b=1 THEN 'certification' ELSE 'training' END,CASE WHEN b=1 THEN 'pass' ELSE 'done' END,
                event_day::text,CASE WHEN b=1 THEN (event_day+365)::text END,event_ms,event_ms);
        END IF;
    END LOOP;
END;
$full$;
