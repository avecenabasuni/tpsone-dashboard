# Design Document: Multi-tenant

## Overview

Fitur ini menjadikan setiap tim pengguna dashboard satu Tenant dengan data terpisah, di Worker, database D1, dan SPA yang sama. Data lama masuk ke Tenant_Pertama "TPS 1" lewat satu migrasi baru. Requirement ada di `requirements.md` di folder ini, dan rujukan "Req N.M" di dokumen ini berarti requirement spec multi-tenant. Rujukan ke spec induk ditulis "Req induk N.M" dan "design induk".

Design induk (`.kiro/specs/tpsone-dashboard/design.md`) tetap berlaku, kecuali bagian yang diubah di sini: Kontrak service, Authorization Matrix, API routes, Data Models, AI Design (system prompt, tools), dan Metric Definitions bagian "Laporan per TPS".

### Tujuan desain

- Tidak ada data Tenant yang bocor ke Tenant lain. Filter tenant ditulis sekali di helper bersama, lalu dibuktikan dengan test anti bocor untuk setiap service.
- Perubahan sekecil mungkin pada service yang sudah ada: service tetap menerima `ServiceCtx`, dan konteks itu sekarang membawa `tenants`.
- Migrasi aman di D1: tanpa rebuild tabel, tanpa mengubah migrasi lama, bisa dipulihkan lewat Time Travel.
- Tetap di batas Free tier: query tambahan per request nol (data tenant dimuat di batch yang sama dengan personnel), dan filter tenant memakai satu bound parameter (dua untuk filter visibilitas sertifikasi).
- Rilis dua tahap (E16): Tahap_1 (v1.3.0) memisahkan data di server dengan UI satu Tenant, Tahap_2 (v1.4.0) menambah UI banyak Tenant. Pembagian komponen ada di "Pembagian tahap".

### Keputusan utama

Keputusan bertanda "disetujui user" sudah dikonfirmasi user saat review design. Keputusan bertanda "pilihan design" belum ditanyakan ke user dan boleh dikoreksi saat review.

| No    | Keputusan                                                                                                                                                                                                                                                                                                                      | Alasan                                                                                                                                                                                                                                             |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MT-1  | Satu D1, kolom `tenant_id` di 7 tabel Data_Per_Tenant, termasuk tabel anak (`project_products`, `project_stages`, `evidence`, `personnel_products`).                                                                                                                                                                         | Keputusan user. Kolom di tabel anak membuat filter laporan, hapus permanen, dan test konsistensi cukup memakai satu kolom, tanpa join ke induk.                                                                                                   |
| MT-2  | `tenant_id` ditambahkan dengan `ALTER TABLE ... ADD` (nullable, `REFERENCES tenants(id)`), lalu di-backfill. Drizzle mendeklarasikannya `.notNull()`. Tanpa rebuild tabel dan tanpa trigger (pilihan design).                                                                                                                 | Lihat "Migrasi 0018". SQLite menolak `ADD COLUMN ... NOT NULL` tanpa default bukan-NULL, dan default `'tnt_tps1'` permanen berbahaya. Rebuild `projects`, `products`, dan `activities` berisiko karena ketiganya dirujuk FK tabel lain. Trigger di migrasi remote D1 punya laporan gagal ("incomplete input"). |
| MT-3  | Pilihan_Tenant dikirim client di setiap request lewat header `X-Tenant-Ids` dan divalidasi server terhadap Tenant_Akses. Pilihan terakhir juga disimpan di tabel `personnel_tenant_selections`, dipakai saat header tidak ada dan saat aplikasi dibuka (disetujui user). Di Tahap_1 client belum mengirim header (lihat "Pembagian tahap").                                                          | Header membuat setiap tab konsisten dengan yang ditampilkannya. Kalau hanya disimpan di server, tab lain yang mengganti pilihan bisa membuat form di tab ini menulis ke Tenant yang tidak terlihat. Req 3.4 juga mengasumsikan request membawa pilihan. |
| MT-4  | Filter tenant memakai `tenant_id IN (SELECT value FROM json_each(?))` dengan satu bound parameter berisi JSON array.                                                                                                                                                                                                         | Jumlah Tenant tidak menghabiskan anggaran 100 bound parameter per query, dan tidak perlu batas jumlah Tenant.                                                                                                                                       |
| MT-5  | Satu helper `worker/services/tenant-scope.ts` adalah satu-satunya tempat filter tenant, resolusi Tenant tulis, dan pemuatan by-id dalam scope ditulis.                                                                                                                                                                        | Mitigasi risiko utama di `docs/MULTI-TENANT-PLAN.md`.                                                                                                                                                                                              |
| MT-6  | Data di luar Pilihan_Tenant dibalas 404 (`not_found`). Header yang memuat Tenant di luar Tenant_Akses dibalas 403. Tenant diarsip tidak pernah ada di Tenant_Akses, jadi datanya otomatis 404.                                                                                                                                  | Req 3.3, 3.4, 16.3.                                                                                                                                                                                                                                 |
| MT-7  | `auditStatement` mendapat parameter wajib `tenantId: string \| null`.                                                                                                                                                                                                                                                         | TypeScript memaksa setiap pemanggil memutuskan Tenant audit (Req 13.1, 13.2).                                                                                                                                                                       |
| MT-8  | Audit sertifikasi ditulis dengan `tenant_id` NULL. `recent_changes` menghitung entri sertifikasi jika actor-nya Anggota aktif Tenant di Pilihan_Tenant (disetujui user).                                                                                                                                                       | Sertifikasi tidak punya Tenant (Req 8.1), dan pemilik manager bisa aktif di beberapa Tenant. `recent_changes` mengelompokkan per actor, jadi keanggotaan actor adalah kunci yang wajar.                                                             |
| MT-9  | Sertifikasi manager yang aktif di beberapa Tenant tampil di setiap Tenant itu. Saat beberapa Tenant dipilih, satu sertifikasi tampil sekali dengan daftar nama Tenant pemiliknya (disetujui user, keputusan user 6).                                                                                                       | Sertifikasi melekat ke orang. Menampilkannya dua kali di daftar gabungan akan menggandakan rekap.                                                                                                                                                   |
| MT-10 | Aturan "staff wajib minimal 1 produk" (Req induk 3.2) pindah dari tingkat personnel ke tingkat keanggotaan. Menambah atau mengaktifkan kembali personnel staff tanpa keanggotaan tidak lagi butuh produk (disetujui user). Berlaku penuh di Tahap_2. Di Tahap_1 setiap personnel otomatis Anggota TPS 1 (MT-15), jadi aturan lama tetap sama hasilnya. | Req 6.5 dan E5: produk dilepas saat keanggotaan nonaktif dan saat resign, sehingga cek tingkat personnel akan selalu menolak pengaktifan kembali.                                                                                                    |
| MT-11 | Dashboard Saya (Req 10.6) memakai Tenant di Pilihan_Tenant tempat actor menjadi Anggota aktif. Jika irisannya kosong (hanya mungkin untuk Admin_Global), halaman menampilkan empty state "Tim Anda tidak ada di pilihan topbar" (disetujui user).                                                                                  | Tetap memenuhi Req 3.2 (hanya data Tenant terpilih). Staff non-admin selalu punya tepat satu Tenant, jadi perilakunya tidak berubah bagi mereka.                                                                                                    |
| MT-12 | Hapus permanen berjalan dalam satu `db.batch()` dengan urutan anak ke induk. Setiap statement memfilter `tenant_id`, sehingga request yang sama aman diulang jika gagal.                                                                                                                                                       | Req 17.4 sampai 17.8. Volume per Tenant diperkirakan ribuan baris, cukup untuk satu transaksi D1.                                                                                                                                                  |
| MT-13 | Sertifikasi personnel nonaktif (resign) terlihat di Tenant Keanggotaan_Terakhir-nya. Migrasi 0018 memasukkan semua personnel ke `tenant_members` TPS 1 (aktif = 1 untuk personnel aktif, 0 untuk nonaktif). Setiap penulisan keanggotaan memakai `membershipStamp` supaya `updated_at` naik monoton per personnel. | E15, Req 8.2, 8.8, 8.9, 8.11, 18.3, 18.10. Tanpa keanggotaan, sertifikasi orang yang resign hilang dari Rekap_Training dan angka sesudah migrasi berubah. |
| MT-14 | Rilis dua tahap: Tahap_1 (v1.3.0) berisi semua perubahan server dan migrasi 0018, Tahap_2 (v1.4.0) berisi UI banyak Tenant dan pengelolaan Tenant tanpa migrasi baru. | E16, Req 19.5 sampai 19.10. Tahap_2 tanpa migrasi membuat rollback-nya cukup lewat `wrangler rollback`. |
| MT-15 | Di Tahap_1, tambah dan aktifkan kembali personnel menulis keanggotaan aktif TPS 1 di batch yang sama, dan resign menonaktifkannya. Di Tahap_2 perilaku ini diganti `tenant_id` opsional di `POST /personnel` dan pengelolaan keanggotaan di Settings > Tim. | Req 19.8. Tanpa ini, personnel baru di Tahap_1 tidak punya Tenant_Akses dan tidak bisa memakai aplikasi, karena belum ada UI keanggotaan. |

### Di luar scope

Halaman UI audit log, penghapusan field "Link bukti" di form aktivitas, asisten AI yang membaca semua Tenant tanpa dipilih, berbagi link lintas Tenant, serta ubah nama dan hapus tipe aktivitas.

## Architecture

```mermaid
flowchart LR
  U["React SPA"] -->|"Hono RPC + header X-Tenant-Ids"| W["Worker: Hono"]
  W --> SM["withSession: actor + TenantScope (1 batch)"]
  SM --> RT["requireTenantAccess (rute data)"]
  RT --> R["routes/*"]
  R --> S["services/* (ServiceCtx.tenants)"]
  S --> TS["tenant-scope.ts: filter, resolveWriteTenant, loadInScope"]
  S --> P["policy.ts: izin per Tenant"]
  TS --> D1[("D1")]
  S --> D1
  W --> CH["/api/chat"]
  CH -->|"ServiceCtx yang sama, source = ai"| S
  CH -->|"tim = Anggota aktif Tenant terpilih"| SC["google/scope.ts"]
```

### Alur request

1. SPA membaca `GET /api/me`, yang mengembalikan Tenant_Akses, peran actor di setiap Tenant, dan Pilihan_Tenant tersimpan yang sudah dibersihkan.
2. Client menyimpan pilihan aktif di modul `src/lib/tenant-selection.ts`. Custom `fetch` di Hono RPC client menambahkan header `X-Tenant-Ids: <id>,<id>` ke setiap request (Tahap_2). Di Tahap_1 client tidak mengirim header, dan server memakai fallback di langkah 3.
3. `withSession` memuat personnel, keanggotaan aktif, Tenant aktif, dan pilihan tersimpan dalam satu `db.batch()`, lalu menyusun `TenantScope` (lihat "Resolusi Pilihan_Tenant").
4. Rute data memakai `requireTenantAccess`. Actor tanpa Tenant_Akses dibalas 403 (Req 9.6).
5. Service membaca dan menulis lewat helper `tenant-scope.ts` dan memeriksa izin lewat `policy.ts` dengan peran actor di Tenant pemilik data.
6. Saat pengguna mengganti pilihan di topbar, client memanggil `PUT /api/me/tenant-selection`, mengganti nilai header, lalu meng-invalidate semua query (Tahap_2).

### Resolusi Pilihan_Tenant

Fungsi murni `resolveSelection(header, stored, access)` di `worker/tenant-selection.ts`:

```mermaid
flowchart TD
  A["access kosong?"] -->|ya| Z["selected = [] (rute data 403)"]
  A -->|tidak| B["header X-Tenant-Ids ada?"]
  B -->|ya| C["parse, dedupe, 1..100 id"]
  C -->|format salah| E400["400 validation"]
  C --> D["semua id di access?"]
  D -->|tidak| E403["403 forbidden"]
  D -->|ya| OK["selected = header"]
  B -->|tidak| F["stored ∩ access"]
  F -->|kosong| ALL["selected = semua access (Req 9.5)"]
  F -->|tidak kosong| S2["selected = stored ∩ access (Req 9.4)"]
```

- Tenant_Akses Admin_Global = semua Tenant berstatus `active`. Tenant_Akses personnel lain = Tenant `active` tempat ia punya keanggotaan `active = 1` (Req 4.6, 16.2).
- `/api/me` dan `PUT /api/me/tenant-selection` tidak memakai header, supaya client yang menyimpan pilihan basi (misalnya Tenant baru saja diarsip) tetap bisa memulihkan diri tanpa 403.
- Header di Tahap_1: client tidak mengirim header dan tabel `personnel_tenant_selections` masih kosong, sehingga `resolveSelection` memakai cabang "stored ∩ access kosong → semua access". Dengan satu Tenant aktif hasilnya selalu `[tnt_tps1]`. Server tetap memvalidasi header jika ada, supaya test anti bocor bisa memakai header dan Tahap_2 tidak mengubah logika server.
- Keanggotaan tidak pernah memberi akses kepada personnel nonaktif (Req 18.9). `withSession` sudah menolak session personnel nonaktif dengan 401 sebelum `TenantScope` disusun, database hook Better Auth menolak login-nya (Req induk 1.6), dan `computeAccess` hanya membaca keanggotaan `active = 1`. Keanggotaan nonaktif hasil migrasi hanya dipakai untuk menentukan Keanggotaan_Terakhir.

### Contoh alur: manager memilih 2 dari 3 Tenant lalu membuat project

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Worker
  participant D as D1
  B->>W: PUT /api/me/tenant-selection {tenant_ids:[A,B]}
  W->>D: batch: hapus pilihan lama, insert A dan B
  W-->>B: 200 {selected:[A,B]}
  B->>W: GET /api/reports/summary (X-Tenant-Ids: A,B)
  W->>D: batch laporan dengan filter json_each('["A","B"]')
  W-->>B: KPI gabungan + by_tenant
  B->>W: POST /api/projects {tenant_id: B, owner_id, product_ids, ...} (X-Tenant-Ids: A,B)
  W->>W: resolveWriteTenant: B ada di pilihan
  W->>W: policy: manager Anggota aktif B
  W->>D: cek owner Anggota aktif staff B, produk milik B dan dipegang owner
  W->>D: batch: project, project_products, stages, audit (semua tenant_id = B)
  W-->>B: 201 ProjectDetailView (tenant: B)
```

## Components and Interfaces

### Modul baru dan yang berubah

| Modul                                        | Status  | Tanggung jawab                                                                                                                                                   |
| -------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `worker/tenant-selection.ts`                 | baru    | Fungsi murni `parseTenantHeader`, `resolveSelection`, `computeAccess`                                                                                            |
| `worker/middleware/session.ts`               | berubah | Memuat `TenantScope` di batch yang sama dengan personnel. Variabel `c.var.tenants`                                                                               |
| `worker/middleware/tenant.ts`                | baru    | `requireTenantAccess`: 403 jika `access` kosong                                                                                                                  |
| `worker/services/context.ts`                 | berubah | `ServiceCtx.tenants`                                                                                                                                             |
| `worker/services/tenant-scope.ts`            | baru    | Helper filter dan resolusi Tenant (satu-satunya tempat filter ditulis)                                                                                          |
| `worker/services/tenants.ts`                 | baru    | Buat, rename, arsip, pratinjau dan aktifkan kembali, pratinjau dan hapus permanen                                                                                |
| `worker/services/tenant-members.ts`          | baru    | Tambah, aktifkan, nonaktifkan keanggotaan, peran Admin_Tenant                                                                                                    |
| `worker/services/tenant-selection-store.ts`  | baru    | Simpan dan baca Pilihan_Tenant terakhir                                                                                                                          |
| `worker/routes/tenants.ts`                   | baru    | Rute `/api/tenants/*` (Admin_Global)                                                                                                                             |
| `worker/policy.ts`                           | berubah | Fungsi izin menerima peran actor di Tenant pemilik data                                                                                                          |
| `worker/services/audit.ts`                   | berubah | Parameter `tenantId` wajib                                                                                                                                       |
| Service per tenant (daftar di "Perubahan per service") | berubah | Memakai helper tenant-scope                                                                                                                             |
| `worker/ai/prompt.ts`, `worker/ai/tools/*`, `worker/services/team.ts` | berubah | Tim dan data hanya dari Pilihan_Tenant                                                                                                  |
| `shared/schemas/tenant.ts`                   | baru    | zod: nama Tenant, header, body keanggotaan, konfirmasi hapus                                                                                                     |
| `shared/types.ts`                            | berubah | `TenantScope`, `TenantRef`, `TenantRole`, `MeResponse.tenants`, field `tenant` di view                                                                          |
| `src/lib/tenant-selection.ts`                | baru    | Pilihan aktif di client, custom `fetch` untuk header                                                                                                             |
| `src/components/tenant-picker.tsx`, `tenant-field.tsx`, `no-tenant-page.tsx` | baru | Topbar_Tenant_Picker, Field_Tenant, Halaman_Belum_Terdaftar                                                                 |
| `src/routes/settings.tenants*.tsx`           | baru    | Halaman pengelolaan Tenant dan anggota (Admin_Global)                                                                                                            |

### ServiceCtx dan TenantScope

```ts
// shared/types.ts
export type TenantRef = { id: string; name: string };

/** Peran actor di satu Tenant. `none` = bukan Anggota aktif. */
export type TenantRole = "none" | "member" | "tenant_admin";

export type TenantScope = {
  /** Tenant_Akses: Tenant aktif yang boleh dipilih actor, urut nama. */
  access: TenantRef[];
  /** Pilihan_Tenant request ini. Subset `access`. Kosong hanya jika `access` kosong. */
  selected: string[];
  /** Keanggotaan aktif actor di Tenant aktif (tanpa Tenant diarsip). */
  memberships: { tenantId: string; isTenantAdmin: boolean }[];
};

// worker/services/context.ts
export type ServiceCtx = {
  db: Db;
  actor: Actor;
  source: "manual" | "ai";
  now: number;
  tenants: TenantScope;
};
```

- `createServiceCtx(c)` mengisi `tenants` dari `c.var.tenants`. Tool AI memakai `{ ...ctx, source: "ai" }`, jadi Pilihan_Tenant tool sama dengan Pilihan_Tenant saat giliran chat dimulai (Req 12.1, 4.9). AI tidak pernah mengirim Tenant.
- `roleIn(ctx, tenantId): TenantRole` di `tenant-scope.ts` membaca `ctx.tenants.memberships`.
- Test helper `createTestActor` dan `createServiceCtxForTest` memakai default `tenants` = Tenant_Pertama `tnt_tps1`, supaya test lama tetap berjalan. Helper pembuat personnel di test ikut menambahkan keanggotaan `tnt_tps1`.

`withSession` memuat dalam satu `db.batch()` (satu query D1, sama dengan jumlah sekarang):

1. `personnel` berdasarkan `user_id`.
2. `tenant_members` aktif milik personnel itu join `tenants` (`status = 'active'`), lewat subquery `personnel.user_id`.
3. `tenants` aktif (`id`, `name`). Hanya dipakai jika actor Admin_Global.
4. `personnel_tenant_selections` milik personnel itu.

### Helper filter tenant (`worker/services/tenant-scope.ts`)

Hanya modul ini yang boleh menyusun kondisi `tenant_id`. Test arsitektur (lihat Testing Strategy) memastikan `json_each(` tidak muncul di `worker/services/*.ts` selain file ini, supaya filter tidak ditulis ulang.

```ts
/** `column IN (SELECT value FROM json_each(?))` dengan satu bound parameter. */
export function inSelectedTenants(ctx: ServiceCtx, column: SQLiteColumn): SQL;

/** Sama, untuk daftar Tenant lain (misalnya keanggotaan pemilik sertifikasi). */
export function inTenants(column: SQLiteColumn, tenantIds: string[]): SQL;

/** Lempar `not_found` jika Tenant tidak ada di Pilihan_Tenant. */
export function assertTenantSelected(ctx: ServiceCtx, tenantId: string, notFoundMessage: string): void;

/**
 * Tenant untuk data baru (Req 7.1, 7.3, 7.5):
 * - `requested` diisi: wajib ada di Pilihan_Tenant, selain itu 400 field `tenant_id`.
 * - `requested` kosong dan Pilihan_Tenant berisi 1: Tenant itu.
 * - `requested` kosong dan Pilihan_Tenant berisi lebih dari 1: 400 "Pilih tim."
 */
export function resolveWriteTenant(ctx: ServiceCtx, requested: string | undefined): string;

export function roleIn(ctx: ServiceCtx, tenantId: string): TenantRole;

/** Personnel yang menjadi Anggota aktif Tenant tertentu (subquery untuk filter). */
export function activeMembersOf(tenantIds: string[]): SQL;

/**
 * Pasangan (personnel_id, tenant_id) pemilik sertifikasi yang terlihat dari
 * Pilihan_Tenant (Req 8.2): personnel aktif dengan keanggotaan aktif di Tenant
 * terpilih, ditambah personnel nonaktif dengan Keanggotaan_Terakhir di Tenant
 * terpilih. Dipakai sebagai statement di batch untuk mengisi
 * `CertificationView.tenants`.
 */
export function visibleCertOwnerTenants(ctx: ServiceCtx): SQL;

/** `column IN (SELECT personnel_id FROM <visibleCertOwnerTenants>)`. */
export function inVisibleCertOwners(ctx: ServiceCtx, column: SQLiteColumn): SQL;

/** Lempar 400 field `field` jika personnel bukan Anggota aktif Tenant (opsional: wajib role staff). */
export async function assertActiveMember(
  ctx: ServiceCtx, tenantId: string, personnelId: string,
  options: { field: string; staffOnly: boolean },
): Promise<void>;
```

Contoh pemakaian di `loadActiveProject`:

```ts
const row = await ctx.db.query.projects.findFirst({
  where: and(
    eq(projects.id, id),
    isNull(projects.deletedAt),
    inSelectedTenants(ctx, projects.tenantId),
  ),
});
if (!row) throw new AppError("not_found", "Project tidak ditemukan.");
```

Aturan pemakaian:

- Setiap query baca Data_Per_Tenant memakai `inSelectedTenants`, termasuk subquery dan statement di `db.batch()` laporan.
- Setiap insert Data_Per_Tenant mengisi `tenantId` dari `resolveWriteTenant` (data baru) atau dari baris induk yang sudah dimuat lewat scope (stage, produk project, evidence). Nilai `tenant_id` dari client tidak pernah dipakai langsung.
- Update dan delete selalu didahului pemuatan by-id dalam scope, lalu `WHERE id = ? AND tenant_id = ?`.
- `tenant_id` tidak pernah ada di objek `set()` update (Req 7.7). Type helper `NoTenantUpdate<T>` menghapus `tenantId` dari tipe patch Drizzle.

### Policy dan Authorization Matrix

Fungsi di `worker/policy.ts` tetap murni. Masukannya actor, peran actor di Tenant pemilik data (`TenantRole`), dan data (Req 4.7).

```ts
// Kelola Tenant, keanggotaan, peran Admin_Tenant, personnel, tipe aktivitas,
// rename/merge customer dan sales, divisi, settings, saran.
canManageTenants(actor);          // actor.isAdmin
canManageUsers(actor);            // actor.isAdmin
canManageActivityTypes(actor);    // actor.isAdmin (Req 5.6)
canRenameOrMergeMaster(actor);    // actor.isAdmin
canManageDivisions(actor);        // actor.isAdmin
canManageSettings(actor);         // actor.isAdmin
canManageSuggestions(actor);      // actor.isAdmin

/** Data bisnis milik siapa pun di Tenant itu (Req 4.3, 4.4, 4.6). */
canManageTenantRecords(actor, role);
//   actor.isAdmin || role === "tenant_admin" || (actor.role === "manager" && role !== "none")

/** Produk dan penugasan produk Tenant itu. Sama dengan canManageTenantRecords. */
canManageProducts(actor, role);

canEditProject(actor, role, project);        // canManageTenantRecords || (role !== "none" && owner === actor)
canEditActivity(actor, role, activity);      // canManageTenantRecords || (role !== "none" && personnelId === actor)
canAssignOwner(actor, role, personnelId);    // canManageTenantRecords || (role !== "none" && personnelId === actor)

/** Tambah data di Tenant itu (pilihan Field_Tenant, Req 7.2). */
canCreateInTenant(actor, role);              // actor.isAdmin || role !== "none"

/**
 * Sertifikasi tidak punya Tenant. `ownerRoles` = peran actor di setiap Tenant
 * hasil `visibleCertOwnerTenants` untuk pemilik itu (Tenant aktif pemilik di
 * pilihan, atau Tenant Keanggotaan_Terakhir untuk pemilik nonaktif).
 */
canEditCertification(actor, ownerRoles, certification);
//   owner === actor || actor.isAdmin || ownerRoles.some(r => canManageTenantRecords(actor, r))

/** Google: target harus diri sendiri atau Anggota aktif Tenant terpilih (Req 12.7). */
canReadCalendarOf(actor, target: { email: string; activeInSelection: boolean });
canFilterMailboxBy(actor, target);           // aturan sama
canAccessThread(actor, thread);              // tidak berubah
```

Admin_Global yang bukan Anggota sebuah Tenant mendapat `role = "none"` di Tenant itu, tetapi `actor.isAdmin` membuat semua fungsi data bernilai true (Req 4.6). Kepemilikan project tetap mengikuti keanggotaan (Req 4.10).

**Authorization Matrix** (menggantikan tabel di design induk). "Tenant" berarti Tenant pemilik data, yang selalu ada di Pilihan_Tenant. Data di luar Pilihan_Tenant selalu 404 untuk semua kolom.

| Resource / aksi                                         | Staff (Anggota)            | Manager (Anggota)                     | Admin_Tenant                   | Admin_Global                          |
| ------------------------------------------------------- | -------------------------- | ------------------------------------- | ------------------------------ | ------------------------------------- |
| Baca Data_Per_Tenant dan laporan Tenant                 | Tenant aktifnya            | Tenant aktifnya                       | Tenant aktifnya                | semua Tenant aktif                    |
| Project, stage, aktivitas: create, update, delete       | milik sendiri              | semua di Tenant                       | semua di Tenant                | semua                                 |
| Sertifikasi: create, update, delete                     | milik sendiri              | pemilik Anggota Tenant yang sama      | pemilik Anggota Tenant itu     | semua pemilik yang terlihat           |
| Produk: create, update, nonaktifkan, hapus              | –                          | Tenant                                | Tenant                         | semua                                 |
| Penugasan produk ke Anggota                             | –                          | Tenant                                | Tenant                         | semua                                 |
| Customer dan sales: cari, find-or-create                | ✓                          | ✓                                     | ✓                              | ✓                                     |
| Customer dan sales: rename, merge                       | –                          | –                                     | –                              | ✓                                     |
| Tipe aktivitas: pilih                                   | ✓                          | ✓                                     | ✓                              | ✓                                     |
| Tipe aktivitas: tambah                                  | –                          | –                                     | –                              | ✓                                     |
| Sales division                                          | baca                       | baca                                  | baca                           | ubah                                  |
| Tenant: create, rename, arsip, aktifkan, hapus          | –                          | –                                     | –                              | ✓                                     |
| Keanggotaan dan peran Admin_Tenant                      | –                          | –                                     | –                              | ✓                                     |
| Personnel: create, update, role, nonaktifkan            | –                          | –                                     | –                              | ✓                                     |
| Setting_Global                                          | baca ambang dan kurs       | baca ambang dan kurs                  | baca ambang dan kurs           | ubah                                  |
| AI: tool baca                                           | Tenant terpilih            | Tenant terpilih                       | Tenant terpilih                | Tenant terpilih                       |
| AI: tool tulis (approval)                               | project sendiri            | semua di Tenant                       | semua di Tenant                | semua di Tenant terpilih              |
| AI: kalender dan filter mailbox                         | diri sendiri               | diri + Anggota aktif Tenant terpilih  | sesuai role (staff/manager)    | sesuai role (staff/manager)           |
| Chat thread                                             | milik sendiri              | milik sendiri                         | milik sendiri                  | milik sendiri                         |
| Saran: kirim                                            | ✓ (punya Tenant_Akses)     | ✓                                     | ✓                              | ✓                                     |
| Saran: daftar, ubah status                              | –                          | –                                     | –                              | ✓                                     |

Catatan:

- Kolom Admin_Tenant berlaku untuk Tenant tempat ia menjadi Admin_Tenant. Di Tenant lain ia mengikuti kolom role-nya.
- Aturan Google tetap memakai `role`, bukan `is_admin` atau Admin_Tenant.
- Personnel tanpa Tenant_Akses hanya bisa membuka `/api/me`, `/api/me/tenant-selection`, `/api/google/*`, dan `/api/auth/*`. Rute lain dibalas 403 (Req 9.6). Admin_Global tanpa Tenant aktif tetap bisa membuka rute admin (`/api/tenants`, `/api/personnel`, `/api/settings`, `/api/divisions`, `/api/suggestions` daftar).

`GET /api/me` (Req 4.8):

```ts
export type MeResponse = {
  actor: { /* sama seperti sekarang */ };
  permissions: Permissions & {
    manageTenants: boolean;
    manageActivityTypes: boolean;
  };
  tenants: {
    access: (TenantRef & {
      role: TenantRole;              // peran actor di Tenant itu
      manage_records: boolean;       // canManageTenantRecords
      manage_products: boolean;      // canManageProducts
      can_create: boolean;           // canCreateInTenant
    })[];
    /** Pilihan tersimpan setelah dibersihkan (Req 9.4, 9.5). Kosong jika access kosong. */
    selected: string[];
  };
};
```

`permissions.manageProducts` dan `permissions.manageAllRecords` lama menjadi "true jika berlaku di minimal satu Tenant terpilih", untuk menu. Tombol per baris memakai `can_edit` dari server atau flag per Tenant.

### API routes

Rute baru:

| Method | Path                                         | Akses        | Keterangan                                                                                              |
| ------ | -------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------- |
| PUT    | `/me/tenant-selection`                       | login        | Body `{ tenant_ids: string[] }` (1..100, ⊆ Tenant_Akses, selain itu 403). Balas `{ selected }`          |
| GET    | `/tenants`                                   | Admin_Global | Semua Tenant: id, name, status, archived_at, jumlah Anggota aktif (Req 1.5)                             |
| POST   | `/tenants`                                   | Admin_Global | `{ name }` 1..60 karakter, unik tanpa beda huruf besar/kecil (409)                                      |
| PATCH  | `/tenants/:id`                               | Admin_Global | `{ name }` rename                                                                                       |
| POST   | `/tenants/:id/archive`                       | Admin_Global | Tenant aktif → diarsip. Sudah diarsip: 200 tanpa tulisan                                                |
| GET    | `/tenants/:id/reactivation-preview`          | Admin_Global | Read-only (Req 16.6). Lihat "Arsip dan aktifkan kembali"                                                |
| POST   | `/tenants/:id/reactivate`                    | Admin_Global | Tenant diarsip → aktif, termasuk penonaktifan otomatis (Req 16.7 sampai 16.10)                          |
| GET    | `/tenants/:id/delete-preview`                | Admin_Global | Jumlah data yang akan terhapus dan info retensi (Req 17.2)                                              |
| DELETE | `/tenants/:id`                               | Admin_Global | Body `{ confirm_name }`. Belum diarsip: 409. Nama tidak sama persis: 400                                |
| GET    | `/tenants/:id/members`                       | Admin_Global | Semua keanggotaan (aktif dan nonaktif) + produk Tenant yang dipegang                                    |
| POST   | `/tenants/:id/members`                       | Admin_Global | `{ personnel_id, product_ids?, is_tenant_admin? }`. Staff wajib `product_ids` ≥ 1 produk aktif Tenant   |
| PATCH  | `/tenants/:id/members/:personnelId`          | Admin_Global | `{ active?, is_tenant_admin?, product_ids? }`. Mengaktifkan staff wajib `product_ids`                   |

Rute yang berubah:

| Path                                     | Perubahan                                                                                                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /me`                                | Menambah `tenants` dan flag izin baru                                                                                                                              |
| `GET /personnel`                         | Default: Anggota aktif Tenant terpilih + keanggotaan + produk Tenant terpilih (Req 9.8). `?tenant_id=&role=staff` untuk pilihan pemilik/personnel di form (Req 7.4). `?scope=all` hanya Admin_Global: semua personnel termasuk tanpa keanggotaan |
| `POST /personnel`                        | Menambah `tenant_id` opsional. Staff dengan `tenant_id` wajib `product_ids` milik Tenant itu, dan personnel + keanggotaan + penugasan + audit ditulis dalam satu batch. Tanpa `tenant_id`, personnel dibuat tanpa keanggotaan (MT-10) |
| `PATCH /personnel/:id`                   | `role: "staff"` ditolak 409 jika punya keanggotaan aktif di lebih dari 1 Tenant aktif (Req 2.4). `active: false` menonaktifkan semua keanggotaan (Req 15.4)          |
| `PUT /personnel/:id/products`            | Body `{ tenant_id, product_ids }`. Hanya mengganti penugasan produk Tenant itu. Target wajib Anggota aktif Tenant itu (Req 6.4)                                     |
| `GET /products`                          | Produk Tenant terpilih. `?tenant_id=` untuk pilihan form. View menambah `tenant`                                                                                    |
| `POST /products`                         | Menambah `tenant_id` (wajib jika Pilihan_Tenant > 1)                                                                                                               |
| `POST /projects`, `POST /activities`     | Menambah `tenant_id` (wajib jika Pilihan_Tenant > 1)                                                                                                               |
| `POST /activity-types`                   | Hanya Admin_Global (Req 5.6, 5.8)                                                                                                                                  |
| `GET /reports/summary`                   | Menambah `by_tenant` dan kolom `tenant` di breakdown saat Pilihan_Tenant > 1                                                                                       |
| `GET /suggestions`                       | Menambah `sender_tenants`                                                                                                                                           |

Semua rute data lain tetap sama bentuknya, tetapi hasilnya dibatasi Pilihan_Tenant.

### Perubahan per service

| Service                          | Baca                                                                                                                            | Tulis                                                                                                                                                                                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `projects.ts`                    | `listProjects`, `getProject`, `loadActiveProject`, `selectProjectProducts`: `inSelectedTenants(projects.tenantId)`             | `createProject`: `resolveWriteTenant`, `canCreateInTenant`, owner Anggota aktif staff Tenant (Req 2.10, 7.6), produk milik Tenant dan dipegang owner di Tenant itu (Req 3.6, 6.6). `project_products` dan `project_stages` memakai `tenant_id` project. `updateProject`: ganti owner hanya ke Anggota aktif staff Tenant project. `deleteProject`: scope |
| `stages.ts`, `stage-rules.ts`    | lewat `loadActiveProject` (scope)                                                                                               | Insert stage memakai `project.tenantId`. Policy dengan `roleIn(project.tenantId)` (Req 7.8). `projectCacheStatement` memakai `WHERE id = ? AND tenant_id = ?`                                                                           |
| `activities.ts`                  | `listActivities`: scope. Load by-id: scope                                                                                      | `createActivity`: `resolveWriteTenant`, personnel Anggota aktif Tenant (Req 2.10). Evidence memakai `tenant_id` aktivitas. Update/delete: scope + policy per Tenant                                                                      |
| `products.ts`                    | `listProducts`: scope. `isProductInUse` tetap memeriksa penugasan, project, dan sertifikasi (Req 6.7)                          | `createProduct`: `resolveWriteTenant` + `canManageProducts(role)`. Unik per Tenant (409, Req 6.2). Nonaktifkan: cek staff Anggota aktif Tenant produk (Req induk 4.12)                                                                  |
| `personnel.ts`                   | `listPersonnel`: Anggota aktif Tenant terpilih (Req 9.8). `?scope=all` admin                                                    | `createPersonnel`, `updatePersonnel` (resign, role), `setPersonnelProducts` per Tenant. Lihat "Siklus hidup"                                                                                                                           |
| `certifications.ts`              | List, expiring, issuers: `inVisibleCertOwners` (Req 8.2, 8.7, 8.8). By-id: pemilik tidak terlihat → 404 (Req 8.4) | Create/update: produk baru wajib produk aktif dari Tenant terpilih tempat pemilik Anggota aktif (Req 8.5). Pemilik nonaktif tidak punya keanggotaan aktif, jadi hanya produk lama yang boleh dipertahankan (Req 8.6). Audit `tenant_id` NULL (MT-8) |
| `reports.ts`                     | Lihat "Laporan lintas tenant"                                                                                                   | –                                                                                                                                                                                                                                        |
| `team.ts`                        | `loadTeam`: Anggota aktif Tenant terpilih, dengan `tenants` per orang dan produk Tenant terpilih                                | –                                                                                                                                                                                                                                        |
| `recent-changes.ts`              | Lihat "Audit dan recent_changes"                                                                                                | –                                                                                                                                                                                                                                        |
| `customers.ts`, `sales-people.ts`| Pencarian tetap global (Req 5.2)                                                                                                | Find-or-create global. Rename/merge hanya Admin_Global, merge memindahkan relasi semua Tenant dalam satu batch, audit `tenant_id` NULL (Req 5.4)                                                                                         |
| `activity-types.ts`              | Global                                                                                                                          | `findOrCreateActivityType`: `canManageActivityTypes` (403)                                                                                                                                                                               |
| `divisions.ts`, `settings.ts`    | Global                                                                                                                          | Admin_Global, audit `tenant_id` NULL                                                                                                                                                                                                     |
| `suggestions.ts`                 | Daftar Admin_Global dengan `sender_tenants`                                                                                     | `createSuggestion` menyimpan snapshot `[{id, name}]` dari Pilihan_Tenant (Req 14.2)                                                                                                                                                      |
| `chat-store.ts`, `ai-admin.ts`   | Tidak berubah (milik user, global, Req 11.3, 12.5)                                                                              | –                                                                                                                                                                                                                                        |

Hitungan relasi di Data_Bersama (Req 3.7): setiap angka relasi yang ditampilkan ke pengguna, misalnya jumlah project per customer di Master Data atau jumlah project yang akan dipindah di dialog merge, dihitung dengan `inSelectedTenants`. Hitungan `moved_projects` di `changes_json` audit merge tetap menghitung semua Tenant, karena hanya dibaca server.

### Laporan lintas tenant

`reportSummary` tetap satu `loadSettings` dan satu `db.batch()` (2 query). Statement batch berubah:

- `projects`, `project_stages`, `activities`: `inSelectedTenants`. Baris membawa `tenantId`.
- `certifications`: `inVisibleCertOwners` (termasuk pemilik nonaktif di Tenant Keanggotaan_Terakhir-nya, Req 8.8).
- Statement baru: `tenant_members` aktif di Tenant terpilih (`tenantId`, `personnelId`), untuk menentukan baris per TPS.
- Statement baru: `visibleCertOwnerTenants`, untuk kolom Tim di Rekap_Training dan breakdown (Tahap_2). Jumlah query tetap 2 karena keduanya statement di batch yang sama.

Logika agregasi dipindah ke fungsi murni `aggregateReport(rows, period, options)` di `worker/services/report-aggregate.ts`, supaya property test bisa memakainya tanpa D1.

Perubahan respons `ReportSummary`:

```ts
type ReportSummary = {
  // ...field lama tetap
  /** Hanya saat Pilihan_Tenant > 1. Urut nama Tenant. */
  by_tenant: { tenant: TenantRef; kpi: ReportKpi }[] | null;
  breakdown: {
    rows: (ReportBreakdownRow & { tenant: TenantRef })[];
    total: ReportBreakdownRow;
  };
};
```

Aturan:

- Baris breakdown per pasangan (Tenant, personnel). Staff yang pindah tim punya baris di Tenant lama untuk project lamanya, dengan `personnel.active_member = false` (Req 2.9).
- "Laporan per TPS" (design induk) menjadi: Anggota aktif ber-role `staff` di Tenant terpilih, ditambah personnel yang punya data di Tenant itu pada periode tersebut walaupun keanggotaannya atau personnel-nya nonaktif.
- KPI gabungan dihitung dari baris semua Tenant terpilih. Karena setiap project milik tepat satu Tenant, KPI hitungan dan Pipeline gabungan sama dengan jumlah per Tenant (Req 10.4). Win Rate gabungan dihitung ulang dari Close Won dan Close Lost gabungan, bukan dijumlah.
- Rekap training memakai sertifikasi yang terlihat (MT-9, MT-13). Satu sertifikasi dihitung sekali walaupun pemiliknya aktif di beberapa Tenant terpilih. Rekap training tidak punya rincian per Tenant (Req 10.3 hanya untuk KPI).
- `by_tenant` dan kolom `tenant` di breakdown baru ditambahkan di Tahap_2. Di Tahap_1 bentuk `ReportSummary` tidak berubah (Req 19.7).
- Produktivitas: series per personnel dari aktivitas Tenant terpilih.
- Dashboard Saya: `tps = actor` dengan scope `selected ∩ memberships` (MT-11).
- Tool AI `funnel_summary` dan `cert_summary` memanggil service yang sama dengan `ctx.tenants` yang sama (Req 10.5).

### Sertifikasi

- Visibilitas (Req 8.2, 8.8, MT-13): sertifikasi terlihat jika pemiliknya memenuhi salah satu syarat:
  1. personnel aktif dengan keanggotaan aktif di minimal satu Tenant terpilih, atau
  2. personnel nonaktif yang Keanggotaan_Terakhir-nya (`updated_at` terbaru, seri dipecah dengan `tenant_id` terkecil) berada di Tenant terpilih.
- Kedua syarat ditulis sekali di `tenant-scope.ts` sebagai `visibleCertOwnerTenants(ctx)`. Service sertifikasi, laporan, dan tools AI hanya memakai `inVisibleCertOwners` dan `visibleCertOwnerTenants`, jadi `json_each(` tetap hanya ada di `tenant-scope.ts`:

  ```sql
  -- visibleCertOwnerTenants(ctx): 2 bound parameter, keduanya JSON Pilihan_Tenant yang sama
  SELECT tm.personnel_id, tm.tenant_id
  FROM tenant_members tm JOIN personnel p ON p.id = tm.personnel_id
  WHERE p.active = 1 AND tm.active = 1
    AND tm.tenant_id IN (SELECT value FROM json_each(?1))
  UNION
  SELECT tm.personnel_id, tm.tenant_id
  FROM tenant_members tm JOIN personnel p ON p.id = tm.personnel_id
  WHERE p.active = 0
    AND tm.tenant_id IN (SELECT value FROM json_each(?2))
    AND NOT EXISTS (
      SELECT 1 FROM tenant_members t2
      WHERE t2.personnel_id = tm.personnel_id
        AND (t2.updated_at > tm.updated_at
             OR (t2.updated_at = tm.updated_at AND t2.tenant_id < tm.tenant_id))
    )

  -- inVisibleCertOwners(ctx, certifications.personnelId)
  certifications.personnel_id IN (SELECT personnel_id FROM (<visibleCertOwnerTenants>))
  ```

- Satu sertifikasi tampil paling banyak sekali (Req 8.10), karena query membaca dari `certifications` dengan kondisi `IN`, bukan join ke keanggotaan. Daftar Tenant per pemilik dibaca sebagai statement kedua di `db.batch()` yang sama, lalu digabung di memori menjadi `CertificationView.tenants`.
- Anggaran D1: daftar sertifikasi, panel "Perlu perhatian", dan `listIssuers` tetap satu panggilan D1 (batch berisi statement data dan statement `visibleCertOwnerTenants`). Laporan tetap 2 panggilan. Filter memakai 2 bound parameter, berapa pun jumlah Tenant.
- Tenant terpilih selalu aktif, jadi keanggotaan di Tenant diarsip tidak membuat sertifikasi terlihat. Jika Keanggotaan_Terakhir personnel nonaktif ada di Tenant diarsip, sertifikasinya baru terlihat lagi saat Tenant itu diaktifkan kembali.
- Pindah tim (Req 8.3): keanggotaan lama nonaktif, sehingga sertifikasi personnel aktif hilang dari Tenant lama, termasuk Rekap_Training bulan lalu (diterima user), dan tampil di Tenant baru.
- Pindah tim lalu resign (Req 8.9): penonaktifan di Tenant lama menulis `updated_at` = t1, penambahan di Tenant baru menulis t2 > t1, dan resign hanya menulis keanggotaan yang masih aktif (Tenant baru) dengan t3 > t2. Keanggotaan_Terakhir = Tenant baru.
- `CertificationView.tenants: TenantRef[]` = Tenant dari `visibleCertOwnerTenants` untuk pemiliknya. UI menampilkan kolom Tim saat Pilihan_Tenant > 1 (Tahap_2).
- Pilihan produk di form: produk aktif dari Tenant terpilih tempat pemilik menjadi Anggota aktif (atau, untuk sertifikasi baru, Tenant terpilih tempat pemilik yang dipilih menjadi Anggota aktif). Pemilik nonaktif tidak punya pilihan produk baru. Produk lama dari Tenant lain tetap tampil dan boleh dipertahankan (Req 8.6).
- Saran penerbit (`listIssuers`) memakai filter visibilitas yang sama (Req 8.7).

**`updated_at` keanggotaan yang deterministik.** Keanggotaan_Terakhir hanya benar jika `updated_at` mengikuti urutan kejadian. Setiap statement yang menulis `tenant_members` (tambah, aktifkan, nonaktifkan, peran Admin_Tenant, resign, penonaktifan otomatis saat Tenant diaktifkan kembali, dan keanggotaan TPS 1 di Tahap_1) memakai helper `membershipStamp(ctx, personnelId)` di `worker/services/tenant-members.ts`:

```sql
MAX(:now, COALESCE((SELECT MAX(updated_at) FROM tenant_members WHERE personnel_id = :p), 0) + 1)
```

`:now` adalah `ctx.now`, bukan `Date.now()`, supaya test deterministik. Nilai ini naik monoton per personnel walaupun dua request berurutan mendapat `ctx.now` yang sama (contoh: langkah 1 dan 2 wizard pindah tim di test). Resign hanya mengubah keanggotaan `active = 1`, jadi keanggotaan yang sudah nonaktif tidak mendapat `updated_at` baru. Manager yang resign saat aktif di beberapa Tenant mendapat `updated_at` sama di semua keanggotaannya, dan seri dipecah dengan `tenant_id` terkecil. Untuk UPDATE yang mengenai beberapa baris (resign), subquery korelasi bisa membaca baris yang sudah diubah statement yang sama, jadi stamp dihitung sekali di service dari keanggotaan personnel yang dimuat sebelum batch (`max(ctx.now, maxUpdatedAt + 1)`) lalu dikirim sebagai satu parameter. **[VERIFY]** perilaku subquery korelasi pada UPDATE banyak baris di SQLite D1 jika implementasi memilih versi SQL.

### Asisten AI dan Google

- `loadTeam(ctx)` mengembalikan Anggota aktif Tenant terpilih. Hasilnya dipakai system prompt, pemetaan `tps_email`, dan `scope.ts`. Dengan begitu kalender dan filter mailbox manager hanya untuk email diri sendiri dan Anggota aktif Tenant terpilih, dan target lain ditolak sebelum Google dipanggil (Req 12.7, 12.8, E8). Pesan penolakan menjadi "Email ... bukan anggota aktif tim yang dipilih."
- System prompt menambah baris "Tim terpilih: <nama Tenant, dipisah koma>", dan daftar tim mencantumkan Tenant setiap orang (Req 12.2).
- Tools database memanggil service yang sudah difilter. ID project di luar Pilihan_Tenant menghasilkan `{ ok: false, code: "not_found" }` (Req 12.3).
- `add_stage` memanggil `addStage` dengan `ctx` giliran itu. Pada giliran approval, Pilihan_Tenant berasal dari header request approval. Jika project tidak lagi ada di pilihan, hasilnya `not_found` dan stage tidak tertulis (Req 4.9, 12.4).
- Anggaran per giliran tidak berubah, karena filter tenant tidak menambah query.
- Thread, pesan, `ai_usage`, dan token Google tetap milik user tanpa Tenant (Req 11.3, 12.5, 12.6).
- Client chat (`useChat` dengan `DefaultChatTransport`) mengirim header `X-Tenant-Ids` yang sama. **[VERIFY]** opsi `headers` di transport AI SDK 7 menerima fungsi atau nilai yang dievaluasi per request.

### Audit dan recent_changes

- `audit_log.tenant_id` (nullable, tanpa FK supaya entri penghapusan Tenant bisa tetap menyebut ID Tenant yang sudah hilang).
- Tenant audit per entitas:

  | Entitas                                     | `tenant_id`                          |
  | ------------------------------------------- | ------------------------------------ |
  | `project`, `project_stage`, `activity`, `product` | Tenant data                    |
  | `personnel` (perubahan penugasan produk)    | Tenant produk yang diubah            |
  | `tenant_member`                             | Tenant keanggotaan                   |
  | `tenant` (create, rename, arsip, aktifkan)  | Tenant itu                           |
  | `tenant` (hapus permanen)                   | NULL, ID dan nama di `changes_json`  |
  | `personnel` (profil, role, resign), `customer`, `sales_person`, `division`, `activity_type`, `app_settings`, `suggestion`, `certification` | NULL |

- `summarizeRecentChanges` (Req 13.3): kondisi `(entity IN ('project','project_stage','activity') AND tenant_id IN json_each(?)) OR (entity = 'certification' AND actor_personnel_id IN activeMembersOf(selected))`. Tetap satu query. `no_changes` di tool = Anggota aktif Tenant terpilih tanpa perubahan.
- Isi `audit_log` hanya dibaca server (Req 13.4). Tidak ada rute baru.

### Kotak saran

- Kolom `suggestions.sender_tenants_json`: JSON array `[{ "id", "name" }]` dari Pilihan_Tenant pengirim saat mengirim (Req 14.2). Snapshot nama dipakai supaya asal saran tetap terbaca setelah Tenant dihapus permanen (Req 17.6).
- `POST /api/suggestions` memakai `requireTenantAccess` (Req 14.1).
- `SuggestionView.sender_tenants: TenantRef[]`. Nama diambil dari Tenant yang masih ada, dengan fallback ke snapshot.

### Siklus hidup keanggotaan dan Tenant

Semua penulisan di bagian ini memakai `db.batch()` dengan audit. Pengecekan yang bisa balapan (aturan staff satu Tenant, project open) ditaruh sebagai guard SQL di statement batch, dengan pola `guardedAuditStatement` yang sudah ada.

**Guard staff satu Tenant** (Req 2.2, 16.5):

```sql
NOT EXISTS (
  SELECT 1 FROM tenant_members tm
  JOIN tenants t ON t.id = tm.tenant_id
  WHERE tm.personnel_id = :personnel AND tm.active = 1
    AND t.status = 'active' AND tm.tenant_id <> :tenant
)
```

**Tambah atau aktifkan kembali keanggotaan** (Req 2.1, 2.5, 2.11):

1. Validasi: Tenant aktif (selain itu 409), personnel aktif (400), Admin_Global (403). Staff: `product_ids` ≥ 1 produk aktif milik Tenant (400). Manager: `product_ids` opsional, semua milik Tenant.
2. Staff dengan keanggotaan aktif di Tenant aktif lain: 409 dengan nama Tenant lama (dicek sebelum batch untuk pesan, lalu dijaga guard di batch).
3. Batch: insert-select (baru) atau update (aktifkan kembali) `tenant_members` dengan guard + `.returning()`, insert `personnel_products` (`tenant_id` = Tenant) dengan guard yang sama, audit `tenant_member` ber-guard. Jika `returning` kosong, balas 409. Insert penugasan dipecah per 100 bound parameter. **[VERIFY]** `insert().select()` Drizzle mendukung `.returning()` di D1; jika tidak, baca ulang baris keanggotaan setelah batch.

**Nonaktifkan keanggotaan** (Req 2.7, 2.8, 15.2):

1. Staff dengan project open (`is_closed = 0`, `deleted_at IS NULL`, `owner_id = :p`, `tenant_id = :t`) dibalas 409 "Masih ada N project open. Alihkan dulu lewat ganti pemilik."
2. Batch, semua ber-guard `NOT EXISTS (project open)`:
   - audit `tenant_member` update dengan `computed.released_product_ids` = `json_group_array(product_id)` dari penugasan Tenant itu, ditaruh sebelum delete;
   - `UPDATE tenant_members SET active = 0, is_tenant_admin = 0, updated_at = :now WHERE tenant_id = :t AND personnel_id = :p AND active = 1 AND <guard> RETURNING`;
   - `DELETE FROM personnel_products WHERE tenant_id = :t AND personnel_id = :p AND <guard>`.
3. Project, stage, aktivitas, dan evidence tidak disentuh (Req 2.8).

**Peran Admin_Tenant** (Req 2.6): update `is_tenant_admin` pada keanggotaan aktif + audit. Keanggotaan nonaktif dibalas 409.

**Pindah tim** (Req 15.1, 15.3): dua langkah terpisah, nonaktifkan di Tenant lama lalu tambah di Tenant baru. UI menyediakan wizard "Pindahkan ke tim lain" yang menjalankan kedua request berurutan dan menampilkan hasil tiap langkah. Jika langkah 2 gagal, personnel tetap tanpa keanggotaan aktif dan admin bisa mengulang langkah 2. Kedua langkah menulis `updated_at` lewat `membershipStamp`, sehingga keanggotaan Tenant baru selalu lebih baru daripada keanggotaan lama. Wizard tidak dibuat atomik karena requirement menetapkan dua langkah, dan langkah 1 memang harus gagal lebih dulu jika masih ada project open.

**Resign** (Req 15.4, 15.5): `PATCH /personnel/:id { active: false }` menambahkan ke batch yang sama dengan guard admin terakhir yang sudah ada (Req induk 3.7): update semua keanggotaan `active = 1` menjadi nonaktif tanpa peran Admin_Tenant dengan `updated_at` = stamp (lihat "Sertifikasi"), delete semua `personnel_products` personnel itu, dan audit `tenant_member` per keanggotaan. Keanggotaan yang sudah nonaktif tidak disentuh, supaya Keanggotaan_Terakhir tetap Tenant terakhir tempat ia aktif (Req 8.9). Resign tidak diblokir project open, sesuai perilaku sekarang (Req induk 1.6, 1.7). Session lama langsung ditolak 401 oleh `withSession`.

Di Tahap_1 resign hanya menonaktifkan keanggotaan TPS 1 (dengan stamp dan audit) tanpa melepas penugasan produk, supaya perilaku sama dengan sekarang (Req 19.7): mengaktifkan kembali personnel staff saat ini mensyaratkan produk aktif yang masih dipegang. Pelepasan produk saat resign (Req 15.4) aktif di Tahap_2, bersamaan dengan aturan produk di tingkat keanggotaan (MT-10).

**Keanggotaan TPS 1 otomatis di Tahap_1** (Req 19.8, MT-15):

- Konstanta `FIRST_TENANT_ID = "tnt_tps1"` di `shared/tenant.ts`.
- Helper `firstTenantMembershipStatement(ctx, personnelId)` di `worker/services/tenant-members.ts` menghasilkan satu statement Drizzle:

  ```sql
  INSERT INTO tenant_members (tenant_id, personnel_id, is_tenant_admin, active, created_at, updated_at)
  VALUES ('tnt_tps1', :p, 0, 1, :now, <membershipStamp>)
  ON CONFLICT (tenant_id, personnel_id) DO UPDATE SET active = 1, updated_at = excluded.updated_at
  ```

  ditambah audit `tenant_member` (`tenant_id` = `tnt_tps1`).
- `createPersonnel` menaruh kedua statement di `db.batch()` yang sama dengan insert personnel, penugasan produk (`tenant_id` = `tnt_tps1`), dan audit personnel. `updatePersonnel` dengan `active: true` pada personnel nonaktif menaruhnya di batch update personnel. Jika batch gagal, personnel dan keanggotaan sama-sama tidak tertulis.
- Resign di Tahap_1 menonaktifkan keanggotaan TPS 1 di batch yang sama (lihat "Resign").
- Aturan produk tetap aturan lama di tingkat personnel (Req induk 3.2), dan produk yang bisa dipilih adalah produk TPS 1. Hasilnya sama dengan aturan tingkat keanggotaan karena setiap personnel aktif adalah Anggota aktif TPS 1.
- Di Tahap_2 kedua pemanggilan diganti: `POST /personnel` menerima `tenant_id` opsional (keanggotaan di Tenant itu, staff wajib produk Tenant itu), dan mengaktifkan kembali personnel tidak lagi membuat keanggotaan. Admin_Global menambah keanggotaan di Settings > Tim. `firstTenantMembershipStatement` dihapus bersama test Tahap_1-nya, dan Property 22 diganti Property 9 dan 10 yang sudah mencakup alur Tahap_2.

**Ubah role** (Req 2.4): `role: "staff"` ditolak 409 jika personnel punya lebih dari 1 keanggotaan aktif di Tenant aktif. Setiap keanggotaan aktifnya, termasuk di Tenant diarsip, wajib memegang minimal 1 produk aktif Tenant itu (Req 6.5), supaya Tenant diarsip yang diaktifkan kembali tidak memuat staff tanpa produk (keputusan user 2026-11-30). Jika tidak punya keanggotaan aktif, tidak ada cek produk (MT-10).

**Arsip dan aktifkan kembali** (Req 16):

- Arsip: `UPDATE tenants SET status = 'archived', archived_at = :now` + audit. Keanggotaan, Admin_Tenant, penugasan, dan data tidak diubah (Req 16.1, E13).
- `GET /tenants/:id/reactivation-preview` (read-only, satu query):

  ```ts
  type ReactivationPreview = {
    tenant: TenantRef & { status: "archived" | "active" };
    /** Staff yang keanggotaannya akan dinonaktifkan (Req 16.9). */
    deactivations: {
      personnel: { id: string; full_name: string; short_name: string };
      active_in: TenantRef;      // Tenant aktif lain tempat ia aktif
      open_projects: number;     // project open miliknya di Tenant ini
    }[];
  };
  ```

  Isinya: keanggotaan aktif di Tenant ini milik personnel ber-role `staff` yang juga aktif di Tenant aktif lain. Dialog konfirmasi menampilkan daftar ini sebagai informasi untuk ganti pemilik sesudahnya (Req 16.6, E14).
- `POST /tenants/:id/reactivate` tidak pernah ditolak karena keanggotaan atau project open (Req 16.7). Request membaca daftar yang sama dengan pratinjau (1 query), lalu satu batch:
  1. untuk setiap staff di daftar: audit `tenant_member` ber-guard dengan `released_product_ids`, update keanggotaan menjadi nonaktif tanpa Admin_Tenant ber-guard "masih aktif di Tenant aktif lain", dan delete `personnel_products` Tenant ini ber-guard yang sama (Req 16.9, tanpa cek project open);
  2. `UPDATE tenants SET status = 'active', archived_at = NULL`;
  3. audit `tenant` dengan jumlah penonaktifan.

  Guard per statement membuat batch tetap benar walaupun keanggotaan berubah di antara pembacaan dan batch. Jumlah statement = 3 × staff + 2. Project milik staff yang dinonaktifkan tetap ada (Req 16.10). Anggota lain kembali mendapat Tenant ini di Tenant_Akses dengan peran dan penugasan yang tersimpan (Req 16.8).

**Hapus permanen** (Req 17):

- `GET /tenants/:id/delete-preview`: `{ tenant, status, counts: { projects, activities, products, memberships, project_stages, evidence, personnel_products, audit_log }, retention_note }` dalam satu batch. `projects` termasuk project soft delete. `retention_note` berisi teks "Pemulihan hanya lewat D1 Time Travel: 7 hari di paket Free, 30 hari di Workers Paid." dari konstanta `shared/tenant.ts`, supaya mudah diganti saat pindah platform.
- Verifikasi berlapis di UI: (1) Tenant harus sudah diarsip, tombol hapus hanya muncul di Tenant diarsip; (2) dialog menampilkan jumlah dari pratinjau; (3) admin mengetik ulang nama persis; (4) centang "Saya mengerti data ini tidak bisa dipulihkan dari dashboard" lalu tombol "Hapus permanen". Server menegakkan (1) dengan 409 dan (3) dengan 400 tanpa mengubah data.
- Sebelum batch, server memastikan tidak ada referensi silang Tenant (`project_products` atau `personnel_products` Tenant lain yang menunjuk produk Tenant ini). Jika ada, 409 dan log error, karena itu tanda bug.
- Satu batch, urutan anak ke induk. Setiap statement memakai `WHERE tenant_id = :t`, jadi mengulang request setelah gagal di tengah tetap aman (Req 17.8):

  | No | Statement                                                                                     |
  | -- | --------------------------------------------------------------------------------------------- |
  | 1  | Insert audit `tenant` `delete` (`tenant_id` NULL) dengan `computed` jumlah per tabel (dihitung sebelum delete di transaksi yang sama, Req 17.7) |
  | 2  | `DELETE FROM evidence WHERE tenant_id = :t`                                                   |
  | 3  | `DELETE FROM activities WHERE tenant_id = :t`                                                 |
  | 4  | `DELETE FROM project_stages WHERE tenant_id = :t`                                             |
  | 5  | `DELETE FROM project_products WHERE tenant_id = :t`                                           |
  | 6  | `DELETE FROM projects WHERE tenant_id = :t`                                                   |
  | 7  | `DELETE FROM personnel_products WHERE tenant_id = :t`                                         |
  | 8  | `UPDATE certifications SET product_id = NULL, updated_at = :now WHERE product_id IN (SELECT id FROM products WHERE tenant_id = :t)` (Req 17.5) |
  | 9  | `DELETE FROM products WHERE tenant_id = :t`                                                   |
  | 10 | `DELETE FROM personnel_tenant_selections WHERE tenant_id = :t`                                |
  | 11 | `DELETE FROM tenant_members WHERE tenant_id = :t`                                             |
  | 12 | `DELETE FROM audit_log WHERE tenant_id = :t`                                                  |
  | 13 | `DELETE FROM tenants WHERE id = :t AND status = 'archived' AND name = :confirm` (sama persis, Req 17.3) |

  Semua statement 1 sampai 12 juga memakai guard G = `EXISTS (SELECT 1 FROM tenants WHERE id = :t AND status = 'archived' AND name = :confirm)`, yaitu kondisi statement 13. Jika Tenant diaktifkan kembali atau di-rename di antara pengecekan dan batch, seluruh batch tidak menghapus apa pun. Ulangan setelah sukses juga tidak menulis audit kedua, karena baris Tenant sudah tidak ada. Batch D1 berjalan dalam satu transaksi, jadi kegagalan di tengah membatalkan semuanya. Jika volume suatu saat melewati batas satu batch, statement yang sama bisa dijalankan sebagai beberapa batch berurutan dengan `LIMIT`, tetap dengan guard G dan urutan yang sama, dan baris Tenant terhapus paling akhir. Customer, sales, divisi, tipe aktivitas, sertifikasi, saran, thread chat, `ai_usage`, dan personnel tidak disentuh (Req 17.6).

### Frontend

- **`src/lib/tenant-selection.ts`**: menyimpan `selected: string[]` di memori, diisi dari `GET /api/me`. `api` dibuat dengan `hc<AppType>("/", { fetch: tenantFetch })`, dan `tenantFetch` menambahkan header `X-Tenant-Ids` jika `selected` tidak kosong. Opsi `fetch` dipakai, bukan `headers` berbentuk fungsi, karena opsi `fetch` sudah pasti ada di Hono client.
- **Query key**: `src/lib/query-keys.ts` menambahkan segmen `selectionKey` (ID terurut, digabung koma) di depan key data Tenant, supaya cache dua pilihan tidak tercampur. Setelah `PUT /me/tenant-selection` berhasil, client mengganti `selected` dan memanggil `queryClient.invalidateQueries()` (Req 9.3).
- **Label Tenant di Tahap_1** (Req 19.6): `Topbar` menampilkan nama `me.tenants.access[0]` sebagai teks kecil, tanpa popover. Komponen lain di bagian ini belum ada di Tahap_1.
- **`TenantPicker`** di `Topbar` (Tahap_2, Req 9.1, 9.2): jika Tenant_Akses berisi 1, tampil sebagai label nama Tenant. Jika lebih, tombol berlabel nama Tenant tunggal, "N tim", atau "Semua tim", membuka Popover + Command dengan opsi "Semua tim" dan checkbox per Tenant. Checkbox terakhir yang tercentang dinonaktifkan supaya pilihan minimal 1. Setiap perubahan langsung disimpan.
- **`TenantField`** (Req 7.2 sampai 7.4): select wajib di `ProjectForm`, form aktivitas, dan form produk, hanya saat Pilihan_Tenant > 1. Opsinya Tenant terpilih dengan `can_create` (project, aktivitas) atau `manage_products` (produk). Mengganti nilainya me-reset pemilik, personnel, dan produk, lalu memuat opsi dengan `?tenant_id=`. Form edit tidak menampilkan field ini, karena Tenant data tidak bisa diubah (Req 7.7).
- **Kolom Tim**: tabel Funnel, Aktivitas, Sertifikasi, Produk, dan breakdown per TPS menampilkan kolom Tim saat Pilihan_Tenant > 1.
- **Dashboard**: `TenantKpiTable` (KPI utama per Tenant) di bawah kartu KPI saat Pilihan_Tenant > 1 (Req 10.3).
- **Link ke data Tenant lain** (Req 3.8): `?project=<id>` yang dibalas 404 menampilkan "Project tidak ditemukan" di drawer, tanpa mengganti pilihan.
- **`NoTenantPage`** (Req 9.6, 16.4): root layout menampilkannya jika `me.tenants.access` kosong. Isinya "Belum terdaftar di tim mana pun. Hubungi admin.", tombol Logout, dan untuk Admin_Global link ke Settings > Tim. Tidak ada pesan khusus arsip.
- **Halaman Tim** (`/team`): Anggota aktif Tenant terpilih dengan Tenant, jabatan, badge Admin Tim, dan produk (Req 9.8).
- **Settings > Tim** (`/settings/tenants`, Admin_Global): daftar Tenant (Req 1.5), dialog buat/rename, arsip, aktifkan kembali (memuat pratinjau, Req 16.6), hapus permanen (verifikasi berlapis). `/settings/tenants/$id`: anggota aktif dan nonaktif, tambah anggota (combobox personnel + multi-select produk Tenant, wajib untuk staff), toggle Admin Tim, nonaktifkan (409 menampilkan jumlah project open), dan wizard pindah tim.
- **Combobox tipe aktivitas**: opsi "Tambah baru" hanya jika `permissions.manageActivityTypes` (Req 5.7).

## Data Models

```mermaid
erDiagram
  tenants ||--o{ tenant_members : ""
  personnel ||--o{ tenant_members : "anggota"
  personnel ||--o{ personnel_tenant_selections : "pilihan terakhir"
  tenants ||--o{ personnel_tenant_selections : ""
  tenants ||--o{ products : ""
  tenants ||--o{ personnel_products : ""
  tenants ||--o{ projects : ""
  tenants ||--o{ project_products : ""
  tenants ||--o{ project_stages : ""
  tenants ||--o{ activities : ""
  tenants ||--o{ evidence : ""
  personnel ||--o{ certifications : "melekat ke orang"
  products ||--o{ certifications : "null saat Tenant dihapus"
  customers ||--o{ projects : "bersama"
  sales_people ||--o{ projects : "bersama"
  activity_types ||--o{ activities : "bersama"
```

### Tabel baru

**`tenants`**

| Kolom                  | Tipe              | Catatan                                                   |
| ---------------------- | ----------------- | --------------------------------------------------------- |
| id                     | text PK           | UUID. Tenant_Pertama memakai `tnt_tps1`                   |
| name                   | text              | 1..60 karakter. Unik `lower(name)`                        |
| status                 | text              | `active` atau `archived`, default `active`                |
| archived_at            | integer null      | epoch ms                                                  |
| created_by             | text FK null      | personnel. NULL untuk hasil migrasi                       |
| created_at, updated_at | integer           |                                                           |

**`tenant_members`**

| Kolom                  | Tipe         | Catatan                                                                  |
| ---------------------- | ------------ | ------------------------------------------------------------------------ |
| tenant_id              | text FK      | PK bersama `personnel_id`                                                |
| personnel_id           | text FK      |                                                                          |
| is_tenant_admin        | integer bool | default 0. Selalu 0 jika `active = 0`                                    |
| active                 | integer bool | default 1. Keanggotaan tidak pernah dihapus, kecuali saat Tenant dihapus |
| created_at, updated_at | integer      |                                                                          |

**`personnel_tenant_selections`**: personnel_id FK, tenant_id FK, PK (personnel_id, tenant_id). Disimpan sebagai baris, bukan JSON, supaya hapus permanen cukup `DELETE WHERE tenant_id`. Tidak dicatat di audit, karena preferensi tampilan (sama seperti chat).

### Kolom baru

| Tabel                                                                                                       | Kolom                         | Catatan                                                                                        |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------- |
| `products`, `personnel_products`, `projects`, `project_products`, `project_stages`, `activities`, `evidence` | `tenant_id text REFERENCES tenants(id)` | Nullable di DB, `.notNull()` di Drizzle (MT-2). Tidak pernah diubah setelah insert          |
| `audit_log`                                                                                                 | `tenant_id text`              | Nullable, tanpa FK                                                                             |
| `suggestions`                                                                                               | `sender_tenants_json text`    | Nullable untuk baris yang tidak punya Tenant                                                   |

Konsekuensi MT-2: database tidak menolak `tenant_id` NULL. Penjaganya tiga lapis: tipe insert Drizzle mewajibkan `tenantId`, property test memeriksa tidak ada NULL setelah setiap operasi, dan pengecekan pasca-migrasi di deploy. Baris NULL tidak bocor ke Tenant mana pun, karena filter `IN json_each(?)` tidak cocok dengan NULL. Jika suatu saat drizzle-kit membangun ulang salah satu tabel ini untuk perubahan lain, hasilnya akan `NOT NULL`, sesuai snapshot.

### Index

| Index                                   | Kolom                                   | Keterangan                                                   |
| --------------------------------------- | --------------------------------------- | ------------------------------------------------------------ |
| `tenants_name_lower_uq` (unik)          | `lower(name)`                           | Req 1.3                                                      |
| `tenant_members_personnel_idx`          | `personnel_id, active`                  | Session, aturan staff satu Tenant                            |
| `tenant_members_tenant_active_idx`      | `tenant_id, active`                     | Daftar Anggota, filter sertifikasi                           |
| `products_tenant_name_lower_uq` (unik)  | `tenant_id, lower(name)`                | Menggantikan `products_name_unique` dan `products_name_lower_uq` (Req 6.2, 6.3) |
| `personnel_products_tenant_idx`         | `tenant_id, personnel_id`               | Penugasan per Tenant, pelepasan                              |
| `projects_tenant_idx`                   | `tenant_id, is_closed, deleted_at`      | Funnel dan laporan                                           |
| `project_products_tenant_idx`           | `tenant_id`                             | Hapus permanen                                               |
| `project_stages_tenant_idx`             | `tenant_id, stage, date`                | Laporan                                                      |
| `activities_tenant_date_idx`            | `tenant_id, date`                       | Aktivitas, produktivitas                                     |
| `evidence_tenant_idx`                   | `tenant_id`                             | Hapus permanen                                               |
| `audit_log_tenant_at_idx`               | `tenant_id, at`                         | `recent_changes`, hapus permanen                             |

### Migrasi 0018

Langkah developer:

1. Ubah `worker/db/schema.ts`: tabel baru, kolom `tenantId` (`.notNull().references(() => tenants.id)`), index di atas, hapus `.unique()` di `products.name`, ganti `products_name_lower_uq`.
2. Jalankan `npx drizzle-kit generate --custom --name=multi_tenant`. Perintah ini membuat file SQL kosong `migrations/0018_multi_tenant.sql` dan snapshot yang sama dengan `schema.ts` (pola migrasi 0015), tanpa pertanyaan "created or renamed".
3. Tulis SQL di bawah ke file itu. Nama index harus sama dengan snapshot.
4. `npm test -- --reporter=dot --silent` (Vitest menerapkan semua migrasi). User menjalankan `npm run db:migrate:local` sendiri jika butuh DB lokal.

Urutan aman: tabel baru → Tenant_Pertama → kolom nullable → backfill → index → keanggotaan. `ALTER TABLE ... ADD` dengan `REFERENCES` hanya diizinkan SQLite jika default kolom NULL, jadi kolom memang nullable. Migrasi lama tidak diubah (Req 18.7).

```sql
-- 0018_multi_tenant.sql
-- Multi-tenant: semua data lama masuk ke Tenant_Pertama "TPS 1" (tnt_tps1).
-- Kolom tenant_id nullable di DB (SQLite tidak mengizinkan ADD COLUMN NOT NULL
-- dengan REFERENCES), wajib di Drizzle, dan di-backfill di file ini.
-- Timestamp tetap supaya hasil lokal dan remote sama.

CREATE TABLE `tenants` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`archived_at` integer,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tenants_name_lower_uq` ON `tenants` (lower("name"));--> statement-breakpoint
CREATE TABLE `tenant_members` (
	`tenant_id` text NOT NULL,
	`personnel_id` text NOT NULL,
	`is_tenant_admin` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`tenant_id`, `personnel_id`),
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`personnel_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `tenant_members_personnel_idx` ON `tenant_members` (`personnel_id`,`active`);--> statement-breakpoint
CREATE INDEX `tenant_members_tenant_active_idx` ON `tenant_members` (`tenant_id`,`active`);--> statement-breakpoint
CREATE TABLE `personnel_tenant_selections` (
	`personnel_id` text NOT NULL,
	`tenant_id` text NOT NULL,
	PRIMARY KEY(`personnel_id`, `tenant_id`),
	FOREIGN KEY (`personnel_id`) REFERENCES `personnel`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT OR IGNORE INTO `tenants` (`id`, `name`, `status`, `archived_at`, `created_by`, `created_at`, `updated_at`)
VALUES ('tnt_tps1', 'TPS 1', 'active', NULL, NULL, 1795737600000, 1795737600000);--> statement-breakpoint

ALTER TABLE `products` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `personnel_products` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `projects` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `project_products` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `project_stages` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `activities` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `evidence` ADD `tenant_id` text REFERENCES tenants(id);--> statement-breakpoint
ALTER TABLE `audit_log` ADD `tenant_id` text;--> statement-breakpoint
ALTER TABLE `suggestions` ADD `sender_tenants_json` text;--> statement-breakpoint

UPDATE `products` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `personnel_products` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `projects` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `project_products` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `project_stages` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `activities` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
UPDATE `evidence` SET `tenant_id` = 'tnt_tps1' WHERE `tenant_id` IS NULL;--> statement-breakpoint
-- Audit lama untuk entitas Data_Per_Tenant (Req 18.5). Entitas lain tetap NULL.
UPDATE `audit_log` SET `tenant_id` = 'tnt_tps1'
WHERE `tenant_id` IS NULL AND `entity` IN ('project', 'project_stage', 'activity', 'product');--> statement-breakpoint
UPDATE `suggestions` SET `sender_tenants_json` = '[{"id":"tnt_tps1","name":"TPS 1"}]'
WHERE `sender_tenants_json` IS NULL;--> statement-breakpoint

-- Nama produk unik per Tenant (keputusan D1).
DROP INDEX IF EXISTS `products_name_unique`;--> statement-breakpoint
DROP INDEX IF EXISTS `products_name_lower_uq`;--> statement-breakpoint
CREATE UNIQUE INDEX `products_tenant_name_lower_uq` ON `products` (`tenant_id`, lower("name"));--> statement-breakpoint
CREATE INDEX `personnel_products_tenant_idx` ON `personnel_products` (`tenant_id`,`personnel_id`);--> statement-breakpoint
CREATE INDEX `projects_tenant_idx` ON `projects` (`tenant_id`,`is_closed`,`deleted_at`);--> statement-breakpoint
CREATE INDEX `project_products_tenant_idx` ON `project_products` (`tenant_id`);--> statement-breakpoint
CREATE INDEX `project_stages_tenant_idx` ON `project_stages` (`tenant_id`,`stage`,`date`);--> statement-breakpoint
CREATE INDEX `activities_tenant_date_idx` ON `activities` (`tenant_id`,`date`);--> statement-breakpoint
CREATE INDEX `evidence_tenant_idx` ON `evidence` (`tenant_id`);--> statement-breakpoint
CREATE INDEX `audit_log_tenant_at_idx` ON `audit_log` (`tenant_id`,`at`);--> statement-breakpoint

-- Semua personnel menjadi Anggota TPS 1, tanpa Admin_Tenant (Req 18.3, 18.4, 18.10, E15):
-- personnel aktif sebagai keanggotaan aktif, personnel nonaktif sebagai keanggotaan nonaktif,
-- supaya sertifikasi orang yang sudah resign tetap terlihat di TPS 1 (Req 8.8, 8.11).
-- is_admin tidak diubah: personnel is_admin otomatis Admin_Global.
INSERT OR IGNORE INTO `tenant_members` (`tenant_id`, `personnel_id`, `is_tenant_admin`, `active`, `created_at`, `updated_at`)
SELECT 'tnt_tps1', `id`, 0, CASE WHEN `active` = 1 THEN 1 ELSE 0 END, 1795737600000, 1795737600000
FROM `personnel`;
```

Catatan migrasi:

- `UPDATE ... WHERE tenant_id IS NULL` dan `INSERT OR IGNORE` membuat file aman jika dijalankan ulang secara manual. `wrangler d1 migrations apply` sendiri menjalankan setiap file sekali dan mencatatnya di `d1_migrations`.
- Personnel nonaktif menjadi keanggotaan nonaktif TPS 1. Keanggotaan ini tidak memberi akses (Req 18.9, lihat "Resolusi Pilihan_Tenant") dan hanya menjadi Keanggotaan_Terakhir untuk visibilitas sertifikasinya. Data lamanya tetap di TPS 1 dan namanya tetap tampil (Req 2.9, 15.5). Satu keanggotaan per personnel dengan timestamp sama, jadi Keanggotaan_Terakhir setiap personnel langsung pasti.
- Jumlah baris `tenant_members` sesudah migrasi = jumlah seluruh personnel (Req 18.10).
- Penugasan produk personnel nonaktif yang masih tersisa tetap ada dan ikut TPS 1, karena Req 18.6 menuntut jumlah baris `personnel_products` sama. Tidak ada perubahan perilaku, karena Halaman Tim dan pilihan form hanya membaca Anggota aktif. Sisa ini adalah satu-satunya pengecualian invariant Property 10, dan generator Property 10 memulai dari state tanpa sisa tersebut.
- Jika migrasi gagal di tengah, D1 membatalkan file itu seluruhnya (satu transaksi per file), dan pemulihan lewat bookmark (lihat Rencana deploy).

### Batas D1

| Batas                       | Dampak di design                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 100 bound parameter/query   | Filter tenant = 1 parameter (MT-4), filter visibilitas sertifikasi = 2 parameter. Insert penugasan dan `project_products` tetap dipecah per 100 parameter |
| 50 query/invocation         | `withSession` tetap 1 batch. Laporan tetap 2. Aktifkan kembali: 1 baca + 1 batch. Hapus permanen: 1 baca pratinjau di dialog, lalu 1 cek + 1 batch    |
| Tanpa transaksi interaktif  | Semua penulisan multi-tabel lewat `db.batch()` dengan audit. Aturan yang bisa balapan dijaga guard SQL di dalam batch                                  |
| `LIKE` 50 byte              | Tidak berubah. Nama Tenant tidak dicari dengan `LIKE`                                                                                                  |
| Time Travel 7 hari (Free)   | Disebut di dialog hapus permanen dan Rencana deploy                                                                                                    |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Properti di bawah hasil prework dan refleksi. Kriteria yang tumpang tindih digabung, sehingga setiap properti menguji hal yang berbeda. Kriteria UI, deploy, dan migrasi diuji dengan contoh (lihat Testing Strategy).

### Property 1: Resolusi Pilihan_Tenant

*For any* himpunan Tenant dengan status acak, keanggotaan actor acak, flag `is_admin` acak, pilihan tersimpan acak, dan header acak (tidak ada, kosong, berisi duplikat, atau berisi ID di luar akses), `computeAccess` menghasilkan semua Tenant aktif untuk Admin_Global dan Tenant aktif tempat actor Anggota aktif untuk yang lain, tanpa Tenant diarsip. `resolveSelection` menghasilkan 403 jika header memuat ID di luar akses, menghasilkan header (tanpa duplikat) jika header valid, menghasilkan `stored ∩ access` jika header tidak ada dan irisannya tidak kosong, dan menghasilkan seluruh `access` jika irisannya kosong. Hasil yang berhasil selalu subset tidak kosong dari `access` jika `access` tidak kosong, dan menyimpan lalu me-resolve tanpa header mengembalikan pilihan yang disimpan.

**Validates: Requirements 3.4, 9.3, 9.4, 9.5, 16.2**

### Property 2: Resolusi Tenant untuk data baru

*For any* Pilihan_Tenant tidak kosong dan nilai `tenant_id` request acak (kosong, di dalam pilihan, atau di luar pilihan), `resolveWriteTenant` mengembalikan `tenant_id` itu jika ada di pilihan, mengembalikan satu-satunya Tenant jika pilihan berisi 1 dan `tenant_id` kosong, dan melempar `validation` dengan field `tenant_id` pada kasus lain.

**Validates: Requirements 7.1, 7.3, 7.5**

### Property 3: Model policy per Tenant

*For any* actor (role `staff`/`manager`, `is_admin` acak), peran actor di Tenant pemilik (`none`, `member`, `tenant_admin`), dan data dengan pemilik acak (actor sendiri atau orang lain), setiap fungsi di `worker/policy.ts` mengembalikan nilai yang sama dengan tabel referensi yang ditulis dari Authorization Matrix. Flag per Tenant di `GET /api/me` sama dengan hasil fungsi policy untuk peran actor di Tenant itu.

**Validates: Requirements 1.4, 2.12, 4.2, 4.3, 4.4, 4.5, 4.6, 4.8, 5.3, 5.5, 5.6, 11.2, 14.4**

### Property 4: Baca hanya mengembalikan Tenant terpilih

*For any* dataset acak yang tersebar di 2 sampai 3 Tenant dan Pilihan_Tenant acak yang valid, setiap baris yang dikembalikan oleh operasi baca Data_Per_Tenant (daftar dan detail project, produk, aktivitas, Tim, pilihan form `?tenant_id=`, hitungan relasi di Data_Bersama, dan tools database AI) berasal dari Tenant di pilihan, dan setiap baris Data_Per_Tenant milik Tenant di pilihan yang cocok dengan filter ikut dikembalikan.

**Validates: Requirements 3.2, 3.7, 4.1, 7.4, 9.8, 10.1, 12.1**

### Property 5: Akses by-id di luar pilihan adalah 404 tanpa perubahan

*For any* baris Data_Per_Tenant atau sertifikasi yang tidak terlihat dari Pilihan_Tenant actor (Tenant lain, Tenant diarsip, atau pemilik sertifikasi tidak terlihat menurut Req 8.2) dan *for any* operasi by-id (get, update, delete, tambah/ubah/hapus stage, tool AI dengan ID itu), hasilnya `not_found` dan isi database sesudah operasi sama dengan sebelumnya.

**Validates: Requirements 3.3, 8.4, 12.3, 16.3**

### Property 6: Konsistensi Tenant pada data dan relasinya

*For any* urutan acak operasi create dan update project (dengan produk dan `stage_keys`), stage, aktivitas (dengan evidence), produk, dan penugasan, setiap baris di 7 tabel Data_Per_Tenant memiliki `tenant_id` tidak NULL, setiap baris anak (`project_products`, `project_stages`, `evidence`) memiliki `tenant_id` yang sama dengan induknya, dan `tenant_id` setiap baris tidak pernah berubah setelah insert.

**Validates: Requirements 3.1, 3.5, 6.1, 7.7, 7.8**

### Property 7: Tautan dan pemilik harus dari Tenant yang sama dan aktif

*For any* request create atau update yang menyebut produk, pemilik, atau personnel dari Tenant acak dengan status keanggotaan acak, request diterima jika dan hanya jika setiap produk milik Tenant data (dan untuk produk baru di project: dipegang pemilik di Tenant itu; untuk sertifikasi: milik Tenant terpilih tempat pemilik Anggota aktif), dan setiap pemilik atau personnel adalah Anggota aktif Tenant data (pemilik project wajib ber-role `staff`). Request yang ditolak dibalas `validation` tanpa perubahan data.

**Validates: Requirements 2.10, 3.6, 6.4, 6.6, 7.6, 8.5**

### Property 8: Keunikan nama Tenant dan produk

*For any* dua nama acak dengan variasi huruf besar/kecil, membuat Tenant kedua ditolak 409 jika dan hanya jika `lower` kedua nama sama. *For any* dua produk dengan Tenant acak dan nama acak, produk kedua ditolak 409 jika dan hanya jika Tenant-nya sama dan `lower` namanya sama. Aturan yang sama berlaku untuk rename.

**Validates: Requirements 1.3, 6.2, 6.3**

### Property 9: Staff aktif di paling banyak satu Tenant aktif

*For any* urutan acak operasi tambah keanggotaan, aktifkan kembali keanggotaan, nonaktifkan keanggotaan, ubah role, arsip Tenant, dan aktifkan kembali Tenant oleh Admin_Global, setelah setiap operasi tidak ada personnel ber-role `staff` dengan lebih dari satu keanggotaan aktif di Tenant berstatus aktif. Operasi yang akan melanggar aturan ini ditolak 409 (tambah, aktifkan keanggotaan, ubah role), kecuali aktifkan kembali Tenant, yang tidak ditolak dan menonaktifkan keanggotaan yang konflik.

**Validates: Requirements 2.2, 2.4, 2.11, 16.5, 16.9**

### Property 10: Invariant penugasan dan peran saat keanggotaan berubah

*For any* urutan acak operasi keanggotaan, penugasan produk, penonaktifan produk, resign, dan aktifkan kembali Tenant, setelah setiap operasi: setiap staff yang Anggota aktif sebuah Tenant aktif memegang minimal 1 produk aktif milik Tenant itu, setiap keanggotaan nonaktif memiliki `is_tenant_admin = 0` dan tidak punya baris `personnel_products` di Tenant itu, dan setiap perubahan keanggotaan memiliki baris `audit_log` di Tenant itu.

**Validates: Requirements 2.5, 2.7, 6.5, 15.4**

### Property 11: Operasi keanggotaan tidak mengubah data bisnis

*For any* staff dengan jumlah project open acak di sebuah Tenant, penonaktifan keanggotaannya ditolak 409 dengan pesan berisi jumlah itu jika jumlahnya lebih dari 0. *For any* operasi keanggotaan yang berhasil (nonaktifkan, pindah tim, resign, penonaktifan otomatis saat Tenant diaktifkan kembali), jumlah dan isi baris `projects`, `project_stages`, `activities`, dan `evidence` di semua Tenant sama dengan sebelum operasi.

**Validates: Requirements 2.8, 15.2, 15.3, 16.10**

### Property 12: KPI gabungan sama dengan jumlah per Tenant

*For any* dataset laporan acak di beberapa Tenant dan periode acak (`ALL` atau `YYYY-MM`), `aggregateReport` untuk Pilihan_Tenant berisi lebih dari 1 Tenant menghasilkan KPI hitungan (Projects Handled, Close Won, Close Lost, POC, Bundle, Pipeline count) dan Pipeline value yang sama dengan jumlah nilai `by_tenant`, setiap nilai `by_tenant` sama dengan `aggregateReport` untuk Tenant itu saja, dan Win Rate gabungan sama dengan Close Won gabungan dibagi Close Won + Close Lost gabungan.

**Validates: Requirements 10.2, 10.4**

### Property 13: Jawaban rekap AI sama dengan dashboard

*For any* dataset acak dan Pilihan_Tenant acak, hasil tool `funnel_summary` dan bagian rekap `cert_summary` sama dengan `reportSummary` untuk `ServiceCtx` dengan actor dan Pilihan_Tenant yang sama.

**Validates: Requirements 10.5**

### Property 14: Visibilitas sertifikasi mengikuti keanggotaan pemilik

*For any* himpunan sertifikasi acak dan urutan operasi keanggotaan acak lewat service (tambah, nonaktifkan, pindah tim, resign, aktifkan kembali personnel, termasuk manager aktif di beberapa Tenant, staff yang pindah tim, dan staff yang pindah tim lalu resign), dan *for any* Pilihan_Tenant, himpunan sertifikasi di daftar, Rekap_Training, panel "Perlu perhatian", dan saran penerbit sama dengan model referensi: sertifikasi yang pemiliknya personnel aktif dengan keanggotaan aktif di minimal satu Tenant terpilih, atau personnel nonaktif yang Tenant keanggotaan terakhirnya (Tenant terakhir yang ia masuki atau tempat ia terakhir aktif, menurut urutan operasi) ada di pilihan. Setiap sertifikasi muncul paling banyak sekali di daftar dan dihitung paling banyak sekali di Rekap_Training.

**Validates: Requirements 8.2, 8.3, 8.7, 8.8, 8.9, 8.10**

### Property 15: System prompt hanya memuat tim terpilih

*For any* tim acak dari beberapa Tenant dan Pilihan_Tenant acak, teks `buildSystemPrompt` memuat setiap Anggota aktif Tenant terpilih dan nama setiap Tenant terpilih, dan tidak memuat email personnel yang bukan Anggota aktif Tenant terpilih.

**Validates: Requirements 12.2**

### Property 16: Target Google dibatasi Anggota aktif Tenant terpilih

*For any* actor (staff atau manager), tim hasil `loadTeam` untuk pilihan acak, dan email target acak (kosong, email actor, Anggota aktif Tenant terpilih, personnel Tenant lain, atau email asing), `resolveCalendarTarget` dan `resolveMailboxFilter` mengizinkan target jika dan hanya jika target adalah actor sendiri, atau actor ber-role `manager` dan target Anggota aktif Tenant terpilih. Untuk target yang ditolak, fungsi fetch Google tiruan tidak pernah dipanggil.

**Validates: Requirements 12.7, 12.8**

### Property 17: Audit Data_Per_Tenant mencatat Tenant data

*For any* operasi create, update, delete, atau merge acak pada Data_Per_Tenant, setiap baris `audit_log` baru yang dihasilkan operasi itu untuk entitas Data_Per_Tenant memiliki `tenant_id` sama dengan Tenant data, dan ditulis dalam batch yang sama (gagal bersama datanya).

**Validates: Requirements 13.1**

### Property 18: recent_changes hanya menghitung Tenant terpilih

*For any* isi `audit_log` acak di beberapa Tenant (termasuk entri sertifikasi tanpa Tenant) dan Pilihan_Tenant acak, `summarizeRecentChanges` sama dengan model: entri project, project_stage, dan activity dengan `tenant_id` di pilihan, ditambah entri certification yang actor-nya Anggota aktif Tenant terpilih, dikelompokkan per actor, entitas, aksi, dan source.

**Validates: Requirements 13.3**

### Property 19: Arsip lalu aktifkan kembali memulihkan akses

*For any* Tenant aktif dengan Anggota, peran Admin_Tenant, penugasan, dan data acak, di mana tidak ada staff-nya yang menjadi Anggota aktif Tenant aktif lain selama arsip, mengarsip lalu mengaktifkan kembali menghasilkan keanggotaan, peran, penugasan, dan Data_Per_Tenant yang sama dengan sebelum arsip, dan Tenant_Akses setiap Anggota aktif kembali memuat Tenant itu. Selama diarsip, Tenant itu tidak ada di Tenant_Akses siapa pun dan datanya tidak berubah.

**Validates: Requirements 16.1, 16.8**

### Property 20: Pratinjau aktifkan kembali sama dengan efeknya

*For any* Tenant diarsip dan konfigurasi keanggotaan acak di Tenant aktif lain, `reactivation-preview` tidak mengubah database, dan himpunan staff di pratinjau (beserta jumlah project open-nya) sama dengan himpunan keanggotaan yang dinonaktifkan oleh `reactivate`. `reactivate` selalu berhasil, dan sesudahnya Tenant berstatus aktif.

**Validates: Requirements 16.6, 16.7, 16.9**

### Property 21: Hapus permanen tepat, aman diulang, dan tercatat

*For any* dataset acak di beberapa Tenant dan Tenant diarsip X, `DELETE /tenants/X` dengan `confirm_name` yang tidak sama persis (beda huruf, spasi tambahan) tidak mengubah apa pun. Dengan nama yang sama persis: sesudahnya tidak ada baris dengan `tenant_id = X` di semua tabel, `certifications.product_id` yang dulu menunjuk produk X menjadi NULL dan sertifikasinya tetap ada, semua baris Tenant lain, Data_Bersama, sertifikasi, saran, chat, `ai_usage`, dan personnel identik dengan sebelumnya, ada tepat satu audit `tenant` `delete` tanpa Tenant dengan jumlah per tabel sama dengan jumlah sebelum hapus, dan menjalankan permintaan yang sama sekali lagi tidak mengubah apa pun.

**Validates: Requirements 17.3, 17.4, 17.5, 17.6, 17.7, 17.8**

### Property 22: Keanggotaan TPS 1 mengikuti status personnel di Tahap_1

*For any* urutan acak operasi tambah personnel, resign, dan aktifkan kembali personnel di Tahap_1 (mulai dari state hasil migrasi 0018), setelah setiap operasi setiap personnel punya tepat satu baris `tenant_members` di TPS 1 dengan `active` sama dengan status personnel-nya, jumlah baris `tenant_members` sama dengan jumlah seluruh personnel, dan operasi yang gagal tidak meninggalkan personnel atau keanggotaan yang setengah tertulis.

**Validates: Requirements 18.3, 18.10, 19.8**

## Error Handling

Format error dan kode tetap sama dengan design induk (`{ error: { code, message, fields?, requestId } }`).

| Kondisi                                                                    | Kode / status         | Pesan (contoh)                                                                       |
| -------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------ |
| Header `X-Tenant-Ids` format salah (kosong, > 100 ID, ID > 64 karakter)    | `validation` 400      | "Pilihan tim tidak valid."                                                           |
| Header memuat Tenant di luar Tenant_Akses (termasuk Tenant diarsip)        | `forbidden` 403       | "Anda tidak punya akses ke tim yang dipilih." Client lalu memuat ulang `/api/me`     |
| Actor tanpa Tenant_Akses membuka rute data                                 | `forbidden` 403       | "Anda belum terdaftar di tim mana pun."                                              |
| Data Tenant di luar pilihan, Tenant diarsip, sertifikasi tak terlihat      | `not_found` 404       | "Project tidak ditemukan." (pesan sama dengan data yang memang tidak ada)            |
| `tenant_id` kosong saat pilihan > 1, atau di luar pilihan                  | `validation` 400      | field `tenant_id`: "Pilih tim."                                                      |
| Pemilik/personnel bukan Anggota aktif Tenant data                          | `validation` 400      | field `owner_id`/`personnel_id`: "Bukan anggota aktif tim ini."                      |
| Produk dari Tenant lain                                                    | `validation` 400      | field `product_ids`: "Produk bukan milik tim ini."                                   |
| Nama Tenant atau produk duplikat                                           | `conflict` 409        | "Nama tim sudah dipakai." / "Nama produk sudah ada di tim ini."                      |
| Staff sudah aktif di Tenant aktif lain                                     | `conflict` 409        | "Staff ini masih aktif di tim <nama>. Nonaktifkan dulu keanggotaannya."              |
| Role → staff dengan > 1 keanggotaan aktif                                  | `conflict` 409        | "Staff hanya boleh aktif di satu tim. Nonaktifkan keanggotaan lain dulu."            |
| Staff tanpa produk saat tambah/aktifkan keanggotaan                        | `validation` 400      | field `product_ids`: "Staff wajib memegang minimal 1 produk." (pesan Req induk 3.2)  |
| Nonaktifkan staff dengan project open                                      | `conflict` 409        | "Masih ada 3 project open. Alihkan dulu lewat ganti pemilik."                        |
| Tambah keanggotaan ke Tenant diarsip                                       | `conflict` 409        | "Tim ini diarsip."                                                                   |
| Hapus permanen Tenant aktif                                                | `conflict` 409        | "Tim harus diarsip dulu."                                                            |
| `confirm_name` tidak sama persis                                           | `validation` 400      | field `confirm_name`: "Nama tim tidak sama."                                         |
| Guard batch gagal (balapan)                                                | `conflict` 409        | Pesan sama dengan pengecekan awal. Tidak ada data atau audit yang tertulis           |
| Referensi silang Tenant ditemukan saat hapus permanen                      | `conflict` 409        | "Data tim ini masih dirujuk tim lain." Log `tenant_delete_cross_ref` tanpa isi data  |
| Bukan Admin_Global di rute Tenant, keanggotaan, tipe aktivitas, merge      | `forbidden` 403       | Tanpa perubahan data                                                                 |
| Tool AI menerima ID di luar pilihan                                        | `{ ok: false, code: "not_found" }` | Hasil terstruktur, bukan exception                                      |

Catatan:

- Pesan 404 tidak membedakan "tidak ada" dan "milik Tenant lain", supaya keberadaan data Tenant lain tidak terungkap (Req 3.3).
- Log error tidak memuat nama Tenant lain, isi data, atau isi header selain jumlah ID.
- Client yang menerima 403 karena pilihan basi memuat ulang `/api/me`, mengganti pilihan dengan hasil server, lalu mengulang query.

## Testing Strategy

### Pendekatan

- **Unit test** untuk fungsi murni: `parseTenantHeader`, `resolveSelection`, `computeAccess`, `resolveWriteTenant`, `policy.ts`, `aggregateReport`, `buildSystemPrompt`, `scope.ts`, dan zod `shared/schemas/tenant.ts`.
- **Integration test** (D1 lokal lewat `@cloudflare/vitest-plugin`) untuk rute dan service: CRUD Tenant, keanggotaan, siklus hidup, laporan, AI dengan model tiruan, dan suite anti bocor.
- **Property-based test** untuk Property 1 sampai 22 dengan **fast-check** (dependency dev baru). Alasan: properti isolasi dan invariant butuh generator dataset dan urutan operasi acak, dan menulis generator sendiri melanggar prinsip "library dulu". fast-check murni JavaScript, sehingga berjalan di runtime Workers Vitest. **[VERIFY]** versi fast-check terbaru kompatibel dengan Vitest 4.1 di `@cloudflare/vitest-plugin`.
- PBT tidak dipakai untuk UI, migrasi, dan deploy. UI diuji lewat flag dari server dan review manual di produksi. Migrasi diuji dengan fixture contoh, karena menerapkan migrasi 100 kali terlalu mahal.

### Konfigurasi property test

- Setiap properti diimplementasikan oleh **satu** test fast-check.
- Setiap test diberi komentar tag: `// Feature: multi-tenant, Property <N>: <judul properti>`.
- Properti murni (1, 2, 3, 12, 15, 16) di `test/unit/` dengan `numRuns: 100` tetap.
- Properti yang butuh D1 (4 sampai 11, 13, 14, 17 sampai 22) di `test/property/` dengan `numRuns` default **20**, karena setiap iterasi menulis dan membaca D1 lokal. Nilai ini bisa dinaikkan untuk run manual lewat environment variable `FC_RUNS`.
- Cara membaca `FC_RUNS`: test berjalan di runtime Workers (workerd), yang tidak punya `process.env`. `vitest.config.ts` (berjalan di Node) membaca `process.env.FC_RUNS` dan meneruskannya sebagai binding miniflare `FC_RUNS` di opsi `cloudflareTest`. Helper `test/helpers/fc-runs.ts` membaca `env.FC_RUNS` dari `cloudflare:test` (atau `cloudflare:workers`) dan mengembalikan bilangan bulat positif, atau 20 jika kosong atau tidak valid. Semua properti D1 memakai `fc.assert(prop, { numRuns: d1Runs() })`. Alternatifnya `define: { __FC_RUNS__: ... }` di config. **[VERIFY]** cara meneruskan binding atau `define` di `@cloudflare/vitest-plugin` versi yang terpasang, dan apakah `env` dari `cloudflare:test` tersedia di file test `test/property/`.
- Run manual dengan iterasi lebih banyak dijalankan user di terminalnya sendiri, misalnya `$env:FC_RUNS = "100"` lalu `npx vitest run test/property/<file>`. CI dan agent memakai default 20.
- Properti D1 memakai dataset kecil (2 sampai 3 Tenant, ≤ 5 personnel, ≤ 8 project per Tenant) dengan ID unik per iterasi, sehingga iterasi tidak saling mengganggu tanpa membersihkan database. Properti yang membandingkan isi database (5, 11, 19, 21, 22) hanya membandingkan baris milik iterasi itu.
- Waktu suite penuh sekarang 400 sampai 740 detik. Properti D1 dikelompokkan dalam sedikit file supaya Better Auth dan Miniflare tidak dimuat berulang.

### Suite anti bocor (Req 3.9)

`test/integration/tenant-isolation.test.ts` memakai fixture dua Tenant: Tenant A dan B, masing-masing dengan manager, Admin_Tenant, dua staff, produk, project dengan stage, aktivitas dengan evidence, dan sertifikasi. Actor di setiap kasus adalah Anggota A (staff, manager, Admin_Tenant) dengan Pilihan_Tenant = [A]. Setiap kasus memeriksa status yang diharapkan dan bahwa snapshot baris B tidak berubah.

| Service / modul                 | Fungsi yang diuji terhadap data Tenant B                                                                                                                 | Hasil yang diharapkan                                                |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `projects.ts`                   | `listProjects` (semua filter, termasuk `tps` dan `product` milik B), `getProject`, `createProject` (`tenant_id` B, produk B, owner B), `updateProject` (project B; ganti owner ke staff B; tambah produk B), `deleteProject` | daftar tanpa data B; by-id 404; tautan ke B 400; `tenant_id` B 400   |
| `stages.ts`                     | `addStage`, `updateStageDate`, `deleteStage` pada project B                                                                                              | 404                                                                  |
| `activities.ts`                 | `listActivities`, `createActivity` (`tenant_id` B, personnel B), `updateActivity`, `deleteActivity` pada aktivitas B                                     | daftar tanpa B; 400; 404                                             |
| `products.ts`                   | `listProducts`, `createProduct` (`tenant_id` B), `updateProduct`, `deleteProduct` produk B                                                               | daftar tanpa B; 400; 404                                             |
| `personnel.ts`                  | `listPersonnel` (default dan `?tenant_id=B`), `setPersonnelProducts` (`tenant_id` B; produk B untuk staff A), `createPersonnel` dengan produk B         | daftar tanpa Anggota B; 404 untuk Tenant B di luar pilihan; 400      |
| `certifications.ts`             | `listCertifications`, `listExpiringCertifications`, `listIssuers`, get/update/delete sertifikasi staff B, create untuk staff B, produk B. Fixture tambahan: (a) personnel nonaktif dengan Keanggotaan_Terakhir di B dan sertifikasi; (b) staff yang pindah dari A ke B lalu resign, dengan sertifikasi; (c) staff yang pindah dari B ke A lalu resign, dengan sertifikasi | tanpa sertifikasi B, (a), dan (b); sertifikasi (c) terlihat di A tepat sekali; by-id (a) dan (b) 404; 400 |
| `reports.ts`                    | `reportSummary` (ALL dan bulan, dengan `tps` staff B)                                                                                                    | angka sama dengan dataset A saja                                     |
| `recent-changes.ts`             | `summarizeRecentChanges` setelah perubahan di B                                                                                                          | tanpa entri B                                                        |
| `team.ts`                       | `loadTeam`                                                                                                                                               | tanpa Anggota B                                                      |
| `customers.ts`, `sales-people.ts` | hitungan relasi yang ditampilkan ke actor                                                                                                              | tanpa project B                                                      |
| `tenants.ts`, `tenant-members.ts` | semua fungsi oleh actor non Admin_Global                                                                                                               | 403                                                                  |
| `tenant-selection-store.ts`     | header `X-Tenant-Ids: B` (Tahap_1), `PUT /me/tenant-selection` berisi B (Tahap_2)                                                                         | 403                                                                  |
| `suggestions.ts`                | `listSuggestions`, `updateSuggestionStatus` oleh non admin                                                                                               | 403                                                                  |
| `worker/ai/tools/db.ts`         | `search_projects`, `get_project` (ID B), `funnel_summary`, `cert_summary`, `recent_changes` dengan `tps_email` staff B                                   | tanpa data B; `not_found`                                            |
| `worker/ai/tools/write.ts`      | `add_stage` ke project B setelah approval                                                                                                                | `not_found`, stage tidak tertulis                                    |
| `worker/ai/tools/google.ts`     | `list_events` dan `search_email` dengan `person_email` staff B (actor manager A)                                                                         | ditolak, fetch Google tidak dipanggil                                |
| Middleware                      | header berisi Tenant B, Tenant diarsip, dan personnel tanpa akses ke rute data                                                                          | 403                                                                  |

Di Tahap_1 suite ini sudah lengkap untuk semua service data, karena fixture dua Tenant dibuat langsung lewat test helper (tanpa rute `/api/tenants`) dan Pilihan_Tenant dikirim lewat header. Baris `tenants.ts`, `tenant-members.ts`, dan `PUT /me/tenant-selection` ditambahkan di Tahap_2 bersama modulnya.

Test kedua memakai Admin_Global dengan pilihan [A]: data B tetap 404 walaupun Admin_Global punya akses ke B, karena B tidak dipilih (Req 3.2).

Penjaga kelengkapan: `test/integration/tenant-isolation-registry.test.ts` mengimpor setiap modul service per tenant di tabel di atas, lalu memastikan setiap fungsi yang di-export ada di registry kasus isolasi atau di daftar pengecualian bertulis alasan (contoh: helper murni `toActivityTypeView`). Service baru yang lupa diuji membuat test ini gagal.

Test arsitektur: tidak ada file di `worker/services/` selain `tenant-scope.ts` yang memuat `json_each(`, dan tidak ada file di `worker/routes/` yang memanggil fungsi `can*` dari `policy.ts` (Req 4.7).

### Test lain

| Area                        | Test                                                                                                                                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tenant CRUD                 | Buat, rename, batas nama 1/60/61 karakter, 409 duplikat, daftar dengan jumlah Anggota aktif, audit (Req 1)                                                                              |
| Keanggotaan                 | Manager di 2 Tenant (Req 2.3), Admin_Tenant beri/cabut (2.6), nama Anggota nonaktif tetap di data lama dan filter (2.9), pindah tim dua langkah (15.1), resign (15.4, 15.5)            |
| Data_Bersama                | Merge customer/sales dengan project di 2 Tenant (5.4), `POST /activity-types` 403 untuk non admin (5.8), flag `manageActivityTypes` (5.7)                                                |
| Produk                      | Hapus produk yang dipakai sertifikasi (6.7)                                                                                                                                             |
| Sertifikasi                 | Produk lama dari Tenant lain tetap tampil dan boleh dipertahankan (8.6)                                                                                                                 |
| Laporan                     | `by_tenant` dan kolom Tenant di breakdown (10.3), Dashboard Saya (10.6, MT-11), setting global sama di semua Tenant (11.1), batas AI global (11.3)                                       |
| AI                          | `add_stage` menulis ke Tenant project (12.4), approval memakai pilihan request approval (4.9), thread tanpa Tenant (12.5)                                                               |
| Audit                       | Tenant audit per entitas di tabel "Audit dan recent_changes" (13.2)                                                                                                                     |
| Saran                       | Kirim butuh akses (14.1), snapshot pilihan (14.2), daftar dengan `sender_tenants` (14.3)                                                                                                |
| Akses kosong                | `/api/me` 200 dengan `access` kosong, rute data 403 (9.6), Anggota Tenant diarsip tanpa Tenant lain (16.4), login tetap (9.7)                                                          |
| Hapus permanen              | Tenant aktif 409 (17.1), pratinjau jumlah dan teks retensi (17.2)                                                                                                                       |
| Changelog                   | `test/unit/changelog.test.ts` yang sudah ada (19.4)                                                                                                                                     |
| Tahap_1                     | Seluruh test lama lulus tanpa mengubah nilai yang diharapkan, dengan helper test default Tenant `tnt_tps1` (19.7). Request tanpa header memakai `[tnt_tps1]`. `createPersonnel` dan aktifkan kembali personnel menulis keanggotaan TPS 1 di batch yang sama, dan batch yang gagal tidak meninggalkan keanggotaan (19.8). `/api/me` mengembalikan `tenants.access` berisi TPS 1 (19.6) |
| Tahap_2                     | Test Tahap_1 untuk keanggotaan TPS 1 otomatis diganti test `POST /personnel` dengan `tenant_id` opsional dan test keanggotaan di Settings > Tim                                          |

### Test migrasi (Req 18)

`test/integration/migration-0018.test.ts` memakai binding D1 kedua khusus test (`MIGRATION_TEST_DB`) yang tidak diisi oleh setup global. **[VERIFY]** cara menambah binding D1 tambahan di konfigurasi `cloudflareTest` (`miniflare.d1Databases`).

1. Terapkan migrasi 0000 sampai 0017 dengan `applyD1Migrations`.
2. Isi fixture kaya: personnel aktif dan nonaktif (termasuk admin ber-role staff), produk aktif/nonaktif, project open/closed/soft delete dengan stage dan bundle, aktivitas dengan evidence, sertifikasi milik personnel aktif dan **milik personnel nonaktif** (training dan sertifikasi, di bulan laporan dan di luar bulan laporan, termasuk yang akan kedaluwarsa), audit berbagai entitas, saran.
3. Catat jumlah baris per tabel. Angka laporan yang diharapkan (ALL dan dua bulan, termasuk Rekap_Training, daftar sertifikasi, dan panel "Perlu perhatian" sertifikasi) ditulis tangan di fixture `test/fixtures/migration-0018.ts`, dihitung dari Metric Definitions dan perilaku sebelum migrasi (sertifikasi personnel nonaktif ikut dihitung), karena `reportSummary` versi baru tidak bisa berjalan sebelum kolom `tenant_id` ada.
4. Terapkan 0018.
5. Periksa: Tenant `tnt_tps1` aktif bernama "TPS 1" (18.1); semua baris 7 tabel ber-`tenant_id = 'tnt_tps1'` dan jumlah baris sama (18.2, 18.6); jumlah `tenant_members` = jumlah seluruh personnel, `active` setiap keanggotaan sama dengan `personnel.active`, semua `is_tenant_admin = 0`, `is_admin` tidak berubah (18.3, 18.4, 18.10); audit entitas project, project_stage, activity, product ber-Tenant TPS 1 dan entitas lain NULL (18.5); `reportSummary`, `listCertifications`, dan `listExpiringCertifications` dengan Pilihan_Tenant [TPS 1] sama dengan langkah 3, termasuk angka Rekap_Training dengan sertifikasi personnel nonaktif (8.11, 18.8); session personnel nonaktif tetap ditolak walaupun punya keanggotaan TPS 1 (18.9); index `products_name_unique` dan `products_name_lower_uq` hilang dan index baru ada.

Test `test/unit/migrations-immutable.test.ts` menyimpan hash SHA-256 file migrasi 0000 sampai 0017 dan gagal jika ada yang berubah (18.7).

### Perintah

- Per file saat iterasi: `npx vitest run <file>`.
- Suite penuh sekali di akhir: `npm test -- --reporter=dot --silent` dengan timeout ≥ 1.500.000 ms.
- `npm run typecheck` dan `npm run lint` sebelum commit (Req 19.3).

## Rencana deploy

Perintah `--remote`, deploy, dan push dijalankan user sendiri atau dengan persetujuan eksplisit. Langkah ini ditulis ke `docs/MULTI-TENANT-DEPLOY.md` saat implementasi, bersama tempat mencatat bookmark dan hasil cek.

Rilis dibagi dua tahap (E16, MT-14). Setiap tahap di-deploy sendiri dengan typecheck, lint, dan seluruh test hijau, dan tidak membutuhkan kode tahap sesudahnya (Req 19.10).

### Pembagian tahap

Tabel ini menjadi acuan urutan `tasks.md`. Komponen Tahap_1 tidak boleh bergantung pada komponen Tahap_2.

| Komponen design                                                                                         | Tahap_1 (v1.3.0)                                                                  | Tahap_2 (v1.4.0)                                                                   |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Schema Drizzle, migrasi 0018 (tabel baru, `tenant_id`, index, keanggotaan semua personnel)              | ✓                                                                                 | tanpa migrasi baru                                                                 |
| `worker/tenant-selection.ts` (`parseTenantHeader`, `resolveSelection`, `computeAccess`)                 | ✓ (header divalidasi jika ada)                                                    | –                                                                                  |
| `withSession` memuat `TenantScope`, `requireTenantAccess`, `ServiceCtx.tenants`                         | ✓                                                                                 | –                                                                                  |
| `worker/services/tenant-scope.ts` (filter, `resolveWriteTenant`, visibilitas sertifikasi)               | ✓                                                                                 | –                                                                                  |
| `policy.ts` per Tenant (Authorization Matrix)                                                           | ✓, kecuali pembatasan tambah tipe aktivitas (Req 5.6 sampai 5.8)                  | pembatasan tipe aktivitas dan flag `manageActivityTypes`                           |
| Filter Tenant di semua service Data_Per_Tenant, sertifikasi, laporan, team, recent_changes, tools AI, `scope.ts` | ✓                                                                        | –                                                                                  |
| `auditStatement` dengan `tenantId`, kolom `audit_log.tenant_id`                                         | ✓                                                                                 | –                                                                                  |
| `membershipStamp`, resign menonaktifkan keanggotaan                                                     | ✓ (tanpa melepas produk)                                                          | resign melepas produk (Req 15.4)                                                   |
| Keanggotaan TPS 1 otomatis saat tambah/aktifkan kembali personnel (MT-15)                               | ✓                                                                                 | diganti `tenant_id` opsional di `POST /personnel` dan Settings > Tim               |
| `GET /api/me` dengan `tenants` dan flag per Tenant                                                      | ✓                                                                                 | `manageTenants`, `manageActivityTypes` dipakai UI                                  |
| `suggestions.sender_tenants_json` (snapshot pengirim)                                                   | ✓ (selalu TPS 1)                                                                  | kolom Tenant di daftar saran                                                       |
| Label nama Tenant di topbar                                                                             | ✓                                                                                 | diganti `TenantPicker`                                                             |
| `src/lib/tenant-selection.ts` (`tenantFetch`, header client, `selectionKey`), header di transport chat  | –                                                                                 | ✓                                                                                  |
| `PUT /api/me/tenant-selection`, `tenant-selection-store.ts`                                             | –                                                                                 | ✓                                                                                  |
| `TenantPicker` multi-pilih, `TenantField`, kolom Tim di tabel                                           | –                                                                                 | ✓                                                                                  |
| `aggregateReport` dengan `by_tenant`, kolom `tenant` di breakdown, `TenantKpiTable`                    | `aggregateReport` dipisah tanpa `by_tenant`                                       | ✓                                                                                  |
| `NoTenantPage` (Halaman_Belum_Terdaftar)                                                                | – (tidak bisa terjadi, setiap personnel aktif Anggota TPS 1)                      | ✓                                                                                  |
| `worker/services/tenants.ts`, `tenant-members.ts` (kecuali helper Tahap_1), `worker/routes/tenants.ts`, Settings > Tim, wizard pindah tim | –                                    | ✓                                                                                  |
| Suite anti bocor, test arsitektur, registry isolasi                                                     | ✓ (fixture 2 Tenant lewat test helper)                                            | baris untuk modul Tahap_2                                                          |
| Test migrasi 0018, test migrasi immutable                                                               | ✓                                                                                 | –                                                                                  |
| Property 1, 2, 3, 4, 5, 6, 7, 13, 14, 15, 16, 17, 18, 22                                                | ✓ (Property 7 dan 14 dengan operasi keanggotaan lewat test helper)                | –                                                                                  |
| Property 8, 9, 10, 11, 12, 19, 20, 21                                                                   | Property 8 bagian produk                                                          | ✓ (Property 22 dihapus bersama MT-15)                                              |

Perilaku yang tidak ada atau tersembunyi di Tahap_1: Topbar_Tenant_Picker, Field_Tenant, kolom Tim, rincian `by_tenant`, Halaman_Belum_Terdaftar, Settings > Tim, rute `/api/tenants/*`, `PUT /api/me/tenant-selection`, dan pembatasan tambah tipe aktivitas. Dengan satu Tenant, tampilan, angka laporan, hak akses, dan field respons API yang sudah ada sama dengan sebelum rilis (Req 19.7). Field baru hanya `me.tenants` dan flag izin baru di `/api/me`.

Header `X-Tenant-Ids` di Tahap_1: client belum mengirimnya. Server memakai fallback `resolveSelection` (pilihan tersimpan kosong, jadi semua Tenant_Akses = `[tnt_tps1]`). Jika header dikirim (test, atau client Tahap_2 yang di-rollback ke Worker Tahap_1), server memvalidasinya dengan aturan yang sama.

### Tahap_1 (v1.3.0)

Migrasi yang diterapkan: `0018_multi_tenant.sql`.

#### Sebelum deploy

1. CI hijau (typecheck, lint, test termasuk anti bocor dan test migrasi). Versi `1.3.0` di `package.json` dan entri teratas `shared/changelog.ts` (Req 19.3, 19.4).
2. Umumkan jeda input ke tim sekitar 15 menit. Selama jeda antara migrasi dan deploy, Worker lama masih jalan dan bisa menulis baris dengan `tenant_id` NULL.
3. Simpan angka pembanding: buka Management View produksi untuk ALL, bulan berjalan, dan bulan lalu, lalu simpan respons `GET /api/reports/summary` dari DevTools. Simpan juga respons halaman Sertifikasi (`GET /api/certifications` dan daftar "Perlu perhatian"), karena Rekap_Training mencakup sertifikasi personnel nonaktif (Req 8.11).
4. Cek data sebelum migrasi (`npx wrangler d1 execute tpsone-db --remote --command "<SQL>"`), simpan hasilnya:
   - jumlah baris `products`, `personnel_products`, `projects`, `project_products`, `project_stages`, `activities`, `evidence`, `audit_log`, `suggestions`;
   - jumlah seluruh personnel dan jumlah personnel aktif;
   - nama produk duplikat `SELECT lower(name), count(*) FROM products GROUP BY 1 HAVING count(*) > 1` (harus kosong);
   - relasi yatim: `project_products` atau `personnel_products` yang produknya tidak ada (harus 0).
5. Catat bookmark: `npx wrangler d1 time-travel info tpsone-db`. Tulis bookmark ke `docs/MULTI-TENANT-DEPLOY.md` (Req 19.1).

#### Deploy

6. `npm run db:migrate:remote`. Jika gagal, D1 membatalkan file migrasi itu seluruhnya. Perbaiki lalu ulangi dari langkah 4.
7. Cek sesudah migrasi:
   - jumlah baris per tabel sama dengan langkah 4;
   - `SELECT count(*) FROM <tabel> WHERE tenant_id IS NULL` = 0 untuk 7 tabel;
   - `SELECT (SELECT count(*) FROM tenant_members) = (SELECT count(*) FROM personnel)` = 1, yaitu jumlah keanggotaan sama dengan jumlah seluruh personnel (Req 18.10);
   - `SELECT count(*) FROM tenant_members tm JOIN personnel p ON p.id = tm.personnel_id WHERE tm.active <> p.active` = 0;
   - `SELECT * FROM tenants` = satu baris `tnt_tps1`.
8. `npm run deploy`.
9. Ulangi cek NULL di langkah 7. Jika ada baris NULL dari Worker lama, jalankan backfill yang sama (`UPDATE <tabel> SET tenant_id = 'tnt_tps1' WHERE tenant_id IS NULL`). Ulangi juga cek keanggotaan di langkah 7. Jika Worker lama menambah atau menonaktifkan personnel selama jeda, jalankan ulang insert keanggotaan dari migrasi (`INSERT OR IGNORE INTO tenant_members ... SELECT ... FROM personnel`) dan samakan `active` keanggotaan TPS 1 dengan `personnel.active`. Ini hanya benar selama TPS 1 adalah satu-satunya Tenant, dan Tenant lain baru bisa dibuat di Tahap_2.
10. Verifikasi: `GET /api/health` menampilkan `1.3.0`, login berhasil, topbar menampilkan label "TPS 1" tanpa picker, dan angka Management View serta Sertifikasi sama dengan langkah 3 (Req 18.8).
11. Buat tag git `v1.3.0`.

#### Rollback Tahap_1 (Req 19.2)

| Kapan                                  | Langkah                                                                                                                                                                                 |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migrasi gagal                          | Tidak perlu tindakan. D1 tidak menerapkan file itu                                                                                                                                      |
| Migrasi sukses, sebelum deploy         | `npx wrangler d1 time-travel restore tpsone-db --bookmark=<bookmark langkah 5>`                                                                                                        |
| Sesudah deploy                         | (1) `npx wrangler rollback` ke versi Worker sebelumnya lebih dulu, supaya tidak ada Worker baru yang membaca schema lama. (2) Restore bookmark seperti di atas. (3) Cek angka seperti langkah 3 |

Restore mengembalikan seluruh database ke titik bookmark, termasuk tabel `d1_migrations`, sehingga migrasi 0018 bisa diterapkan ulang nanti. Data yang ditulis sesudah bookmark ikut hilang, jadi umumkan ke tim sebelum restore. Retensi Time Travel 7 hari di Free dan 30 hari di Workers Paid. Jika aplikasi pindah platform, langkah dan angka ini perlu disesuaikan.

### Tahap_2 (v1.4.0)

Migrasi yang diterapkan: tidak ada. Tahap_2 hanya mengganti Worker dan SPA, karena semua tabel dan kolom sudah dibuat di 0018. Jika implementasi Tahap_2 ternyata butuh migrasi, migrasi itu dibuat sebagai file baru dan rencana ini diperbarui dengan langkah bookmark dan cek seperti Tahap_1.

Fitur yang ditambahkan: Settings > Tim (buat, rename, arsip, aktifkan kembali, hapus permanen, keanggotaan, pindah tim), Topbar_Tenant_Picker multi-pilih, Field_Tenant, kolom Tim, laporan lintas Tenant (`by_tenant`), Halaman_Belum_Terdaftar, header `X-Tenant-Ids` dari client, `PUT /api/me/tenant-selection`, pembatasan tambah tipe aktivitas, dan pelepasan produk saat resign. Keanggotaan TPS 1 otomatis (MT-15) dihapus.

#### Sebelum deploy

1. Tahap_1 sudah berjalan di produksi dan cek langkah 7 Tahap_1 masih lulus.
2. CI hijau. Versi `1.4.0` di `package.json` dan entri teratas `shared/changelog.ts` (Req 19.3, 19.4).
3. Catat bookmark D1 (`npx wrangler d1 time-travel info tpsone-db`) di `docs/MULTI-TENANT-DEPLOY.md`. Tahap_2 tidak mengubah schema, tetapi bookmark ini menjadi titik pulih sebelum Tenant kedua dibuat.

#### Deploy

4. `npm run deploy`.
5. Verifikasi: `GET /api/health` menampilkan `1.4.0`. Dengan satu Tenant, topbar tetap menampilkan label "TPS 1" (Req 9.2) dan angka laporan sama dengan sebelum deploy. Admin_Global membuka Settings > Tim dan melihat "TPS 1" dengan jumlah Anggota aktif yang benar.
6. Buat Tenant kedua hanya setelah verifikasi lulus. Tes alur picker dan Field_Tenant di produksi dengan Tenant uji, lalu arsip dan hapus permanen Tenant uji jika tidak dipakai.
7. Buat tag git `v1.4.0`.

#### Rollback Tahap_2

| Kapan                                        | Langkah                                                                                                                                                                                                                                                                 |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sebelum Tenant kedua dibuat                  | `npx wrangler rollback` ke Worker v1.3.0. Database tidak perlu dipulihkan, karena schema sama dan data masih satu Tenant                                                                                                                                                |
| Sesudah Tenant kedua atau keanggotaan baru dibuat | `npx wrangler rollback` ke v1.3.0 tetap aman untuk isolasi data, karena filter Tenant ada di server Tahap_1. Keterbatasannya: tanpa picker dan Field_Tenant, actor dengan lebih dari 1 Tenant memakai semua Tenant_Akses dan request create tanpa `tenant_id` dibalas 400 "Pilih tim.", dan personnel baru otomatis masuk TPS 1. Jika keterbatasan ini tidak bisa diterima, restore bookmark langkah 3 (data sesudah bookmark hilang, umumkan ke tim) |
