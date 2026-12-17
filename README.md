# RADAR — Report & Daily Activity Record

RADAR (sebelumnya TPS One Dashboard) adalah dashboard internal tim TPS (Technical Product Specialist) Berca. Dashboard ini menggantikan Google Sheets "TPS - Pipeline & Activity Tracking" untuk tracking funnel, aktivitas, dan training/sertifikasi. Panel AI di dalamnya menjawab pertanyaan dengan bukti dari database, Gmail, dan Google Calendar. AI hanya membaca data dan hanya menulis setelah pengguna menyetujui usulan.

Produksi: https://tpsone-dashboard.rroihans.id (nama Worker, database D1, dan domain tetap memakai `tpsone`). Login hanya untuk akun `@berca.co.id` yang terdaftar dan aktif di tabel `personnel`.

## Stack

- Hosting: Cloudflare Workers dengan static assets (SPA), satu Worker `tpsone-dashboard`.
- Frontend: React, TypeScript, TanStack Router (file-based), TanStack Query, TanStack Table, react-hook-form, Tailwind v4, shadcn/ui, Sonner.
- API: Hono (`basePath('/api')`), Hono RPC client, validasi zod di boundary.
- Database: D1 (binding `DB`, nama `tpsone-db`) dengan Drizzle ORM dan drizzle-kit.
- Auth: Better Auth dengan Google provider.
- AI: AI SDK v7 dan OpenRouter.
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

| Nama                   | Dipakai untuk                                                  |
| ---------------------- | -------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`   | Penandatanganan session Better Auth                            |
| `GOOGLE_CLIENT_ID`     | OAuth client Google                                            |
| `GOOGLE_CLIENT_SECRET` | OAuth client Google                                            |
| `OPENROUTER_API_KEY`   | Akses model AI lewat OpenRouter                                |
| `AI_PROVIDER_SECRET`   | Enkripsi API key provider AI (menu API), min. 32 karakter acak |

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

Aplikasi tidak meminta scope tulis ke Gmail atau Calendar. Jika admin Workspace membatasi aplikasi pihak ketiga, lihat `docs/IT-NOTES.md`.

## OpenRouter

1. Buat API key dan simpan sebagai secret `OPENROUTER_API_KEY`.
2. Pasang credit limit di dashboard OpenRouter untuk membatasi biaya.
3. Admin memilih model AI di Settings > AI. Model belum dipilih berarti chat AI tidak berjalan dan pesan di panel chat mengarahkan ke Settings. Admin juga bisa mengatur batas harian dan opsi ZDR di halaman yang sama.
4. Opsional: admin bisa memakai provider lain di menu **API** (khusus admin): endpoint OpenAI-compatible (OpenAI, OpenRouter, DeepSeek, dll.) atau Anthropic, dengan API key milik organisasi. Key disimpan terenkripsi memakai secret `AI_PROVIDER_SECRET` dan tidak pernah ditampilkan lagi. Provider yang dipilih berlaku untuk semua pengguna; tanpa provider aktif, Asisten AI memakai OpenRouter bawaan.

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

## Alur rilis

Deploy otomatis (staging setelah CI hijau, production manual dengan approval) dijelaskan di `docs/DEPLOY-CLOUDFLARE.md`. Langkah manual di bawah tetap berlaku jika deploy dilakukan dari laptop.

1. Pastikan `npm run typecheck`, `npm run lint`, `npm run build`, dan `npm test` lulus, lalu CI hijau.
2. Catat bookmark Time Travel sebelum migrasi remote. Bookmark dipakai untuk memulihkan database jika migrasi gagal:

   ```sh
   npx wrangler d1 time-travel info tpsone-db
   ```

   Pada Workers Free, Time Travel menyimpan riwayat 7 hari. Untuk migrasi besar, ekspor juga database dengan `npx wrangler d1 export tpsone-db --remote --output=<file>.sql`.
3. Terapkan migrasi remote: `npm run db:migrate:remote`.
4. Deploy: `npm run deploy`.
5. Buat tag git `v<versi>` sesuai field `version` di `package.json`, lalu push tag.
6. Cek `https://tpsone-dashboard.rroihans.id/api/health`. Respons memuat versi aplikasi.
7. Jalankan checklist di `docs/SMOKE-TEST.md`.

## Aturan versi

- Sumber versi tunggal adalah field `version` di `package.json`. Format `0.<nomor task utama terakhir>.<patch>`. Task 13 (rilis MVP) menghasilkan `1.0.0`.
- Setiap task utama (task bernomor bulat di `tasks.md`) yang selesai menaikkan minor: `npm version 0.<N>.0 --no-git-tag-version`. Perbaikan antar task naik patch.
- Versi dibaca dari `APP_VERSION` di `shared/version.ts`. Jangan menulis angka versi di tempat lain.
- Tag git dibuat saat deploy, bukan saat task selesai.

## Struktur

- `src/`: React SPA. Route ada di `src/routes/`, komponen fitur di `src/components/`.
- `worker/`: Hono app. Entry di `worker/index.ts`, logika bisnis di `worker/services/`, aturan izin di `worker/policy.ts`.
- `shared/`: kode yang dipakai browser dan Worker (zod schema, konstanta stage, helper tanggal dan format).
- `migrations/`: migrasi SQL untuk D1.
- `test/`: unit test di `test/unit/`, integrasi dengan D1 lokal di `test/integration/`.

## Dokumentasi

- `docs/IT-NOTES.md`: kebijakan Workspace, OAuth, dan pengiriman data ke penyedia model.
- `docs/metrics.md`: definisi metrik (aging, BANT, stage, dan rekap).
- `docs/OPERATIONS.md`: jumlah query D1 per request, batas platform Workers Free, dan langkah pemantauan CPU time dan Error 1102.
- `docs/SMOKE-TEST.md`: checklist smoke test per role sebelum dan sesudah rilis.
- `docs/DEPLOY-CLOUDFLARE.md`: setup staging, deploy otomatis dari GitHub Actions, backup harian ke R2, dan pemulihan.

## Roadmap

Dari `design.md` (Future Roadmap). Belum masuk MVP:

- Domain-wide delegation jika aturan wajib CC tidak cukup. Butuh persetujuan admin dan keputusan privasi.
- Workers Paid jika AI dipakai rutin atau Error 1102 muncul (lihat `docs/OPERATIONS.md`).
- Sinkronisasi email harian dengan klasifikasi ke project dan usulan aktivitas yang perlu disetujui.
- Pencarian semantik project dengan Cloudflare Vectorize.
- Cache laporan dengan KV atau Cache API.
- Halaman audit log untuk admin.
- Tool AI `log_activity` dengan bukti dari Gmail dan Calendar, serta bukti untuk stage.
- Mapping vendor ke customer dari sheet Legend.
- Ekspor laporan (CSV, Excel, PDF).
- Test E2E dengan Playwright.
