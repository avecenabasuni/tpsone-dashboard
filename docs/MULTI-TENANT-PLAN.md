# Rencana multi-tenant (belum dikerjakan)

> **Status: rencana, BELUM dijadwalkan.** Dokumen ini hanya mencatat kebutuhan bisnis yang disepakati user dan Claude Code pada 2026-11-26.
> **Kiro: jangan mengimplementasikan apa pun dari dokumen ini** sampai user membuat spec dan task khusus untuknya.
> Urutan kerja: perbaikan UI v1.1.2 (Funnel, form, panel AI) lebih dulu. Multi-tenant baru dikerjakan sesudahnya, sebagai spec sendiri.

## Latar belakang

Dashboard ini sekarang dipakai satu tim (TPS). Ke depan, tim lain juga mau memakainya. Setiap tim menjadi satu **tenant**, dengan data yang terpisah dan tidak tercampur.

## Kebutuhan bisnis

1. **Tenant dikelola admin global.** Admin global membuat tenant, mengganti namanya, dan menentukan anggotanya.
2. **Data saat ini menjadi tenant pertama**, dengan nama awal "TPS 1" yang bisa diganti.
3. **Data antar tenant terpisah.** Project, stage, aktivitas, sertifikasi, dan produk milik satu tenant tidak terlihat di tenant lain, kecuali oleh orang yang diberi akses lintas tenant.
4. **Keanggotaan:**
   - Staff hanya anggota **satu** tenant, karena staff tidak punya anak buah.
   - Manager bisa diberi akses ke **beberapa** tenant. Admin global menentukan tenant mana saja.
5. **Dua level admin:**
   - **Admin global** bisa semuanya: tenant, anggota, master data bersama, dan setting global.
   - **Admin tenant** mengelola isi tenant-nya sendiri, misalnya produk. Admin tenant **tidak bisa** mengubah divisi, ambang, kurs USD, atau setting AI.
6. **Data yang dipakai bersama semua tenant:** customer, sales, dan divisi sales.
7. **Data per tenant:** produk (tiap tenant mengatur produknya sendiri), project beserta stage, aktivitas, dan sertifikasi.
8. **Setting global** (diatur admin global saja): ambang Perlu diupdate/POC, kurs USD, dan model atau anggaran AI.
9. **Saran digabung jadi satu.** Anggota tenant mana pun bisa mengirim saran, dan semuanya masuk ke admin global.
10. **Tampilan lintas tenant untuk manager.** Manager bisa melihat satu tenant, beberapa tenant sekaligus (misalnya 2 dari 3), atau semua tenant yang menjadi aksesnya. Pilihan tenant ada di topbar.
11. **Asisten AI** hanya membaca data tenant yang sedang aktif. Asisten yang membaca semua tenant mungkin dibutuhkan nanti, tapi belum termasuk kebutuhan ini.
12. **Login tetap** dengan akun `@berca.co.id` dan allowlist personnel.

## Rekomendasi teknis (Claude Code, disetujui user)

- **Satu database D1**, dengan kolom `tenant_id` di tabel milik tenant. Database tidak dipecah per tenant, karena:
  - Database per tenant butuh binding baru di `wrangler.jsonc` dan deploy setiap ada tenant baru, jadi tenant tidak bisa dibuat dari UI.
  - Migrasi harus dijalankan ke setiap database.
  - Tampilan lintas tenant untuk manager jadi query ke banyak database.
  - Batas 500 MB per database masih jauh dari cukup untuk beberapa tim.
- **Risiko utama: data bocor antar tenant** jika ada query yang lupa difilter. Mitigasinya:
  - Tenant aktif dan daftar tenant yang boleh diakses dibawa di `ServiceCtx`.
  - Filter tenant diterapkan lewat helper bersama, bukan ditulis ulang di setiap service.
  - Ada test khusus yang memastikan user tenant A tidak bisa membaca atau mengubah data tenant B (404/403).

### Pemetaan awal tabel (perlu dikonfirmasi saat menyusun spec)

| Kategori                    | Tabel                                                                                                                                                |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Per tenant (`tenant_id`)    | `products`, `personnel_products`, `projects`, `project_products`, `project_stages`, `activities`, `evidence`, `certifications`                       |
| Bersama (tanpa `tenant_id`) | `customers`, `sales_people`, `sales_divisions`                                                                                                       |
| Global                      | `app_settings` (ambang, kurs, AI), `suggestions` (digabung, sebaiknya tetap mencatat tenant pengirim)                                                |
| Perlu diputuskan            | `activity_types`, `audit_log` (sebaiknya mencatat `tenant_id`), `chat_threads`/`chat_messages`/`ai_usage` (milik user, tapi konteksnya tenant aktif) |
| Baru                        | `tenants`, `tenant_members` (personnel, tenant, peran di tenant)                                                                                     |

## Pertanyaan terbuka (dijawab saat menyusun spec)

1. **Tipe aktivitas** (`activity_types`): per tenant atau bersama?
2. **Siapa yang boleh menambah atau mengubah customer dan sales** yang dipakai bersama? Hanya admin global, atau admin tenant juga?
3. **Peran per tenant:** apakah staff bisa menjadi admin tenant, seperti `is_admin` sekarang? Apakah manager bisa menjadi admin tenant?
4. **Pindah tenant:** jika staff dipindah ke tenant lain, project lamanya ikut pindah atau tetap di tenant lama?
5. **Laporan lintas tenant:** saat manager memilih beberapa tenant, angka ditampilkan digabung, dipisah per tenant, atau keduanya?
6. **Produk dengan nama sama di dua tenant** (misalnya "Veeam"): boleh, karena masing-masing tenant punya daftar sendiri? Indeks unik `lower(name)` berubah menjadi per tenant.
7. **Integrasi Google** tetap per user, tidak terkait tenant?
8. **Audit log:** admin tenant bisa melihat audit tenant-nya saja?
