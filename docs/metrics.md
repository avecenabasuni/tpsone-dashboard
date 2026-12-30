# Definisi metrik

Dokumen ini menjelaskan cara setiap angka di dashboard dihitung. Sumber aslinya adalah
bagian Metric Definitions di `.kiro/specs/tpsone-dashboard/design.md`. Angka dihitung di
`worker/services/reports.ts` dan `worker/services/projects.ts`, dan dikunci oleh test
`test/integration/reports.test.ts`. Tools AI memakai service yang sama, sehingga angka
dashboard dan jawaban AI sama.

## Periode

- `month = YYYY-MM` berarti tanggal `YYYY-MM-01` sampai hari terakhir bulan itu, di zona
  waktu Asia/Jakarta.
- Untuk `created_at` (timestamp), batasnya `YYYY-MM-01T00:00+07:00` sampai awal bulan
  berikutnya.
- `month = ALL` berarti tanpa batas.
- Project yang sudah dihapus (`deleted_at`) tidak pernah dihitung.

## Metrik funnel

Per TPS memakai `owner_id` project.

| Metrik                 | Definisi                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| Projects Handled       | Project yang punya event stage, aktivitas, atau `created_at` di periode. Untuk ALL: semua project |
| Hitungan stage X       | Jumlah project dengan event stage X di periode                                                    |
| Close Won / Close Lost | Jumlah project dengan event `close_won` / `close_lost` di periode                                 |
| POC (KPI)              | Jumlah project dengan event `poc` di periode                                                      |
| POC aktif              | `current_stage = poc` dan `is_closed = false` (kondisi saat ini, tanpa filter periode)            |
| Bundle                 | Projects Handled di periode yang memiliki 2 produk atau lebih                                     |
| Pipeline               | Projects Handled di periode yang saat ini belum close: jumlah dan total `deal_value_idr`          |
| Win Rate               | Close Won / (Close Won + Close Lost) di periode. Kosong jika penyebutnya 0                        |
| Selisih KPI            | Nilai bulan terpilih dikurangi nilai bulan sebelumnya. Tidak ditampilkan untuk ALL                |

## Nilai turunan per project

Dihitung dalam hari, berdasarkan tanggal Asia/Jakarta.

| Nilai             | Definisi                                                                    |
| ----------------- | --------------------------------------------------------------------------- |
| First Activity    | `min(tanggal aktivitas, tanggal stage)`, kosong jika tidak ada              |
| Last Update       | `max(tanggal aktivitas, tanggal stage)`, fallback tanggal dari `created_at` |
| Days Since Update | hari ini − Last Update                                                      |
| Aging Card        | hari ini − (First Activity, fallback tanggal `created_at`)                  |
| Aging POC         | (`poc_end` atau hari ini) − `poc_start`. Kosong jika `poc_start` kosong     |
| Basi              | project open dan Days Since Update > `stale_days`                           |
| POC terlalu lama  | POC aktif dan Aging POC > `poc_warn_days`                                   |
| Priority          | Total Score BANT ≥ 75 → `high`, ≥ 50 → `medium`, selain itu `low`           |
| POC Decision      | Total Score BANT ≥ 75 → `approve`, ≥ 50 → `review`, selain itu `reject`     |

Di tampilan, project basi disebut **Perlu diupdate**. Filter Status `needs_update` di Funnel
menampilkan project open dengan Days Since Update > `stale_days`.

## Produktivitas

Jumlah aktivitas per TPS per minggu (minggu Senin sampai Minggu, Asia/Jakarta). Sabtu dan
Minggu ikut dihitung. Untuk bulan tertentu, minggu yang ditampilkan adalah minggu-minggu
yang beririsan dengan bulan itu, tetapi hanya aktivitas bertanggal di dalam bulan itu yang
dihitung. Minggu pertama dan terakhir bisa parsial, dan labelnya memakai rentang tanggal di
dalam bulan (misalnya "1–3 Mei"). Dengan begitu tidak ada aktivitas yang terhitung di dua
bulan (keputusan user, 2026-11-05). Untuk ALL, 12 minggu terakhir (minggu penuh).

## Rekap training dan sertifikasi

Per TPS, difilter berdasarkan `date` sertifikasi di periode.

| Kolom                                   | Definisi                                                |
| --------------------------------------- | ------------------------------------------------------- |
| Training                                | jumlah `kind = training`                                |
| Certification                           | jumlah `kind = certification`                           |
| Training Planned / Training Done        | training dengan status `planned` / `done`               |
| Certification Planned / Passed / Failed | sertifikasi dengan status `planned` / `pass` / `failed` |
| Ongoing                                 | semua tipe dengan status `ongoing`                      |

## Status expiry

- "Expired": `expiry` sebelum hari ini.
- "Segera expired": `expiry` paling lambat hari ini + 90 hari.
- "Berlaku": selain itu. Tanpa badge jika `expiry` kosong.

## Perlu perhatian

Kondisi saat ini, tidak dibatasi periode.

- Project basi: project open dengan Days Since Update > `stale_days`.
- POC terlalu lama: POC aktif dengan Aging POC > `poc_warn_days`.
- Sertifikasi: `expiry` antara hari ini dan hari ini + 90 hari (batas atas inklusif).
  Sertifikasi yang sudah expired tidak masuk daftar ini.

## Laporan per TPS

Tabel per TPS menampilkan personnel aktif ber-role `staff`, ditambah personnel nonaktif yang
masih punya data di periode itu.

## Hoshin Plan

Dihitung di `shared/hoshin.ts` dan `backend/src/reports/monthly.sql`. Target berlaku untuk
seluruh perusahaan, bukan per TPS.

- Target disimpan per bulan. Quota tahunan tanpa rincian bulan dibagi rata ke 12 bulan, dan
  sisa pembulatannya dijaga supaya jumlah setahun tetap sama. Target kuartal adalah jumlah tiga
  bulannya.
- Realisasi "Laporan DQ" diisi admin atau lewat import. Realisasi "Close Won RADAR" adalah nilai
  deal menurut tanggal event `close_won`, dari tim yang dipilih dan deal yang boleh dilihat
  pengguna. Deal dengan beberapa produk dibagi rata.
- FY principal dimulai di bulan yang diatur per brand dan berlangsung 12 bulan. Sisa bulan
  adalah jumlah bulan penuh setelah bulan berjalan.
- YTD principal memakai angka yang diisi admin. Bila kosong, angkanya adalah jumlah realisasi
  laporan DQ selama FY principal, termasuk bulan di tahun sebelum atau sesudahnya.
- Persentase = YTD principal / target. Gap = target - YTD principal.
- Kartu ringkasan memakai realisasi Januari sampai Desember dari sumber yang dipilih, sehingga
  sisa ke target di kartu bisa berbeda dari gap di tabel.
- IDR dan USD digabung hanya bila kurs perencanaan tahun itu diisi. Brand boleh punya kurs
  khusus yang menggantikan kurs tahunan; tanpa kurs tahunan, kurs khusus tidak dipakai. Kurs
  yang sama dipakai untuk target, proyeksi, dan potensi di Dashboard.
- Nilai deal dengan beberapa produk dibagi rata dulu, lalu tiap bagian dikonversi memakai kurs
  brand-nya. Deal tanpa produk memakai kurs tahunan. Mata uang deal yang tersimpan tidak berubah.
- Realisasi laporan DQ dalam USD tidak dihitung ulang saat kurs berubah.
- Brand dengan target IDR dan USD punya dua baris. Tiap baris hanya menghitung Close Won RADAR
  dengan mata uang yang sama.
- Nama brand dicocokkan tanpa membedakan huruf besar, spasi, dan tanda baca, ditambah daftar
  nama lain per brand.

## Dashboard per divisi

Dihitung di `backend/src/reports/commercial.sql` (PS) dan `technical.sql` (TPS), dan dikunci
oleh test `backend/src/http_tests/dashboards.rs`. Periodenya satu kuartal kalender. Deal bersama
dihitung untuk pemilik di setiap divisi yang dipilih, tetapi hanya sekali di angka total.

### Realisasi, Proyeksi, dan Potensi

Dashboard Eksekutif dan Manager PS memakai tiga angka untuk kuartal terpilih.

| Metrik           | Cara menghitung                                                                                          |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| Realisasi Target | Nilai Close Won berdasarkan tanggal realisasi                                                            |
| Proyeksi Commit  | Realisasi ditambah nilai deal Commit yang masih terbuka dengan target close di kuartal tersebut          |
| Potensi Maksimum | Proyeksi Commit ditambah nilai deal In Funnel yang masih terbuka dengan target close di kuartal tersebut |

Ketika ada target, persentase menunjukkan nilai dibagi target kuartal. Tanpa target, Dashboard
menampilkan nominal dalam mata uang yang dipilih. Proyeksi dan potensi menghitung nilai penuh
tanpa pembobotan peluang. Above Funnel tidak masuk perhitungan. Buka metrik di Dashboard
Eksekutif untuk melihat rincian dan tautan ke deal di Funnel.

Pada Dashboard Eksekutif, Pencapaian Target menampilkan realisasi dan Forecast menampilkan proyeksi Commit. Grafik Kinerja Penjualan dan Pencapaian per Brand menumpuk realisasi dengan Commit saja. API mengirim nilai Commit per brand di `products[].commit`. Nilai `products[].forecast` tetap mencakup Commit dan In Funnel untuk perhitungan potensi maksimum.

### Perubahan Pipeline

Kuartal mengikuti waktu Jakarta. Dashboard membandingkan kuartal terpilih dengan kuartal sebelumnya.
Untuk kuartal berjalan, pembanding tetap satu kuartal penuh. Data mengacu pada waktu pembuatan
project dan waktu perubahan dalam riwayat, terlepas dari bulan target close.

Setiap kategori menghitung project unik yang masih dapat dilihat dalam lingkup saat ini.
Jika nilai naik dua kali lalu turun, project dihitung sekali di Nilai Naik dan sekali di Nilai Turun.
Karena itu jumlah antarkategori dapat tumpang tindih. Perubahan nilai harus memiliki dua angka
dalam mata uang yang sama. Pergeseran Target Close memerlukan bulan awal dan akhir yang berbeda.
Riwayat tanpa kedua nilai, usulan yang tidak diterapkan, dan project yang dihapus tidak ikut dihitung.

### Metrik PS

- Commit, pipeline open, jenis deal, dan distributor: semua deal open saat ini, tidak dibatasi
  kuartal.
- Perlu ditutup: deal open dengan target close di kuartal itu. Target close lewat: deal open
  dengan target close sebelum bulan ini.
- Close Won: menurut tanggal event `close_won`, dibandingkan dengan kuartal sebelumnya.
- Belum ada deal reg: deal In Funnel atau Commit tanpa nomor deal reg.
- Lisensi: "Lisensi berakhir" dari 90 hari lalu sampai 90 hari ke depan. Deal Won ikut dihitung,
  deal Lost dan Drop tidak.

### Metrik TPS

- POC perlu perhatian: tanggal selesainya lewat tanpa hasil, berjalan lebih dari `poc_warn_days`,
  atau sudah lanjut stage tanpa hasil. Deal yang sudah ditutup hanya masuk bila ditutup di kuartal
  berjalan.
- Keberhasilan POC = Success / (Success + Failed) dari POC yang selesai di kuartal itu.
- Lama di stage: rata-rata hari sampai pindah ke stage berikutnya, 12 bulan terakhir.
- Sertifikasi per brand: jumlah orang aktif dengan sertifikat yang masih berlaku, dibandingkan
  dengan jumlah deal open brand itu.

Grafik di Funnel (`backend/src/projects/summary.sql`) dihitung dari semua deal hasil filter, bukan
hanya halaman yang tampil. Nilai deal dengan beberapa produk dibagi rata.

## Pengingat dan notifikasi

Aturannya ada di fungsi `radar_due` (`backend/migrations/0018_next_steps.sql`, dengan aturan deal di `0012_suggestions.sql`). Panel membacanya
langsung, jadi item hilang begitu deal diperbarui. Tanggal memakai Asia/Jakarta. Penerima pengingat
deal adalah pemilik deal yang masih anggota aktif di tim aktif. Deal yang dihapus tidak dihitung.

| Jenis              | Syarat                                                                                                                                                                    | Divisi             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Lewat target close | Deal open, bulan target close sebelum bulan ini                                                                                                                           | PS                 |
| Lisensi            | Berakhir dari 90 hari lalu sampai 90 hari ke depan; hanya deal open                                                                                                       | PS                 |
| Belum ada deal reg | Deal open In funnel atau Commit tanpa deal reg                                                                                                                            | Hanya PS           |
| POC                | Lewat tenggat tanpa hasil, lebih lama dari `poc_warn_days` (default 30), belum ada hasil setelah selesai, ditutup, atau masuk proposal teknis, atau berakhir dalam 3 hari | TPS                |
| Perlu diupdate     | Deal open yang tanggal stage terakhirnya (atau tanggal dibuat) lebih tua dari `stale_days` (default 14)                                                                   | Semua pemilik      |
| Saran renewal      | Deal Won yang lisensinya berakhir dalam rentang yang sama, belum punya renewal, dan sarannya belum ditolak                                                                | PS                 |
| Saran stage        | Hasil POC Success saat stage masih POC, atau POC sudah mulai tetapi stage POC belum dicatat                                                                               | TPS                |
| DQ belum diisi     | Setelah tanggal 5, bulan lalu punya target tetapi semua angka DQ masih nol                                                                                                | Admin              |
| Sertifikat         | Sertifikat lulus yang berakhir dari 30 hari lalu sampai 90 hari ke depan, dan belum diperpanjang                                                                          | Pemilik sertifikat |
| Tindak lanjut      | Next step yang disimpan dan masih terbuka, mulai hari tenggatnya. Memindahkan tenggat mengingatkan lagi                                                                   | Yang menyimpan     |

Bila deal tidak punya divisi yang dituju (PS atau TPS), pengingatnya pergi ke pemilik yang ada,
kecuali "Belum ada deal reg".

- Pemeriksaan berjalan tiap hari pukul 07.00 WIB. Setiap kejadian dilaporkan sekali; muncul lagi
  bila sempat selesai lalu terjadi lagi, atau masuk tahap baru (lisensi 90, 60, 30 hari, lewat).
- Eskalasi: pengingat yang belum selesai selama `escalate_days` hari (default 7) diteruskan satu
  kali ke atasan langsung. Lisensi, saran renewal, dan sertifikat baru dihitung dalam 30 hari
  terakhir. Saran stage, DQ, dan tindak lanjut tidak diteruskan. Jenis yang dimatikan pemiliknya tetap diteruskan.
- Untuk project yang belum menjadi sumber periode [Renewals](renewals.md), renewal dianggap
  sudah ada bila deal lanjutannya dibuat dari saran, atau ada deal Renewal yang
  lebih baru untuk customer dan brand yang sama. Saran yang ditolak berlaku untuk semua pemilik deal
  dan muncul lagi hanya bila tanggal lisensi atau stage yang disarankan berubah.
- Untuk project sumber periode, saran pembuatan renewal tingkat project dinonaktifkan.
  Pemantauan mengikuti tautan eksplisit per layanan. Nilai periode tidak menambah pipeline atau realisasi.
- Ringkasan mingguan dikirim Senin pukul 07.30 WIB (bisa menyusul sampai Selasa), mencakup semua
  tim orang itu. Tidak dikirim bila tidak ada yang perlu dilaporkan.
- Email pengingat dikirim pada hari kerja mulai pukul 07.10 WIB, paling banyak satu per orang, untuk
  item baru yang belum dibaca: target close yang lewat, POC lewat tenggat, eskalasi, serta lisensi,
  saran renewal, dan sertifikat yang berakhir dalam 30 hari atau sudah lewat.
- Notifikasi yang lebih tua dari 90 hari dihapus.

## Next step

Saran AI (`backend/src/projects/next_steps.rs`) dibuat hanya saat tombolnya ditekan.

- Di panel deal: paling banyak 3 saran untuk deal itu. Di Dashboard dan Funnel: satu saran
  untuk masing-masing dari paling banyak 5 deal yang cocok dengan tampilan itu. Tiap deal dikirim ke AI
  sendiri-sendiri, jadi isi satu deal tidak bisa masuk ke saran deal lain.
- Deal dipilih dari pengingat yang aktif: target close lewat, lisensi, renewal, dan POC berbobot 3,
  perlu diupdate 2, lainnya 1, ditambah 2 untuk Commit dan 1 untuk In funnel. Bila sama, target close
  terdekat dulu. Deal yang sudah punya next step tersimpan dan belum lewat tenggat dilewati.
- Yang dikirim ke AI: customer, produk, stage dan tanggalnya, target close, deal reg, distributor,
  lisensi, POC, catatan, komentar terakhir, serta aktivitas dan tindak lanjut yang boleh dibuka
  peminta. Kolom nilai deal, alamat email, dan id tidak dikirim, tetapi catatan dan komentar dikirim
  apa adanya, termasuk angka atau alamat yang ditulis orang di dalamnya.
- Saran hanya terlihat oleh yang memintanya. Tautan, alamat, dan mention di teks AI dibuang, dan alamat email diambil dari
  RADAR. Email sales diisi admin di Settings, Master Data.
- Tiap permintaan dihitung satu dalam batas AI harian bersama chat, juga bila AI gagal menjawab.
  Menghapus chat tidak mengembalikan jatah hari itu.
- Saran yang lebih tua dari 14 hari tidak ditampilkan. Dashboard dan Funnel juga menyembunyikan saran
  yang dibuat sebelum deal berubah. Saran yang diabaikan tidak disarankan lagi.

## Contoh perhitungan

Contoh diambil dari fixture di `test/integration/reports.test.ts`, untuk satu staff dengan
empat project dan delapan sertifikasi.

- P1: 2 produk, stage presentation 5 Mei dan poc 20 Mei. Open.
- P2: 1 produk, stage presentation 10 April dan close_won 31 Mei. Closed.
- P3: 1 produk, stage close_lost 1 Juni, aktivitas 15 Mei. Closed.
- P4: 1 produk, stage poc 20 April, `poc_start` 1 April. Open.

Untuk bulan Mei 2026:

- Projects Handled = 3 (P1 karena stage, P2 karena close_won, P3 karena aktivitas). P4 tidak.
- Close Won = 1 (P2). Close Lost = 0, karena close_lost P3 jatuh pada 1 Juni.
- POC = 1 (P1). Bundle = 1 (P1).
- Pipeline = 1 project, Rp100.000.000 (P1 masih open).
- Win Rate = 1 / (1 + 0) = 100%.
- Produktivitas per minggu (1–3, 4–10, 11–17, 18–24, 25–31 Mei) = 0, 2, 1, 0, 0. Aktivitas
  29 April dan 2 Juni tidak dihitung, karena tanggalnya di luar Mei.

Untuk bulan April 2026, Projects Handled = 2 (P2 dan P4), POC = 1, Pipeline = 1 project
Rp20.000.000, dan Win Rate kosong. Selisih Mei terhadap April untuk Projects Handled adalah
3 − 2 = 1. Produktivitas April per minggu (1–5, 6–12, 13–19, 20–26, 27–30 Apr) = 0, 0, 0, 0, 1.
