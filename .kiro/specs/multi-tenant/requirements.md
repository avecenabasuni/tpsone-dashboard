# Requirements Document

## Introduction

TPS One Dashboard saat ini dipakai satu tim (TPS). Tim lain di Berca juga akan memakainya. Fitur multi-tenant menjadikan setiap tim satu Tenant dengan data yang terpisah, tanpa memecah database: satu D1 dengan kolom `tenant_id` di tabel milik Tenant.

Sumber kebutuhan:

- `docs/MULTI-TENANT-PLAN.md`: 12 kebutuhan bisnis dan 13 keputusan user (2026-11-27). Bagian "Keputusan user" mengalahkan tabel pemetaan awal di dokumen itu.
- Konfirmasi user saat menyusun requirements ini (bagian "Keputusan tambahan" di bawah).
- Spec induk `.kiro/specs/tpsone-dashboard/` (requirements.md dan design.md). Requirement induk tetap berlaku, kecuali yang diubah di dokumen ini. Rujukan ke requirement induk ditulis "Req induk N.M".

Keputusan tambahan (dikonfirmasi user saat menyusun dokumen ini):

| No  | Topik                                  | Keputusan                                                                                                                                                                  |
| --- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Nama produk                            | Nama produk unik per Tenant (tanpa membedakan huruf besar/kecil). Dua Tenant boleh punya produk bernama sama.                                                               |
| D2  | Integrasi Google                       | Tetap per user, tidak terkait Tenant.                                                                                                                                       |
| D3  | Anggaran AI                            | `ai_usage` dan `ai_daily_limit` tetap per user secara global.                                                                                                               |
| D4  | Tanpa keanggotaan aktif                | Personnel aktif tetap bisa login, tetapi hanya melihat halaman "Belum terdaftar di tim mana pun". Halaman Tim menampilkan anggota Tenant yang dipilih.                     |
| D5  | Pemilik project                        | Pemilik project baru dan pemilik pengganti harus Anggota aktif Tenant project itu.                                                                                         |
| E1  | Akses Admin Global                     | Admin Global bisa memilih semua Tenant aktif di topbar. Keanggotaannya tetap mengikuti role (Admin Global ber-role `staff` tetap Anggota satu Tenant).                     |
| E2  | Hak Admin Tenant                       | Admin Tenant setara manager di Tenant itu: kelola produk, penugasan produk, dan semua data bisnis Tenant itu.                                                              |
| E3  | Tipe aktivitas                         | Hanya Admin Global yang menambah tipe aktivitas. Anggota lain hanya memilih dari daftar.                                                                                   |
| E4  | Produk di sertifikasi                  | Pilihan produk baru berasal dari Tenant tempat pemilik sertifikasi menjadi Anggota aktif. Produk lama tetap tampil. Produk dari Tenant yang dihapus permanen dikosongkan. |
| E5  | Penugasan produk saat pindah tim       | Dilepas otomatis saat keanggotaan dinonaktifkan. Keanggotaan staff baru wajib disertai minimal 1 produk aktif Tenant itu.                                                  |
| E6  | Thread chat                            | Tetap milik user, tidak terikat Tenant.                                                                                                                                    |
| E7  | Tenant yang dibaca AI                  | Semua Tenant di Pilihan Tenant saat giliran chat berjalan.                                                                                                                 |
| E8  | Kalender staff untuk manager           | Hanya Anggota aktif Tenant di Pilihan Tenant.                                                                                                                              |
| E9  | Tenant pengirim saran                  | Daftar Tenant di Pilihan Tenant pengirim saat mengirim.                                                                                                                    |
| E10 | Data yang ikut terhapus permanen       | Keanggotaan dan `audit_log` Tenant itu ikut terhapus. Satu entri audit penghapusan tetap disimpan.                                                                         |
| E11 | Tenant diarsip                         | Anggota yang tidak punya Tenant aktif lain diperlakukan sama dengan D4.                                                                                                    |
| E12 | Pemulihan Tenant yang dihapus permanen | Lewat D1 Time Travel sesuai paket aktif: 7 hari di Free, 30 hari di Workers Paid.                                                                                          |
| E13 | Keanggotaan saat Tenant diarsip        | Status keanggotaan tidak diubah saat arsip. Keanggotaan di Tenant diarsip tidak memberi akses dan tidak dihitung untuk aturan staff satu Tenant.                           |
| E14 | Mengaktifkan kembali Tenant diarsip    | Selalu boleh, tidak pernah ditolak. Keanggotaan staff yang sudah aktif di Tenant aktif lain dinonaktifkan di Tenant ini, bukan ikut aktif kembali, dengan langkah yang sama dengan E5 (penugasan produk dilepas dan dicatat di audit). Dialog konfirmasi menampilkan jumlah project open per orang yang pemiliknya akan menjadi Anggota nonaktif, hanya sebagai informasi untuk ganti pemilik sesudahnya. |
| E15 | Sertifikasi personnel nonaktif         | Sertifikasi personnel nonaktif (resign) tetap tampil di laporan, di Tenant keanggotaan terakhirnya (`updated_at` terbaru, seri dipecah dengan `tenant_id`). Migrasi 0018 memasukkan semua personnel ke "TPS 1": personnel aktif sebagai keanggotaan aktif, personnel nonaktif sebagai keanggotaan nonaktif. Rekap training sebelum dan sesudah migrasi harus sama. |
| E16 | Rilis dua tahap                        | Tahap 1 (v1.3.0): schema, migrasi 0018, scope Tenant di session, helper filter Tenant, policy per Tenant, filter di semua service, `tenant_id` di audit, test anti bocor, dan test migrasi. UI hanya menampilkan nama Tenant di topbar sebagai label, tanpa picker dan tanpa halaman kelola Tenant. Dengan satu Tenant, perilaku aplikasi sama dengan sekarang. Tahap 2 (v1.4.0): Settings > Tim, Topbar_Tenant_Picker multi-pilih, Field_Tenant, kolom Tim, laporan lintas Tenant, dan Halaman_Belum_Terdaftar. Setiap tahap bisa di-deploy sendiri dengan test hijau. |

Pemetaan tabel (hasil keputusan user, mengalahkan tabel awal di `docs/MULTI-TENANT-PLAN.md`):

| Kategori               | Tabel                                                                                                                         |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Data Per Tenant        | `products`, `personnel_products`, `projects`, `project_products`, `project_stages`, `activities`, `evidence`                  |
| Data Bersama           | `customers`, `sales_people`, `sales_divisions`, `activity_types`                                                              |
| Melekat ke orang       | `certifications`, `chat_threads`, `chat_messages`, `ai_usage`, token Google                                                   |
| Global                 | `app_settings`, `suggestions` (mencatat Tenant pengirim)                                                                      |
| Global dengan tenant   | `audit_log` (mencatat `tenant_id`)                                                                                            |
| Baru                   | Tabel Tenant, tabel keanggotaan Tenant, dan Pilihan Tenant terakhir per user (bentuk penyimpanan diputuskan di design)        |

Di luar scope spec ini: halaman UI audit log, penghapusan field "Link bukti" di form aktivitas, asisten AI yang membaca semua Tenant tanpa dipilih, berbagi link lintas Tenant, dan fitur ubah nama atau hapus tipe aktivitas.

Hal yang sengaja diserahkan ke design: tampilan sertifikasi manager yang menjadi Anggota aktif di beberapa Tenant (keputusan user 6), bentuk kolom dan indeks, urutan migrasi, cara Pilihan Tenant dikirim ke API, dan bentuk endpoint pratinjau aktifkan kembali Tenant (Requirement 16.6).

## Glossary

- **System**: aplikasi TPS One Dashboard (React SPA dan Worker Hono) beserta database D1-nya.
- **Actor**: pengguna yang sedang login.
- **Tenant**: satu tim pengguna dashboard dengan data terpisah. Tenant berstatus aktif atau diarsip.
- **Tenant_Pertama**: Tenant hasil migrasi yang menampung semua data sebelum fitur ini, dengan nama awal "TPS 1".
- **Anggota**: personnel yang punya keanggotaan di sebuah Tenant. Keanggotaan berstatus aktif atau nonaktif dan tidak pernah dihapus, kecuali saat Tenant dihapus permanen.
- **Admin_Global**: personnel dengan `is_admin` = true. Mengelola Tenant, Anggota, Data_Bersama, dan Setting_Global.
- **Admin_Tenant**: Anggota aktif yang diberi peran admin di satu Tenant oleh Admin_Global. Bisa ber-role `staff` atau `manager`.
- **Tenant_Akses**: daftar Tenant aktif yang boleh dipilih Actor. Untuk Admin_Global: semua Tenant aktif. Untuk personnel lain: Tenant aktif tempat Actor menjadi Anggota aktif.
- **Pilihan_Tenant**: himpunan Tenant yang sedang dipilih Actor di topbar, selalu bagian dari Tenant_Akses, berisi minimal 1 Tenant.
- **Data_Per_Tenant**: data yang dimiliki tepat satu Tenant: produk, penugasan produk, project beserta produk dan stage-nya, aktivitas, dan evidence.
- **Data_Bersama**: data yang dipakai semua Tenant: customer, sales, sales division, dan tipe aktivitas.
- **Setting_Global**: `app_settings` yang berlaku untuk semua Tenant: `stale_days`, `poc_warn_days`, kurs USD, model AI, dan anggaran AI.
- **Topbar_Tenant_Picker**: kontrol di topbar untuk memilih satu, beberapa, atau semua Tenant di Tenant_Akses.
- **Field_Tenant**: field "Tenant" wajib di form tambah data yang tampil saat Pilihan_Tenant berisi lebih dari 1 Tenant.
- **Halaman_Belum_Terdaftar**: halaman "Belum terdaftar di tim mana pun" untuk personnel aktif tanpa Tenant_Akses.
- **Asisten_AI**: AI chat dan tools-nya (Req induk 11, 12, 13).
- **Keanggotaan_Terakhir**: keanggotaan personnel dengan `updated_at` terbaru. Jika ada beberapa keanggotaan dengan `updated_at` sama, yang dipakai adalah keanggotaan dengan `tenant_id` terkecil.
- **Rekap_Training**: rekap training dan sertifikasi di Management View dan halaman Sertifikasi (Req induk 9 dan 10).
- **Tahap_1**: rilis v1.3.0 berisi pemisahan data per Tenant di server dengan UI satu Tenant (Requirement 19.5 sampai 19.8).
- **Tahap_2**: rilis v1.4.0 berisi UI pengelolaan dan pemilihan banyak Tenant (Requirement 19.9).

## Requirements

### Requirement 1: Pengelolaan tenant

**User Story:** Sebagai Admin_Global, saya ingin membuat dan mengganti nama Tenant, sehingga setiap tim yang memakai dashboard punya ruang data sendiri.

#### Acceptance Criteria

1. WHEN Admin_Global membuat Tenant dengan nama 1 sampai 60 karakter, THE System SHALL menyimpan Tenant berstatus aktif dan mencatatnya di `audit_log`.
2. WHEN Admin_Global mengganti nama Tenant, THE System SHALL menyimpan nama baru dan mencatat nama lama dan nama baru di `audit_log`.
3. IF nama Tenant baru sama dengan nama Tenant lain (tanpa membedakan huruf besar/kecil), THEN THE System SHALL menolak penyimpanan dengan status 409.
4. IF Actor bukan Admin_Global mencoba membuat, mengganti nama, mengarsip, mengaktifkan kembali, atau menghapus Tenant, THEN THE System SHALL membalas 403 tanpa mengubah data.
5. WHEN Admin_Global membuka halaman pengelolaan Tenant, THE System SHALL menampilkan semua Tenant (aktif dan diarsip) beserta status dan jumlah Anggota aktif.

### Requirement 2: Keanggotaan tenant

**User Story:** Sebagai Admin_Global, saya ingin menentukan siapa Anggota setiap Tenant dan siapa Admin_Tenant-nya, sehingga akses data mengikuti struktur tim.

#### Acceptance Criteria

1. WHEN Admin_Global menambahkan personnel aktif ke Tenant aktif, THE System SHALL menyimpan keanggotaan berstatus aktif dan mencatatnya di `audit_log`.
2. IF Admin_Global menambahkan personnel ber-role `staff` ke Tenant ketika personnel tersebut sudah punya keanggotaan aktif di Tenant aktif lain, THEN THE System SHALL menolak penambahan dengan status 409 dan menyebut nama Tenant lama.
3. THE System SHALL mengizinkan personnel ber-role `manager` menjadi Anggota aktif di lebih dari satu Tenant.
4. IF Admin_Global mengubah role personnel menjadi `staff` ketika personnel tersebut punya keanggotaan aktif di lebih dari satu Tenant, THEN THE System SHALL menolak perubahan dengan status 409.
5. WHEN Admin_Global menambahkan personnel ber-role `staff` ke Tenant, THE System SHALL mewajibkan minimal 1 produk aktif milik Tenant tersebut dan menyimpan keanggotaan beserta penugasan produknya dalam satu `db.batch()`.
6. WHEN Admin_Global memberi atau mencabut peran Admin_Tenant pada Anggota aktif, THE System SHALL menyimpan perubahan dan mencatatnya di `audit_log`.
7. WHEN Admin_Global menonaktifkan keanggotaan, THE System SHALL mengubah status keanggotaan menjadi nonaktif, mencabut peran Admin_Tenant di keanggotaan itu, melepas semua penugasan produk personnel tersebut di Tenant itu, dan mencatat audit dalam satu `db.batch()`.
8. WHEN keanggotaan dinonaktifkan, THE System SHALL mempertahankan semua project, stage, aktivitas, dan evidence milik personnel tersebut di Tenant itu.
9. WHILE keanggotaan berstatus nonaktif, THE System SHALL tetap menampilkan nama personnel tersebut pada data lama, laporan periode lalu, dan filter TPS Tenant itu.
10. IF request membuat project, mengganti pemilik project, atau mencatat aktivitas dengan personnel yang bukan Anggota aktif Tenant data tersebut, THEN THE System SHALL menolak request dengan status 400.
11. WHEN Admin_Global mengaktifkan kembali keanggotaan nonaktif, THE System SHALL menerapkan aturan kriteria 2 dan kriteria 5 sebelum menyimpan.
12. THE System SHALL mengizinkan hanya Admin_Global yang menambah, mengaktifkan, dan menonaktifkan keanggotaan, serta memberi dan mencabut peran Admin_Tenant.

### Requirement 3: Pemisahan data per tenant

**User Story:** Sebagai anggota sebuah tim, saya ingin data tim saya tidak terlihat atau terubah oleh tim lain, sehingga data tiap tim tetap terpisah dan rahasia.

#### Acceptance Criteria

1. THE System SHALL mencatat tepat satu Tenant pemilik untuk setiap baris Data_Per_Tenant.
2. WHEN Actor membaca daftar, detail, rekap, atau hasil pencarian Data_Per_Tenant, THE System SHALL hanya mengembalikan data milik Tenant di Pilihan_Tenant.
3. IF Actor membaca, mengubah, atau menghapus Data_Per_Tenant milik Tenant di luar Pilihan_Tenant, THEN THE System SHALL membalas 404 tanpa mengungkap keberadaan data tersebut dan tanpa mengubah data.
4. IF request mengirim Pilihan_Tenant yang berisi Tenant di luar Tenant_Akses Actor, THEN THE System SHALL membalas 403 tanpa membaca atau mengubah data.
5. WHEN Data_Per_Tenant baru dibuat, THE System SHALL menetapkan Tenant pemilik yang sama untuk data dan relasinya (project dengan produk dan stage-nya, aktivitas dengan evidence-nya).
6. IF request menautkan Data_Per_Tenant ke Data_Per_Tenant milik Tenant lain (contoh: produk Tenant B ke project Tenant A), THEN THE System SHALL menolak request dengan status 400.
7. WHEN Actor membuka Data_Bersama yang menampilkan relasi ke Data_Per_Tenant (contoh: jumlah project per customer), THE System SHALL hanya menghitung dan menampilkan relasi dari Tenant di Pilihan_Tenant.
8. WHEN Actor membuka link ke Data_Per_Tenant milik Tenant di luar Pilihan_Tenant, THE System SHALL menampilkan halaman "tidak ditemukan" tanpa mengganti Pilihan_Tenant secara otomatis.
9. THE System SHALL memiliki test otomatis untuk setiap service yang membaca atau menulis Data_Per_Tenant, yang membuktikan Actor di Tenant A menerima 404 atau 403 saat membaca, mengubah, atau menghapus data Tenant B.

### Requirement 4: Peran dan otorisasi per tenant

**User Story:** Sebagai Admin_Global, saya ingin hak akses ditegakkan per Tenant di server, sehingga setiap orang hanya mengelola data yang menjadi tanggung jawabnya.

#### Acceptance Criteria

1. THE System SHALL mengizinkan setiap Anggota aktif membaca semua Data_Per_Tenant Tenant tempat Anggota tersebut aktif, sesuai Req induk 2.4.
2. WHEN staff yang bukan Admin_Tenant dan bukan Admin_Global membuat, mengubah, atau menghapus project, stage, aktivitas, atau sertifikasi, THE System SHALL hanya mengizinkannya untuk data milik staff tersebut.
3. WHEN manager membuat, mengubah, atau menghapus Data_Per_Tenant, THE System SHALL mengizinkannya untuk data milik siapa pun di Tenant tempat manager tersebut menjadi Anggota aktif.
4. WHEN Admin_Tenant membuat, mengubah, atau menghapus Data_Per_Tenant, mengelola produk, atau mengatur penugasan produk, THE System SHALL mengizinkannya untuk data milik siapa pun di Tenant tempat Actor menjadi Admin_Tenant.
5. IF Admin_Tenant yang bukan Admin_Global mencoba mengelola Tenant, keanggotaan, personnel, rename atau merge customer/sales, sales division, tipe aktivitas, atau Setting_Global, THEN THE System SHALL membalas 403 tanpa mengubah data.
6. THE System SHALL memberi Admin_Global semua hak manager dan Admin_Tenant di setiap Tenant aktif, ditambah pengelolaan Tenant, keanggotaan, personnel, Data_Bersama, saran, dan Setting_Global.
7. THE System SHALL menetapkan semua keputusan izin di `worker/policy.ts`, dengan masukan Actor, peran Actor di Tenant pemilik data, dan Tenant pemilik data.
8. WHEN UI membaca izin Actor dari `/api/me`, THE System SHALL mengembalikan Tenant_Akses beserta peran Actor di setiap Tenant (Anggota atau Admin_Tenant), dan UI menyembunyikan aksi yang tidak diizinkan.
9. WHEN tool tulis Asisten_AI dieksekusi setelah approval, THE System SHALL memeriksa izin per Tenant memakai Actor dan Pilihan_Tenant dari session, bukan nilai yang dikirim AI.
10. WHERE personnel ber-role `staff` memiliki `is_admin` = true, THE System SHALL memperlakukannya sebagai Anggota satu Tenant untuk laporan dan kepemilikan project, sambil memberinya Tenant_Akses semua Tenant aktif.

### Requirement 5: Data bersama

**User Story:** Sebagai anggota Tenant, saya ingin memakai customer, sales, divisi, dan tipe aktivitas yang sama dengan tim lain, sehingga laporan lintas tim konsisten dan data tidak dobel.

#### Acceptance Criteria

1. THE System SHALL menampilkan customer, sales, sales division, dan tipe aktivitas yang sama di semua Tenant.
2. WHEN Anggota aktif mencari atau menambah customer atau sales lewat combobox "cari atau tambah baru", THE System SHALL menerapkan aturan find-or-create Req induk 4.4 sampai 4.8 terhadap seluruh data customer dan sales, tanpa memandang Tenant.
3. THE System SHALL mengizinkan hanya Admin_Global yang me-rename dan me-merge customer atau sales.
4. WHEN Admin_Global me-merge customer atau sales, THE System SHALL memindahkan relasi dari semua Tenant ke entri tujuan dan mencatat audit dalam satu `db.batch()`.
5. THE System SHALL mengizinkan hanya Admin_Global yang mengelola sales division.
6. THE System SHALL mengizinkan hanya Admin_Global yang menambah tipe aktivitas.
7. WHILE Actor bukan Admin_Global, THE System SHALL menampilkan combobox tipe aktivitas di form aktivitas berisi pilihan dari daftar yang ada, tanpa opsi "Tambah baru".
8. IF Actor bukan Admin_Global mengirim request pembuatan tipe aktivitas, THEN THE System SHALL membalas 403 tanpa mengubah data.

### Requirement 6: Produk dan penugasan produk per tenant

**User Story:** Sebagai Admin_Tenant atau manager, saya ingin mengatur daftar produk tim saya sendiri, sehingga produk tiap tim tidak tercampur.

#### Acceptance Criteria

1. THE System SHALL menyimpan setiap produk sebagai milik tepat satu Tenant.
2. IF produk baru atau hasil rename memiliki nama yang sama (tanpa membedakan huruf besar/kecil) dengan produk lain di Tenant yang sama, THEN THE System SHALL menolak penyimpanan dengan status 409.
3. WHEN produk baru memiliki nama yang sama dengan produk di Tenant lain, THE System SHALL menyimpan produk tersebut.
4. WHEN pengguna yang berwenang menugaskan produk ke staff, THE System SHALL hanya menerima produk aktif milik Tenant tempat staff tersebut menjadi Anggota aktif.
5. WHILE staff menjadi Anggota aktif sebuah Tenant, THE System SHALL menerapkan aturan minimal 1 produk aktif (Req induk 3.2 dan 4.12) terhadap produk Tenant tersebut.
6. WHEN form project menampilkan pilihan produk, THE System SHALL hanya menampilkan produk aktif milik Tenant project yang sedang dipegang pemilik project, dengan pengecualian produk lama sesuai Req induk 5.6.
7. WHEN pengguna yang berwenang menghapus produk, THE System SHALL menerapkan aturan Req induk 4.11 dengan memeriksa pemakaian produk di penugasan, project, dan sertifikasi.

### Requirement 7: Project, stage, dan aktivitas per tenant

**User Story:** Sebagai manager dengan beberapa Tenant, saya ingin setiap project dan aktivitas baru tercatat di Tenant yang benar, sehingga laporan tiap tim akurat.

#### Acceptance Criteria

1. WHEN Actor membuat project atau aktivitas, THE System SHALL menyimpannya di Tenant yang dipilih dari Pilihan_Tenant.
2. WHILE Pilihan_Tenant berisi lebih dari 1 Tenant, THE System SHALL menampilkan Field_Tenant wajib di form tambah project, aktivitas, dan produk, dengan pilihan terbatas pada Tenant di Pilihan_Tenant tempat Actor berhak menambah data.
3. WHILE Pilihan_Tenant berisi tepat 1 Tenant, THE System SHALL menyembunyikan Field_Tenant dan memakai Tenant tersebut.
4. WHEN pengguna memilih nilai Field_Tenant, THE System SHALL membatasi pilihan pemilik, personnel, dan produk di form ke Anggota aktif dan produk aktif Tenant terpilih.
5. IF request pembuatan data tidak menyebut Tenant ketika Pilihan_Tenant berisi lebih dari 1 Tenant, atau menyebut Tenant di luar Pilihan_Tenant, THEN THE System SHALL menolak request dengan status 400.
6. WHEN manager atau Admin_Tenant mengganti pemilik project, THE System SHALL hanya menerima Anggota aktif ber-role `staff` dari Tenant project tersebut.
7. THE System SHALL mempertahankan Tenant pemilik project, stage, aktivitas, dan evidence ketika data tersebut diubah.
8. WHEN stage ditambah, diubah, atau dihapus, THE System SHALL memakai Tenant pemilik project untuk otorisasi dan audit.

### Requirement 8: Sertifikasi melekat ke orang

**User Story:** Sebagai staff yang pindah tim, saya ingin riwayat training dan sertifikasi saya ikut ke tim baru, sehingga kompetensi saya tetap terlihat oleh atasan yang sekarang.

#### Acceptance Criteria

1. THE System SHALL menyimpan training dan sertifikasi sebagai milik personnel, tanpa Tenant pemilik.
2. WHEN Actor membuka daftar sertifikasi, Rekap_Training, atau panel "Perlu perhatian" sertifikasi, THE System SHALL menampilkan sertifikasi yang pemiliknya memenuhi salah satu syarat: personnel aktif yang menjadi Anggota aktif minimal satu Tenant di Pilihan_Tenant, atau personnel nonaktif yang Keanggotaan_Terakhir-nya berada di Tenant di Pilihan_Tenant.
3. WHEN personnel aktif pindah tim, THE System SHALL menampilkan sertifikasinya di Tenant baru dan menyembunyikannya dari Tenant lama, termasuk pada Rekap_Training bulan-bulan lalu Tenant lama.
4. IF Actor membaca atau mengubah sertifikasi yang tidak terlihat menurut kriteria 2, THEN THE System SHALL membalas 404 tanpa mengubah data.
5. WHEN pengguna membuat atau mengubah sertifikasi, THE System SHALL hanya menerima produk aktif milik Tenant tempat pemilik sertifikasi menjadi Anggota aktif.
6. WHEN sertifikasi lama berisi produk dari Tenant lain, THE System SHALL tetap menampilkan nama produk tersebut dan mengizinkan produk itu dipertahankan saat sertifikasi diedit.
7. WHEN pengguna mengisi penerbit, THE System SHALL menyarankan nilai penerbit dari sertifikasi yang terlihat oleh Actor.
8. WHEN personnel dinonaktifkan (resign), THE System SHALL tetap menampilkan sertifikasinya di daftar sertifikasi dan Rekap_Training Tenant Keanggotaan_Terakhir-nya, sesuai perilaku laporan Req induk untuk personnel nonaktif yang punya data di periode laporan.
9. WHEN personnel pindah tim lalu dinonaktifkan (resign), THE System SHALL menampilkan sertifikasinya di Tenant tujuan pindah sebagai Tenant Keanggotaan_Terakhir, dan menyembunyikannya dari Tenant asal.
10. FOR ALL Pilihan_Tenant, THE System SHALL menampilkan setiap sertifikasi paling banyak satu kali di daftar sertifikasi dan Rekap_Training, termasuk ketika pemiliknya menjadi Anggota aktif beberapa Tenant terpilih.
11. FOR ALL dataset yang berisi personnel aktif dan personnel nonaktif yang memiliki sertifikasi, THE System SHALL menghasilkan angka Rekap_Training Tenant_Pertama sesudah migrasi 0018 yang sama dengan angka Rekap_Training sebelum migrasi 0018.

### Requirement 9: Pemilih tenant dan tenant saat login

**User Story:** Sebagai manager, saya ingin memilih satu, beberapa, atau semua tim saya di topbar, sehingga saya bisa melihat dan membandingkan tim tanpa berganti akun.

#### Acceptance Criteria

1. WHILE Tenant_Akses Actor berisi lebih dari 1 Tenant, THE System SHALL menampilkan Topbar_Tenant_Picker yang bisa memilih satu Tenant, beberapa Tenant, atau semua Tenant di Tenant_Akses.
2. WHILE Tenant_Akses Actor berisi tepat 1 Tenant, THE System SHALL memakai Tenant tersebut sebagai Pilihan_Tenant dan menampilkan nama Tenant di topbar tanpa pilihan lain.
3. WHEN Actor mengubah Pilihan_Tenant, THE System SHALL menyimpan Pilihan_Tenant terakhir per user di server dan memuat ulang data halaman sesuai pilihan baru.
4. WHEN Actor login atau membuka aplikasi di perangkat lain, THE System SHALL memakai Pilihan_Tenant terakhir yang tersimpan, dikurangi Tenant yang sudah tidak ada di Tenant_Akses.
5. IF Pilihan_Tenant tersimpan kosong setelah dikurangi Tenant yang tidak lagi diakses, THEN THE System SHALL memakai semua Tenant di Tenant_Akses sebagai Pilihan_Tenant.
6. WHEN personnel aktif tanpa Tenant_Akses login, THE System SHALL menampilkan Halaman_Belum_Terdaftar dan membalas 403 untuk setiap request Data_Per_Tenant, sertifikasi, laporan, dan chat.
7. THE System SHALL tetap menerapkan aturan login Req induk 1 (akun `@berca.co.id` terverifikasi dan terdaftar aktif di `personnel`) tanpa syarat keanggotaan Tenant.
8. WHEN Actor membuka halaman Tim, THE System SHALL menampilkan Anggota aktif Tenant di Pilihan_Tenant beserta Tenant, jabatan, peran Admin_Tenant, dan produk yang dipegang.

### Requirement 10: Laporan lintas tenant

**User Story:** Sebagai manager dengan beberapa tim, saya ingin melihat angka gabungan sekaligus rincian per tim, sehingga saya bisa memantau total dan membandingkan antar tim.

#### Acceptance Criteria

1. WHEN Actor membuka Management View, THE System SHALL menghitung KPI, funnel chart, grafik produktivitas, Rekap_Training, dan panel "Perlu perhatian" dari data Tenant di Pilihan_Tenant saja, dengan sertifikasi yang terlihat menurut Requirement 8.2.
2. WHILE Pilihan_Tenant berisi lebih dari 1 Tenant, THE System SHALL menampilkan KPI dan chart sebagai jumlah gabungan semua Tenant terpilih.
3. WHILE Pilihan_Tenant berisi lebih dari 1 Tenant, THE System SHALL menampilkan rincian per Tenant untuk KPI utama (Projects Handled, Close Won, Close Lost, POC, Pipeline, Win Rate) beserta kolom Tenant di tabel breakdown per TPS.
4. FOR ALL Pilihan_Tenant dengan lebih dari 1 Tenant, THE System SHALL menghasilkan nilai gabungan setiap KPI hitungan dan Pipeline yang sama dengan jumlah nilai KPI tersebut per Tenant.
5. WHEN Asisten_AI menjawab pertanyaan rekap, THE System SHALL memakai service dan Pilihan_Tenant yang sama dengan dashboard, sehingga angka dashboard dan jawaban AI identik.
6. WHEN staff membuka Dashboard Saya, THE System SHALL menampilkan metrik dirinya dari Tenant tempat staff tersebut menjadi Anggota aktif.

### Requirement 11: Setting global

**User Story:** Sebagai Admin_Global, saya ingin ambang, kurs, dan setting AI berlaku untuk semua tim, sehingga definisi metrik dan biaya AI seragam.

#### Acceptance Criteria

1. THE System SHALL menerapkan `stale_days`, `poc_warn_days`, kurs USD, model AI, `ai_daily_limit`, dan setting AI lain yang sama di semua Tenant.
2. THE System SHALL mengizinkan hanya Admin_Global yang mengubah Setting_Global.
3. THE System SHALL menghitung pemakaian dan batas harian AI per user secara global, tanpa memandang Tenant.

### Requirement 12: Asisten AI dan integrasi Google per tenant

**User Story:** Sebagai manager, saya ingin AI hanya membaca data tim yang sedang saya pilih, sehingga jawaban AI tidak membocorkan data tim lain.

#### Acceptance Criteria

1. WHEN giliran chat berjalan, THE System SHALL membatasi semua tools database Asisten_AI ke Data_Per_Tenant dan sertifikasi Tenant di Pilihan_Tenant saat giliran dimulai.
2. WHEN System menyusun system prompt, THE System SHALL hanya mencantumkan Anggota aktif Tenant di Pilihan_Tenant beserta nama Tenant terpilih.
3. IF tool Asisten_AI menerima ID data milik Tenant di luar Pilihan_Tenant, THEN THE System SHALL mengembalikan hasil "tidak ditemukan" ke AI tanpa mengungkap data tersebut.
4. WHEN tool tulis Asisten_AI menyimpan data setelah approval, THE System SHALL menyimpannya di Tenant pemilik project yang dituju, yang harus berada di Pilihan_Tenant.
5. THE System SHALL menyimpan thread dan pesan chat sebagai milik user tanpa Tenant, dan tetap hanya bisa dibuka pemiliknya.
6. THE System SHALL menyimpan koneksi Google per user, dan satu koneksi berlaku di semua Tenant.
7. WHILE Actor ber-role `manager`, THE System SHALL mengizinkan pembacaan kalender dan filter mailbox hanya untuk target email Anggota aktif Tenant di Pilihan_Tenant, selain email Actor sendiri.
8. IF target email kalender atau mailbox bukan Anggota aktif Tenant di Pilihan_Tenant dan bukan email Actor, THEN THE System SHALL menolak permintaan tanpa memanggil Google API.

### Requirement 13: Audit log dan recent changes

**User Story:** Sebagai Admin_Global, saya ingin setiap perubahan tercatat bersama Tenant-nya, sehingga riwayat perubahan bisa dibatasi per tim.

#### Acceptance Criteria

1. WHEN Data_Per_Tenant ditulis (create, update, delete, merge), THE System SHALL mencatat `audit_log` berisi Tenant pemilik data, selain field Req induk 14.1, dalam `db.batch()` yang sama.
2. WHEN data tanpa Tenant pemilik ditulis (Data_Bersama, personnel, Tenant, keanggotaan, sertifikasi, saran, Setting_Global), THE System SHALL mencatat `audit_log` dengan Tenant terkait jika ada, atau tanpa Tenant jika perubahan berlaku global.
3. WHEN tool `recent_changes` dipanggil, THE System SHALL hanya menghitung entri `audit_log` milik Tenant di Pilihan_Tenant.
4. THE System SHALL menyediakan isi `audit_log` hanya untuk proses server, tanpa halaman UI.

### Requirement 14: Kotak saran gabungan

**User Story:** Sebagai Admin_Global, saya ingin semua saran dari tim mana pun masuk ke satu daftar beserta asal timnya, sehingga saya bisa menindaklanjuti dengan konteks yang jelas.

#### Acceptance Criteria

1. THE System SHALL mengizinkan setiap personnel aktif dengan Tenant_Akses mengirim saran.
2. WHEN saran dikirim, THE System SHALL mencatat daftar Tenant di Pilihan_Tenant pengirim saat itu bersama saran.
3. THE System SHALL menampilkan semua saran dari semua Tenant dalam satu daftar yang hanya bisa dibuka Admin_Global, dengan kolom Tenant pengirim.
4. IF Actor bukan Admin_Global membuka daftar saran atau mengubah status saran, THEN THE System SHALL membalas 403.

### Requirement 15: Pindah tim dan resign

**User Story:** Sebagai Admin_Global, saya ingin memindahkan staff ke tim lain atau menonaktifkan staff yang resign tanpa merusak data lama, sehingga laporan historis tetap benar.

#### Acceptance Criteria

1. WHEN Admin_Global memindahkan personnel ke tim lain, THE System SHALL menjalankan dua langkah: menonaktifkan keanggotaan di Tenant lama (Requirement 2.7), lalu menambahkan personnel yang sama (email dan ID personnel sama) sebagai Anggota Tenant baru (Requirement 2.1 dan 2.5).
2. IF keanggotaan staff akan dinonaktifkan ketika staff tersebut masih memiliki project open di Tenant itu, THEN THE System SHALL menolak penonaktifan dengan status 409 dan menyebut jumlah project open yang perlu dialihkan lewat ganti pemilik.
3. WHEN personnel pindah tim, THE System SHALL mempertahankan project, stage, aktivitas, dan evidence lamanya di Tenant lama.
4. WHEN Admin_Global menonaktifkan personnel (resign), THE System SHALL menonaktifkan semua keanggotaannya, mencabut peran Admin_Tenant-nya, dan melepas penugasan produknya dalam `db.batch()` yang sama dengan penonaktifan personnel, sambil menerapkan Req induk 1.6, 1.7, dan 3.7.
5. WHILE personnel nonaktif, THE System SHALL tetap menampilkan namanya pada data lama di setiap Tenant.

### Requirement 16: Arsip tenant

**User Story:** Sebagai Admin_Global, saya ingin mengarsip Tenant tim yang bubar tanpa menghapus datanya, sehingga data bisa dipulihkan jika tim aktif lagi.

#### Acceptance Criteria

1. WHEN Admin_Global mengarsip Tenant aktif, THE System SHALL mengubah status Tenant menjadi diarsip dan mencatatnya di `audit_log`, tanpa mengubah Data_Per_Tenant, status keanggotaan, peran Admin_Tenant, dan penugasan produk di Tenant itu.
2. WHILE Tenant diarsip, THE System SHALL mengeluarkan Tenant tersebut dari Tenant_Akses semua Actor, termasuk Admin_Global.
3. IF request membaca atau menulis Data_Per_Tenant milik Tenant diarsip, THEN THE System SHALL membalas 404 tanpa mengubah data.
4. WHILE Tenant diarsip, THE System SHALL menampilkan Halaman_Belum_Terdaftar yang sama dengan D4, tanpa pesan khusus tentang arsip, kepada Anggota yang tidak punya Tenant aktif lain di Tenant_Akses.
5. WHILE Tenant diarsip, THE System SHALL mengabaikan keanggotaan aktif di Tenant tersebut saat memeriksa aturan staff satu Tenant (Requirement 2.2), sehingga staff Tenant diarsip bisa ditambahkan ke Tenant aktif lain.
6. WHEN Admin_Global membuka dialog konfirmasi aktifkan kembali Tenant diarsip, THE System SHALL menyediakan pratinjau dari server tanpa mengubah data, berisi setiap staff yang keanggotaannya akan dinonaktifkan karena kriteria 9 beserta nama dan jumlah project open miliknya di Tenant itu, dan dialog menampilkan pratinjau tersebut sebagai informasi untuk ganti pemilik sesudah aktifkan kembali.
7. WHEN Admin_Global mengaktifkan kembali Tenant diarsip, THE System SHALL mengubah status Tenant menjadi aktif tanpa penolakan karena keanggotaan Anggotanya atau jumlah project open di pratinjau kriteria 6, dan mencatatnya di `audit_log`.
8. WHEN Tenant diaktifkan kembali, THE System SHALL mengembalikan Tenant tersebut ke Tenant_Akses setiap Anggota yang keanggotaannya masih aktif, beserta peran Admin_Tenant dan penugasan produk yang tersimpan.
9. WHEN Tenant diaktifkan kembali ketika Anggota ber-role `staff` di Tenant itu sudah punya keanggotaan aktif di Tenant aktif lain, THE System SHALL menonaktifkan keanggotaan staff tersebut di Tenant yang diaktifkan kembali dengan langkah penonaktifan biasa Requirement 2.7 dan E5 (status nonaktif, pencabutan peran Admin_Tenant, pelepasan semua penugasan produk staff tersebut di Tenant itu, dan pencatatan setiap perubahan di `audit_log`), tanpa pemeriksaan project open Requirement 15.2, dalam `db.batch()` yang sama dengan perubahan status Tenant.
10. WHEN keanggotaan staff dinonaktifkan karena kriteria 9, THE System SHALL mempertahankan project milik staff tersebut di Tenant itu, termasuk project open, untuk dialihkan lewat ganti pemilik.

### Requirement 17: Hapus permanen tenant

**User Story:** Sebagai Admin_Global, saya ingin menghapus permanen Tenant yang sudah pasti tidak dipakai dengan verifikasi berlapis, sehingga penghapusan tidak terjadi karena salah klik.

#### Acceptance Criteria

1. IF Admin_Global meminta hapus permanen Tenant yang belum diarsip, THEN THE System SHALL menolak dengan status 409 dan pesan bahwa Tenant harus diarsip lebih dulu.
2. WHEN Admin_Global membuka dialog hapus permanen, THE System SHALL menampilkan jumlah project, aktivitas, produk, dan keanggotaan yang akan terhapus, serta peringatan bahwa pemulihan hanya lewat D1 Time Travel dengan retensi 7 hari di paket Free atau 30 hari di Workers Paid.
3. IF nama Tenant yang diketik ulang Admin_Global tidak sama persis dengan nama Tenant, THEN THE System SHALL menolak penghapusan dengan status 400 tanpa mengubah data.
4. WHEN Admin_Global memberi konfirmasi akhir dengan nama yang cocok, THE System SHALL menghapus permanen produk, penugasan produk, project, produk project, stage, aktivitas, evidence, keanggotaan, Pilihan_Tenant tersimpan yang merujuk Tenant itu, `audit_log` milik Tenant itu, dan Tenant itu.
5. WHEN Tenant dihapus permanen, THE System SHALL mengosongkan produk pada sertifikasi yang merujuk produk Tenant itu, dengan sertifikasinya tetap ada.
6. WHEN Tenant dihapus permanen, THE System SHALL mempertahankan customer, sales, sales division, tipe aktivitas, sertifikasi, saran, thread chat, `ai_usage`, dan personnel.
7. WHEN Tenant dihapus permanen, THE System SHALL menyimpan satu entri `audit_log` tanpa Tenant berisi ID dan nama Tenant serta jumlah data per tabel yang terhapus.
8. IF penghapusan membutuhkan lebih dari satu `db.batch()` karena batas D1, THEN THE System SHALL menjalankan penghapusan dengan urutan yang bisa diulang dengan aman dari awal sampai Tenant terhapus.

### Requirement 18: Migrasi data ke tenant pertama

**User Story:** Sebagai developer, saya ingin semua data lama otomatis masuk ke Tenant_Pertama saat migrasi, sehingga tim TPS bisa langsung bekerja tanpa input ulang.

#### Acceptance Criteria

1. WHEN migrasi multi-tenant diterapkan, THE System SHALL membuat Tenant_Pertama berstatus aktif dengan nama "TPS 1".
2. WHEN migrasi multi-tenant diterapkan, THE System SHALL menetapkan Tenant_Pertama sebagai Tenant pemilik semua baris Data_Per_Tenant yang sudah ada.
3. WHEN migrasi multi-tenant (migrasi 0018) diterapkan, THE System SHALL membuat tepat satu keanggotaan Tenant_Pertama untuk setiap personnel: berstatus aktif untuk personnel aktif dan berstatus nonaktif untuk personnel nonaktif.
4. WHEN migrasi multi-tenant diterapkan, THE System SHALL menjadikan setiap personnel dengan `is_admin` = true sebagai Admin_Global, tanpa peran Admin_Tenant.
5. WHEN migrasi multi-tenant diterapkan, THE System SHALL menetapkan Tenant_Pertama sebagai Tenant pada entri `audit_log` lama untuk entitas Data_Per_Tenant.
6. FOR ALL tabel Data_Per_Tenant, THE System SHALL menghasilkan jumlah baris yang sama sebelum dan sesudah migrasi, dengan setiap baris memiliki Tenant pemilik.
7. THE System SHALL menerapkan migrasi sebagai file migrasi baru tanpa mengubah migrasi yang sudah diterapkan ke remote.
8. WHEN migrasi selesai, THE System SHALL menghasilkan angka Management View, Funnel, Aktivitas, dan Sertifikasi (termasuk Rekap_Training dengan sertifikasi personnel nonaktif, Requirement 8.11) untuk Tenant_Pertama yang sama dengan angka sebelum migrasi.
9. WHILE personnel berstatus nonaktif, THE System SHALL menolak login dan akses personnel tersebut sesuai Req induk 1, walaupun personnel tersebut memiliki keanggotaan Tenant_Pertama hasil migrasi.
10. WHEN migrasi multi-tenant selesai, THE System SHALL menghasilkan jumlah baris keanggotaan Tenant yang sama dengan jumlah seluruh personnel (aktif dan nonaktif).

### Requirement 19: Deploy dan pengujian

**User Story:** Sebagai developer, saya ingin rilis multi-tenant dalam dua tahap yang masing-masing bisa dipulihkan dan teruji, sehingga data produksi aman dan risiko tiap deploy kecil.

#### Acceptance Criteria

1. THE System SHALL menyediakan langkah deploy yang mencatat bookmark D1 Time Travel sebelum migrasi remote, menjalankan pengecekan data sebelum migrasi, menerapkan migrasi, menjalankan pengecekan data sesudah migrasi (termasuk jumlah baris keanggotaan Tenant sama dengan jumlah seluruh personnel, Requirement 18.10), lalu men-deploy Worker.
2. THE System SHALL menyediakan langkah rollback yang memulihkan database ke bookmark sebelum migrasi dan men-deploy ulang versi Worker sebelumnya.
3. THE System SHALL lulus typecheck, lint, dan seluruh test (termasuk test anti bocor Requirement 3.9) sebelum deploy setiap tahap.
4. WHEN setiap tahap rilis multi-tenant selesai, THE System SHALL menaikkan versi minor aplikasi (v1.3.0 untuk Tahap_1 dan v1.4.0 untuk Tahap_2) dan menambahkan entri changelog sesuai aturan versi di `tech.md`.
5. THE System SHALL menyertakan di Tahap_1: tabel Tenant dan keanggotaan, migrasi 0018 (Requirement 18), scope Tenant Actor di session, helper filter Tenant, keputusan izin per Tenant di `worker/policy.ts` (Requirement 4), filter Tenant di semua service yang membaca atau menulis Data_Per_Tenant dan sertifikasi (Requirement 3 dan 8), `tenant_id` di `audit_log` (Requirement 13), test anti bocor (Requirement 3.9), dan test migrasi (Requirement 18.6, 18.8, dan 18.10).
6. WHILE Tahap_1 berjalan, THE System SHALL menampilkan nama Tenant di topbar sebagai label tanpa Topbar_Tenant_Picker dan tanpa halaman pengelolaan Tenant.
7. WHILE Tahap_1 berjalan dengan tepat satu Tenant aktif, THE System SHALL menghasilkan tampilan, angka laporan, hak akses, dan respons API untuk setiap Actor yang sama dengan perilaku sebelum rilis multi-tenant.
8. WHILE Tahap_1 berjalan, WHEN Admin_Global menambah atau mengaktifkan kembali personnel, THE System SHALL membuat atau mengaktifkan keanggotaan aktif personnel tersebut di Tenant_Pertama dalam `db.batch()` yang sama dengan penyimpanan personnel.
9. THE System SHALL menyertakan di Tahap_2: halaman Settings > Tim untuk membuat, mengganti nama, mengarsip, mengaktifkan kembali, dan menghapus permanen Tenant, mengelola keanggotaan, dan memindahkan tim (Requirement 1, 2, 15, 16, dan 17), Topbar_Tenant_Picker multi-pilih (Requirement 9.1 sampai 9.5), Field_Tenant (Requirement 7.2 sampai 7.5), kolom Tenant di tabel dan breakdown, rincian laporan per Tenant (Requirement 10.2 sampai 10.4), dan Halaman_Belum_Terdaftar (Requirement 9.6).
10. WHEN Tahap_1 atau Tahap_2 di-deploy sendiri tanpa tahap sesudahnya, THE System SHALL lulus seluruh test dan berjalan di produksi tanpa membutuhkan perubahan dari tahap sesudahnya.
