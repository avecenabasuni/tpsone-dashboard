# Rencana multi-tenant (belum dikerjakan)

> **Status: bahan spec.** Kebutuhan bisnis disepakati user dan Claude Code pada 2026-11-26, dan pertanyaan terbuka dijawab user pada 2026-11-27 (bagian "Keputusan user").
> Dokumen ini menjadi bahan spec `.kiro/specs/multi-tenant/` (mode Spec Kiro). **Kiro: jangan mengubah kode dari dokumen ini** sampai spec itu selesai dan user menyetujui tasks-nya.
> Urutan kerja: redesain laporan v1.2.0 lebih dulu. Multi-tenant dikerjakan sesudahnya.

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

## Keputusan user (2026-11-27)

Jawaban user atas pertanyaan terbuka di bawah, ditambah edge case yang dibahas bersama Claude Code. Bagian ini mengalahkan tabel pemetaan di atas jika ada yang bertentangan.

1. **Admin.** Semua personnel yang sekarang `is_admin` menjadi admin global. Admin tenant adalah peran baru di `tenant_members`, ditentukan admin global per tenant. Staff maupun manager boleh menjadi admin tenant.
2. **Customer dan sales bersama.** Semua anggota tenant tetap bisa menambah customer/sales (misalnya dari form project), seperti sekarang. Mengubah nama, menonaktifkan, dan merge hanya boleh admin global, karena efeknya terasa di semua tenant.
3. **Pindah tim.** Pindah tim berarti ganti produk yang dipegang. Caranya: keanggotaan di tenant lama dinonaktifkan, lalu orang yang sama (email sama, personnel sama) ditambahkan sebagai anggota tenant baru. Project, stage, dan aktivitas lamanya **tetap di tenant lama**. Project yang masih open dialihkan dulu ke anggota tenant lama lewat fitur ganti pemilik.
4. **Keanggotaan dinonaktifkan, bukan dihapus**, mengikuti pola `personnel.active` yang sudah ada. Data lama tetap utuh dan tetap terpakai untuk analitik (laporan bulan lalu, filter TPS). Anggota nonaktif tidak bisa dipilih untuk project atau aktivitas baru.
5. **Resign** tetap memakai mekanisme sekarang: personnel dinonaktifkan secara global (tidak bisa login, nama tetap di data lama). Sekalian, semua keanggotaannya dinonaktifkan.
6. **Sertifikasi melekat ke orang**, bukan ke tenant. `certifications` tidak diberi `tenant_id` (berubah dari tabel pemetaan di atas). Saat orang pindah tim, sertifikasinya ikut terlihat di tenant baru dan hilang dari tenant lama. Konsekuensinya, Rekap training tenant lama untuk bulan-bulan lalu ikut berubah. Ini diterima user. Perlu diputuskan saat design: sertifikasi manager yang aktif di beberapa tenant tampil di semua tenant tersebut.
7. **Tipe aktivitas bersama**, diatur admin global saja, supaya laporan lintas tenant rapi dan tidak tercampur.
8. **Audit log** tidak punya halaman di UI. Isinya hanya dibaca server, misalnya tool AI `recent_changes`. `audit_log` wajib mencatat `tenant_id` supaya `recent_changes` hanya melihat tenant aktif.
9. **Laporan lintas tenant.** Saat manager memilih beberapa tenant, KPI dan chart dijumlah gabungan, dan ada rincian per tenant di tabel atau breakdown supaya bisa dibandingkan.
10. **Tambah data saat beberapa tenant dipilih.** Form tambah (project, aktivitas, produk, dst.) menampilkan field "Tenant" wajib. Pilihan pemilik dan produk menyesuaikan tenant yang dipilih. Jika topbar hanya memuat satu tenant, field itu disembunyikan.
11. **Tenant saat login.** Pilihan tenant terakhir disimpan per user di server, jadi sama di laptop dan HP. Staff otomatis masuk ke satu-satunya tenant miliknya.
12. **Link ke data tenant lain.** Tidak ada kebutuhan berbagi link. Data dari tenant di luar pilihan topbar diperlakukan tidak ada (404), tanpa pindah tenant otomatis.
13. **Tenant bubar: arsip dan hapus permanen, dua-duanya ada.**
    - Arsip: tenant hilang dari topbar dan tidak bisa diisi, data utuh, bisa diaktifkan lagi oleh admin global.
    - Hapus permanen: hanya admin global, dengan **verifikasi berlapis**. Usulan Claude Code: hanya tenant yang sudah diarsip yang bisa dihapus, user mengetik ulang nama tenant, dialog menampilkan jumlah data yang akan terhapus (project, aktivitas, produk), lalu konfirmasi akhir. Tercatat di audit. Pemulihan hanya lewat point-in-time restore database. Saat ini D1 Time Travel paket Free = 7 hari (30 hari di Workers Paid).
    - Catatan platform (user, 2026-11-27): aplikasi masih di Cloudflare, tapi ada rencana pindah platform. Requirement ditulis netral ("pemulihan lewat backup/point-in-time restore database selama masa retensi platform"), dan angka retensi Cloudflare hanya dicatat sebagai kondisi sekarang. Saat pindah platform, sesuaikan angka retensi dan prosedur pemulihannya.

Default yang diambil Claude Code (belum ditanyakan, boleh dikoreksi user saat review requirements):
- Produk dengan nama sama di dua tenant boleh. Indeks unik `lower(name)` menjadi per tenant.
- Integrasi Google tetap per user, tidak terkait tenant.
- Anggaran AI (`ai_usage`) tetap per user secara global, bukan per tenant.
- Halaman Tim menampilkan anggota tenant aktif. Personnel tanpa keanggotaan aktif tetap bisa login, tapi melihat halaman "Belum terdaftar di tim mana pun".
- Pemilik project baru harus anggota aktif tenant project itu. Ganti pemilik juga hanya ke anggota tenant yang sama.

## Permintaan terpisah (bukan multi-tenant)

- 2026-11-27: field "Link bukti (opsional, https://)" di form aktivitas dihapus. Dikerjakan sebagai perubahan UI kecil tersendiri, setelah redesain v1.2.0 selesai.

## Pertanyaan terbuka (sudah dijawab di "Keputusan user")

1. **Tipe aktivitas** (`activity_types`): per tenant atau bersama?
2. **Siapa yang boleh menambah atau mengubah customer dan sales** yang dipakai bersama? Hanya admin global, atau admin tenant juga?
3. **Peran per tenant:** apakah staff bisa menjadi admin tenant, seperti `is_admin` sekarang? Apakah manager bisa menjadi admin tenant?
4. **Pindah tenant:** jika staff dipindah ke tenant lain, project lamanya ikut pindah atau tetap di tenant lama?
5. **Laporan lintas tenant:** saat manager memilih beberapa tenant, angka ditampilkan digabung, dipisah per tenant, atau keduanya?
6. **Produk dengan nama sama di dua tenant** (misalnya "Veeam"): boleh, karena masing-masing tenant punya daftar sendiri? Indeks unik `lower(name)` berubah menjadi per tenant.
7. **Integrasi Google** tetap per user, tidak terkait tenant?
8. **Audit log:** admin tenant bisa melihat audit tenant-nya saja?
