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

# Deploy Multi-Tenant Tahap_2 (v1.4.0)

Sumber: `.kiro/specs/multi-tenant/design.md` bagian "Rencana deploy" > "Tahap_2 (v1.4.0)" dan task 30 di `tasks.md`.

Tahap_2 tidak menerapkan migrasi. Semua tabel dan kolom sudah dibuat di `0018_multi_tenant.sql`, jadi Tahap_2 hanya mengganti Worker dan SPA. Jangan jalankan `npm run db:migrate:remote`. Jika `migrations/` ternyata berisi file baru sesudah 0018, berhenti: rencana ini perlu diperbarui dengan langkah bookmark dan cek seperti Tahap_1.

Fitur baru: Settings > Tim (buat, ganti nama, arsip, aktifkan kembali, hapus permanen, anggota, pindah tim), pemilih tim di topbar, Field_Tenant di form tambah, kolom Tim, laporan per tim, Halaman_Belum_Terdaftar, header `X-Tenant-Ids` dari client, `PUT /api/me/tenant-selection`, tambah tipe aktivitas hanya admin, dan pelepasan produk saat resign. Keanggotaan TPS 1 otomatis saat tambah atau aktifkan kembali personnel tidak ada lagi.

Semua perintah `--remote`, deploy, dan push dijalankan user sendiri, atau oleh agent hanya jika user memintanya secara eksplisit dan menyetujui tiap perintah.

## T2-1. Sebelum deploy

- [ ] Tahap_1 sudah berjalan di produksi, dan cek sesudah migrasi Tahap_1 (langkah 5 butir 2 sampai 5 di atas) masih lulus.
- [ ] `git push` supaya CI berjalan di commit yang akan di-deploy, lalu CI hijau (typecheck, lint, seluruh test).
- [ ] `package.json` = `1.4.0` dan entri teratas `shared/changelog.ts` = `1.4.0` (tanggal dibetulkan ke tanggal deploy bila berbeda).

## T2-2. Catat bookmark sebelum Tenant kedua dibuat

Tahap_2 tidak mengubah schema, tetapi bookmark ini menjadi titik pulih sebelum Tenant kedua atau keanggotaan baru dibuat.

```
npx wrangler d1 time-travel info tpsone-db
```

`Bookmark sebelum Tahap_2: 0000020b-00000000-00005133-c9c133c83bd1401514bb91a5f7e9b645` (2026-11-30 23.01 WIB, sebelum deploy v1.4.0)

## T2-3. Deploy

```
npm run deploy
```

Worker dan SPA ikut dalam satu deploy. Dialog tambah personnel di SPA v1.3.0 tidak kompatibel dengan server v1.4.0 (untuk staff, v1.3.0 mengirim `product_ids` tanpa `tenant_id`, yang ditolak 400 "Pilih tim dulu sebelum memilih produk."). Ini bukan masalah, karena keduanya di-deploy bersama. Tab browser yang masih memuat SPA lama cukup di-refresh.

`Deploy Version ID: 7f6a93d1-8414-464b-861e-4be10f0a6ac6` (2026-11-30, setelah CI `e820d2f` hijau; `/api/health` = 1.4.0, tag `v1.4.0` = `e820d2f` di-push)

## T2-4. Verifikasi

- [ ] `GET /api/health` menampilkan `1.4.0`.
- [ ] Dengan satu Tenant, topbar tetap menampilkan label "TPS 1" tanpa picker.
- [ ] Angka Management View sama dengan sebelum deploy.
- [ ] Admin_Global membuka Settings > Tim dan melihat "TPS 1" dengan jumlah Anggota aktif yang benar.

## T2-5. Tenant kedua dan tag

- [ ] Buat Tenant kedua hanya setelah verifikasi T2-4 lulus.
- [ ] Uji pemilih tim dan Field_Tenant di produksi dengan Tenant uji, lalu arsip dan hapus permanen Tenant uji jika tidak dipakai.
- [ ] Buat tag git `v1.4.0` (dan push tag atas keputusan user).

## T2-6. Rollback Tahap_2

| Kapan                                             | Langkah                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sebelum Tenant kedua dibuat                       | `npx wrangler rollback` ke Worker v1.3.0. Database tidak perlu dipulihkan, karena schema sama dan data masih satu Tenant.                                                                                                                                                                                                                                                                                                                         |
| Sesudah Tenant kedua atau keanggotaan baru dibuat | `npx wrangler rollback` ke v1.3.0 tetap aman untuk isolasi data, karena filter Tenant ada di server Tahap_1. Keterbatasannya: tanpa picker dan Field_Tenant, actor dengan lebih dari 1 Tenant memakai semua Tenant_Akses dan request create tanpa `tenant_id` dibalas 400 "Pilih tim.", dan personnel baru otomatis masuk TPS 1. Jika keterbatasan ini tidak bisa diterima, restore bookmark T2-2 (data sesudah bookmark hilang, umumkan ke tim). |

Keterbatasan tambahan rollback ke v1.3.0: di v1.4.0 personnel bisa dibuat tanpa Tim, dan resign atau pindah tim bisa meninggalkan personnel tanpa keanggotaan aktif. Setelah rollback ke v1.3.0, personnel aktif tanpa keanggotaan tidak bisa login di v1.3.0 sampai ditambahkan ke TPS 1. v1.3.0 tidak punya Settings > Tim, jadi periksa dulu daftar personnel aktif tanpa keanggotaan aktif sebelum memutuskan rollback.

```
npx wrangler d1 execute tpsone-db --remote --command "SELECT p.id, p.full_name FROM personnel p WHERE p.active = 1 AND NOT EXISTS (SELECT 1 FROM tenant_members tm WHERE tm.personnel_id = p.id AND tm.active = 1)"
```

Restore bookmark mengembalikan seluruh database ke titik T2-2, termasuk Tenant, keanggotaan, dan data yang dibuat sesudahnya. Time Travel menyimpan 7 hari di Free dan 30 hari di Workers Paid, jadi bookmark T2-2 hanya bisa dipakai dalam jangka itu.
