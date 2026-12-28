# RADAR — Report & Daily Activity Record

RADAR (sebelumnya TPS One Dashboard) adalah dashboard internal divisi TPS (Technical Product Specialist) dan PS (Product Specialist) Berca. RADAR menggantikan Google Sheets "TPS - Pipeline & Activity Tracking" dan sheet pipeline PS untuk tracking funnel, aktivitas, training/sertifikasi, target, dan laporan per role. Asisten AI di dalamnya menjawab pertanyaan dengan bukti dari database, Gmail, dan Google Calendar, bisa menampilkan grafik, dan hanya menulis setelah pengguna menyetujui usulan.

## Deployment Docker VM

Siapkan `.env.production` sesuai [panduan Docker VM](docs/docker-vm.md), lalu jalankan `./deploy.sh` dari checkout bersih untuk instalasi atau upgrade. Stack ini menggunakan Nginx pada port 8080 dan PostgreSQL 17 dengan volume persisten. Ikuti [checklist go-live](docs/docker-vm.md#checklist-go-live) sebelum membuka akses pengguna.

## Mulai lokal

Gunakan Node.js 24, npm, dan Docker Compose. Rust stable, Axum, Tokio, SQLx, dan PostgreSQL 17 menjalankan API. React menggunakan klien HTTP TypeScript di `src/lib/api.ts`.

```sh
npm ci
docker compose up -d db api
docker compose logs -f api
```

Tunggu sampai perintah `target/debug/radar` berjalan, lalu keluar dari log dengan Ctrl+C. Jalankan `npm run dev` dan buka [RADAR lokal](http://localhost:5173). Vite meneruskan `/api` ke port 3100. SQLx menjalankan migrasi saat API mulai.

Lihat [panduan pengembangan dan migrasi](MIGRATION.md) untuk sesi staf lokal tanpa akun Google, konfigurasi `.env`, pengujian, dan batas kompatibilitas. Login Google memerlukan akun aktif dan terdaftar di domain Berca.

## Fitur

- **Dashboard per role dan divisi:** PS melihat target, commit, deal yang perlu ditutup, deal reg, dan lisensi yang segera berakhir. TPS melihat POC, stage, aktivitas, dan sertifikasi. Isinya menyesuaikan role (Staff, SPV, Manager), dan GM/Admin bisa berganti antara Gabungan, PS, dan TPS. Periodenya kuartal, dan setiap angka utama membuka deal-nya di Funnel. Laporan per bulan ada di tab "Laporan lengkap". Lihat [aturan hitungnya](docs/metrics.md#dashboard-per-divisi).
- **Next step:** tombol "Buat dengan AI" di panel deal, Dashboard, dan Funnel menyarankan langkah berikutnya, misalnya meminta sales mengatur meeting. Dari sarannya pengguna membuka form Calendar atau draft Gmail yang sudah terisi, mengomentari rekan, atau menyimpannya sebagai tindak lanjut yang diingatkan pada tenggatnya. AI tidak mengirim atau mengubah apa pun. Lihat [cara kerjanya](docs/metrics.md#next-step).
- **Saran renewal dan stage:** deal Close Won yang lisensinya hampir habis mendapat renewal yang sudah terisi, dan data POC menyarankan stage berikutnya. Semuanya menunggu persetujuan.
- **Email kantor dan backup** (opsional, diatur di server): ringkasan Senin dan pengingat penting lewat SMTP, serta backup PostgreSQL harian yang langsung diuji restore. Lihat [pengaturan email](MIGRATION.md#email) dan [backup](MIGRATION.md#backup-dan-restore).
- **Notifikasi:** lonceng di topbar berisi pengingat deal dan sertifikat, mention dan penyerahan deal, eskalasi ke atasan, serta ringkasan Senin pagi. Bisa ditunda dan dimatikan per jenis. Lihat [aturan pengingatnya](docs/metrics.md#pengingat-dan-notifikasi).
- **Hoshin Plan:** target per brand untuk seluruh perusahaan, dipecah per bulan, dengan realisasi bulanan dari laporan DQ atau Close Won RADAR, FY dan YTD versi principal, serta gap ke target. Admin mengisinya per brand atau lewat import workbook quota (sheet "Quota Division"), file Hoshin Plan, dan tabel Q1-Q4. Halaman ini bisa diekspor ke Excel dengan kolom yang sama. Lihat [aturan hitungnya](docs/metrics.md#hoshin-plan).
- **Target & forecast:** kurs perencanaan per tahun, dengan kurs khusus per brand bila perlu, menggabungkan target USD dan deal IDR. Dashboard menampilkan pencapaian kuartal, forecast per kuartal, dan gap per brand.
- **Funnel:**
  - Deal bersama TPS ↔ PS (satu record dipakai dua divisi, status funnel bersama, gabung otomatis bila jelas, bisa dilepas).
  - Kolom deal PS: New/Renewal, target close (`DEC-Q4-FY26`), distributor, deal reg; tanggal drop.
  - Edit langsung di tabel ala Notion dan "Tambah baris".
  - Grafik status deal dan produk teratas yang mengikuti filter.
  - Filter status funnel, jenis deal, kuartal, tindak lanjut, brand, dan deal bersama.
  - Import XLSX/CSV dengan pratinjau dan template per divisi; export XLSX/CSV dengan kolom depan mengikuti sheet PS.
  - Tampilan Kanban per status funnel (seret kartu atau menu "Pindah ke"), tampilan tersimpan, pilihan kolom, dan bulk edit deal terpilih.
  - Detail deal: riwayat perubahan (dari audit log), komentar dengan mention @, dan lampiran (proposal, PO; maks. 10 MB, disimpan di PostgreSQL).
- **Aktivitas dan Sertifikasi:** edit langsung di tabel, tambah baris cepat, tampilan kartu di HP.
- **Import dari Google** (Update Inbox → Google): pindai agenda Calendar dan email Gmail milik user sendiri. AI menyusun usulan aktivitas, update deal, dan sertifikasi, yang dikonfirmasi di layar tinjauan: ganti tujuan, edit, korelasi ke project, bulk, dan abaikan pengirim. Tidak ada yang tersimpan sebelum disetujui. Pindai otomatis tiap malam (02.00–06.30 WIB) bisa diaktifkan sendiri oleh tiap user untuk akunnya: hanya menyusun usulan dan memberi notifikasi, mengejar paling jauh 7 hari yang terlewat, dan berhenti begitu dimatikan. Per hari dibaca paling banyak 20 agenda dan 25 email (pindai manual: 8 email). Pindai otomatis tidak memulai orang baru setelah 06.30; sisanya dilanjutkan malam berikutnya. Biaya AI-nya dibatasi bersama `autoscan_daily_usd` (bawaan USD 1 per hari, 0–100, diatur admin lewat `/automation`; provider yang tidak melaporkan biaya, dan panggilan yang gagal, dibatasi 1.000 item per malam) dan tidak memotong kuota chat harian.
- **[Project Intelligence](docs/project-intelligence.md)** selalu aktif untuk Update Inbox, riwayat project, dan pemeriksaan konflik. Admin dapat [menghubungkan satu akun WhatsApp lewat QR](docs/project-intelligence.md#pair-a-dedicated-bot-in-settings), memilih grup, dan menonaktifkan integrasi dari Settings.
- **Asisten AI:** jawaban dengan bukti, termasuk target dan gap per brand, grafik (bar/line/area/pie/tabel) yang bisa diunduh PNG/CSV, dan failover antar provider (OpenAI-compatible/Anthropic, OpenRouter bawaan sebagai cadangan terakhir).
- **Settings satu halaman:** Profil (edit nama/jabatan, produk yang dipegang, koneksi Google), master data, Ambang, dan API & AI (admin).
- **Tampilan:** "Enterprise Glass": gradien merek biru → ungu → magenta, glassmorphism di tema terang dan gelap, animasi halus yang berhenti saat "kurangi gerakan", tanpa scrollbar (area geser diberi fade di tepi), responsif sampai 390 px.

## Referensi

- [Definisi metrik](docs/metrics.md)
- [Matriks pengujian API](docs/route-parity.csv)
- [Versi Hono dan D1 sebelum migrasi](https://github.com/avecenabasuni/tpsone-dashboard/tree/5f3aad8)

CI hanya memverifikasi aplikasi. Dokumen lama terkait Cloudflare, D1, dan R2 merupakan referensi historis. Tidak ada deployment otomatis.
