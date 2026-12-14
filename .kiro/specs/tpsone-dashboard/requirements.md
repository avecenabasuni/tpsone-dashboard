# Requirements Document

## Introduction

TPS One Dashboard adalah aplikasi web internal untuk tim TPS (Technical Product Specialist) Berca. Aplikasi ini menggantikan Google Sheets "TPS - Pipeline & Activity Tracking" (tab Executive Dashboard, Legend, Training & Certification, dan Funnel) yang saat ini diisi manual.

Aplikasi menyediakan:

- Input dan pengelolaan funnel (project), stage, aktivitas, serta training dan sertifikasi tiap TPS.
- Management View untuk manager dan Dashboard Saya untuk staff.
- AI chat lewat OpenRouter yang menjawab dari database, lalu mencocokkannya dengan Gmail dan Google Calendar milik pengguna yang login (dan, untuk manager, milik anggota timnya), lengkap dengan bukti.
- Usulan update data dari AI yang baru tersimpan setelah disetujui pengguna.

Konteks operasional:

- Deploy di Cloudflare Workers + D1 pada `tpsone-dashboard.rroihans.id`. Prototipe berjalan di free tier, tetapi fondasinya disiapkan untuk dilanjutkan secara serius.
- Login hanya dengan akun Google Workspace `@berca.co.id` yang terdaftar.
- Aturan kantor: staff wajib CC manager di semua email kerja, dan manager punya akses "See all event details" ke kalender staff.
- Data mulai kosong. Yang di-seed hanya sales division, settings default, dan 2 akun awal. Produk ditambahkan lewat dashboard.

Konvensi dokumen ini:

- "Actor" adalah pengguna yang sedang login.
- "Data milik staff" adalah project dengan `owner_id` staff tersebut, atau aktivitas dan sertifikasi dengan `personnel_id` staff tersebut.
- "Hari ini", batas bulan, dan perbandingan tanggal dihitung di zona waktu Asia/Jakarta.
- Istilah domain (TPS, Funnel, Stage, BANT, POC, Bundle) dijelaskan di `.kiro/steering/product.md`. Desain teknis dan definisi metrik ada di `design.md`.

## Requirements

### Requirement 1: Autentikasi dan allowlist

**User Story:** Sebagai anggota tim TPS atau manager, saya ingin login dengan akun Google kantor, sehingga hanya orang Berca yang terdaftar yang bisa mengakses dashboard.

#### Acceptance Criteria

1. WHEN pengguna tanpa session membuka halaman aplikasi THEN the system SHALL menampilkan halaman login yang hanya berisi tombol "Masuk dengan Google".
2. WHEN pengguna memulai Google Sign-In THEN the system SHALL hanya meminta scope `openid email profile`.
3. WHEN Google mengembalikan hasil sign-in THEN the system SHALL memverifikasi di server bahwa klaim `hd` bernilai `berca.co.id` dan `email_verified` bernilai true, tanpa bergantung pada parameter `hd` di sisi browser.
4. IF klaim `hd` tidak ada, tidak sama dengan `berca.co.id`, atau email belum terverifikasi THEN the system SHALL menolak login tanpa membuat user atau session dan menampilkan pesan "Gunakan akun Google @berca.co.id."
5. IF email tidak terdaftar di tabel `personnel` THEN the system SHALL menolak login tanpa membuat user atau session dan menampilkan pesan bahwa akun belum terdaftar dan pengguna perlu menghubungi admin.
6. IF personnel berstatus nonaktif THEN the system SHALL menolak pembuatan session baru dan menampilkan pesan bahwa akun dinonaktifkan.
7. WHILE personnel berstatus nonaktif, the system SHALL menolak setiap request API miliknya dengan status 401, walaupun cookie session lama masih ada.
8. WHEN personnel login untuk pertama kali THEN the system SHALL menautkan `personnel.user_id` ke user Better Auth yang dibuat.
9. WHEN pengguna memilih Logout THEN the system SHALL menghapus session di server, menghapus cookie session, dan kembali ke halaman login.

### Requirement 2: Role dan otorisasi

**User Story:** Sebagai admin, saya ingin hak akses ditegakkan konsisten di server, sehingga staff hanya bisa mengubah datanya sendiri sementara manager dan admin bisa mengelola semuanya.

#### Acceptance Criteria

1. The system SHALL menyimpan jabatan (`staff` atau `manager`) dan flag `is_admin` sebagai atribut terpisah pada setiap personnel.
2. WHEN request ke `/api/*` (selain `/api/health` dan `/api/auth/*`) tidak membawa session valid THEN the system SHALL membalas 401.
3. IF actor tidak memiliki izin untuk aksi yang diminta menurut Authorization Matrix di `design.md` THEN the system SHALL membalas 403 dan tidak mengubah data apa pun.
4. The system SHALL mengizinkan semua role membaca semua data bisnis: project, stage, aktivitas, sertifikasi, profil tim, dan dashboard tim.
5. WHEN staff membuat, mengubah, atau menghapus project, stage, aktivitas, atau sertifikasi THEN the system SHALL hanya mengizinkannya untuk data milik staff tersebut.
6. WHEN manager atau admin membuat, mengubah, atau menghapus project, stage, aktivitas, atau sertifikasi THEN the system SHALL mengizinkannya untuk data milik siapa pun.
7. The system SHALL membatasi pengelolaan user, rename dan merge customer/sales, pengelolaan sales division, dan settings aplikasi/AI hanya untuk admin.
8. The system SHALL membatasi pengelolaan daftar produk dan penugasan produk ke staff hanya untuk manager dan admin.
9. WHEN UI menampilkan data THEN the system SHALL menyembunyikan atau menonaktifkan tombol aksi yang tidak diizinkan untuk actor, dengan server tetap menjadi penegak aturan.
10. WHERE personnel ber-role `staff` juga memiliki `is_admin` = true, the system SHALL tetap memperlakukannya sebagai TPS di laporan dan sebagai calon pemilik project.

### Requirement 3: Profil staff dan produk yang dipegang

**User Story:** Sebagai manager, saya ingin setiap staff punya profil standar dengan daftar produk yang dia pegang, sehingga pembagian tanggung jawab produk jelas dan dipakai saat input project.

#### Acceptance Criteria

1. The system SHALL menyimpan profil dengan struktur yang sama untuk setiap personnel: `full_name`, `short_name`, `email`, `title`, role, `is_admin`, status aktif, dan daftar produk yang dipegang.
2. WHEN admin menambah personnel ber-role `staff`, mengubah role personnel menjadi `staff`, atau penugasan produk milik staff disimpan, IF hasilnya tidak berisi minimal 1 produk aktif THEN the system SHALL menolak penyimpanan dengan pesan "Staff wajib memegang minimal 1 produk." Perubahan profil lain pada staff yang belum memegang produk tetap diizinkan.
3. The system SHALL mengizinkan staff memegang produk dalam jumlah berapa pun, dengan minimal 1.
4. WHEN manager atau admin mengubah penugasan produk seorang staff THEN the system SHALL menyimpan perubahan dan mencatatnya di `audit_log`.
5. IF staff non-admin mencoba mengubah penugasan produk siapa pun, termasuk dirinya sendiri THEN the system SHALL membalas 403. Staff dengan `is_admin` = true mengikuti hak admin.
6. WHEN admin menambah atau mengubah personnel THEN the system SHALL mewajibkan email unik (huruf kecil) yang berakhiran `@berca.co.id`.
7. IF perubahan role, `is_admin`, atau status aktif akan menyebabkan tidak ada admin aktif THEN the system SHALL menolak perubahan tersebut.
8. WHEN pengguna membuka halaman Tim THEN the system SHALL menampilkan semua personnel aktif beserta jabatan dan produk yang dipegang, dan admin dapat menampilkan personnel nonaktif.
9. WHEN pengguna membuka Profil Saya THEN the system SHALL menampilkan profilnya dalam mode read-only.
10. IF personnel sudah tertaut ke akun login (`user_id` terisi) THEN the system SHALL menolak perubahan email dengan status 409.

### Requirement 4: Master data (divisi, produk, customer, sales)

**User Story:** Sebagai staff, saya ingin memilih atau menambah customer dan sales langsung dari form, sehingga input project cepat tanpa membuat data dobel.

#### Acceptance Criteria

1. The system SHALL menyediakan sales division hasil seed: ERI, CI, FSI, ISD, dan CME, dengan `name` sama dengan `code`, dan admin dapat menambah atau mengubahnya.
2. The system SHALL memulai daftar produk dalam keadaan kosong, dan manager atau admin dapat menambah produk, mengubah nama atau warnanya, menonaktifkannya, dan menghapusnya.
3. WHILE produk nonaktif, the system SHALL tidak menampilkannya sebagai pilihan baru, tetapi tetap menampilkannya pada data lama.
4. WHEN pengguna mengetik di combobox customer atau sales THEN the system SHALL menampilkan maksimal 20 entri yang cocok berdasarkan `normalized_name`, dengan input pencarian dipotong maksimal 50 byte.
5. WHEN tidak ada entri yang cocok THEN the system SHALL menawarkan opsi "Tambah baru" yang bisa dipakai semua role.
6. The system SHALL menghitung `normalized_name` dengan aturan: huruf kecil, tanda baca dihapus, spasi berlebih dirapikan, dan kata "pt" serta "tbk" diabaikan.
7. IF entri baru memiliki `normalized_name` yang sudah ada (untuk sales: di divisi yang sama) THEN the system SHALL memakai entri yang sudah ada dan tidak membuat duplikat.
8. WHEN pengguna membuat sales baru THEN the system SHALL mewajibkan pemilihan sales division.
9. WHEN admin me-rename customer atau sales THEN the system SHALL memperbarui `name` dan `normalized_name`, dan IF hasilnya bentrok dengan entri lain THEN the system SHALL menolak rename dan menyarankan merge.
10. WHEN admin me-merge entri A ke entri B THEN the system SHALL memindahkan semua relasi dari A ke B, menghapus A, dan mencatat audit dalam satu `db.batch()`.
11. WHEN manager atau admin menghapus produk yang tidak dipakai di penugasan, project, atau sertifikasi THEN the system SHALL menghapusnya permanen dan mencatat snapshot di `audit_log`, dan IF produk masih dipakai THEN the system SHALL membalas 409 dan menyarankan melepas penugasan atau menonaktifkan produk.
12. IF penonaktifan produk akan membuat staff aktif yang memegangnya tidak punya produk aktif lagi THEN the system SHALL membalas 409 dan menyebut nama staff tersebut.

### Requirement 5: Funnel (project)

**User Story:** Sebagai staff, saya ingin mencatat project funnel dengan field yang sama seperti di sheet, sehingga pipeline tim tercatat rapi dan bisa direkap otomatis.

#### Acceptance Criteria

1. The system SHALL menyimpan project dengan field: customer, pemilik (TPS), produk, sales (wajib), sales division, deal value, BANT (Budget, Authority, Need, Timeline), POC start, POC end, status POC (opsional), dan notes. Priority dan POC decision tidak diisi manual, tetapi dihitung dari Total Score BANT (kriteria 17).
2. WHEN staff membuat project THEN the system SHALL menetapkan pemilik project = staff tersebut, apa pun nilai yang dikirim client.
3. WHEN manager atau admin membuat project THEN the system SHALL mewajibkan pemilihan pemilik dari personnel aktif ber-role `staff`.
4. WHEN form project menampilkan pilihan produk THEN the system SHALL hanya menampilkan produk aktif yang sedang dipegang pemilik project.
5. IF request menambahkan produk yang tidak sedang dipegang pemilik project THEN the system SHALL menolak dengan 400.
6. WHEN project lama diedit dan berisi produk yang sudah tidak dipegang pemilik THEN the system SHALL mengizinkan produk tersebut tetap ada.
7. IF project disimpan tanpa produk THEN the system SHALL menolak dengan pesan "Project wajib memiliki minimal 1 produk."
8. WHERE project memiliki 2 produk atau lebih, the system SHALL menampilkan badge "Bundle".
9. The system SHALL menerima nilai 0 atau 25 untuk setiap komponen BANT, menghitung Total Score (0 sampai 100) otomatis, dan menampilkan tooltip penjelasan sesuai Legend.
10. The system SHALL menyimpan deal value sebagai integer ≥ 0 beserta mata uangnya (Rupiah atau USD) yang dipilih per project, tanpa konversi, dan menampilkannya dengan format `id-ID` sesuai mata uangnya (contoh "Rp1.250.000.000" atau "US$25.000"). Total Rupiah dan USD ditampilkan terpisah (design.md 'Deal value Rupiah atau USD').
11. WHEN pengguna memilih sales THEN the system SHALL mengisi sales division project dari divisi sales tersebut, dan pengguna boleh mengubahnya.
12. WHEN project dibuat atau diubah THEN the system SHALL menulis project, produk, dan audit secara atomik dengan `db.batch()`, sehingga kegagalan sebagian tidak meninggalkan data parsial.
13. WHEN pengguna yang berwenang menghapus project THEN the system SHALL melakukan soft delete (`deleted_at`) dan menyembunyikan project dari daftar, laporan, dan tools AI.
14. WHEN pengguna membuka halaman Funnel THEN the system SHALL menampilkan daftar project dengan pagination server-side, filter TPS, produk, divisi, stage, open/closed, dan pencarian customer, dengan state filter tersimpan di URL search params.
15. WHEN staff melihat project milik orang lain THEN the system SHALL menampilkan data lengkap tanpa tombol edit dan hapus.
16. IF project dibuat tanpa sales, atau sales project diubah menjadi kosong THEN the system SHALL menolak dengan 400 dan pesan "Sales wajib dipilih." Project lama yang belum punya sales tetap tampil, dan form edit mewajibkan sales sebelum disimpan.
17. The system SHALL menghitung Priority dan POC Decision dari Total Score BANT sesuai formula sheet: Total ≥ 75 → HIGH dan APPROVE, Total ≥ 50 → MEDIUM dan REVIEW, selain itu LOW dan REJECT. Keduanya tidak bisa diisi manual.
18. WHEN pengguna membuka halaman Funnel THEN the system SHALL menampilkan kolom First Activity di samping Last Update.
19. The system SHALL menyimpan status POC opsional (`success` atau `failed`) yang diisi di form project, dan menampilkannya di tabel Funnel dan drawer sebagai badge hijau untuk Success dan merah untuk Failed (v1.1.0, design.md V11-3).

### Requirement 6: Stage, POC, dan aging

**User Story:** Sebagai manager, saya ingin progres tiap project tercatat sebagai riwayat stage bertanggal dengan indikator aging otomatis, sehingga saya bisa melihat project yang macet tanpa menghitung manual.

#### Acceptance Criteria

1. The system SHALL mendefinisikan stage tetap di kode dengan urutan dan grup: Above Funnel (Presentation, Demo Solution), In Funnel (Sizing, Assessment, POC), Commit (Tech Proposal), dan Final (Close Won, Close Lost).
2. WHEN pengguna yang berwenang menambah stage THEN the system SHALL menyimpan event stage beserta tanggalnya (default hari ini) di `project_stages`. Di UI, pengguna tidak memilih tanggal stage untuk saat ini (kriteria 14).
3. IF tanggal stage berada di masa depan THEN the system SHALL menolak penyimpanan.
4. IF stage yang sama sudah tercatat pada project tersebut THEN the system SHALL menolak penambahan dan mengarahkan pengguna untuk mengubah tanggal stage yang sudah ada.
5. WHEN stage ditambah, diubah tanggalnya, atau dihapus THEN the system SHALL memperbarui `current_stage` dan `is_closed` di `projects` dalam `db.batch()` yang sama.
6. The system SHALL menetapkan `current_stage` = stage dengan tanggal terbaru (jika tanggal sama, stage dengan urutan lebih tinggi), dan `is_closed` = true jika ada Close Won atau Close Lost.
7. IF pengguna menambah Close Won pada project yang sudah Close Lost, atau sebaliknya THEN the system SHALL menolak penambahan.
8. IF project sudah close dan pengguna menambah stage non-final THEN the system SHALL menolak penambahan sampai stage close dihapus.
9. IF POC end lebih awal dari POC start THEN the system SHALL menolak penyimpanan.
10. The system SHALL menghitung Aging POC, First Activity, Last Update, Days Since Update, dan Aging Card saat query sesuai Metric Definitions di `design.md`, tidak disimpan sebagai input manual.
11. WHEN Days Since Update melebihi `stale_days` pada project open, atau Aging POC melebihi `poc_warn_days` pada POC aktif THEN the system SHALL menyorot sel tersebut dengan warna merah.
12. WHEN admin mengubah `stale_days` atau `poc_warn_days` di Settings THEN the system SHALL memakai nilai baru tanpa deploy ulang.
13. WHEN pengguna membuka detail project THEN the system SHALL menampilkan timeline stage yang diurutkan dari tanggal terbaru. Aktivitas tidak ditampilkan karena tidak terhubung ke project (v1.1.0).
14. WHEN pengguna membuat atau mengedit project THEN the system SHALL menyediakan multi-select stage di form project seperti dropdown chip di sheet. Stage yang baru dicentang disimpan dengan tanggal hari ini (Asia/Jakarta), stage yang dihapus centangnya dihapus dari riwayat, dan stage yang tetap dicentang tidak berubah tanggalnya. Form tidak menampilkan input tanggal stage, dan timeline di drawer hanya menampilkan stage tanpa aksi ubah.
15. WHEN project sudah Close Won atau Close Lost THEN the system SHALL membekukan Days Since Update, Aging Card, dan Aging POC di tanggal stage close, sehingga angkanya tidak bertambah lagi (v1.1.0, design.md V11-2).

### Requirement 7: Aktivitas dan evidence

**User Story:** Sebagai staff, saya ingin mencatat pekerjaan di luar funnel (extra miles, out of scope, dan lainnya) dengan bukti opsional, sehingga kontribusi di luar pipeline terlihat oleh manager.

> Diubah pada v1.1.0 atas permintaan user (2026-11-06, design.md V11-4). Aktivitas tidak lagi terhubung ke project Funnel.

#### Acceptance Criteria

1. The system SHALL mencatat aktivitas dengan field: personnel, tipe (dari master `activity_types`), tanggal, ringkasan, dan source (`manual` atau `ai`). Aktivitas tidak terhubung ke project.
2. WHEN staff mencatat aktivitas THEN the system SHALL menetapkan personnel = staff tersebut.
3. WHEN manager atau admin mencatat aktivitas THEN the system SHALL mewajibkan pemilihan personnel.
4. IF tanggal aktivitas berada di masa depan, ringkasan kosong atau lebih dari 2.000 karakter, atau tipe tidak dikenal THEN the system SHALL menolak penyimpanan.
5. WHEN pengguna menambahkan link bukti manual THEN the system SHALL menyimpannya sebagai evidence `kind = link` dan hanya menerima URL `https://`.
6. The system SHALL menyediakan combobox tipe aktivitas yang bisa mencari dan menambah tipe baru (find-or-create berdasarkan nama yang dinormalisasi) untuk semua pengguna login, sama seperti sales di form project. Tipe awal mencakup Extra Miles dan Out of Scope.
7. WHEN pengguna membuka halaman Aktivitas THEN the system SHALL menampilkan daftar aktivitas dengan filter TPS, tipe, dan rentang tanggal.
8. The system SHALL menyediakan quick-add aktivitas dari halaman Aktivitas.
9. Aktivitas SHALL NOT memengaruhi First Activity, Last Update, Days Since Update, atau Projects Handled project mana pun.

### Requirement 8: Training dan sertifikasi

**User Story:** Sebagai staff, saya ingin mencatat training dan sertifikasi beserta masa berlakunya, sehingga manager bisa memantau kompetensi tim dan sertifikasi yang akan expired.

#### Acceptance Criteria

1. The system SHALL menyimpan training/sertifikasi dengan field: personnel, penerbit (`issuer`), produk (opsional), nama, tipe (`training` atau `certification`), status, tanggal, dan expiry (opsional).
2. IF tipe = `training` dan status bukan `planned`, `ongoing`, atau `done` THEN the system SHALL menolak penyimpanan.
3. IF tipe = `certification` dan status bukan `planned`, `ongoing`, `pass`, atau `failed` THEN the system SHALL menolak penyimpanan.
4. IF expiry diisi dan tidak lebih besar dari tanggal THEN the system SHALL menolak penyimpanan.
5. IF status `done`, `pass`, atau `failed` dan tanggal berada di masa depan THEN the system SHALL menolak penyimpanan.
6. The system SHALL menampilkan badge expiry: "Berlaku" (lebih dari 90 hari lagi), "Segera expired" (90 hari atau kurang), "Expired" (sudah lewat), dan tanpa badge jika expiry kosong.
7. WHEN pengguna mengisi penerbit THEN the system SHALL menyarankan nilai penerbit yang sudah pernah dipakai.
8. WHEN staff membuat atau mengubah training/sertifikasi THEN the system SHALL menetapkan personnel = staff tersebut.
9. WHEN pengguna membuka halaman Sertifikasi THEN the system SHALL menampilkan daftar dengan filter TPS, penerbit, tipe, status, dan status expiry.

### Requirement 9: Management View dan Dashboard Saya

**User Story:** Sebagai manager, saya ingin dashboard yang menggantikan "TPS Monthly Management Report", sehingga saya bisa melihat aktivitas, funnel, win/lose, dan sertifikasi tim dalam satu layar.

#### Acceptance Criteria

1. WHEN manager login THEN the system SHALL membuka Management View, dan WHEN staff login THEN the system SHALL membuka Dashboard Saya, dengan opsi bagi staff untuk membuka Management View (tampilan Tim).
2. The system SHALL menyediakan filter Reporting Month dengan pilihan ALL atau bulan tertentu (`YYYY-MM`), tersimpan di URL search params, dengan batas bulan dihitung di Asia/Jakarta.
3. The system SHALL menampilkan kartu KPI: Projects Handled, Close Won, Close Lost, POC, Bundle, Pipeline (jumlah dan total Rp), dan Win Rate.
4. WHERE bulan tertentu dipilih, the system SHALL menampilkan selisih setiap KPI dibanding bulan sebelumnya.
5. The system SHALL menampilkan funnel chart berisi jumlah project per stage untuk periode terpilih.
6. The system SHALL menampilkan tabel breakdown per TPS dengan kolom Projects Handled, Presentation, Demo Solution, Sizing, Assessment, POC, Tech Proposal, Close Won, dan Close Lost, ditambah baris TOTAL.
7. The system SHALL menampilkan grafik produktivitas berupa jumlah aktivitas per TPS per minggu.
8. The system SHALL menampilkan rekap training dan sertifikasi per TPS dengan kolom Training, Certification, Training Planned, Training Done, Certification Planned, Certification Passed, Certification Failed, dan Ongoing, ditambah baris TOTAL.
9. The system SHALL menampilkan panel "Perlu perhatian" berisi project open yang basi (melewati `stale_days`), POC aktif yang melewati `poc_warn_days`, dan sertifikasi yang expired dalam 90 hari ke depan.
10. WHEN staff membuka Dashboard Saya THEN the system SHALL menampilkan metrik yang sama yang difilter ke dirinya sendiri, beserta project miliknya yang perlu perhatian.
11. The system SHALL menghitung semua angka dashboard sesuai Metric Definitions di `design.md` (kemudian `docs/metrics.md`), memakai service yang sama dengan tools AI sehingga angka dashboard dan jawaban AI identik.
12. The system SHALL menampilkan Management View dengan layout yang tetap terbaca di layar selebar 360 px.
13. WHEN periode terpilih tidak memiliki data THEN the system SHALL menampilkan empty state yang menjelaskan cara mulai mengisi data.

### Requirement 10: Integrasi Google Workspace (Gmail dan Calendar)

**User Story:** Sebagai pengguna, saya ingin menghubungkan Gmail dan Calendar akun kantor saya, sehingga AI bisa mencari bukti aktivitas dari email dan jadwal saya. Sebagai manager, saya ingin AI bisa langsung membaca email dan kalender kerja anggota tim saya (keputusan user, 2026-12-14).

#### Acceptance Criteria

1. WHEN pengguna memilih "Hubungkan Google Workspace" THEN the system SHALL meminta scope `gmail.readonly` dan `calendar.readonly` dengan akses offline lewat alur OAuth akun Google miliknya sendiri.
2. IF akun Google yang dipilih saat connect berbeda dari email login THEN the system SHALL menolak koneksi tersebut.
3. The system SHALL menyimpan access token dan refresh token Google dalam keadaan terenkripsi di database.
4. WHEN access token kedaluwarsa THEN the system SHALL memperbaruinya otomatis memakai refresh token sebelum memanggil Google API.
5. The system SHALL menampilkan status koneksi Google ("Belum terhubung", "Terhubung", atau "Perlu reconnect") di Profil Saya dan Settings.
6. IF Google membalas `invalid_grant` atau 401 setelah refresh THEN the system SHALL mengubah status menjadi "Perlu reconnect", dan pengguna itu mendapat Halaman_Hubungkan_Google (kriteria 13) di halaman mana pun.
7. The system SHALL memanggil Google API hanya dari server, tidak pernah dari browser.
8. WHILE actor ber-role `staff`, the system SHALL hanya mengakses mailbox dan kalender `primary` milik actor.
9. WHILE actor ber-role `manager`, the system SHALL mengakses mailbox dan kalender `primary` milik actor, serta seluruh mailbox dan kalender `primary` Anggota aktif Tenant terpilih ber-role `staff` yang bukan Admin_Global (`is_admin` false) memakai token Google milik anggota tersebut (keputusan user 2026-12-14: seluruh mailbox, tanpa penyaringan email internal; manager lain dan Admin_Global tidak boleh ditargetkan).
10. IF target email untuk filter mailbox atau kalender bukan personnel aktif yang terdaftar, atau di luar aturan role THEN the system SHALL menolak permintaan tanpa memanggil Google API.
11. IF anggota yang ditargetkan manager belum menghubungkan Google atau statusnya "Perlu reconnect" THEN the system SHALL mengembalikan hasil tool yang menyebut nama anggota itu tanpa memanggil Google API, dan IF Google membalas 401 untuk token anggota THEN the system SHALL mengubah status anggota itu (bukan status manager) menjadi "Perlu reconnect".
12. WHEN pengguna memilih "Tes koneksi" THEN the system SHALL menampilkan 5 email terbaru dan 5 event kalender terdekat dari akun pengguna tersebut.
13. WHILE personnel aktif yang login (semua role) berstatus Google "Belum terhubung" atau "Perlu reconnect", the system SHALL mengganti seluruh halaman aplikasi dengan Halaman_Hubungkan_Google yang hanya berisi tombol "Hubungkan Google Workspace" dan "Keluar", berlaku untuk pengguna baru dan lama (keputusan user, 2026-12-14). Halaman_Belum_Terdaftar (tanpa Tenant_Akses) tetap didahulukan.
14. The Halaman_Hubungkan_Google SHALL menyatakan secara terang bahwa manager tim bisa memakai AI untuk mencari dan membaca email serta event kalender di akun kerja pengguna, bahwa aksesnya hanya baca, dan bahwa setiap akses dicatat.
15. WHEN tool AI membaca mailbox atau kalender milik orang lain THEN the system SHALL mencatat satu baris `audit_log` (entity `google_access`, action `read`, `entity_id` = personnel id pemilik data) berisi nama tool, email target, dan parameter pencarian, tanpa isi email. Catatan ini hanya untuk admin dan tidak ditampilkan ke staff (keputusan user, 2026-12-14).

### Requirement 11: AI chat berbasis data dashboard

**User Story:** Sebagai manager, saya ingin bertanya ke AI dalam bahasa sehari-hari, sehingga saya mendapat jawaban cepat tentang funnel, aktivitas, dan sertifikasi tim tanpa membuka banyak tabel.

#### Acceptance Criteria

1. The system SHALL menyediakan panel AI chat yang bisa dibuka dari halaman mana pun, dengan jawaban di-stream secara bertahap.
2. The system SHALL memakai model OpenRouter yang tersimpan di `app_settings.ai_model`, dan WHEN admin mengganti model di Settings THEN the system SHALL memakai model baru tanpa deploy ulang.
3. WHEN admin membuka pemilih model THEN the system SHALL menampilkan model OpenRouter yang mendukung tool calling beserta harga dan context length.
4. The system SHALL membaca `OPENROUTER_API_KEY` hanya dari secret Worker dan tidak pernah mengirimkannya ke browser.
5. The system SHALL menyediakan tools database read-only (`search_projects`, `get_project`, `funnel_summary`, `cert_summary`) yang hasilnya dibatasi jumlah barisnya sesuai AI Design di `design.md`.
6. The system SHALL membatasi setiap giliran chat maksimal 8 langkah LLM.
7. The system SHALL menyusun system prompt yang berisi identitas actor, role, tanggal hari ini di Asia/Jakarta, dan daftar tim (nama, short name, email, produk).
8. The system SHALL menginstruksikan AI untuk menjawab dalam Bahasa Indonesia, menyebut sumber jawabannya, dan menyatakan tidak tahu jika data atau bukti tidak ditemukan.
9. The system SHALL menyimpan thread dan pesan chat, dan setiap pengguna hanya bisa melihat thread miliknya sendiri.
10. WHEN satu giliran chat selesai THEN the system SHALL mencatat model, jumlah token, dan biaya di `ai_usage`.
11. IF jumlah pesan actor hari ini sudah mencapai `ai_daily_limit` THEN the system SHALL membalas 429 dengan pesan bahwa batas harian tercapai.
12. The system SHALL mengirim provider preference `data_collection: "deny"` ke OpenRouter, dan WHERE `ai_zdr_only` aktif, the system SHALL hanya memakai endpoint zero data retention.
13. IF OpenRouter gagal atau timeout THEN the system SHALL menampilkan pesan error di chat dan mempertahankan pesan-pesan sebelumnya.

### Requirement 12: AI dengan bukti dari Gmail dan Calendar

**User Story:** Sebagai manager, saya ingin AI memeriksa email dan kalender saat menjawab pertanyaan seperti "Virgo sedang POC atau nggak?", sehingga jawabannya disertai bukti yang bisa saya buka.

#### Acceptance Criteria

1. The system SHALL menyediakan tools `search_email`, `read_email`, dan `list_events` yang mematuhi aturan scope di Requirement 10.
2. WHEN AI memanggil `search_email` THEN the system SHALL mengembalikan maksimal 8 email berupa metadata saja (Message-ID, from, to, cc, subject, tanggal, snippet), dengan default rentang 90 hari terakhir.
3. WHEN AI memanggil `read_email` THEN the system SHALL mengembalikan isi satu email maksimal 3.000 karakter, memakai bagian text/plain atau HTML yang sudah dibersihkan.
4. WHEN jawaban AI memakai email atau event sebagai sumber THEN the system SHALL menampilkan kartu bukti berisi pengirim/penyelenggara, subjek/judul, tanggal, cuplikan, dan link (Gmail `rfc822msgid` dengan `authuser` milik viewer, atau `htmlLink` event).
5. IF tool menerima target di luar scope actor THEN the system SHALL mengembalikan hasil penolakan ke AI tanpa memanggil Google API.
6. The system SHALL menginstruksikan AI untuk mencocokkan data DB dengan email/kalender dan menyebutkan ketidaksinkronan (misalnya ada email POC tetapi project belum di stage POC).
7. The system SHALL menjaga setiap giliran chat di bawah anggaran yang ditetapkan di `design.md` (Platform Limits), yaitu di bawah 50 subrequest dan 50 query D1.
8. IF actor belum menghubungkan Google atau statusnya "Perlu reconnect" THEN the system SHALL mengembalikan hasil tool yang menjelaskan hal itu, dan AI menyarankan pengguna menghubungkan akun.
9. WHEN manager mengisi `person_email` staff anggota tim di `search_email`, `read_email`, atau `list_events` THEN the system SHALL membaca mailbox atau kalender anggota itu sendiri (bukan memfilter mailbox manager).

### Requirement 13: Update data lewat AI dengan konfirmasi

**User Story:** Sebagai staff, saya ingin meminta AI mencatat aktivitas atau stage dari email terkait, sehingga update project cepat, tetapi tidak ada data yang berubah tanpa persetujuan saya.

#### Acceptance Criteria

> Keputusan user 2026-11-05 (K12-1 di `design.md`): MVP hanya menyediakan tool tulis `add_stage`, tanpa penyimpanan evidence. `log_activity` dan evidence dari AI masuk Future Roadmap. Kriteria di bawah berlaku untuk `add_stage`. Kata "aktivitas" dan "evidence" di kriteria 6 dan 8 berlaku saat `log_activity` dibuat nanti.

1. The system SHALL menyediakan tools tulis `log_activity` dan `add_stage` yang membutuhkan persetujuan pengguna (`toolApproval: 'user-approval'`).
2. WHILE persetujuan belum diberikan, the system SHALL tidak mengubah data apa pun di database.
3. WHEN AI mengusulkan perubahan THEN the system SHALL menampilkan kartu usulan berisi project, tipe atau stage, tanggal, ringkasan, dan bukti terkait, dengan tombol Setujui dan Tolak.
4. WHEN pengguna menyetujui usulan THEN the system SHALL mengecek ulang policy memakai actor dari session, bukan identitas yang dikirim AI.
5. IF pengecekan policy atau validasi gagal saat eksekusi THEN the system SHALL mengembalikan hasil error ke AI dan tidak mengubah data.
6. WHEN usulan yang disetujui valid THEN the system SHALL menulis data lewat service yang sama dengan input manual, menyimpan evidence terkait, menandai aktivitas dengan source `ai`, dan mencatat audit dengan source `ai`.
7. WHEN pengguna menolak usulan THEN the system SHALL menginstruksikan AI untuk tidak mengulang usulan yang sama dan menanyakan koreksinya.
8. The system SHALL menginstruksikan AI untuk memanggil `get_project` sebelum mengusulkan perubahan, dan IF ditemukan aktivitas atau stage serupa (project, tipe, dan tanggal sama) THEN AI menyebutkan kemungkinan duplikasi di usulan.

### Requirement 14: Audit dan keamanan

**User Story:** Sebagai admin, saya ingin setiap perubahan tercatat dan data sensitif terlindungi, sehingga aplikasi aman dipakai untuk data kantor.

#### Acceptance Criteria

1. WHEN data bisnis ditulis (create, update, delete, merge) THEN the system SHALL mencatat `audit_log` berisi actor, source (`manual` atau `ai`), entity, entity_id, action, perubahan (`changes_json`), dan waktu.
2. The system SHALL menyimpan secret hanya di Worker secrets dan `.dev.vars` lokal yang di-gitignore, dan tidak pernah meng-commit atau mencetak secret ke log.
3. WHEN API menerima input THEN the system SHALL memvalidasinya dengan zod, dan IF input tidak valid THEN the system SHALL membalas 400 dengan pesan error per field.
4. The system SHALL menyimpan token OAuth dalam keadaan terenkripsi.
5. The system SHALL tidak mencatat token, isi email, atau output tool lengkap ke log.
6. The system SHALL memperlakukan isi email dan event sebagai data yang tidak tepercaya: diberi label di output tool, dijelaskan di system prompt, dan tidak bisa memicu penulisan tanpa persetujuan pengguna.
7. The system SHALL melindungi request yang mengubah data dari CSRF (pemeriksaan Origin), dan cookie session bersifat HttpOnly, Secure (di produksi), dan SameSite=Lax.
8. The system SHALL menjalankan semua akses database lewat Drizzle atau query berparameter, tanpa menyusun SQL dari string input.

### Requirement 15: Deploy dan operasional

**User Story:** Sebagai developer, saya ingin proses build, test, migrasi, dan deploy yang jelas, sehingga aplikasi mudah dirawat dan dikembangkan.

#### Acceptance Criteria

1. The system SHALL di-deploy ke custom domain `tpsone-dashboard.rroihans.id` dengan `wrangler deploy`.
2. WHEN `GET /api/health` dipanggil THEN the system SHALL membalas 200 dengan status dan versi aplikasi tanpa memerlukan login.
3. WHEN ada push atau pull request ke `main` THEN GitHub Actions SHALL menjalankan typecheck, lint, dan test.
4. The system SHALL menyimpan migrasi D1 di folder `migrations/`, menerapkannya dengan `wrangler d1 migrations apply` (lokal dan remote), dan memakai migrasi yang sama di test.
5. The system SHALL beroperasi normal di dalam batas Workers Free dan D1 Free yang dijelaskan di `design.md` (Platform Limits).
6. The repository SHALL memiliki README berisi setup lokal, daftar secret, langkah setup Google Cloud, tautan ke `docs/IT-NOTES.md`, dan roadmap.
7. The system SHALL mengaktifkan Workers observability dan mencatat error dengan request id tanpa data sensitif.

### Requirement 16: Kotak saran

**User Story:** Sebagai pengguna dashboard, saya ingin mengirim saran tentang aplikasi atau cara kerja tim, sehingga admin bisa menampung dan menindaklanjutinya.

> Ditambahkan atas permintaan user 2026-11-05 (Task 13.6).

#### Acceptance Criteria

1. The system SHALL menyediakan tombol "Kirim saran" yang bisa dibuka semua pengguna login dari sidebar, berisi form Judul dan Isi.
2. IF judul kosong atau lebih dari 120 karakter, atau isi kosong atau lebih dari 2.000 karakter THEN the system SHALL menolak penyimpanan.
3. WHEN saran dikirim THEN the system SHALL menyimpannya dengan pengirim = personnel dari session dan status `new`, serta mencatat audit.
4. The system SHALL hanya mengizinkan admin melihat daftar saran (judul, isi, pengirim, tanggal, status) dengan filter status.
5. WHEN admin mengubah status saran (`new` Baru, `in_review` Ditinjau, `implemented` Diterapkan, `rejected` Ditolak) THEN the system SHALL menyimpannya dan mencatat audit berisi status sebelum dan sesudah.
6. IF pengguna bukan admin membuka daftar atau mengubah status saran THEN the system SHALL membalas 403.
