# Implementation Plan: Multi-tenant

## Overview

Rencana ini memecah design multi-tenant menjadi dua tahap rilis sesuai tabel "Pembagian tahap" di `design.md`. Tahap_1 (task 1 sampai 19, v1.3.0) memisahkan data per Tenant di server dengan UI satu Tenant. Tahap_2 (task 20 sampai 30, v1.4.0) menambah UI banyak Tenant dan pengelolaan Tenant tanpa migrasi baru. Rujukan "Req N.M" berarti `requirements.md` di folder ini, "Property N" berarti bagian Correctness Properties di `design.md`, dan "Req induk N.M" berarti spec `.kiro/specs/tpsone-dashboard/`.

Catatan eksekusi:

- Kerjakan satu task top-level per sesi, lalu berhenti supaya user bisa me-review hasilnya.
- Ikuti `.kiro/steering/product.md`, `tech.md`, `structure.md`, dan `non-interactive.md`. Desain lengkap ada di `design.md`.
- Langkah bertanda **[USER]** membutuhkan aksi user (perintah `--remote`, deploy, push). Berhenti di langkah itu dan berikan instruksi langkah per langkah. Agent hanya menjalankannya jika user memintanya secara eksplisit, dan tetap lewat persetujuan.
- Langkah bertanda **[VERIFY]** wajib dicek di dokumentasi terbaru sebelum kodenya ditulis.
- Jangan menjalankan dev server, watcher, atau `npm run db:migrate:local`. Vitest menerapkan migrasi sendiri. Jika user butuh DB lokal ter-update, tulis di laporan bahwa user menjalankan `npm run db:migrate:local` di terminalnya sendiri.
- Test per file saat iterasi: `npx vitest run <file>`. Suite penuh cukup sekali di akhir task top-level: `npm test -- --reporter=dot --silent` dengan timeout ≥ 1.500.000 ms, dijalankan tanpa pipe.
- Setelah mengedit file, jalankan `npx biome check --write <file>` untuk file itu. `npm run lint` dan `npm run typecheck` sekali sebelum commit. Route TanStack baru butuh `npm run build` sebelum typecheck supaya `src/routeTree.gen.ts` ter-update, lalu commit file itu bersama route baru.
- Setiap task top-level selesai dengan: test hijau, typecheck dan lint bersih, dan commit dengan `git commit -m "..."`. Satu perintah git per panggilan.
- Property test murni (`test/unit/`) memakai `numRuns: 100`. Property test yang butuh D1 (`test/property/`) memakai `fc.assert(prop, { numRuns: d1Runs() })` dari `test/helpers/fc-runs.ts` (default 20, bisa diganti lewat `FC_RUNS`). Setiap test diberi komentar `// Feature: multi-tenant, Property <N>: <judul>`.
- Suite anti bocor ada di satu file `test/integration/tenant-isolation.test.ts`. Setiap task service menambah baris kasusnya sendiri ke file itu (fixture dua Tenant A dan B, actor Anggota A dengan Pilihan_Tenant [A], snapshot baris B tidak berubah).
- Selama Tahap_1, test lama harus lulus tanpa mengubah nilai yang diharapkan (Req 19.7). Yang boleh berubah hanya setup test (helper default Tenant `tnt_tps1`).

## Tasks

### Tahap_1 (v1.3.0)

- [x] 1. Siapkan fast-check dan helper jumlah iterasi
  - **Objective:** property test bisa ditulis di `test/unit/` dan `test/property/` dengan jumlah iterasi yang bisa diatur.
  - **Demo:** satu test contoh di `test/property/` berjalan dengan 20 iterasi secara default.
  - [x] 1.1 Pasang fast-check sebagai dev dependency
    - `npm install --save-dev fast-check`. **[VERIFY]** versi fast-check terbaru kompatibel dengan Vitest 4.1 di runtime Workers `@cloudflare/vitest-plugin`. Alasan dependency baru dicatat di pesan commit (generator dataset dan urutan operasi acak, sesuai "library dulu").
    - File: `package.json`, `package-lock.json`.
    - _Requirements: 19.3_
  - [x] 1.2 Teruskan `FC_RUNS` dan buat helper `d1Runs()`
    - `vitest.config.ts` membaca `process.env.FC_RUNS` dan meneruskannya sebagai binding miniflare `FC_RUNS` di opsi `cloudflareTest` (alternatif: `define: { __FC_RUNS__ }`). **[VERIFY]** cara meneruskan binding atau `define` di versi `@cloudflare/vitest-plugin` yang terpasang, dan apakah `env` dari `cloudflare:test` tersedia di `test/property/`.
    - `test/helpers/fc-runs.ts`: `d1Runs()` mengembalikan bilangan bulat positif dari `env.FC_RUNS`, atau 20 jika kosong atau tidak valid. Pastikan pola `include` Vitest dan `test/tsconfig.json` mencakup `test/property/**/*.test.ts`. Deklarasikan binding di `test/env.d.ts`.
    - Test: `test/property/fc-runs.test.ts` (default 20, satu `fc.assert` contoh berjalan). Lulus `npx vitest run test/property/fc-runs.test.ts`.
    - _Requirements: 19.3_

- [x] 2. Schema dan migrasi 0018
  - **Objective:** tabel Tenant, keanggotaan, pilihan tersimpan, dan kolom `tenant_id` ada di schema dan migrasi, dengan semua data lama masuk ke "TPS 1".
  - **Demo:** test migrasi membuktikan jumlah baris tetap, semua baris ber-`tenant_id = 'tnt_tps1'`, dan jumlah keanggotaan sama dengan jumlah personnel.
  - [x] 2.1 Tambahkan konstanta dan tipe Tenant bersama
    - `shared/tenant.ts`: `FIRST_TENANT_ID = "tnt_tps1"`, `FIRST_TENANT_NAME = "TPS 1"`, batas nama Tenant (1..60), batas header (1..100 ID, ID ≤ 64 karakter), dan teks retensi Time Travel ("Pemulihan hanya lewat D1 Time Travel: 7 hari di paket Free, 30 hari di Workers Paid.").
    - `shared/types.ts`: `TenantRef`, `TenantRole`, `TenantScope` sesuai design bagian "ServiceCtx dan TenantScope".
    - _Requirements: 18.1, 17.2_
  - [x] 2.2 Ubah schema Drizzle
    - `worker/db/schema.ts`: tabel `tenants`, `tenantMembers`, `personnelTenantSelections`; kolom `tenantId` `.notNull().references(() => tenants.id)` di `products`, `personnelProducts`, `projects`, `projectProducts`, `projectStages`, `activities`, `evidence`; `auditLog.tenantId` nullable tanpa FK; `suggestions.senderTenantsJson` nullable; semua index di tabel Index design; hapus `.unique()` di `products.name` dan ganti `products_name_lower_uq` dengan `products_tenant_name_lower_uq`.
    - Jangan rename kolom atau tabel lewat schema.
    - _Requirements: 3.1, 6.1, 6.2, 6.3, 13.1, 14.2_
  - [x] 2.3 Buat migrasi custom 0018
    - `npx drizzle-kit generate --custom --name=multi_tenant` (bukan `npm run db:generate`, supaya tidak ada pertanyaan "created or renamed"). Isi `migrations/0018_multi_tenant.sql` dengan SQL di design bagian "Migrasi 0018". Nama index harus sama dengan snapshot di `migrations/meta/`.
    - Jangan mengubah migrasi 0000 sampai 0017.
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.7, 18.10_
  - [x] 2.4 Isi `tenantId` sementara di semua insert dan wajibkan Tenant di audit
    - Karena kolom `.notNull()` di Drizzle, setiap insert Data_Per_Tenant di `worker/services/*.ts` dan test helper (`test/helpers/project-fixtures.ts`, `seed-data.ts`, `report-fixture.ts`) diisi `FIRST_TENANT_ID` supaya typecheck dan test lama tetap hijau. Nilai sementara ini diganti di task 7 sampai 13, dan test arsitektur di task 16.6 memastikan tidak ada sisa.
    - `worker/services/audit.ts`: `auditStatement` (dan `guardedAuditStatement`) mendapat parameter wajib `tenantId: string | null` (MT-7). Semua pemanggil sementara memakai `FIRST_TENANT_ID` untuk entitas `project`, `project_stage`, `activity`, `product`, dan `null` untuk entitas lain.
    - Test: suite penuh `npm test -- --reporter=dot --silent` lulus tanpa mengubah nilai yang diharapkan.
    - _Requirements: 13.1, 13.2, 19.7_
  - [x] 2.5 Tulis test migrasi 0018 (struktur dan jumlah baris)
    - Binding D1 kedua khusus test `MIGRATION_TEST_DB` di konfigurasi `cloudflareTest` yang tidak diisi setup global. **[VERIFY]** cara menambah binding D1 tambahan (`miniflare.d1Databases`).
    - `test/fixtures/migration-0018.ts`: fixture kaya (personnel aktif dan nonaktif termasuk admin ber-role staff, produk aktif/nonaktif, project open/closed/soft delete dengan stage dan bundle, aktivitas dengan evidence, sertifikasi milik personnel aktif dan nonaktif, audit berbagai entitas, saran).
    - `test/integration/migration-0018.test.ts`: terapkan 0000 sampai 0017, isi fixture, catat jumlah baris, terapkan 0018, lalu periksa Tenant `tnt_tps1` aktif bernama "TPS 1", semua baris 7 tabel ber-`tenant_id = 'tnt_tps1'` dengan jumlah sama, `count(tenant_members) = count(personnel)`, `active` keanggotaan sama dengan `personnel.active`, semua `is_tenant_admin = 0`, `is_admin` tidak berubah, audit project/project_stage/activity/product ber-Tenant TPS 1 dan entitas lain NULL, `sender_tenants_json` terisi, index lama hilang dan index baru ada. Bagian angka laporan ditambahkan di task 12.3.
    - Lulus `npx vitest run test/integration/migration-0018.test.ts`.
    - _Requirements: 18.1, 18.2, 18.3, 18.4, 18.5, 18.6, 18.10_
  - [x] 2.6 Tulis test migrasi immutable
    - `test/unit/migrations-immutable.test.ts`: hash SHA-256 file migrasi 0000 sampai 0017 ditulis tetap di test dan dibandingkan dengan isi file. Gagal jika ada yang berubah.
    - Lulus `npx vitest run test/unit/migrations-immutable.test.ts`.
    - _Requirements: 18.7_

- [x] 3. TenantScope di session dan helper tenant-scope
  - **Objective:** setiap request membawa Tenant_Akses dan Pilihan_Tenant yang sudah divalidasi, dan service punya satu helper filter Tenant.
  - **Demo:** request dengan header `X-Tenant-Ids` berisi Tenant di luar akses dibalas 403, request tanpa header memakai `[tnt_tps1]`.
  - [x] 3.1 Buat fungsi murni resolusi Pilihan_Tenant
    - `worker/tenant-selection.ts`: `parseTenantHeader`, `computeAccess` (Admin_Global: semua Tenant aktif; lainnya: Tenant aktif dengan keanggotaan `active = 1`), `resolveSelection(header, stored, access)` sesuai diagram "Resolusi Pilihan_Tenant".
    - `shared/schemas/tenant.ts`: schema zod header dan nama Tenant.
    - _Requirements: 3.4, 9.4, 9.5, 16.2, 18.9_
  - [x] 3.2 Tulis property test resolusi Pilihan_Tenant
    - **Property 1: Resolusi Pilihan_Tenant**
    - `test/unit/tenant-selection.test.ts`, `numRuns: 100`. Bagian "menyimpan lalu me-resolve" diuji di sini memakai `stored` sebagai input fungsi murni.
    - Lulus `npx vitest run test/unit/tenant-selection.test.ts`.
    - **Validates: Requirements 3.4, 9.3, 9.4, 9.5, 16.2**
  - [x] 3.3 Muat TenantScope di session dan tambahkan `ServiceCtx.tenants`
    - `worker/middleware/session.ts`: personnel, keanggotaan aktif join Tenant aktif, Tenant aktif, dan `personnel_tenant_selections` dimuat dalam satu `db.batch()` yang sama dengan pemuatan personnel (tanpa query D1 tambahan). Isi `c.var.tenants`. Header divalidasi jika ada (400/403), selain itu fallback server.
    - `worker/app-env.ts`: tipe variabel `tenants`. `worker/middleware/tenant.ts`: `requireTenantAccess` (403 "Anda belum terdaftar di tim mana pun." jika `access` kosong).
    - `worker/services/context.ts`: `ServiceCtx.tenants`, `createServiceCtx` mengisinya dari `c.var.tenants`.
    - `worker/index.ts`: pasang `requireTenantAccess` di rute data. `/api/me`, `/api/google/*`, dan `/api/auth/*` tidak memakainya. Rute admin (`/api/personnel`, `/api/settings`, `/api/divisions`, daftar `/api/suggestions`) tetap terbuka untuk Admin_Global tanpa Tenant aktif.
    - Test lama yang menghitung query D1 (`test/helpers/counting-db.ts`) tetap lulus tanpa mengubah angka.
    - _Requirements: 3.4, 9.6, 9.7, 18.9_
  - [x] 3.4 Buat helper `worker/services/tenant-scope.ts`
    - `inSelectedTenants`, `inTenants`, `assertTenantSelected`, `resolveWriteTenant`, `roleIn`, `activeMembersOf`, `visibleCertOwnerTenants`, `inVisibleCertOwners`, `assertActiveMember`, dan type helper `NoTenantUpdate<T>`, sesuai design bagian "Helper filter tenant". Filter memakai `IN (SELECT value FROM json_each(?))` dengan satu bound parameter (dua untuk visibilitas sertifikasi).
    - Belum dipakai service mana pun di task ini, kecuali dari test.
    - _Requirements: 3.2, 3.3, 3.5, 7.1, 7.3, 7.5, 8.2_
  - [x] 3.5 Tulis property test resolusi Tenant untuk data baru
    - **Property 2: Resolusi Tenant untuk data baru**
    - `test/unit/tenant-scope.test.ts`, `numRuns: 100`, memanggil `resolveWriteTenant` dengan `ServiceCtx` buatan.
    - Lulus `npx vitest run test/unit/tenant-scope.test.ts`.
    - **Validates: Requirements 7.1, 7.3, 7.5**
  - [x] 3.6 Perbarui helper test dan buat fixture dua Tenant
    - `test/helpers/create-test-actor.ts` dan helper `ServiceCtx` test: default `tenants` = `tnt_tps1`. Helper pembuat personnel menambah keanggotaan aktif `tnt_tps1`.
    - `test/helpers/tenant-fixtures.ts` (baru): membuat Tenant B lewat insert langsung (tanpa rute `/api/tenants`), lalu untuk A dan B masing-masing manager, Admin_Tenant, dua staff, produk, project dengan stage, aktivitas dengan evidence, dan sertifikasi. Helper operasi keanggotaan (tambah, nonaktifkan, pindah, resign) untuk test Tahap_1 memakai `membershipStamp` dari task 4.1 setelah task itu selesai.
    - _Requirements: 3.9, 19.7_
  - [x] 3.7 Tulis test arsitektur
    - `test/unit/tenant-architecture.test.ts`: tidak ada file `worker/services/*.ts` selain `tenant-scope.ts` yang memuat `json_each(`, dan tidak ada file `worker/routes/*.ts` yang memanggil fungsi `can*` dari `policy.ts`. Isi file dibaca lewat `import.meta.glob(..., { query: "?raw", eager: true })`. **[VERIFY]** `import.meta.glob` dengan `?raw` berjalan di `@cloudflare/vitest-plugin`.
    - Lulus `npx vitest run test/unit/tenant-architecture.test.ts`.
    - _Requirements: 4.7, 3.9_
  - [x] 3.8 Tulis test middleware dan kerangka suite anti bocor
    - `test/integration/tenant-isolation.test.ts` (baru): baris "Middleware" dari tabel anti bocor: header berisi Tenant B untuk actor A, header berisi Tenant diarsip, format header salah (400), dan personnel tanpa Tenant_Akses ke rute data (403) sementara `/api/me` tetap 200. Request tanpa header memakai `[tnt_tps1]`.
    - Lulus `npx vitest run test/integration/tenant-isolation.test.ts`.
    - _Requirements: 3.4, 9.6, 9.7, 16.2, 16.3, 19.7_

- [x] 4. Keanggotaan TPS 1 otomatis di Tahap_1
  - **Objective:** personnel yang ditambah atau diaktifkan kembali langsung punya Tenant_Akses TPS 1, dan resign menonaktifkan keanggotaannya (MT-15).
  - **Demo:** admin menambah personnel baru, lalu personnel itu bisa membuka rute data tanpa 403.
  - Dikerjakan sebelum task service lain, karena sejak task 3 personnel tanpa keanggotaan dibalas 403 di rute data.
  - [x] 4.1 Buat `membershipStamp` dan `firstTenantMembershipStatement`
    - `worker/services/tenant-members.ts` (baru, isi Tahap_1 saja): `membershipStamp(ctx, personnelId)` (versi SQL untuk satu baris, versi nilai `max(ctx.now, maxUpdatedAt + 1)` untuk UPDATE banyak baris) dan `firstTenantMembershipStatement(ctx, personnelId)` (insert `ON CONFLICT ... DO UPDATE SET active = 1`) plus audit `tenant_member` ber-`tenant_id = 'tnt_tps1'`. **[VERIFY]** perilaku subquery korelasi pada UPDATE banyak baris di SQLite D1 jika memilih versi SQL.
    - _Requirements: 19.8, 18.3_
  - [x] 4.2 Pakai keanggotaan TPS 1 di service personnel
    - `worker/services/personnel.ts`: `createPersonnel` menaruh keanggotaan dan audit-nya di `db.batch()` yang sama dengan insert personnel, penugasan produk (`tenant_id = 'tnt_tps1'`), dan audit personnel. `updatePersonnel` dengan `active: true` pada personnel nonaktif menaruhnya di batch update. Resign (`active: false`) menonaktifkan keanggotaan TPS 1 dengan stamp dan audit di batch yang sama, tanpa melepas penugasan produk. Aturan produk tetap aturan lama tingkat personnel (Req induk 3.2).
    - _Requirements: 19.8, 15.5, 18.9_
  - [x] 4.3 Tulis test integrasi keanggotaan TPS 1
    - `test/integration/tenant-first-membership.test.ts`: `POST /api/personnel` membuat keanggotaan aktif TPS 1; batch yang gagal (contoh: produk tidak valid) tidak meninggalkan personnel maupun keanggotaan; resign menonaktifkan keanggotaan dan session lama dibalas 401; aktifkan kembali personnel mengaktifkan keanggotaan; produk yang dipegang tetap ada setelah resign.
    - Lulus `npx vitest run test/integration/tenant-first-membership.test.ts`.
    - _Requirements: 19.8, 18.9, 15.5_
  - [x] 4.4 Tulis property test keanggotaan TPS 1
    - **Property 22: Keanggotaan TPS 1 mengikuti status personnel di Tahap_1**
    - `test/property/tenant-first-membership.property.test.ts`, `numRuns: d1Runs()`. Hanya membandingkan baris milik iterasi itu.
    - Lulus `npx vitest run test/property/tenant-first-membership.property.test.ts`.
    - **Validates: Requirements 18.3, 18.10, 19.8**

- [x] 5. Policy per Tenant dan `/api/me`
  - **Objective:** semua keputusan izin menerima peran actor di Tenant pemilik data, dan UI menerima Tenant_Akses beserta flag per Tenant.
  - **Demo:** `GET /api/me` mengembalikan `tenants.access` berisi TPS 1 dengan peran dan flag, dan `tenants.selected = ["tnt_tps1"]`.
  - [x] 5.1 Ubah `worker/policy.ts` ke model per Tenant
    - Fungsi sesuai design bagian "Policy dan Authorization Matrix": `canManageTenantRecords`, `canManageProducts`, `canEditProject`, `canEditActivity`, `canAssignOwner`, `canCreateInTenant`, `canEditCertification` (dengan `ownerRoles`), `canReadCalendarOf`, `canFilterMailboxBy` (target `activeInSelection`), dan fungsi admin global. Pembatasan tambah tipe aktivitas (`canManageActivityTypes`) belum dibuat di Tahap_1.
    - Perbarui pemanggil di service supaya memakai `roleIn(ctx, tenantId)`. Untuk data yang tenant-nya belum dibaca service (sebelum task 7 sampai 11), pakai `roleIn(ctx, FIRST_TENANT_ID)` sementara.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.10_
  - [x] 5.2 Kembalikan Tenant_Akses dan flag di `/api/me`
    - `worker/services/me.ts`, `worker/routes/me.ts`, `shared/types.ts` (`MeResponse.tenants` dengan `role`, `manage_records`, `manage_products`, `can_create`, dan `selected`). `permissions.manageProducts` dan `permissions.manageAllRecords` menjadi "true jika berlaku di minimal satu Tenant terpilih". `permissions.manageTenants` ditambahkan (dipakai UI di Tahap_2). Field lama tidak berubah nilainya.
    - _Requirements: 4.8, 19.6, 19.7_
  - [x] 5.3 Tulis property test model policy
    - **Property 3: Model policy per Tenant**
    - `test/unit/policy-tenant.test.ts`, `numRuns: 100`, dengan tabel referensi yang ditulis dari Authorization Matrix (tanpa baris tambah tipe aktivitas, yang ditambahkan di task 25.3).
    - Lulus `npx vitest run test/unit/policy-tenant.test.ts`.
    - **Validates: Requirements 1.4, 2.12, 4.2, 4.3, 4.4, 4.5, 4.6, 4.8, 5.3, 5.5, 11.2, 14.4**
  - [x] 5.4 Tulis test integrasi `/api/me`
    - Tambahkan kasus di test `/api/me` yang sudah ada: `tenants.access` berisi TPS 1 untuk staff, manager, dan admin; flag per Tenant sama dengan hasil fungsi policy untuk peran actor; Admin_Global ber-role staff tetap Anggota satu Tenant; field lama sama dengan sebelumnya.
    - _Requirements: 4.8, 4.10, 19.6, 19.7_

- [x] 6. Checkpoint - Ensure all tests pass
  - Jalankan `npm run typecheck`, `npm run lint`, dan `npm test -- --reporter=dot --silent`. Ensure all tests pass, ask the user if questions arise.

- [x] 7. Filter Tenant di project dan stage
  - **Objective:** project, produk project, dan stage hanya terbaca dan tertulis di Tenant terpilih.
  - **Demo:** actor Tenant A mendapat 404 untuk project Tenant B, dan project baru tercatat di Tenant terpilih beserta produk dan stage-nya.
  - [x] 7.1 Terapkan scope di `worker/services/projects.ts`
    - `listProjects`, `getProject`, `loadActiveProject`, `selectProjectProducts`: `inSelectedTenants(projects.tenantId)`. `createProject`: `resolveWriteTenant` (field `tenant_id` opsional di schema `shared/schemas/project.ts`), `canCreateInTenant`, owner Anggota aktif ber-role staff Tenant itu lewat `assertActiveMember`, produk milik Tenant itu dan dipegang owner di Tenant itu. `project_products` dan `project_stages` memakai `tenant_id` project. `updateProject`: ganti owner hanya ke Anggota aktif staff Tenant project, update/delete memakai `WHERE id = ? AND tenant_id = ?`, patch bertipe `NoTenantUpdate`. Audit memakai Tenant project. Hapus `FIRST_TENANT_ID` sementara di file ini.
    - _Requirements: 3.2, 3.3, 3.5, 3.6, 2.10, 6.6, 7.1, 7.3, 7.5, 7.6, 7.7, 13.1_
  - [x] 7.2 Terapkan scope di `worker/services/stages.ts` dan `stage-rules.ts`
    - Stage dimuat lewat `loadActiveProject`. Insert stage memakai `project.tenantId`, policy memakai `roleIn(ctx, project.tenantId)`, `projectCacheStatement` memakai `WHERE id = ? AND tenant_id = ?`, audit memakai Tenant project.
    - _Requirements: 7.8, 3.3, 3.5, 13.1_
  - [x] 7.3 Tambahkan kasus anti bocor project dan stage
    - Baris `projects.ts` dan `stages.ts` di `test/integration/tenant-isolation.test.ts`: daftar tanpa data B (termasuk filter `tps` dan `product` milik B), by-id 404, tautan produk/owner B 400, `tenant_id` B 400, stage project B 404, snapshot B tidak berubah. Kasus Admin_Global dengan pilihan [A] tetap 404 untuk data B.
    - Lulus `npx vitest run test/integration/tenant-isolation.test.ts` dan test project/stage yang sudah ada.
    - _Requirements: 3.2, 3.3, 3.6, 3.9, 7.5_

- [x] 8. Filter Tenant di aktivitas
  - **Objective:** aktivitas dan evidence terpisah per Tenant.
  - **Demo:** aktivitas baru tercatat di Tenant terpilih, dan aktivitas Tenant B tidak muncul di daftar Tenant A.
  - [x] 8.1 Terapkan scope di `worker/services/activities.ts`
    - `listActivities` dan load by-id: `inSelectedTenants`. `createActivity`: `resolveWriteTenant` (field `tenant_id` opsional di `shared/schemas/activity.ts`), personnel Anggota aktif Tenant itu, evidence memakai `tenant_id` aktivitas. Update/delete: scope + `canEditActivity` dengan `roleIn`. Audit memakai Tenant aktivitas. Hapus `FIRST_TENANT_ID` sementara di file ini.
    - _Requirements: 3.2, 3.3, 3.5, 2.10, 7.1, 7.7, 13.1_
  - [x] 8.2 Tambahkan kasus anti bocor aktivitas
    - Baris `activities.ts` di `test/integration/tenant-isolation.test.ts`: daftar tanpa B, create dengan `tenant_id` B atau personnel B 400, update/delete aktivitas B 404.
    - Lulus `npx vitest run test/integration/tenant-isolation.test.ts` dan test aktivitas yang sudah ada.
    - _Requirements: 3.2, 3.3, 3.9, 2.10_

- [x] 9. Filter Tenant di produk
  - **Objective:** daftar produk per Tenant dengan nama unik per Tenant.
  - **Demo:** dua Tenant bisa punya produk bernama "Veeam", tetapi nama ganda di Tenant yang sama ditolak 409.
  - [x] 9.1 Terapkan scope di `worker/services/products.ts` dan `worker/routes/products.ts`
    - `listProducts`: scope, dengan `?tenant_id=` (wajib di Pilihan_Tenant, selain itu 404) untuk pilihan form. View menambah `tenant`. `createProduct`: `resolveWriteTenant` + `canManageProducts(roleIn)`, unik per Tenant (409 "Nama produk sudah ada di tim ini."). Nonaktifkan produk: cek staff Anggota aktif Tenant produk (Req induk 4.12). `isProductInUse` tetap memeriksa penugasan, project, dan sertifikasi. Update/delete memakai scope. Hapus `FIRST_TENANT_ID` sementara di file ini.
    - _Requirements: 6.1, 6.2, 6.3, 6.5, 6.7, 3.2, 3.3, 7.4, 13.1_
  - [x] 9.2 Tambahkan kasus anti bocor produk
    - Baris `products.ts` di `test/integration/tenant-isolation.test.ts`: daftar tanpa B, `?tenant_id=B` 404, create `tenant_id` B 400, update/delete produk B 404. Tambahkan test hapus produk yang dipakai sertifikasi (Req 6.7) di test produk yang sudah ada.
    - _Requirements: 3.9, 6.7_
  - [x] 9.3 Tulis property test keunikan nama produk
    - **Property 8: Keunikan nama Tenant dan produk** (bagian produk; bagian Tenant ditambahkan di task 21.3)
    - `test/property/tenant-names.property.test.ts`, `numRuns: d1Runs()`, create dan rename produk dengan Tenant dan variasi huruf acak.
    - Lulus `npx vitest run test/property/tenant-names.property.test.ts`.
    - **Validates: Requirements 6.2, 6.3**

- [x] 10. Filter Tenant di personnel dan Tim
  - **Objective:** daftar personnel, pilihan form, dan halaman Tim hanya berisi Anggota Tenant terpilih.
  - **Demo:** halaman Tim Tenant A tidak menampilkan Anggota Tenant B.
  - [x] 10.1 Terapkan scope di `worker/services/personnel.ts` dan `worker/routes/personnel.ts`
    - `listPersonnel`: default Anggota aktif Tenant terpilih beserta keanggotaan dan produk Tenant terpilih. `?tenant_id=&role=staff` untuk pilihan pemilik/personnel form (Tenant di luar pilihan 404). `?scope=all` hanya Admin_Global. Nama Anggota nonaktif tetap tersedia untuk data lama dan filter TPS lewat endpoint yang sudah dipakai halaman tersebut.
    - `setPersonnelProducts` (`PUT /personnel/:id/products`): body `{ tenant_id, product_ids }` dengan `tenant_id` opsional (default `resolveWriteTenant`), hanya mengganti penugasan Tenant itu, target wajib Anggota aktif Tenant itu, produk milik Tenant itu. Audit `personnel` ber-Tenant produk. Hapus `FIRST_TENANT_ID` sementara di jalur ini.
    - Client yang ada (`src/components/personnel-dialogs.tsx`) tidak perlu mengirim `tenant_id` di Tahap_1.
    - _Requirements: 6.4, 6.5, 9.8, 2.9, 3.2, 13.1_
  - [x] 10.2 Terapkan scope di `worker/services/team.ts`
    - `loadTeam(ctx)`: Anggota aktif Tenant terpilih dengan `tenants` per orang dan produk Tenant terpilih.
    - _Requirements: 9.8, 12.2, 12.7_
  - [x] 10.3 Tambahkan kasus anti bocor personnel dan Tim
    - Baris `personnel.ts` dan `team.ts` di `test/integration/tenant-isolation.test.ts`: daftar tanpa Anggota B, `?tenant_id=B` 404, `setPersonnelProducts` dengan `tenant_id` B 404, produk B untuk staff A 400, `createPersonnel` dengan produk B 400, `loadTeam` tanpa Anggota B.
    - _Requirements: 3.9, 6.4, 9.8_

- [x] 11. Visibilitas sertifikasi per keanggotaan pemilik
  - **Objective:** sertifikasi tampil di Tenant tempat pemiliknya aktif, atau di Tenant Keanggotaan_Terakhir untuk pemilik nonaktif.
  - **Demo:** staff yang pindah dari A ke B lalu resign hanya terlihat sertifikasinya di B.
  - [x] 11.1 Terapkan visibilitas di `worker/services/certifications.ts`
    - Daftar, expiring, dan `listIssuers`: `inVisibleCertOwners`, dengan statement `visibleCertOwnerTenants` di `db.batch()` yang sama untuk `CertificationView.tenants` (satu panggilan D1). By-id dengan pemilik tidak terlihat: 404. Create/update: produk baru wajib produk aktif dari Tenant terpilih tempat pemilik Anggota aktif; produk lama dari Tenant lain boleh dipertahankan. `canEditCertification` dengan `ownerRoles`. Audit `tenant_id` NULL (MT-8).
    - `shared/types.ts`: `CertificationView.tenants: TenantRef[]`.
    - _Requirements: 8.1, 8.2, 8.4, 8.5, 8.6, 8.7, 8.8, 8.10, 13.2_
  - [x] 11.2 Tambahkan kasus anti bocor sertifikasi
    - Baris `certifications.ts` di `test/integration/tenant-isolation.test.ts` dengan fixture tambahan: (a) personnel nonaktif dengan Keanggotaan_Terakhir di B, (b) staff pindah A ke B lalu resign, (c) staff pindah B ke A lalu resign. Hasil: tanpa sertifikasi B, (a), dan (b); sertifikasi (c) terlihat di A tepat sekali; by-id (a) dan (b) 404; create untuk staff B dan produk B 400. Tambahkan test "produk lama dari Tenant lain tetap tampil dan boleh dipertahankan" (Req 8.6).
    - _Requirements: 3.9, 8.3, 8.4, 8.6, 8.9_
  - [x] 11.3 Tulis property test visibilitas sertifikasi
    - **Property 14: Visibilitas sertifikasi mengikuti keanggotaan pemilik**
    - `test/property/certification-visibility.property.test.ts`, `numRuns: d1Runs()`. Operasi keanggotaan lewat helper `test/helpers/tenant-fixtures.ts` yang memakai `membershipStamp` (rute keanggotaan baru ada di Tahap_2). Model referensi menghitung Keanggotaan_Terakhir dari urutan operasi.
    - Lulus `npx vitest run test/property/certification-visibility.property.test.ts`.
    - **Validates: Requirements 8.2, 8.3, 8.7, 8.8, 8.9, 8.10**

- [x] 12. Laporan per Tenant terpilih
  - **Objective:** Management View, Dashboard Saya, dan Rekap_Training dihitung dari Tenant terpilih tanpa mengubah bentuk respons.
  - **Demo:** angka laporan TPS 1 sama dengan sebelum multi-tenant, dan data Tenant B tidak ikut terhitung.
  - [x] 12.1 Pisahkan agregasi dan terapkan filter di `worker/services/reports.ts`
    - `worker/services/report-aggregate.ts` (baru): fungsi murni `aggregateReport(rows, period, options)` dipindah dari `reports.ts` tanpa `by_tenant`. Statement batch `projects`, `project_stages`, `activities` memakai `inSelectedTenants`; `certifications` memakai `inVisibleCertOwners`; statement baru `tenant_members` aktif Tenant terpilih untuk baris per TPS. Tetap 2 panggilan D1. Dashboard Saya memakai scope `selected ∩ memberships` (MT-11). Bentuk `ReportSummary` tidak berubah di Tahap_1.
    - _Requirements: 10.1, 10.6, 2.9, 19.7_
  - [x] 12.2 Tambahkan kasus anti bocor laporan
    - Baris `reports.ts` di `test/integration/tenant-isolation.test.ts`: `reportSummary` ALL dan bulan (termasuk `tps` staff B) sama dengan dataset A saja. Test laporan yang sudah ada dan test jumlah query lulus tanpa perubahan nilai.
    - _Requirements: 3.9, 10.1, 19.7_
  - [x] 12.3 Lengkapi test migrasi dengan angka laporan
    - `test/integration/migration-0018.test.ts` dan `test/fixtures/migration-0018.ts`: angka yang diharapkan (ALL dan dua bulan, termasuk Rekap_Training dengan sertifikasi personnel nonaktif, daftar sertifikasi, dan panel "Perlu perhatian") ditulis tangan dari Metric Definitions. Sesudah 0018, `reportSummary`, `listCertifications`, dan `listExpiringCertifications` dengan Pilihan_Tenant [TPS 1] sama dengan angka itu. Session personnel nonaktif tetap ditolak walaupun punya keanggotaan TPS 1.
    - Lulus `npx vitest run test/integration/migration-0018.test.ts`.
    - _Requirements: 8.11, 18.8, 18.9_

- [ ] 13. Data_Bersama dan kotak saran
  - **Objective:** customer dan sales tetap global, tetapi hitungan relasi hanya dari Tenant terpilih, dan saran mencatat Tenant pengirim.
  - **Demo:** jumlah project per customer di Master Data tidak memuat project Tenant B, dan saran baru menyimpan snapshot "TPS 1".
  - [ ] 13.1 Batasi hitungan relasi di `customers.ts` dan `sales-people.ts`
    - Pencarian dan find-or-create tetap global. Hitungan yang ditampilkan ke pengguna (jumlah project per customer/sales, jumlah project yang akan dipindah di dialog merge) memakai `inSelectedTenants`. Merge memindahkan relasi semua Tenant dalam satu batch, `moved_projects` di audit tetap menghitung semua Tenant, audit `tenant_id` NULL. Rename/merge hanya Admin_Global.
    - _Requirements: 3.7, 5.1, 5.2, 5.3, 5.4, 13.2_
  - [ ] 13.2 Simpan snapshot Tenant pengirim di `worker/services/suggestions.ts`
    - `createSuggestion` menyimpan `sender_tenants_json` `[{id, name}]` dari Pilihan_Tenant. `POST /api/suggestions` memakai `requireTenantAccess`. `SuggestionView.sender_tenants` (nama dari Tenant yang masih ada, fallback snapshot). Kolom Tenant di UI saran baru ditambahkan di Tahap_2.
    - _Requirements: 14.1, 14.2, 14.3_
  - [ ] 13.3 Tambahkan kasus anti bocor Data_Bersama dan saran
    - Baris `customers.ts`, `sales-people.ts`, dan `suggestions.ts` di `test/integration/tenant-isolation.test.ts`: hitungan relasi tanpa project B; daftar dan ubah status saran oleh non admin 403. Test merge customer/sales dengan project di 2 Tenant (Req 5.4) dan test snapshot saran (Req 14.2).
    - _Requirements: 3.7, 3.9, 5.4, 14.2, 14.4_

- [ ] 14. Audit dan recent_changes per Tenant
  - **Objective:** setiap entri audit membawa Tenant yang benar, dan `recent_changes` hanya menghitung Tenant terpilih.
  - **Demo:** perubahan di Tenant B tidak muncul di ringkasan perubahan actor Tenant A.
  - [ ] 14.1 Rapikan Tenant audit di semua pemanggil
    - Periksa semua pemanggil `auditStatement` di `worker/services/`: Tenant per entitas sesuai tabel di design bagian "Audit dan recent_changes" (`tenant_member` = Tenant keanggotaan; `personnel` penugasan produk = Tenant produk; entitas global = NULL). Tidak ada `FIRST_TENANT_ID` tersisa di pemanggil audit, kecuali `tenant-members.ts`.
    - _Requirements: 13.1, 13.2_
  - [ ] 14.2 Terapkan filter di `worker/services/recent-changes.ts`
    - Kondisi `(entity IN ('project','project_stage','activity') AND tenant_id IN json_each(?)) OR (entity = 'certification' AND actor_personnel_id IN activeMembersOf(selected))` lewat helper `tenant-scope.ts`. Tetap satu query. `no_changes` = Anggota aktif Tenant terpilih tanpa perubahan.
    - _Requirements: 13.3_
  - [ ] 14.3 Tulis test pemetaan Tenant audit
    - `test/integration/audit-tenant.test.ts`: satu kasus per baris tabel entitas di design (13.2), plus baris `recent-changes.ts` di `test/integration/tenant-isolation.test.ts` (tanpa entri B).
    - _Requirements: 13.1, 13.2, 13.3, 3.9_
  - [ ] 14.4 Tulis property test audit Data_Per_Tenant
    - **Property 17: Audit Data_Per_Tenant mencatat Tenant data**
    - `test/property/audit-tenant.property.test.ts`, `numRuns: d1Runs()`.
    - **Validates: Requirements 13.1**
  - [ ] 14.5 Tulis property test recent_changes
    - **Property 18: recent_changes hanya menghitung Tenant terpilih**
    - Tambahkan ke `test/property/audit-tenant.property.test.ts`, `numRuns: d1Runs()`, dengan model referensi pengelompokan per actor, entitas, aksi, dan source.
    - Lulus `npx vitest run test/property/audit-tenant.property.test.ts`.
    - **Validates: Requirements 13.3**

- [ ] 15. Asisten AI dan Google per Tenant terpilih
  - **Objective:** AI hanya membaca dan menulis data Tenant terpilih, dan target kalender/mailbox manager terbatas pada Anggota aktif Tenant terpilih.
  - **Demo:** manager A bertanya soal staff B, dan AI menjawab data tidak ditemukan tanpa memanggil Google untuk email staff B.
  - [ ] 15.1 Perbarui system prompt
    - `worker/ai/prompt.ts`: baris "Tim terpilih: <nama Tenant>", daftar tim dari `loadTeam` dengan Tenant setiap orang.
    - _Requirements: 12.2_
  - [ ] 15.2 Perbarui tools database dan tulis
    - `worker/ai/tools/db.ts` dan `worker/ai/tools/write.ts`: tools memakai `ctx` giliran (`{ ...ctx, source: "ai" }`) sehingga Pilihan_Tenant sama dengan saat giliran dimulai. ID di luar pilihan → `{ ok: false, code: "not_found" }`. `add_stage` pada giliran approval memakai Pilihan_Tenant dari request approval. `worker/ai/chat.ts` meneruskan `ctx.tenants`.
    - _Requirements: 12.1, 12.3, 12.4, 4.9, 10.5_
  - [ ] 15.3 Batasi target Google di `worker/google/scope.ts`
    - `resolveCalendarTarget` dan `resolveMailboxFilter` memakai tim hasil `loadTeam` dan `canReadCalendarOf`/`canFilterMailboxBy`. Pesan penolakan "Email ... bukan anggota aktif tim yang dipilih." Target ditolak sebelum Google dipanggil. Thread, `ai_usage`, dan token Google tidak berubah.
    - _Requirements: 12.5, 12.6, 12.7, 12.8, 11.3_
  - [ ] 15.4 Tambahkan kasus anti bocor AI dan Google
    - Baris `worker/ai/tools/db.ts`, `write.ts`, dan `google.ts` di `test/integration/tenant-isolation.test.ts` memakai mock model `test/helpers/mock-model.ts`: `search_projects`, `get_project` (ID B), `funnel_summary`, `cert_summary`, `recent_changes` dengan `tps_email` staff B tanpa data B; `add_stage` ke project B setelah approval → `not_found` dan stage tidak tertulis; `list_events` dan `search_email` dengan `person_email` staff B ditolak tanpa fetch. Test approval memakai pilihan request approval (Req 4.9) dan thread tanpa Tenant (Req 12.5).
    - _Requirements: 3.9, 4.9, 12.3, 12.4, 12.5, 12.8_
  - [ ] 15.5 Tulis property test rekap AI sama dengan dashboard
    - **Property 13: Jawaban rekap AI sama dengan dashboard**
    - `test/property/ai-tenant.property.test.ts`, `numRuns: d1Runs()`.
    - **Validates: Requirements 10.5**
  - [ ] 15.6 Tulis property test system prompt
    - **Property 15: System prompt hanya memuat tim terpilih**
    - `test/unit/ai-prompt-tenant.test.ts`, `numRuns: 100`.
    - **Validates: Requirements 12.2**
  - [ ] 15.7 Tulis property test target Google
    - **Property 16: Target Google dibatasi Anggota aktif Tenant terpilih**
    - `test/unit/google-scope-tenant.test.ts`, `numRuns: 100`, dengan fetch Google tiruan yang mencatat panggilan.
    - Lulus `npx vitest run test/unit/ai-prompt-tenant.test.ts`, `npx vitest run test/unit/google-scope-tenant.test.ts`, dan `npx vitest run test/property/ai-tenant.property.test.ts`.
    - **Validates: Requirements 12.7, 12.8**

- [ ] 16. Properti isolasi lintas service dan penjaga kelengkapan
  - **Objective:** isolasi dan konsistensi Tenant terbukti dengan dataset acak, dan service baru yang lupa diuji membuat test gagal.
  - **Demo:** suite properti isolasi lulus dengan 20 iterasi.
  - [ ] 16.1 Tulis property test baca hanya Tenant terpilih
    - **Property 4: Baca hanya mengembalikan Tenant terpilih**
    - `test/property/tenant-isolation.property.test.ts`, `numRuns: d1Runs()`, dataset 2 sampai 3 Tenant dengan ID unik per iterasi.
    - **Validates: Requirements 3.2, 3.7, 4.1, 7.4, 9.8, 10.1, 12.1**
  - [ ] 16.2 Tulis property test akses by-id di luar pilihan
    - **Property 5: Akses by-id di luar pilihan adalah 404 tanpa perubahan**
    - Tambahkan ke `test/property/tenant-isolation.property.test.ts`.
    - **Validates: Requirements 3.3, 8.4, 12.3, 16.3**
  - [ ] 16.3 Tulis property test konsistensi Tenant data dan relasi
    - **Property 6: Konsistensi Tenant pada data dan relasinya**
    - Tambahkan ke `test/property/tenant-isolation.property.test.ts`.
    - **Validates: Requirements 3.1, 3.5, 6.1, 7.7, 7.8**
  - [ ] 16.4 Tulis property test tautan dan pemilik dari Tenant yang sama
    - **Property 7: Tautan dan pemilik harus dari Tenant yang sama dan aktif**
    - Tambahkan ke `test/property/tenant-isolation.property.test.ts`. Status keanggotaan diatur lewat helper `test/helpers/tenant-fixtures.ts`.
    - Lulus `npx vitest run test/property/tenant-isolation.property.test.ts`.
    - **Validates: Requirements 2.10, 3.6, 6.4, 6.6, 7.6, 8.5**
  - [ ] 16.5 Tulis registry isolasi
    - `test/integration/tenant-isolation-registry.test.ts`: impor setiap modul service per Tenant di tabel anti bocor design, lalu pastikan setiap fungsi yang di-export ada di registry kasus isolasi atau di daftar pengecualian bertulis alasan.
    - Lulus `npx vitest run test/integration/tenant-isolation-registry.test.ts`.
    - _Requirements: 3.9_
  - [ ] 16.6 Perluas test arsitektur untuk sisa Tenant sementara
    - `test/unit/tenant-architecture.test.ts`: `FIRST_TENANT_ID` hanya boleh muncul di `shared/tenant.ts`, `worker/services/tenant-members.ts`, dan `worker/tenant-selection.ts` (jika dipakai). Hapus sisa nilai sementara dari task 2.4 dan 5.1 yang masih ada.
    - Lulus `npx vitest run test/unit/tenant-architecture.test.ts`.
    - _Requirements: 3.5, 4.7_

- [ ] 17. Label nama Tenant di topbar
  - **Objective:** pengguna melihat nama tim di topbar tanpa picker (Req 19.6).
  - **Demo:** topbar menampilkan teks kecil "TPS 1".
  - [ ] 17.1 Tampilkan label Tenant
    - `src/components/topbar.tsx`: teks kecil dari `me.tenants.access[0].name`, tanpa popover. Tidak ada perubahan UI lain di Tahap_1.
    - Cek dengan `npm run typecheck` dan `npx biome check --write src/components/topbar.tsx`.
    - _Requirements: 19.6, 9.2_

- [ ] 18. Pemeriksaan akhir dan versi 1.3.0
  - **Objective:** Tahap_1 siap di-deploy sendiri dengan semua pemeriksaan hijau.
  - **Demo:** `GET /api/health` di test menampilkan `1.3.0`.
  - [ ] 18.1 Jalankan pemeriksaan penuh
    - `npm run typecheck`, `npm run lint`, lalu `npm test -- --reporter=dot --silent` (timeout ≥ 1.500.000 ms). Semua test lama lulus tanpa mengubah nilai yang diharapkan, termasuk suite anti bocor, registry, test arsitektur, dan test migrasi.
    - _Requirements: 19.3, 19.5, 19.7, 19.10_
  - [ ] 18.2 Naikkan versi ke 1.3.0 dan tambah changelog
    - `npm version 1.3.0 --no-git-tag-version`. Tambahkan entri baru di paling atas `shared/changelog.ts` (versi `1.3.0`, tanggal rilis, poin perubahan untuk pengguna: nama tim tampil di topbar dan data siap dipisah per tim, serta `feedback`) di commit yang sama.
    - Lulus `npx vitest run test/unit/changelog.test.ts`.
    - _Requirements: 19.4_
  - [ ] 18.3 Tulis langkah deploy Tahap_1
    - `docs/MULTI-TENANT-DEPLOY.md`: langkah "Rencana deploy" Tahap_1 dari design (jeda input, angka pembanding, SQL cek sebelum dan sesudah migrasi termasuk `count(tenant_members) = count(personnel)`, tempat mencatat bookmark, backfill pasca-deploy, verifikasi, dan tabel rollback).
    - _Requirements: 19.1, 19.2_

- [ ] 19. **[USER]** Deploy Tahap_1
  - **Objective:** v1.3.0 berjalan di produksi dengan data lama utuh di "TPS 1".
  - **Demo:** `GET /api/health` produksi menampilkan `1.3.0`, topbar menampilkan "TPS 1", dan angka Management View sama dengan sebelum deploy.
  - Semua langkah di task ini dijalankan user sendiri, atau oleh agent hanya jika user memintanya secara eksplisit dan menyetujui setiap perintah `--remote`, deploy, dan push.
  - [ ] 19.1 Siapkan pembanding dan bookmark
    - CI hijau. Umumkan jeda input sekitar 15 menit. Simpan respons `GET /api/reports/summary` (ALL, bulan berjalan, bulan lalu), `GET /api/certifications`, dan daftar "Perlu perhatian".
    - Cek data sebelum migrasi dengan `npx wrangler d1 execute tpsone-db --remote --command "<SQL>"`: jumlah baris per tabel, jumlah seluruh dan aktif personnel, nama produk duplikat (harus kosong), relasi produk yatim (harus 0).
    - `npx wrangler d1 time-travel info tpsone-db`, lalu catat bookmark di `docs/MULTI-TENANT-DEPLOY.md`.
    - _Requirements: 19.1_
  - [ ] 19.2 Terapkan migrasi remote dan cek sesudahnya
    - `npm run db:migrate:remote`. Cek: jumlah baris sama, `tenant_id IS NULL` = 0 di 7 tabel, `SELECT (SELECT count(*) FROM tenant_members) = (SELECT count(*) FROM personnel)` = 1, `active` keanggotaan sama dengan `personnel.active`, dan `tenants` berisi satu baris `tnt_tps1`.
    - _Requirements: 19.1, 18.6, 18.10_
  - [ ] 19.3 Deploy dan verifikasi
    - `npm run deploy`. Ulangi cek NULL dan cek keanggotaan; jalankan backfill dari `docs/MULTI-TENANT-DEPLOY.md` jika Worker lama menulis selama jeda. Verifikasi `/api/health` = `1.3.0`, login berhasil, label "TPS 1", angka sama dengan 19.1. Buat tag git `v1.3.0`.
    - _Requirements: 18.8, 19.1, 19.6, 19.7_
  - [ ] 19.4 Rollback jika diperlukan
    - Hanya jika verifikasi gagal: `npx wrangler rollback` ke Worker sebelumnya lebih dulu, lalu `npx wrangler d1 time-travel restore tpsone-db --bookmark=<bookmark 19.1>`, lalu cek angka seperti 19.1. Umumkan ke tim bahwa data sesudah bookmark hilang.
    - _Requirements: 19.2_

### Tahap_2 (v1.4.0)

- [ ] 20. Pilihan_Tenant dari client
  - **Objective:** client mengirim `X-Tenant-Ids` di setiap request dan pilihan terakhir tersimpan di server.
  - **Demo:** manager dengan dua Tenant mengganti pilihan, lalu pilihan itu dipakai lagi saat membuka aplikasi di perangkat lain.
  - [ ] 20.1 Simpan dan baca pilihan terakhir
    - `worker/services/tenant-selection-store.ts` (baru): ganti pilihan dalam satu batch (hapus lama, insert baru). `PUT /api/me/tenant-selection` di `worker/routes/me.ts` dengan body `{ tenant_ids }` (1..100, ⊆ Tenant_Akses, selain itu 403), balas `{ selected }`. Rute ini tidak memakai header.
    - _Requirements: 9.3, 9.4, 9.5, 3.4_
  - [ ] 20.2 Kirim header dari client
    - `src/lib/tenant-selection.ts` (baru): `selected` di memori diisi dari `GET /api/me`, `tenantFetch` menambah `X-Tenant-Ids`. `src/lib/api.ts`: `hc<AppType>("/", { fetch: tenantFetch })`. `src/lib/query-keys.ts`: segmen `selectionKey` di depan key data Tenant. Setelah `PUT` berhasil, ganti `selected` lalu `queryClient.invalidateQueries()`. Respons 403 karena pilihan basi memuat ulang `/api/me` dan mengulang query.
    - _Requirements: 9.3, 3.4_
  - [ ] 20.3 Kirim header dari transport chat
    - `src/components/chat-panel.tsx`: `DefaultChatTransport` mengirim header `X-Tenant-Ids` yang sama. **[VERIFY]** opsi `headers` di transport AI SDK 7 menerima fungsi atau nilai yang dievaluasi per request.
    - _Requirements: 12.1, 4.9_
  - [ ] 20.4 Tulis test pilihan tersimpan
    - `test/integration/tenant-selection-store.test.ts`: simpan lalu `GET /api/me` mengembalikan pilihan; Tenant yang dikeluarkan dari akses dibuang; pilihan kosong setelah dibersihkan → semua akses. Baris `tenant-selection-store.ts` di `test/integration/tenant-isolation.test.ts`: `PUT` berisi Tenant B → 403.
    - _Requirements: 9.3, 9.4, 9.5, 3.4, 3.9_

- [ ] 21. Pengelolaan Tenant di server
  - **Objective:** Admin_Global bisa membuat, mengganti nama, melihat, dan mengarsip Tenant lewat API.
  - **Demo:** `POST /api/tenants { name: "TPS 2" }` membuat Tenant aktif, dan nama "tps 2" kedua ditolak 409.
  - [ ] 21.1 Buat `worker/services/tenants.ts` (CRUD dan arsip)
    - `listTenants` (status, `archived_at`, jumlah Anggota aktif), `createTenant` (1..60 karakter, unik `lower(name)` 409), `renameTenant` (audit nama lama dan baru), `archiveTenant` (sudah diarsip: 200 tanpa tulisan; keanggotaan, peran, penugasan, dan data tidak diubah). Semua lewat `canManageTenants`, audit ber-`tenant_id` Tenant itu. Schema di `shared/schemas/tenant.ts`.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 16.1, 16.2, 16.3, 16.4, 16.5_
  - [ ] 21.2 Buat rute `worker/routes/tenants.ts`
    - `GET/POST /api/tenants`, `PATCH /api/tenants/:id`, `POST /api/tenants/:id/archive`, dengan validator zod. Mount di `worker/index.ts` tanpa `requireTenantAccess` (Admin_Global tanpa Tenant aktif tetap bisa membuka).
    - _Requirements: 1.4, 1.5_
  - [ ] 21.3 Tulis test pengelolaan Tenant
    - `test/integration/tenants.test.ts`: buat, rename, batas nama 1/60/61 karakter, 409 duplikat, daftar dengan jumlah Anggota aktif, audit, arsip mengeluarkan Tenant dari akses semua actor dan datanya 404, Anggota tanpa Tenant aktif lain mendapat `access` kosong. Baris `tenants.ts` di `test/integration/tenant-isolation.test.ts`: actor non Admin_Global → 403. Tambahkan bagian Tenant ke **Property 8: Keunikan nama Tenant dan produk** di `test/property/tenant-names.property.test.ts`.
    - Lulus `npx vitest run test/integration/tenants.test.ts` dan `npx vitest run test/property/tenant-names.property.test.ts`.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 16.1, 16.2, 16.3, 16.4_

- [ ] 22. Keanggotaan dan siklus hidup personnel
  - **Objective:** Admin_Global mengatur Anggota, Admin_Tenant, pindah tim, dan resign per Tenant, menggantikan keanggotaan TPS 1 otomatis.
  - **Demo:** admin memindahkan staff dari TPS 1 ke TPS 2 dalam dua langkah, dan project lama staff tetap di TPS 1.
  - [ ] 22.1 Lengkapi `worker/services/tenant-members.ts`
    - Tambah dan aktifkan kembali keanggotaan (Tenant aktif, personnel aktif, staff wajib ≥ 1 produk aktif Tenant itu, guard staff satu Tenant, insert-select ber-guard + `.returning()`, penugasan dipecah per 100 parameter), nonaktifkan (409 jika staff masih punya project open; audit `released_product_ids` sebelum delete; semua statement ber-guard), beri/cabut Admin_Tenant (keanggotaan nonaktif 409). Semua memakai `membershipStamp` dan `db.batch()` dengan audit. **[VERIFY]** `insert().select()` Drizzle mendukung `.returning()` di D1; jika tidak, baca ulang baris keanggotaan setelah batch.
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 2.7, 2.8, 2.11, 2.12, 15.1, 15.2, 15.3, 16.5_
  - [ ] 22.2 Ganti jalur MT-15 di `worker/services/personnel.ts`
    - Hapus `firstTenantMembershipStatement` dan pemanggilnya. `POST /personnel` menerima `tenant_id` opsional (staff dengan `tenant_id` wajib produk Tenant itu, satu batch); tanpa `tenant_id` personnel dibuat tanpa keanggotaan dan tanpa syarat produk (MT-10). Aktifkan kembali personnel tidak lagi membuat keanggotaan. `role: "staff"` ditolak 409 jika > 1 keanggotaan aktif di Tenant aktif, dan wajib produk Tenant jika tepat 1. Resign menonaktifkan semua keanggotaan aktif, mencabut Admin_Tenant, dan melepas semua penugasan produk dalam batch yang sama dengan guard admin terakhir.
    - Hapus `test/integration/tenant-first-membership.test.ts` dan `test/property/tenant-first-membership.property.test.ts` (Property 22), lalu sesuaikan test personnel yang mengandalkan keanggotaan otomatis.
    - _Requirements: 2.4, 6.5, 15.4, 15.5, 19.9_
  - [ ] 22.3 Buat rute keanggotaan
    - `worker/routes/tenants.ts`: `GET /tenants/:id/members` (aktif dan nonaktif + produk Tenant), `POST /tenants/:id/members`, `PATCH /tenants/:id/members/:personnelId` (`active`, `is_tenant_admin`, `product_ids`). `worker/routes/personnel.ts`: `tenant_id` opsional di `POST`.
    - _Requirements: 2.1, 2.6, 2.7, 2.11, 2.12_
  - [ ] 22.4 Tulis test keanggotaan
    - `test/integration/tenant-members.test.ts`: manager di 2 Tenant (2.3), staff di Tenant aktif lain 409 dengan nama Tenant lama (2.2), staff tanpa produk 400 (2.5), Admin_Tenant beri/cabut (2.6), nonaktifkan dengan project open 409 berisi jumlah (15.2), nama Anggota nonaktif tetap di data lama dan filter (2.9), pindah tim dua langkah (15.1, 15.3), resign (15.4, 15.5), role → staff 409 (2.4). Baris `tenant-members.ts` di `test/integration/tenant-isolation.test.ts`: non Admin_Global → 403.
    - Lulus `npx vitest run test/integration/tenant-members.test.ts`.
    - _Requirements: 2.2, 2.3, 2.4, 2.5, 2.6, 2.9, 2.12, 15.1, 15.2, 15.3, 15.4, 15.5_

- [ ] 23. Aktifkan kembali Tenant diarsip
  - **Objective:** Tenant diarsip bisa diaktifkan kembali tanpa penolakan, dengan pratinjau staff yang akan dinonaktifkan.
  - **Demo:** pratinjau menampilkan staff yang sudah aktif di Tenant lain beserta jumlah project open-nya, dan aktifkan kembali menonaktifkan keanggotaan itu.
  - [ ] 23.1 Buat pratinjau dan aktifkan kembali
    - `worker/services/tenants.ts`: `getReactivationPreview` (read-only, satu query, tipe `ReactivationPreview`) dan `reactivateTenant` (1 baca + 1 batch: per staff audit ber-guard dengan `released_product_ids`, update keanggotaan nonaktif ber-guard, delete penugasan ber-guard, tanpa cek project open; lalu status aktif dan audit jumlah penonaktifan). Rute `GET /tenants/:id/reactivation-preview` dan `POST /tenants/:id/reactivate` di `worker/routes/tenants.ts`.
    - _Requirements: 16.6, 16.7, 16.8, 16.9, 16.10_
  - [ ] 23.2 Tulis test aktifkan kembali
    - `test/integration/tenant-reactivate.test.ts`: pratinjau tidak mengubah DB, aktifkan kembali tidak pernah ditolak, peran dan penugasan Anggota lain kembali, project staff yang dinonaktifkan tetap ada.
    - _Requirements: 16.6, 16.7, 16.8, 16.9, 16.10_
  - [ ] 23.3 Tulis property test staff satu Tenant aktif
    - **Property 9: Staff aktif di paling banyak satu Tenant aktif**
    - `test/property/tenant-lifecycle.property.test.ts`, `numRuns: d1Runs()`.
    - **Validates: Requirements 2.2, 2.4, 2.11, 16.5, 16.9**
  - [ ] 23.4 Tulis property test invariant penugasan dan peran
    - **Property 10: Invariant penugasan dan peran saat keanggotaan berubah**
    - Tambahkan ke `test/property/tenant-lifecycle.property.test.ts`. Generator dimulai dari state tanpa sisa penugasan personnel nonaktif hasil migrasi.
    - **Validates: Requirements 2.5, 2.7, 6.5, 15.4**
  - [ ] 23.5 Tulis property test keanggotaan tidak mengubah data bisnis
    - **Property 11: Operasi keanggotaan tidak mengubah data bisnis**
    - Tambahkan ke `test/property/tenant-lifecycle.property.test.ts`.
    - **Validates: Requirements 2.8, 15.2, 15.3, 16.10**
  - [ ] 23.6 Tulis property test arsip lalu aktifkan kembali
    - **Property 19: Arsip lalu aktifkan kembali memulihkan akses**
    - Tambahkan ke `test/property/tenant-lifecycle.property.test.ts`.
    - **Validates: Requirements 16.1, 16.8**
  - [ ] 23.7 Tulis property test pratinjau sama dengan efek
    - **Property 20: Pratinjau aktifkan kembali sama dengan efeknya**
    - Tambahkan ke `test/property/tenant-lifecycle.property.test.ts`.
    - Lulus `npx vitest run test/property/tenant-lifecycle.property.test.ts`.
    - **Validates: Requirements 16.6, 16.7, 16.9**

- [ ] 24. Hapus permanen Tenant
  - **Objective:** Tenant diarsip bisa dihapus permanen dengan verifikasi berlapis dan penghapusan yang aman diulang.
  - **Demo:** menghapus Tenant uji dengan nama yang diketik ulang persis menghapus semua datanya dan meninggalkan satu entri audit.
  - [ ] 24.1 Buat pratinjau dan hapus permanen
    - `worker/services/tenants.ts`: `getDeletePreview` (jumlah per tabel dalam satu batch, `retention_note` dari `shared/tenant.ts`) dan `deleteTenant` (belum diarsip 409, `confirm_name` tidak sama persis 400, cek referensi silang Tenant 409 + log `tenant_delete_cross_ref`, lalu satu batch 13 statement dengan guard G sesuai tabel design). Rute `GET /tenants/:id/delete-preview` dan `DELETE /tenants/:id` dengan body `{ confirm_name }`.
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8_
  - [ ] 24.2 Tulis test hapus permanen
    - `test/integration/tenant-delete.test.ts`: Tenant aktif 409, pratinjau jumlah dan teks retensi, nama beda huruf/spasi 400 tanpa perubahan, non Admin_Global 403.
    - _Requirements: 17.1, 17.2, 17.3_
  - [ ] 24.3 Tulis property test hapus permanen
    - **Property 21: Hapus permanen tepat, aman diulang, dan tercatat**
    - `test/property/tenant-delete.property.test.ts`, `numRuns: d1Runs()`.
    - Lulus `npx vitest run test/property/tenant-delete.property.test.ts`.
    - **Validates: Requirements 17.3, 17.4, 17.5, 17.6, 17.7, 17.8**

- [ ] 25. Tipe aktivitas hanya ditambah Admin_Global
  - **Objective:** hanya Admin_Global yang menambah tipe aktivitas, anggota lain memilih dari daftar.
  - **Demo:** staff tidak melihat opsi "Tambah baru" di combobox tipe aktivitas, dan `POST /api/activity-types` miliknya dibalas 403.
  - [ ] 25.1 Batasi di server
    - `worker/policy.ts`: `canManageActivityTypes(actor)`. `worker/services/activity-types.ts`: `findOrCreateActivityType` membalas 403 untuk non Admin_Global. `worker/services/me.ts`: flag `permissions.manageActivityTypes`.
    - _Requirements: 5.6, 5.8_
  - [ ] 25.2 Sembunyikan "Tambah baru" di UI
    - Combobox tipe aktivitas di `src/components/master-comboboxes.tsx` (atau komponen yang dipakai form aktivitas) hanya menampilkan "Tambah baru" jika `permissions.manageActivityTypes`.
    - _Requirements: 5.7_
  - [ ] 25.3 Tulis test tipe aktivitas
    - Test integrasi tipe aktivitas: non admin 403 tanpa perubahan, admin berhasil, flag di `/api/me`. Tambahkan baris tipe aktivitas ke tabel referensi **Property 3: Model policy per Tenant** di `test/unit/policy-tenant.test.ts`.
    - Lulus `npx vitest run test/unit/policy-tenant.test.ts`.
    - _Requirements: 5.6, 5.7, 5.8_

- [ ] 26. Laporan lintas Tenant
  - **Objective:** manager dengan beberapa Tenant melihat angka gabungan dan rincian per Tenant.
  - **Demo:** dengan dua Tenant dipilih, Management View menampilkan KPI gabungan, tabel KPI per Tenant, dan kolom Tim di breakdown per TPS.
  - [ ] 26.1 Tambahkan `by_tenant` dan kolom Tenant di breakdown
    - `worker/services/report-aggregate.ts` dan `worker/services/reports.ts`: `by_tenant` hanya saat Pilihan_Tenant > 1 (urut nama), baris breakdown per pasangan (Tenant, personnel) dengan `tenant`, Win Rate gabungan dihitung ulang. Statement `visibleCertOwnerTenants` untuk kolom Tim Rekap_Training. `shared/types.ts`: `ReportSummary.by_tenant`, `breakdown.rows[].tenant`.
    - _Requirements: 10.2, 10.3, 10.4_
  - [ ] 26.2 Tulis property test KPI gabungan
    - **Property 12: KPI gabungan sama dengan jumlah per Tenant**
    - `test/unit/report-aggregate.test.ts`, `numRuns: 100`, memanggil `aggregateReport` tanpa D1.
    - Lulus `npx vitest run test/unit/report-aggregate.test.ts`.
    - **Validates: Requirements 10.2, 10.4**
  - [ ] 26.3 Tulis test laporan lintas Tenant
    - Test integrasi laporan: `by_tenant` dan kolom Tenant di breakdown (10.3), Dashboard Saya dengan irisan kosong menghasilkan empty state data (MT-11, 10.6), setting global sama di semua Tenant (11.1), batas AI global (11.3).
    - _Requirements: 10.3, 10.6, 11.1, 11.3_

- [ ] 27. Checkpoint - Ensure all tests pass
  - Jalankan `npm run typecheck`, `npm run lint`, dan `npm test -- --reporter=dot --silent`. Ensure all tests pass, ask the user if questions arise.

- [ ] 28. UI banyak Tenant dan Settings > Tim
  - **Objective:** pengguna memilih Tenant di topbar dan menambah data ke Tenant yang benar, dan Admin_Global mengelola Tenant dari dashboard.
  - **Demo:** manager memilih dua Tenant, membuat project dengan Field_Tenant = TPS 2, lalu admin memindahkan staff ke TPS 2 lewat wizard.
  - [ ] 28.1 Buat Topbar_Tenant_Picker
    - `src/components/tenant-picker.tsx` (baru) dipasang di `src/components/topbar.tsx` menggantikan label Tahap_1: label jika akses berisi 1; selain itu tombol (nama tunggal, "N tim", "Semua tim") yang membuka Popover + Command dengan "Semua tim" dan checkbox per Tenant, checkbox terakhir dinonaktifkan, perubahan langsung memanggil `PUT /api/me/tenant-selection`.
    - _Requirements: 9.1, 9.2, 9.3_
  - [ ] 28.2 Buat Field_Tenant di form tambah
    - `src/components/tenant-field.tsx` (baru) di `src/components/project-form.tsx`, `src/components/activity-quick-add.tsx`, dan `src/components/product-master.tsx`, hanya saat Pilihan_Tenant > 1. Opsi Tenant terpilih dengan `can_create` (project, aktivitas) atau `manage_products` (produk). Mengganti nilai me-reset pemilik, personnel, dan produk, lalu memuat opsi dengan `?tenant_id=`. Form edit tidak menampilkan field ini.
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.7_
  - [ ] 28.3 Tambahkan kolom Tim dan tabel KPI per Tenant
    - Kolom Tim saat Pilihan_Tenant > 1 di `src/components/project-table.tsx`, tabel aktivitas, sertifikasi, produk, breakdown per TPS di `src/components/report-view.tsx`, dan daftar saran (`src/routes/_authed/suggestions.tsx`, kolom Tenant pengirim). `src/components/tenant-kpi-table.tsx` (baru) di bawah kartu KPI.
    - _Requirements: 10.3, 14.3, 8.10_
  - [ ] 28.4 Tampilkan Halaman_Belum_Terdaftar dan 404 link lintas Tenant
    - `src/components/no-tenant-page.tsx` (baru) ditampilkan `src/routes/_authed.tsx` jika `me.tenants.access` kosong: pesan "Belum terdaftar di tim mana pun. Hubungi admin.", tombol Logout, dan link Settings > Tim untuk Admin_Global. `src/components/project-drawer.tsx`: `?project=<id>` yang dibalas 404 menampilkan "Project tidak ditemukan" tanpa mengganti pilihan.
    - _Requirements: 9.6, 16.4, 3.8_
  - [ ] 28.5 Perbarui halaman Tim
    - `src/routes/_authed/team.tsx`: Anggota aktif Tenant terpilih dengan Tenant, jabatan, badge Admin Tim, dan produk.
    - _Requirements: 9.8_
  - [ ] 28.6 Buat halaman Settings > Tim (daftar Tenant)
    - `src/routes/_authed/settings.tenants.tsx` (baru, Admin_Global): daftar Tenant dengan status dan jumlah Anggota aktif, dialog buat/rename, arsip, aktifkan kembali (memuat pratinjau), dan hapus permanen dengan verifikasi berlapis (tombol hanya di Tenant diarsip, jumlah dari pratinjau, ketik ulang nama persis, centang "Saya mengerti data ini tidak bisa dipulihkan dari dashboard"). Link dari `src/routes/_authed/settings.tsx`. Jalankan `npm run build` sebelum typecheck dan commit `src/routeTree.gen.ts`.
    - _Requirements: 1.1, 1.2, 1.5, 16.6, 17.2, 17.3_
  - [ ] 28.7 Buat halaman anggota Tenant dan wizard pindah tim
    - `src/routes/_authed/settings.tenants.$id.tsx` (baru): anggota aktif dan nonaktif, tambah anggota (combobox personnel + multi-select produk Tenant, wajib untuk staff), toggle Admin Tim, nonaktifkan (409 menampilkan jumlah project open), dan wizard "Pindahkan ke tim lain" yang menjalankan dua request berurutan dan menampilkan hasil tiap langkah. Dialog tambah personnel di `src/components/personnel-dialogs.tsx` menerima Tenant opsional. Jalankan `npm run build` sebelum typecheck dan commit `src/routeTree.gen.ts`.
    - _Requirements: 2.1, 2.5, 2.6, 2.7, 15.1, 15.2_

- [ ] 29. Pemeriksaan akhir dan versi 1.4.0
  - **Objective:** Tahap_2 siap di-deploy sendiri tanpa migrasi baru.
  - **Demo:** `GET /api/health` di test menampilkan `1.4.0`.
  - [ ] 29.1 Jalankan pemeriksaan penuh
    - `npm run typecheck`, `npm run lint`, lalu `npm test -- --reporter=dot --silent` (timeout ≥ 1.500.000 ms). Pastikan tidak ada file baru di `migrations/` sejak 0018 dan registry isolasi mencakup modul Tahap_2.
    - _Requirements: 19.3, 19.9, 19.10_
  - [ ] 29.2 Naikkan versi ke 1.4.0 dan tambah changelog
    - `npm version 1.4.0 --no-git-tag-version`. Tambahkan entri baru di paling atas `shared/changelog.ts` (versi `1.4.0`, tanggal rilis, poin perubahan: pemilih tim di topbar, pengelolaan tim, laporan per tim, dan `feedback`) di commit yang sama.
    - Lulus `npx vitest run test/unit/changelog.test.ts`.
    - _Requirements: 19.4_
  - [ ] 29.3 Tambahkan langkah deploy Tahap_2
    - `docs/MULTI-TENANT-DEPLOY.md`: bagian Tahap_2 dari design (bookmark sebelum Tenant kedua dibuat, verifikasi, tabel rollback termasuk keterbatasan rollback ke v1.3.0).
    - _Requirements: 19.1, 19.2_

- [ ] 30. **[USER]** Deploy Tahap_2
  - **Objective:** v1.4.0 berjalan di produksi, lalu Tenant kedua bisa dibuat.
  - **Demo:** Admin_Global membuka Settings > Tim dan melihat "TPS 1" dengan jumlah Anggota aktif yang benar.
  - Semua langkah di task ini dijalankan user sendiri, atau oleh agent hanya jika user memintanya secara eksplisit dan menyetujui setiap perintah `--remote`, deploy, dan push.
  - [ ] 30.1 Catat bookmark
    - Pastikan cek sesudah migrasi Tahap_1 (task 19.2) masih lulus dan CI hijau. `npx wrangler d1 time-travel info tpsone-db`, lalu catat bookmark di `docs/MULTI-TENANT-DEPLOY.md`.
    - _Requirements: 19.1_
  - [ ] 30.2 Deploy dan verifikasi
    - `npm run deploy`. Verifikasi `/api/health` = `1.4.0`, label "TPS 1" dengan satu Tenant, angka laporan sama dengan sebelum deploy, dan Settings > Tim. Buat Tenant kedua hanya setelah verifikasi lulus; uji picker dan Field_Tenant dengan Tenant uji, lalu arsip dan hapus permanen jika tidak dipakai. Buat tag git `v1.4.0`.
    - _Requirements: 19.9, 19.10, 9.2_
  - [ ] 30.3 Rollback jika diperlukan
    - Sebelum Tenant kedua dibuat: `npx wrangler rollback` ke v1.3.0. Sesudahnya: rollback Worker tetap aman untuk isolasi; restore bookmark 30.1 hanya jika keterbatasan v1.3.0 tidak bisa diterima, dengan pengumuman ke tim.
    - _Requirements: 19.2_

## Notes

- Tidak ada sub-task yang ditandai opsional (`*`). Suite anti bocor (Req 3.9), test migrasi (Req 18.6, 18.8, 18.10), dan seluruh test sebelum deploy (Req 19.3) diwajibkan requirements, dan design menetapkan setiap Property sebagai satu test fast-check.
- Task 4 (keanggotaan TPS 1 otomatis, Req 19.8 dan Property 22) diletakkan langsung sesudah task 3, bukan sesudah label topbar. Sejak `requireTenantAccess` aktif di task 3, personnel baru lewat `POST /api/personnel` tanpa keanggotaan akan dibalas 403 di rute data, sehingga test lama bisa gagal.
- Nilai `FIRST_TENANT_ID` sementara di task 2.4 dan 5.1 hanya menjaga typecheck dan test tetap hijau di antara task. Task 7 sampai 14 menggantinya, dan test arsitektur di task 16.6 memastikan tidak ada sisa.
- Di luar scope: halaman UI audit log dan penghapusan field "Link bukti" di form aktivitas.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1"] },
    { "id": 1, "tasks": ["1.2", "2.2"] },
    { "id": 2, "tasks": ["2.3"] },
    { "id": 3, "tasks": ["2.4"] },
    { "id": 4, "tasks": ["2.5", "2.6", "3.1"] },
    { "id": 5, "tasks": ["3.2", "3.3"] },
    { "id": 6, "tasks": ["3.4"] },
    { "id": 7, "tasks": ["3.5", "3.6", "3.7"] },
    { "id": 8, "tasks": ["3.8", "4.1"] },
    { "id": 9, "tasks": ["4.2"] },
    { "id": 10, "tasks": ["4.3", "4.4", "5.1"] },
    { "id": 11, "tasks": ["5.2", "5.3"] },
    { "id": 12, "tasks": ["5.4"] },
    { "id": 13, "tasks": ["6"] },
    { "id": 14, "tasks": ["7.1"] },
    { "id": 15, "tasks": ["7.2"] },
    { "id": 16, "tasks": ["7.3", "8.1"] },
    { "id": 17, "tasks": ["8.2", "9.1"] },
    { "id": 18, "tasks": ["9.2", "9.3", "10.1"] },
    { "id": 19, "tasks": ["10.2"] },
    { "id": 20, "tasks": ["10.3", "11.1"] },
    { "id": 21, "tasks": ["11.2", "11.3", "12.1"] },
    { "id": 22, "tasks": ["12.2", "12.3", "13.1", "13.2"] },
    { "id": 23, "tasks": ["13.3", "14.1"] },
    { "id": 24, "tasks": ["14.2"] },
    { "id": 25, "tasks": ["14.3", "14.4"] },
    { "id": 26, "tasks": ["14.5", "15.1", "15.3"] },
    { "id": 27, "tasks": ["15.2"] },
    { "id": 28, "tasks": ["15.4", "15.5", "15.6", "15.7"] },
    { "id": 29, "tasks": ["16.1", "16.5"] },
    { "id": 30, "tasks": ["16.2"] },
    { "id": 31, "tasks": ["16.3"] },
    { "id": 32, "tasks": ["16.4", "16.6", "17.1"] },
    { "id": 33, "tasks": ["18.1"] },
    { "id": 34, "tasks": ["18.2", "18.3"] },
    { "id": 35, "tasks": ["19.1"] },
    { "id": 36, "tasks": ["19.2"] },
    { "id": 37, "tasks": ["19.3"] },
    { "id": 38, "tasks": ["19.4"] },
    { "id": 39, "tasks": ["20.1", "20.3"] },
    { "id": 40, "tasks": ["20.2", "21.1"] },
    { "id": 41, "tasks": ["20.4", "21.2"] },
    { "id": 42, "tasks": ["21.3", "22.1"] },
    { "id": 43, "tasks": ["22.2"] },
    { "id": 44, "tasks": ["22.3"] },
    { "id": 45, "tasks": ["22.4", "23.1"] },
    { "id": 46, "tasks": ["23.2", "23.3"] },
    { "id": 47, "tasks": ["23.4", "24.1"] },
    { "id": 48, "tasks": ["23.5", "24.2"] },
    { "id": 49, "tasks": ["23.6", "24.3"] },
    { "id": 50, "tasks": ["23.7", "25.1"] },
    { "id": 51, "tasks": ["25.2", "26.1"] },
    { "id": 52, "tasks": ["25.3", "26.2"] },
    { "id": 53, "tasks": ["26.3"] },
    { "id": 54, "tasks": ["27"] },
    { "id": 55, "tasks": ["28.1", "28.4", "28.5"] },
    { "id": 56, "tasks": ["28.2", "28.6"] },
    { "id": 57, "tasks": ["28.3", "28.7"] },
    { "id": 58, "tasks": ["29.1"] },
    { "id": 59, "tasks": ["29.2", "29.3"] },
    { "id": 60, "tasks": ["30.1"] },
    { "id": 61, "tasks": ["30.2"] },
    { "id": 62, "tasks": ["30.3"] }
  ]
}
```
