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
