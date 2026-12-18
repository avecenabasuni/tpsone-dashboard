# RADAR — Report & Daily Activity Record

> **Pengembangan lokal di branch ini** menggunakan Rust, Axum, dan PostgreSQL.
> Ikuti [panduan migrasi dan pengujian lokal](MIGRATION.md). Bagian Cloudflare,
> D1, dan deployment di bawah tetap tersedia sebagai referensi implementasi lama.

RADAR (sebelumnya TPS One Dashboard) adalah dashboard internal divisi TPS (Technical Product Specialist) dan PS (Product Specialist) Berca. RADAR menggantikan Google Sheets "TPS - Pipeline & Activity Tracking" dan sheet pipeline PS untuk tracking funnel, aktivitas, training/sertifikasi, target, dan laporan per role. Asisten AI di dalamnya menjawab pertanyaan dengan bukti dari database, Gmail, dan Google Calendar, bisa menampilkan grafik, dan hanya menulis setelah pengguna menyetujui usulan.

Produksi: https://tpsone-dashboard.rroihans.id (nama Worker, database D1, dan domain tetap memakai `tpsone`). Login hanya untuk akun `@berca.co.id` yang terdaftar dan aktif di tabel `personnel`.

## Fitur

- **Dashboard per role** (Staff, SPV, Manager, GM/Admin) dengan switch Tampilan untuk GM/Admin, pemilih tim TPS 1–2 dan PS 1–4 (per tim, per divisi, atau semua), perbandingan tim dan performa per divisi.
- **Target & forecast:** target per produk/principal untuk seluruh perusahaan (per tahun, dipecah per kuartal, diisi di Settings > Target atau impor XLSX/CSV). Dashboard menampilkan gauge pencapaian kuartal, forecast per kuartal dengan garis target, pipeline per status, leaderboard, target per produk, serta jenis deal dan distributor.
- **Funnel:**
  - Deal bersama TPS ↔ PS (satu record dipakai dua divisi, status funnel bersama, gabung otomatis bila jelas, bisa dilepas).
  - Kolom deal PS: New/Renewal, target close (`DEC-Q4-FY26`), distributor, deal reg; tanggal drop.
  - Edit langsung di tabel ala Notion dan "Tambah baris".
  - Filter status funnel, jenis deal, kuartal, dan deal bersama.
  - Import XLSX/CSV dengan pratinjau dan template per divisi; export XLSX/CSV dengan kolom depan mengikuti sheet PS.
  - Tampilan Kanban per status funnel (seret kartu atau menu "Pindah ke"), tampilan tersimpan, pilihan kolom, dan bulk edit deal terpilih.
  - Detail deal: riwayat perubahan (dari audit log), komentar dengan mention @, dan lampiran (proposal, PO; maks. 10 MB, disimpan di R2 privat).
- **Aktivitas dan Sertifikasi:** edit langsung di tabel, tambah baris cepat, tampilan kartu di HP.
- **Import dari Google** (menu Import Google): pindai agenda Calendar dan email Gmail milik user sendiri. AI menyusun usulan aktivitas, update deal, dan sertifikasi, yang dikonfirmasi di layar tinjauan: ganti tujuan, edit, korelasi ke project, bulk, dan abaikan pengirim. Tidak ada yang tersimpan sebelum disetujui.
- **Asisten AI:** jawaban dengan bukti, grafik (bar/line/area/pie/tabel) yang bisa diunduh PNG/CSV, dan failover antar provider (OpenAI-compatible/Anthropic, OpenRouter bawaan sebagai cadangan terakhir).
- **Settings satu halaman:** Profil (edit nama/jabatan, produk yang dipegang, koneksi Google), master data, Ambang, Target, dan API & AI (admin).
- **Tampilan:** "Enterprise Glass": gradien merek biru → ungu → magenta, glassmorphism di tema terang dan gelap, animasi halus yang berhenti saat "kurangi gerakan", tanpa scrollbar (area geser diberi fade di tepi), responsif sampai 390 px.

## Stack

- Hosting: Cloudflare Workers dengan static assets (SPA), satu Worker `tpsone-dashboard`.
- Frontend: React, TypeScript, TanStack Router (file-based), TanStack Query, TanStack Table, react-hook-form, Tailwind v4, shadcn/ui, Sonner.
- API: Hono (`basePath('/api')`), Hono RPC client, validasi zod di boundary.
- Database: D1 (binding `DB`, nama `tpsone-db`) dengan Drizzle ORM dan drizzle-kit.
- Auth: Better Auth dengan Google provider.
- AI: AI SDK v7; OpenRouter bawaan plus provider OpenAI-compatible dan Anthropic dengan failover.
- Grafik: Recharts. File: read-excel-file, write-excel-file, papaparse.
- Test dan kualitas: Vitest dengan `@cloudflare/vitest-plugin`, Biome, GitHub Actions (typecheck, lint, test).

Spec lengkap ada di `.kiro/specs/tpsone-dashboard/` (requirements.md, design.md, tasks.md). Konteks untuk agent ada di `.kiro/steering/`.

## Prasyarat

- Node.js 22 atau lebih baru.
- Akun Cloudflare dengan akses ke proyek Workers dan D1. Login dengan `npx wrangler login`.
- Akses ke Google Cloud Console (untuk OAuth client) dan akun OpenRouter.

## Setup lokal

```sh
npm install
npx wrangler types
npm run db:migrate:local
```

Salin `.dev.vars.example` menjadi `.dev.vars`, lalu isi nilainya. `.dev.vars` ada di `.gitignore` dan tidak boleh di-commit.

Catatan: login lokal membutuhkan `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` dari OAuth client yang juga memiliki redirect URI localhost (`http://localhost:5173/api/auth/callback/google`). Tanpa itu, login Google gagal di lokal. Untuk melihat tampilan saja, cukup jalankan `npm run dev`.

## Secret dan variabel

Secret (nilainya tidak pernah ditulis di kode atau di chat):

| Nama                   | Dipakai untuk                                                             |
| ---------------------- | ------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`   | Penandatanganan session Better Auth                                       |
| `GOOGLE_CLIENT_ID`     | OAuth client Google                                                       |
| `GOOGLE_CLIENT_SECRET` | OAuth client Google                                                       |
| `OPENROUTER_API_KEY`   | Akses model AI lewat OpenRouter                                           |
| `AI_PROVIDER_SECRET`   | Enkripsi API key provider AI (Settings > API & AI), min. 32 karakter acak |

Produksi: `npx wrangler secret put <NAMA>` untuk setiap secret di atas. Lokal: isi di `.dev.vars`.

Variabel non-secret di `wrangler.jsonc` (`vars`):

- `BETTER_AUTH_URL`: origin produksi, `https://tpsone-dashboard.rroihans.id`. Dipakai sebagai base URL callback OAuth.
- `ALLOWED_DOMAIN`: domain email yang boleh login, `berca.co.id`.

## Google Cloud (OAuth client)

1. Buka Google Cloud Console, buat atau pilih project, lalu buka APIs & Services.
2. Aktifkan Gmail API dan Google Calendar API.
3. Buka Credentials, buat OAuth client ID dengan tipe Web application.
4. Tambahkan redirect URI:
   - Produksi: `https://tpsone-dashboard.rroihans.id/api/auth/callback/google`
   - Lokal: `http://localhost:5173/api/auth/callback/google`
5. Salin Client ID dan Client Secret ke secret `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET`.
6. Buka Data Access, lalu tambahkan scope read-only:
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/calendar.readonly`

Saat ini aplikasi hanya meminta scope read-only. Import dari Google juga hanya membaca; yang dikirim ke penyedia model hanya judul, tanggal, pengirim/peserta, dan cuplikan email (maks. 300 karakter), dan isi email tidak disimpan. Aksi tulis (jadwal, draft, label, kirim email) sedang dikembangkan dengan scope opsional, sehingga user tidak terkunci sebelum menghubungkan ulang. Jika admin Workspace membatasi aplikasi pihak ketiga, lihat `docs/IT-NOTES.md`.

## OpenRouter

1. Buat API key dan simpan sebagai secret `OPENROUTER_API_KEY`.
2. Pasang credit limit di dashboard OpenRouter untuk membatasi biaya.
3. Admin memilih model OpenRouter di Settings > API & AI (bagian "OpenRouter bawaan dan batas"), termasuk batas harian per orang dan opsi ZDR. Tabel pemakaian per orang ada di halaman yang sama.
4. Opsional, provider sendiri (khusus admin, Settings > API & AI):
   - Endpoint OpenAI-compatible (OpenAI, OpenRouter, DeepSeek, dll.) atau Anthropic dengan API key organisasi. Key disimpan terenkripsi memakai `AI_PROVIDER_SECRET` dan tidak pernah ditampilkan lagi.
   - **Urutan failover:** provider aktif dicoba dari atas ke bawah. Bila satu gagal sebelum menjawab (error HTTP termasuk 401/429/5xx, timeout, atau error di awal stream), provider berikutnya dipakai, dan provider yang gagal di-skip sementara 2 menit.
   - OpenRouter bawaan bisa dinyalakan sebagai cadangan terakhir. Tanpa provider aktif, Asisten memakai OpenRouter bawaan.
   - Di bawah jawaban tampil "Dijawab oleh <provider>".

## Perintah

| Tujuan                               | Perintah                         |
| ------------------------------------ | -------------------------------- |
| Dev server (lokal)                   | `npm run dev`                    |
| Typecheck                            | `npm run typecheck`              |
| Lint dan format                      | `npm run lint`                   |
| Test sekali jalan                    | `npm test`                       |
| Build                                | `npm run build`                  |
| Generate migrasi dari schema         | `npm run db:generate`            |
| Terapkan migrasi lokal               | `npm run db:migrate:local`       |
| Terapkan migrasi remote (saat rilis) | `npm run db:migrate:remote`      |
| Build dan deploy (saat rilis)        | `npm run deploy`                 |
| Generate tipe Env                    | `npx wrangler types`             |
| Set secret produksi                  | `npx wrangler secret put <NAMA>` |

## Migrasi database

1. Ubah schema di `worker/db/schema.ts`, lalu jalankan `npm run db:generate`.
2. Periksa file SQL yang dihasilkan di `migrations/`, lalu commit bersama perubahan schema.
3. Terapkan ke lokal dengan `npm run db:migrate:local`.
4. Jangan mengedit migrasi yang sudah diterapkan ke remote. Buat migrasi baru.
5. Migrasi terbaru: `0030_project_attachments`. Migrasi 0023 sampai 0030 (status funnel bersama, provider AI, kolom deal PS, import Google, target produk, tampilan tersimpan, komentar, lampiran) belum diterapkan ke remote; jalankan saat rilis berikutnya.

## Alur rilis

Deploy otomatis (staging setelah CI hijau, production manual dengan approval) dijelaskan di `docs/DEPLOY-CLOUDFLARE.md`. Langkah manual di bawah tetap berlaku jika deploy dilakukan dari laptop.

1. Pastikan `npm run typecheck`, `npm run lint`, `npm run build`, dan `npm test` lulus, lalu CI hijau.
2. Pastikan secret `AI_PROVIDER_SECRET` sudah diset di produksi (`npx wrangler secret put AI_PROVIDER_SECRET`) dan bucket lampiran sudah dibuat (`npx wrangler r2 bucket create tpsone-attachments`).
3. Catat bookmark Time Travel sebelum migrasi remote. Bookmark dipakai untuk memulihkan database jika migrasi gagal:

   ```sh
   npx wrangler d1 time-travel info tpsone-db
   ```

   Pada Workers Free, Time Travel menyimpan riwayat 7 hari. Untuk migrasi besar, ekspor juga database dengan `npx wrangler d1 export tpsone-db --remote --output=<file>.sql`.
4. Terapkan migrasi remote: `npm run db:migrate:remote`.
5. Deploy: `npm run deploy`.
6. Buat tag git `v<versi>` sesuai field `version` di `package.json`, lalu push tag.
7. Cek `https://tpsone-dashboard.rroihans.id/api/health`. Respons memuat versi aplikasi.
8. Jalankan checklist di `docs/SMOKE-TEST.md`.

## Aturan versi

- Sumber versi tunggal adalah field `version` di `package.json`. Format `0.<nomor task utama terakhir>.<patch>`. Task 13 (rilis MVP) menghasilkan `1.0.0`.
- Setiap task utama (task bernomor bulat di `tasks.md`) yang selesai menaikkan minor: `npm version 0.<N>.0 --no-git-tag-version`. Perbaikan antar task naik patch.
- Versi dibaca dari `APP_VERSION` di `shared/version.ts`. Jangan menulis angka versi di tempat lain.
- Tag git dibuat saat deploy, bukan saat task selesai.

## Struktur

- `src/`: React SPA. Route ada di `src/routes/`, komponen fitur di `src/components/`.
- `worker/`: Hono app. Entry di `worker/index.ts`, logika bisnis di `worker/services/`, aturan izin di `worker/policy.ts`, AI (model, failover, tool) di `worker/ai/`, klien Google di `worker/google/`.
- `shared/`: kode yang dipakai browser dan Worker (zod schema, konstanta stage dan status funnel, kolom deal, parser import/export, helper tanggal dan format).
- `migrations/`: migrasi SQL untuk D1.
- `test/`: unit test di `test/unit/`, integrasi dengan D1 lokal di `test/integration/`.

## Dokumentasi

- `docs/IT-NOTES.md`: kebijakan Workspace, OAuth, dan pengiriman data ke penyedia model.
- `docs/metrics.md`: definisi metrik (aging, BANT, stage, dan rekap).
- `docs/OPERATIONS.md`: jumlah query D1 per request, batas platform Workers Free, dan langkah pemantauan CPU time dan Error 1102.
- `docs/SMOKE-TEST.md`: checklist smoke test per role sebelum dan sesudah rilis.
- `docs/DEPLOY-CLOUDFLARE.md`: setup staging, deploy otomatis dari GitHub Actions, backup harian ke R2, dan pemulihan.

## Roadmap

Sedang dikerjakan:

- Aksi tulis Google (scope opsional):
  - Jadwalkan follow-up dari Funnel/Aktivitas dan cari slot kosong.
  - Pengingat POC, target close, dan sertifikasi expired ke Calendar.
  - Sinkron aktivitas ↔ agenda.
  - Draft email oleh AI dan label Gmail untuk email yang sudah diimpor.
  - Kirim email lewat dialog konfirmasi per email.
  - Saklar fitur per admin.

Belum dijadwalkan (dari `design.md`, Future Roadmap):

- Domain-wide delegation jika aturan wajib CC tidak cukup. Butuh persetujuan admin dan keputusan privasi.
- Workers Paid jika AI dipakai rutin atau Error 1102 muncul (lihat `docs/OPERATIONS.md`).
- Import `ps.xlsx` lama (menunggu nama lengkap dan email AM).
- Pencarian semantik project dengan Cloudflare Vectorize.
- Cache laporan dengan KV atau Cache API.
- Halaman audit log untuk admin.
- Mapping vendor ke customer dari sheet Legend.
- Ekspor laporan dashboard ke PDF.
- Test E2E dengan Playwright di CI.
