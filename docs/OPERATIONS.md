# Operasi: batas platform dan jumlah query

Dokumen ini mencatat batas Workers Free yang dipakai aplikasi, jumlah query D1 per request, dan langkah pemantauan. Angka yang diukur ditandai **terukur**. Angka dari kode atau batas uji ditandai **batas**. Angka dari perkiraan kode ditandai **perkiraan**.

Ringkasan batas Workers Free dan Paid ada di `.kiro/specs/tpsone-dashboard/design.md` (bagian Platform Limits).

## Query D1 per request

| Jalur                                                                            | Query D1                                                                           | Status      | Sumber                                                                   |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------ |
| Session middleware (setiap request yang butuh login)                             | 1 (`personnel`), ditambah 0–1 dari Better Auth jika cookie cache 5 menit tidak ada | perkiraan   | `worker/middleware/session.ts`                                           |
| Laporan `GET /api/reports/summary` (Management View, bulan `ALL` dan satu bulan) | 2: `loadSettings` (1) dan satu `db.batch()` (1)                                    | **terukur** | `test/integration/reports.test.ts`, test "jumlah query D1 reportSummary" |
| Giliran chat terburuk (8 langkah, 5 tool database paralel per langkah)           | ≤ 40                                                                               | batas uji   | `test/integration/ai-chat.test.ts` test (j)                              |
| Approval `add_stage` (satu eksekusi tool)                                        | `ADD_STAGE_DB_QUERIES` = 7, ditambah overhead giliran dan session                  | batas atas  | `worker/ai/tools/write.ts`                                               |

Cara mengulang pengukuran laporan:

```
npx vitest run test/integration/reports.test.ts -t "jumlah query"
```

Test memakai `test/helpers/counting-db.ts`. Satu `db.batch()` dihitung satu query, sama seperti cara D1 menghitung batas per invocation. Halaman D1 Limits menulis: "a `db.batch()` call counts as a single query against it, not one query per statement".

## Anggaran subrequest chat

Kutipan dari [halaman Limits Cloudflare](https://developers.cloudflare.com/workers/platform/limits/) dan [halaman D1 Limits](https://developers.cloudflare.com/d1/platform/limits/), dibaca ulang pada 6 November 2026.

- (a) Fetch eksternal per giliran chat: OpenRouter 8 langkah LLM (`MAX_STEPS`) dan 24 panggilan Google, total 32. Batasnya baris "Subrequests per invocation" dengan nilai 50 untuk Workers Free. Sumber: `worker/ai/budget.ts`.
- (b) Query D1 dibatasi sendiri sampai ≤ 40 per giliran (test (j) di `test/integration/ai-chat.test.ts`). Halaman D1 Limits mencantumkan "Queries per Worker invocation (read subrequest limits)" dengan nilai 50 untuk Free. Halaman Limits juga mencantumkan "Subrequests to internal services" dengan nilai 1,000 untuk Free. Halaman Limits mendefinisikan subrequest sebagai "any request a Worker makes using the Fetch API or to Cloudflare services like R2, KV, or D1".
- (c) Apakah panggilan D1 ikut dihitung di kuota 50 belum pasti, jadi tetap dipantau lewat langkah [USER] nomor 4.

## Langkah [USER]: memantau CPU time dan Error 1102

1. Buka Cloudflare dashboard, lalu Workers & Pages, lalu `tpsone-dashboard`.
2. Buka Metrics, lalu Errors, lalu Invocation Statuses. Catat jumlah `Exceeded CPU` (Error 1102) dan `Exceeded Memory` selama 7 hari terakhir.
3. Buka tampilan Observability (log dan trace) dan filter rute `/api/chat` dan `/api/reports/summary`. Catat CPU time jika tampilannya tersedia di akun Anda.
4. Cari pesan error yang memuat "subrequest" pada rute `/api/chat`. Jika ada, catat waktunya dan jumlah giliran chat yang gagal.
5. Simpan hasilnya di catatan rilis. Angka ini dibutuhkan untuk keputusan upgrade di bawah.

## Rekomendasi

- Tetap di Workers Free untuk sekarang.
- Upgrade ke Workers Paid ($5/bulan) jika Error 1102 muncul, atau jika AI dipakai rutin. Paid memberi CPU time default 30 detik per request, "Subrequests per invocation" 10,000, dan "Queries per Worker invocation" 1000 untuk D1. CPU time bisa dinaikkan sampai 5 menit hanya dengan mengisi `limits.cpu_ms` di `wrangler.jsonc` (halaman Limits: "5 min (default: 30 seconds)"). Sumber batas: halaman Limits Cloudflare, halaman D1 Limits, dan design.md.
- Paid juga memberi ruang lebih untuk batas subrequest di bagian atas jika panggilan D1 ikut dihitung. Ini belum diverifikasi di produksi.

## Utang yang ditunda

- `reportSummary` membaca seluruh tabel project, stage, aktivitas, sertifikasi, dan personnel, lalu memfilter di memori. Biaya CPU naik seiring jumlah data. Perbaikannya mendorong filter TPS dan rentang tanggal ke SQL. Dikerjakan setelah rilis, saat data sudah cukup untuk diukur.
- Kolom `products.name` masih punya indeks unik lama `products_name_unique` (beda huruf besar-kecil). Sejak migrasi 0013, indeks `products_name_lower_uq` sudah mencakupnya, jadi indeks lama redundan. Biayanya kecil untuk tabel produk. Indeks lama bisa dihapus lewat migrasi baru jika tabel sudah besar.
