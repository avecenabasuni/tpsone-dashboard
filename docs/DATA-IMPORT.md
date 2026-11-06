# Import data dari spreadsheet lama

Catatan import data awal dari Google Sheet "TPS - Pipeline & Activity Tracking" ke produksi. Dikerjakan Claude Code bersama user pada 2026-11-06 (v1.1.0). Fitur import di dashboard sengaja tidak dibuat. Import memakai script satu kali di `scripts/`.

## Cara kerja script

- `scripts/import-certifications.ts` (tab Training & Certification) dan `scripts/import-funnel.ts` (tab Funnel), dengan helper bersama di `scripts/import-shared.ts`.
- Script **tidak menulis ke database**. Script membaca CSV dan dump data master produksi (`wrangler d1 execute --remote --json`, query ada di komentar tiap script), memvalidasi baris dengan aturan app, lalu menulis file SQL ke `.wrangler/import/` (di-gitignore). Isinya file import, file rollback, dan master untuk uji di D1 lokal.
- ID dihitung deterministik dari isi baris, dan semua insert memakai `INSERT OR IGNORE`, jadi file SQL aman dijalankan ulang.
- Setiap baris data disertai `audit_log` (`action = create`, actor Rizki Roihan Soeharto). Penanda `"import": "csv-spreadsheet-2026-11"` ada di `changes_json`.
- TPS di sheet dipetakan ke personnel lewat email (`PERSONNEL_BY_CSV_NAME`), bukan nama.

Alur yang dipakai: dump master, generate dan baca laporan, uji di D1 lokal, bookmark Time Travel, `wrangler d1 execute --remote --file=...`, verifikasi jumlah, lalu cek di dashboard.

## Training dan sertifikasi

- Hasilnya 111 baris dari 112 baris sheet, dan 1 duplikat dibuang. Rinciannya Zoni 15, Sandika 11, Rizki 19, Syawalludin 21, Adenan 19, Imam 9, Endra 9, Gunawan 8.
- Keputusan user:
  - Sertifikasi berstatus Done diubah jadi Pass (6 baris B Gunawan).
  - Tahun 2027 pada 2 training M. Syawalludin dianggap typo dan diganti 2026.
  - Duplikat "Product Essentials: Ivanti Neurons Platform" (Imam) disimpan satu, yang punya expiry.
- Penerbit diambil dari kolom Vendor. Ejaan PearsonVue, PersonVue, dan Pearson diseragamkan jadi "Pearson VUE".
- Produk yang tidak terdaftar di dashboard: `product_id` kosong, dan penerbitnya ditulis "Produk - Vendor" (contoh "AWS - AWS Skill Builder"). Kalau vendor kosong atau sama dengan produk, penerbitnya cukup nama produk.
- Kolom Notes ("Online Training"), Month, dan Reporting Month Key dibuang.

## Funnel

- Hasilnya 170 project. Ikut dibuat 368 stage, 126 customer baru, 77 sales baru, dan 7 produk **nonaktif**: CyberArk, Trellix, F5, SolarWinds, Check Point, NVIDIA, Rapid7. Kurs yang dipakai Rp17.500 per USD.
- Rekap stage per TPS (periode ALL) sama persis dengan tab rekap di sheet: Presentation 49, Demo 17, Sizing 101, Assessment 75, POC 21, Tech Proposal 39, Close Won 37, Close Lost 29.
- Satu baris sheet menjadi satu project. Baris tanpa TPS dilewati (Indonesia Power, ditambah 82 baris `#REF!`).
- Tanggal stage: sheet hanya punya First Activity dan Last Update, jadi aturannya begini.
  - Stage tertinggi mendapat tanggal Last Update.
  - Stage POC mendapat tanggal POC Start, dijepit ke rentang First sampai Last.
  - Stage lain mendapat tanggal First Activity.
  - Project tanpa tanggal sama sekali (58 project) memakai **2026-01-01** dengan catatan "[import] Tanggal stage tidak diketahui di sheet." di notes. Yang masih open akan tampil "Perlu diupdate" sampai TPS-nya memperbarui.
- `created_at` project diisi tanggal First Activity, supaya Projects Handled bulan import tidak menggelembung.
- Kolom Stage menjadi acuan status won/lost. Kolom Management Status (kolom formula tersembunyi) dibuang.
- Deal value IDR dikonversi ke USD dan dibulatkan.
  - "TBU", "TBC", "-", dan "0" menjadi 0. "$12,500" dibaca langsung sebagai USD.
  - Teks dengan "Total" diambil totalnya. Untuk dua opsi (Panin Dai-Ichi Life), opsi pertama yang diambil.
  - Teks asli yang bukan angka biasa disalin ke notes.
  - Mandiri Rp722.268.000.000 dibiarkan sesuai sheet (dikonfirmasi user).
- Nama customer dan sales dibakukan lewat `CUSTOMER_ALIASES` dan `SALES_ALIASES` di `scripts/import-funnel.ts`. Pilihan namanya diambil user per grup. Sebelum import, customer produksi "PT Bank Rakyat Indonesia (Persero) Tbk (BRI)" dan "PT Bank Mandiri (Persero) Tbk" di-rename user supaya tidak dobel.
- Ada 7 project tanpa sales. Form edit akan meminta sales dipilih saat project itu diedit.
- POC result dibiarkan kosong karena sheet tidak punya kolomnya.

## Bookmark Time Travel

- Sebelum import Funnel: `00000084-00000004-0000511b-82adaa8a5dc7cf371fd1289c2c721a5e`.
- Sesudah import Funnel: `00000084-000000b5-0000511b-b7e47e9f97e584057b650fb72ae7a049`.

Restore ke bookmark akan membatalkan semua perubahan sesudahnya, bukan hanya hasil import. Untuk membatalkan import saja, file `funnel-rollback.sql` dan `rollback.sql` di `.wrangler/import/` menghapus baris berdasarkan ID-nya (jika file itu masih ada di laptop yang menjalankan import).
