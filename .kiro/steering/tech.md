---
inclusion: always
---

# Tech Steering

## Stack

| Area            | Pilihan                                                                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hosting         | Cloudflare Workers + static assets (SPA), satu Worker `tpsone-dashboard`, custom domain `tpsone-dashboard.rroihans.id`                                      |
| Build dan dev   | Vite + `@cloudflare/vite-plugin` (template C3 `--framework=react`)                                                                                          |
| Frontend        | React, TypeScript, TanStack Router (file-based), TanStack Query, TanStack Table, react-hook-form, Tailwind v4, shadcn/ui, lucide-react, Sonner, AI Elements |
| API             | Hono (`basePath('/api')`), Hono RPC client `hc<AppType>`, `@hono/zod-validator`                                                                             |
| Validasi        | zod (schema bersama di `shared/`)                                                                                                                           |
| Database        | D1 (binding `DB`, nama `tpsone-db`) + Drizzle ORM + drizzle-kit                                                                                             |
| Auth            | Better Auth (Google provider, adapter Drizzle sqlite)                                                                                                       |
| AI              | `ai` (AI SDK) v7, `@openrouter/ai-sdk-provider`, `@ai-sdk/react`                                                                                            |
| Google API      | REST `fetch` + zod (Gmail dan Calendar). Jangan pakai `googleapis`                                                                                          |
| Test            | Vitest + `@cloudflare/vitest-plugin`                                                                                                                        |
| Lint dan format | Biome                                                                                                                                                       |
| CI              | GitHub Actions (typecheck, lint, test)                                                                                                                      |

## Versi minimum

- Node.js ≥ 22 (dibutuhkan AI SDK v7 dan provider OpenRouter yang ESM-only).
- TypeScript dengan `strict: true` dan `noUncheckedIndexedAccess: true`.
- zod ≥ 4.5 (lebih hemat memori di Workers).
- `ai` ^7 dan rilis `@openrouter/ai-sdk-provider` untuk `ai@^7`.
- `vitest` ^4.1 dengan `@cloudflare/vitest-plugin`. Jangan pakai `@cloudflare/vitest-pool-workers`.
- Tailwind v4.
- drizzle-kit di-pin ke versi yang output migrasinya berupa file `.sql` datar yang dibaca `wrangler d1 migrations apply`.

## Prinsip

- **Library dulu.** Sebelum menulis kode sendiri, cek apakah sudah dicakup library di stack (shadcn component, TanStack, Better Auth, AI SDK, AI Elements). Tambahkan dependency baru hanya jika manfaatnya jelas, dan sebutkan alasannya.
- **YAGNI.** Kerjakan sesuai task di `tasks.md`. Jangan menambah fitur atau refactor di luar scope tanpa persetujuan user.
- **Verifikasi API yang cepat berubah.** Langkah bertanda **[VERIFY]** di `tasks.md` wajib dicek di dokumentasi terbaru: Better Auth CLI dan `linkSocial`, AI SDK v7 `toolApproval` dan API approval di `useChat`, parameter provider OpenRouter (`data_collection`, ZDR, usage accounting), format output drizzle-kit, dan konfigurasi `@cloudflare/vitest-plugin`.

## Konvensi kode

- **Validasi di boundary:** setiap route memvalidasi body, params, dan query dengan zod. Schema yang dipakai client dan server ada di `shared/schemas/`.
- **Service layer:** route hanya parsing input dan memanggil service. Logika bisnis, policy, dan penulisan DB ada di `worker/services/`. Service menerima `ServiceCtx` (`db`, `actor`, `source`, `now`).
- **Otorisasi:** selalu lewat fungsi di `worker/policy.ts`, dipanggil di service, termasuk saat tool AI dieksekusi. UI hanya menyembunyikan tombol.
- **Penulisan multi-tabel:** D1 tidak punya transaksi interaktif. Gunakan `db.batch([...])` untuk penulisan atomik (data + relasi + `audit_log`).
- **Audit:** setiap create, update, delete, dan merge menambahkan statement `audit_log` ke batch yang sama.
- **Waktu:**
  - Tanggal bisnis berupa `YYYY-MM-DD` di Asia/Jakarta. Timestamp berupa epoch ms UTC.
  - "Hari ini" dan batas bulan memakai helper `shared/dates.ts`. Jangan memakai `new Date()` mentah untuk logika tanggal bisnis.
  - Service memakai `ctx.now`, bukan `Date.now()`, supaya test deterministik.
- **Uang:** rupiah disimpan sebagai integer. Format tampilan dengan `Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 })`.
- **ID:** `crypto.randomUUID()`. Seed memakai ID tetap yang mudah dibaca (contoh `div_eri`).
- **Error:** lempar `AppError(code, message, fields?)`. Error handler memetakannya ke format `{ error: { code, message, fields?, requestId } }`.
- **SQL:** hanya lewat Drizzle atau template `sql` berparameter. Jangan pernah menyusun SQL dari string input.
- **Pencarian `LIKE`:** potong input ke 50 byte dan escape `%` dan `_`.
- **Bulk insert:** maksimal 100 bound parameter per query, jadi pecah jika perlu.
- **Nilai turunan:** dihitung saat query, bukan disimpan (kecuali cache `current_stage` dan `is_closed` yang diperbarui di batch yang sama).
- **Format kode:** ikuti Biome. Jalankan `npm run lint` sebelum commit.

## Versi aplikasi

- Sumber tunggal versi adalah field `version` di `package.json`, dengan format `0.<nomor task utama terakhir yang selesai>.<patch>`. Contoh: Task 8 selesai menjadi `0.8.0`, perbaikan sesudahnya `0.8.1`, Task 9 selesai `0.9.0`. Versi `1.0.0` dipakai saat Task 13 (rilis MVP) selesai.
- **Wajib bump** setiap task utama (task bernomor bulat di `tasks.md`) selesai. Jalankan `npm version 0.<N>.0 --no-git-tag-version` di commit terakhir task itu, sebelum task utama dicentang. Perbaikan yang di-deploy di antara task utama menaikkan patch dengan `npm version patch --no-git-tag-version`.
- Versi dibaca lewat `APP_VERSION` di `shared/version.ts`, yang tampil kecil di footer sidebar dan di `GET /api/health`. Jangan menulis angka versi di tempat lain, termasuk `vars` di `wrangler.jsonc`.
- Tag git `v<versi>` dibuat saat deploy, bukan saat task dikerjakan.
- Setiap kenaikan versi WAJIB menambahkan entri baru di paling atas `shared/changelog.ts` (versi, tanggal rilis, `sections` berisi poin perubahan untuk pengguna yang dikelompokkan, `highlight` hanya untuk rilis besar, dan `feedback` untuk masukan pengguna di luar kotak saran; ikuti blok FORMAT di komentar awal `shared/changelog.ts`, yang mengacu ke Keep a Changelog) di commit yang sama. `test/unit/changelog.test.ts` gagal jika entri teratas tidak sama dengan versi di package.json.

## Keamanan

- Secret hanya di `wrangler secret put` (produksi) dan `.dev.vars` (lokal, di-gitignore). Jangan pernah meng-commit, mencetak, atau menulis secret ke file lain. Agent tidak meminta user menempelkan nilai secret di chat.
- Secret yang dipakai: `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OPENROUTER_API_KEY`.
- Login: `hd = berca.co.id` dicek di server, ditambah allowlist `personnel` di database hooks Better Auth.
- Token Google terenkripsi (`encryptOAuthTokens`) dan hanya dipakai di server.
- Scope Google read-only: `gmail.readonly`, `calendar.readonly`.
- Konten email/event adalah data tidak tepercaya. Bungkus dalam `untrusted_content` dan jangan biarkan konten itu memicu penulisan tanpa approval.
- Request yang mengubah data dilindungi `csrf()` Hono dan `trustedOrigins` Better Auth.
- Log tidak boleh berisi token, isi email, atau output tool lengkap.
- OpenRouter: kirim provider preference `data_collection: "deny"`, dengan opsi ZDR.

## Batas platform (Free tier)

- Workers: 100k request/hari, 10 ms CPU per request (menunggu I/O tidak dihitung), 50 subrequest per request, memori 128 MB.
- D1: 500 MB per database, 50 query per invocation, `LIKE` maksimal 50 byte, 100 bound parameter per query, tidak ada transaksi interaktif, Time Travel 7 hari.
- Anggaran per giliran chat: maksimal 8 langkah LLM, 24 panggilan Google, 3 `read_email`, dan target ≤ 40 query D1.
- Jika Error 1102 (CPU) mulai muncul, rekomendasikan Workers Paid ($5/bulan) sebelum optimasi besar.

## Perintah umum

Script dibuat di Task 1 dan Task 2. Nama berikut adalah target.

| Tujuan                               | Perintah                         |
| ------------------------------------ | -------------------------------- |
| Dev server (dijalankan user sendiri) | `npm run dev`                    |
| Typecheck                            | `npm run typecheck`              |
| Lint dan format                      | `npm run lint`                   |
| Test sekali jalan                    | `npm test` (`vitest run`)        |
| Generate tipe Env                    | `npx wrangler types`             |
| Generate migrasi dari schema         | `npm run db:generate`            |
| Terapkan migrasi lokal (dijalankan user sendiri) | `npm run db:migrate:local` |
| Terapkan migrasi remote              | `npm run db:migrate:remote`      |
| Build dan deploy                     | `npm run deploy`                 |
| Set secret produksi                  | `npx wrangler secret put <NAMA>` |

## Lingkungan

- Laptop developer memakai Windows dengan PowerShell (pwsh). Gunakan sintaks perintah yang kompatibel dan pisahkan perintah dengan `;` jika perlu.
- Jangan menjalankan dev server, watcher, atau perintah interaktif dari agent. Minta user menjalankan perintah interaktif di terminal.
- Jangan meminta user mencoba fitur lewat `npm run dev`, karena login Google tidak dikonfigurasi di lokal. Demo dilakukan di produksi setelah deploy.
- Vitest selalu dijalankan sekali jalan (`vitest run`), bukan mode watch.
