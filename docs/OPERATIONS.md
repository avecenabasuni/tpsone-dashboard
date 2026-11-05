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

Test memakai `test/helpers/counting-db.ts`. Satu `db.batch()` dihitung satu query, sama seperti cara D1 menghitung batas per invocation.

## Anggaran subrequest chat

- Kode menghitung 8 langkah LLM (`MAX_STEPS`) dan 24 panggilan Google, total 32, di bawah batas 50 per request Workers Free (`worker/ai/budget.ts`).
- **Belum terverifikasi:** halaman Limits Cloudflare yang dibaca saat menyusun dokumen ini menyatakan bahwa panggilan ke layanan Cloudflare seperti D1 juga dihitung sebagai subrequest. Jika itu berlaku, giliran terburuk bisa mencapai 32 + 40 = 72, di atas batas 50. Anggaran di kode dan design.md belum memperhitungkan query D1. Perlu dicek di produksi (lihat langkah [USER] di bawah).

## Langkah [USER]: memantau CPU time dan Error 1102

1. Buka Cloudflare dashboard, lalu Workers & Pages, lalu `tpsone-dashboard`.
2. Buka Metrics, lalu Errors, lalu Invocation Statuses. Catat jumlah `Exceeded CPU` (Error 1102) dan `Exceeded Memory` selama 7 hari terakhir.
3. Buka tampilan Observability (log dan trace) dan filter rute `/api/chat` dan `/api/reports/summary`. Catat CPU time jika tampilannya tersedia di akun Anda.
4. Cari pesan error yang memuat "subrequest" pada rute `/api/chat`. Jika ada, catat waktunya dan jumlah giliran chat yang gagal.
5. Simpan hasilnya di catatan rilis. Angka ini dibutuhkan untuk keputusan upgrade di bawah.

## Rekomendasi

- Tetap di Workers Free untuk sekarang.
- Upgrade ke Workers Paid ($5/bulan) jika Error 1102 muncul, atau jika AI dipakai rutin. Paid memberi CPU default 30 detik, 10.000 subrequest per request, dan 1.000 query D1 per invocation. Sumber batas: halaman Limits Cloudflare dan design.md.
- Upgrade juga menyelesaikan kemungkinan batas subrequest di atas, tetapi belum diverifikasi di produksi.

## Utang yang ditunda

- `reportSummary` membaca seluruh tabel project, stage, aktivitas, sertifikasi, dan personnel, lalu memfilter di memori. Biaya CPU naik seiring jumlah data. Perbaikannya mendorong filter TPS dan rentang tanggal ke SQL. Dikerjakan setelah rilis, saat data sudah cukup untuk diukur.
