# Deploy Multi-Tenant Tahap_1 (v1.3.0)

Sumber: `.kiro/specs/multi-tenant/design.md` bagian "Rencana deploy" > "Tahap_1 (v1.3.0)" dan task 19 di `tasks.md`.

Semua perintah `--remote`, deploy, dan push dijalankan user sendiri, atau oleh agent hanya jika user memintanya secara eksplisit dan menyetujui tiap perintah. Migrasi yang diterapkan: `migrations/0018_multi_tenant.sql`.

Tabel yang diberi `tenant_id` oleh migrasi (7 tabel): `products`, `personnel_products`, `projects`, `project_products`, `project_stages`, `activities`, `evidence`. Tabel `audit_log` mendapat `tenant_id` nullable dan `suggestions` mendapat `sender_tenants_json`. Keduanya tidak ikut cek NULL.

Catat hasil setiap cek di sebelah perintahnya. Jalankan langkah 3 dan 5 sebelum dan sesudah migrasi, lalu bandingkan hasilnya.

## 0. Prasyarat

- [ ] `git push` supaya CI berjalan di commit yang akan di-deploy.
- [ ] CI hijau (typecheck, lint, seluruh test).
- [ ] `package.json` = `1.3.0` dan entri teratas `shared/changelog.ts` = `1.3.0` (tanggal dibetulkan ke tanggal deploy bila berbeda).

## 1. Umumkan jeda input

Umumkan ke tim: jeda input sekitar 15 menit. Antara migrasi dan deploy, Worker lama masih jalan dan bisa menulis baris dengan `tenant_id` NULL (dibereskan di langkah 6).

## 2. Simpan angka pembanding

Simpan respons dari DevTools browser di produksi:

- `GET /api/reports/summary` untuk ALL, bulan berjalan, dan bulan lalu (Management View).
- `GET /api/certifications`.
- Daftar "Perlu perhatian".

Rekap training mencakup sertifikasi personnel nonaktif, jadi simpan respons apa adanya.

## 3. SQL cek sebelum migrasi

Jumlah baris per tabel:

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT (SELECT count(*) FROM products) AS products, (SELECT count(*) FROM personnel_products) AS personnel_products, (SELECT count(*) FROM projects) AS projects, (SELECT count(*) FROM project_products) AS project_products, (SELECT count(*) FROM project_stages) AS project_stages, (SELECT count(*) FROM activities) AS activities, (SELECT count(*) FROM evidence) AS evidence, (SELECT count(*) FROM audit_log) AS audit_log, (SELECT count(*) FROM suggestions) AS suggestions"
```

Memakai subquery, bukan `UNION ALL`: D1 menolak `UNION ALL` 9 bagian dengan "too many terms in compound SELECT".

Hasil sebelum migrasi (2026-11-28): products 16, personnel_products 22, projects 191, project_products 192, project_stages 403, activities 3, evidence 0, audit_log 1065, suggestions 4.

Jumlah personnel seluruhnya dan yang aktif:

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) AS total, sum(active) AS aktif FROM personnel"
```

Hasil sebelum migrasi: total 10, aktif 10. Duplikat nama produk: kosong. Yatim: 0 dan 0.

Nama produk duplikat (harus kosong):

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT lower(name), count(*) FROM products GROUP BY 1 HAVING count(*) > 1"
```

Relasi produk yatim (harus 0 dan 0):

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) FROM project_products WHERE product_id NOT IN (SELECT id FROM products)"
```

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) FROM personnel_products WHERE product_id NOT IN (SELECT id FROM products)"
```

Jika duplikat tidak kosong atau yatim bukan 0, berhenti dan laporkan. Jangan lanjut migrasi.

## 4. Catat bookmark Time Travel

```
npx wrangler d1 time-travel info tpsone-db
```

`Bookmark sebelum migrasi: 000001ef-00000000-00005131-7a5324303f5ffe7cd4ed041f538d4c5b`

## 5. Terapkan migrasi dan cek sesudahnya

```
npm run db:migrate:remote
```

Jika gagal, D1 membatalkan file migrasi itu seluruhnya. Perbaiki, lalu ulangi dari langkah 3.

Cek sesudah migrasi:

1. Jumlah baris per tabel: ulangi SQL jumlah baris di langkah 3. Hasilnya harus sama.

2. `tenant_id IS NULL` harus 0 untuk tiap tabel berikut (satu perintah per tabel):

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) FROM products WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) FROM personnel_products WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) FROM projects WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) FROM project_products WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) FROM project_stages WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) FROM activities WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) FROM evidence WHERE tenant_id IS NULL"
```

3. Jumlah keanggotaan sama dengan jumlah seluruh personnel (hasil harus 1):

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT (SELECT count(*) FROM tenant_members) = (SELECT count(*) FROM personnel)"
```

4. `active` keanggotaan sama dengan `personnel.active` (hasil harus 0):

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) FROM tenant_members tm JOIN personnel p ON p.id = tm.personnel_id WHERE tm.active <> p.active"
```

5. `tenants` berisi tepat satu baris, `tnt_tps1` (nama "TPS 1", status `active`):

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT * FROM tenants"
```

## 6. Deploy, cek ulang, dan backfill

```
npm run deploy
```

Ulangi cek NULL (7 perintah) dan cek keanggotaan (langkah 5 butir 3 dan 4). Jika Worker lama sempat menulis selama jeda, jalankan backfill berikut. Jalankan hanya yang cek NULL-nya bukan 0. Backfill audit_log dan suggestions aman dijalankan selalu, karena hanya menyentuh baris NULL.

Backfill `tenant_id` (satu perintah per tabel):

```
npx wrangler d1 execute tpsone-db --remote --command "UPDATE products SET tenant_id = 'tnt_tps1' WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "UPDATE personnel_products SET tenant_id = 'tnt_tps1' WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "UPDATE projects SET tenant_id = 'tnt_tps1' WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "UPDATE project_products SET tenant_id = 'tnt_tps1' WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "UPDATE project_stages SET tenant_id = 'tnt_tps1' WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "UPDATE activities SET tenant_id = 'tnt_tps1' WHERE tenant_id IS NULL"
```

```
npx wrangler d1 execute tpsone-db --remote --command "UPDATE evidence SET tenant_id = 'tnt_tps1' WHERE tenant_id IS NULL"
```

Backfill audit lama (hanya entitas Data_Per_Tenant) dan snapshot saran:

```
npx wrangler d1 execute tpsone-db --remote --command "UPDATE audit_log SET tenant_id = 'tnt_tps1' WHERE tenant_id IS NULL AND entity IN ('project', 'project_stage', 'activity', 'product')"
```

Memakai json_array/json_object supaya tidak ada kutip ganda di dalam argumen (PowerShell memecah \" jadi beberapa argumen). Hasilnya sama persis dengan string di migrasi 0018.

```
npx wrangler d1 execute tpsone-db --remote --command "UPDATE suggestions SET sender_tenants_json = json_array(json_object('id', 'tnt_tps1', 'name', 'TPS 1')) WHERE sender_tenants_json IS NULL"
```

Jika Worker lama menambah atau menonaktifkan personnel selama jeda, buat ulang keanggotaan yang hilang, lalu samakan `active`. Ini hanya benar selama TPS 1 adalah satu-satunya Tenant.

```
npx wrangler d1 execute tpsone-db --remote --command "INSERT OR IGNORE INTO tenant_members (tenant_id, personnel_id, is_tenant_admin, active, created_at, updated_at) SELECT 'tnt_tps1', id, 0, CASE WHEN active = 1 THEN 1 ELSE 0 END, 1795737600000, 1795737600000 FROM personnel"
```

```
npx wrangler d1 execute tpsone-db --remote --command "UPDATE tenant_members SET active = (SELECT p.active FROM personnel p WHERE p.id = tenant_members.personnel_id) WHERE tenant_id = 'tnt_tps1' AND active <> (SELECT p.active FROM personnel p WHERE p.id = tenant_members.personnel_id)"
```

Setelah backfill, ulangi cek NULL dan cek keanggotaan sampai hasilnya sesuai.

## 7. Verifikasi

- [ ] `GET /api/health` menampilkan `1.3.0`.
- [ ] Login berhasil.
- [ ] Topbar menampilkan label "TPS 1" tanpa picker.
- [ ] Angka Management View dan Sertifikasi sama dengan langkah 2.
- [ ] Buat tag git `v1.3.0` (dan push tag atas keputusan user).

## Hasil deploy 2026-11-28

- Jeda input tidak diumumkan dan angka pembanding langkah 2 tidak disimpan (hari Sabtu, tidak ada input). Cek angka diganti cek visual user.
- Migrasi `0018_multi_tenant.sql` diterapkan user: "Executed 37 commands".
- Sesudah migrasi: jumlah baris sama dengan sebelum migrasi, `tenant_id IS NULL` = 0 di 7 tabel, keanggotaan = 1, beda `active` = 0, `tenants` = satu baris `tnt_tps1` "TPS 1" `active`.
- Deploy Version ID: `d4e4c5c9-6c8e-4c86-b4f4-ecea1f07de6c`.
- Sesudah deploy: cek NULL 7 tabel = 0, keanggotaan = 1, beda `active` = 0. Backfill tidak dijalankan.
- `GET /api/health`: `{"status":"ok","version":"1.3.0"}`.
- Cek visual user: label "TPS 1" tampil di topbar.

## 8. Rollback (hanya jika verifikasi gagal)

| Kapan                          | Langkah                                                                                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migrasi gagal                  | Tidak perlu tindakan. D1 tidak menerapkan file itu.                                                                                                                   |
| Migrasi sukses, sebelum deploy | `npx wrangler d1 time-travel restore tpsone-db --bookmark=<bookmark langkah 4>`                                                                                       |
| Sesudah deploy                 | Urutan wajib: (1) `npx wrangler rollback`, (2) `npx wrangler d1 time-travel restore tpsone-db --bookmark=<bookmark langkah 4>`, (3) cek angka lagi seperti langkah 2. |

Urutan rollback sesudah deploy: Worker dikembalikan lebih dulu supaya tidak ada Worker baru yang membaca schema lama. Restore mengembalikan seluruh database ke titik bookmark, termasuk tabel `d1_migrations`, jadi migrasi 0018 bisa diterapkan ulang nanti.

Umumkan ke tim bahwa data yang ditulis sesudah bookmark hilang, sebelum restore dijalankan. Time Travel menyimpan 7 hari di Free dan 30 hari di Workers Paid.
