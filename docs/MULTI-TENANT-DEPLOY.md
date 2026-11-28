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
npx wrangler d1 execute tpsone-db --remote --command "SELECT 'products' AS t, count(*) AS n FROM products UNION ALL SELECT 'personnel_products', count(*) FROM personnel_products UNION ALL SELECT 'projects', count(*) FROM projects UNION ALL SELECT 'project_products', count(*) FROM project_products UNION ALL SELECT 'project_stages', count(*) FROM project_stages UNION ALL SELECT 'activities', count(*) FROM activities UNION ALL SELECT 'evidence', count(*) FROM evidence UNION ALL SELECT 'audit_log', count(*) FROM audit_log UNION ALL SELECT 'suggestions', count(*) FROM suggestions"
```

Jumlah personnel seluruhnya dan yang aktif:

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT count(*) AS total, sum(active) AS aktif FROM personnel"
```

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

`Bookmark sebelum migrasi: ____`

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

## 8. Rollback (hanya jika verifikasi gagal)

| Kapan                          | Langkah                                                                                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migrasi gagal                  | Tidak perlu tindakan. D1 tidak menerapkan file itu.                                                                                                                   |
| Migrasi sukses, sebelum deploy | `npx wrangler d1 time-travel restore tpsone-db --bookmark=<bookmark langkah 4>`                                                                                       |
| Sesudah deploy                 | Urutan wajib: (1) `npx wrangler rollback`, (2) `npx wrangler d1 time-travel restore tpsone-db --bookmark=<bookmark langkah 4>`, (3) cek angka lagi seperti langkah 2. |

Urutan rollback sesudah deploy: Worker dikembalikan lebih dulu supaya tidak ada Worker baru yang membaca schema lama. Restore mengembalikan seluruh database ke titik bookmark, termasuk tabel `d1_migrations`, jadi migrasi 0018 bisa diterapkan ulang nanti.

Umumkan ke tim bahwa data yang ditulis sesudah bookmark hilang, sebelum restore dijalankan. Time Travel menyimpan 7 hari di Free dan 30 hari di Workers Paid.
