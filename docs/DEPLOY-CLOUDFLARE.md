# Deploy ke Cloudflare (staging dan production)

Dokumen ini menjelaskan setup satu kali untuk deploy otomatis dari GitHub, backup harian, dan pengaturan performa. Alur rilis harian ada di README (bagian "Alur rilis").

## Ringkasan arsitektur

- Satu Worker per environment: `tpsone-dashboard` (production) dan `tpsone-dashboard-staging`.
- Masing-masing punya D1 sendiri: `tpsone-db` dan `tpsone-db-staging`. Data staging tidak pernah menyentuh production.
- Smart Placement aktif (`placement.mode = "smart"`): Worker dijalankan dekat D1 karena satu request bisa memicu beberapa query berurutan.
- Workflow GitHub Actions:
  - `ci.yml`: typecheck, lint, test, build untuk setiap PR dan push ke `main`.
  - `deploy.yml`: staging otomatis setelah CI hijau di `main`; production manual lewat "Run workflow" dengan approval.
  - `backup.yml`: ekspor D1 production setiap hari pukul 01.00 WIB ke bucket R2 privat.

## 1. Paket Cloudflare

Gunakan **Workers Paid**. Alasannya ada di `docs/OPERATIONS.md` (CPU time 30 detik per request, batas subrequest dan query D1 yang jauh lebih longgar, Time Travel 30 hari).

## 2. Buat resource (sekali)

Jalankan dengan akun Cloudflare milik organisasi (`npx wrangler login`):

```sh
# D1 staging di Asia-Pasifik. Lokasi tidak bisa diubah setelah dibuat.
npx wrangler d1 create tpsone-db-staging --location apac

# Bucket backup (privat; jangan diberi akses publik atau custom domain).
npx wrangler r2 bucket create tpsone-backups

# Bucket lampiran deal (privat; file hanya diunduh lewat API yang mengecek akses).
npx wrangler r2 bucket create tpsone-attachments-staging
npx wrangler r2 bucket create tpsone-attachments

# Hapus backup yang lebih tua dari 90 hari.
npx wrangler r2 bucket lifecycle add tpsone-backups expire-d1 d1/ --expire-days 90
```

Salin `database_id` dari hasil `d1 create` ke `env.staging.d1_databases[0].database_id` di `wrangler.jsonc`. Selama nilainya masih nol, job deploy staging dilewati dengan peringatan.

Untuk production baru (misalnya pindah ke akun Cloudflare Berca), buat juga `npx wrangler d1 create tpsone-db --location apac`, lalu ganti `database_id` dan `routes` di bagian top-level `wrangler.jsonc`.

## 3. Secret Worker

Isi untuk setiap environment (tanpa `--env` = production):

```sh
npx wrangler secret put BETTER_AUTH_SECRET --env staging
npx wrangler secret put GOOGLE_CLIENT_ID --env staging
npx wrangler secret put GOOGLE_CLIENT_SECRET --env staging
npx wrangler secret put OPENROUTER_API_KEY --env staging
npx wrangler secret put AI_PROVIDER_SECRET --env staging
```

`BETTER_AUTH_SECRET` harus berbeda antara staging dan production. Buat dengan `openssl rand -hex 32`.

Setelah deploy staging pertama, ganti `env.staging.vars.BETTER_AUTH_URL` dengan URL workers.dev yang sebenarnya (`https://tpsone-dashboard-staging.<subdomain-akun>.workers.dev`), lalu daftarkan `<URL>/api/auth/callback/google` sebagai Authorized redirect URI di OAuth client Google.

## 4. GitHub

Di repo: Settings → Secrets and variables → Actions.

Secrets (level repo):

- `CLOUDFLARE_API_TOKEN`: API token dengan izin **Workers Scripts: Edit**, **D1: Edit**, **Workers R2 Storage: Edit**, dan **Account Settings: Read**. Batasi ke akun organisasi saja.
- `CLOUDFLARE_ACCOUNT_ID`: ID akun Cloudflare.

Variables (opsional, untuk health check dan backup):

- `STAGING_URL`, `PRODUCTION_URL`: URL dasar tanpa garis miring di akhir.
- `BACKUP_BUCKET`: default `tpsone-backups`.

Environments (Settings → Environments):

- `staging`: tanpa aturan khusus.
- `production`: aktifkan **Required reviewers** supaya deploy production harus disetujui.

Jika repo adalah fork, aktifkan dulu GitHub Actions di tab Actions.

## 5. Rilis production

1. Pastikan staging sudah dicek (lihat `docs/SMOKE-TEST.md`).
2. Actions → Deploy → Run workflow → `production`.
3. Reviewer menyetujui job. Workflow mencatat bookmark Time Travel di log, menerapkan migrasi, deploy, lalu memanggil `/api/health`.
4. Buat tag git `v<versi>` sesuai `package.json`.

## Pemulihan

- Migrasi gagal atau data rusak: ambil bookmark dari log job production, lalu `npx wrangler d1 time-travel restore tpsone-db --bookmark=<bookmark>`.
- Lebih lama dari jendela Time Travel: unduh file dari R2 (`npx wrangler r2 object get tpsone-backups/<key> --file backup.sql.gz --remote`), ekstrak, lalu impor ke database baru dengan `npx wrangler d1 execute <db> --remote --file backup.sql`. Uji di database staging dulu.
- Deploy bermasalah tanpa perubahan database: `npx wrangler rollback` mengembalikan versi Worker sebelumnya.
