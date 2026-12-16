---
inclusion: always
---

# Product: RADAR (Report & Daily Activity Record)

Nama tampil produk adalah **RADAR** (konstanta `shared/brand.ts`); sebelumnya "TPS One Dashboard". Identifier infra (Worker `tpsone-dashboard`, D1 `tpsone-db`, domain, project Google Cloud) tetap memakai `tpsone`.

## Tujuan

Dashboard internal untuk tim TPS (Technical Product Specialist) Berca. Dashboard ini menggantikan Google Sheets "TPS - Pipeline & Activity Tracking" untuk tracking funnel, aktivitas, dan training/sertifikasi. AI chat di dalamnya menjawab pertanyaan dengan bukti dari database, Gmail, dan Google Calendar.

Spec lengkap: `.kiro/specs/tpsone-dashboard/` (requirements.md, design.md, tasks.md).

## Pengguna dan role

RBAC berjenjang (`shared/org.ts`, migrasi 0020). Atasan langsung disimpan di `personnel.supervisor_id`; jangkauan = diri sendiri dan seluruh bawahan (langsung maupun tidak langsung).

| Role      | Siapa                         | Inti hak akses                                                                                         |
| --------- | ----------------------------- | ------------------------------------------------------------------------------------------------------ |
| `staff`   | Anggota tim (TPS/PS)          | Melihat dan mengedit data milik sendiri saja                                                           |
| `spv`     | Supervisor                    | Melihat dan mengedit data timnya (bawahan langsung dan tidak langsung)                                 |
| `manager` | Manager departemen            | Seperti SPV untuk semua orang di bawahnya, ditambah kelola produk dan penugasan produk departemennya   |
| `gm`      | General Manager               | Melihat semua departemen (kecuali data admin), mengedit data bawahannya, akses semua Tenant aktif      |
| `admin`   | Developer/pengelola aplikasi  | Semua hak: kelola user, master data, divisi, settings AI. Tidak punya atasan dan tidak terlihat oleh non-admin |

- Departemen (TPS, PS) = Tenant. GM dan admin punya Tenant_Akses ke semua Tenant aktif.
- Atasan wajib personnel aktif non-admin dengan jenjang lebih tinggi; tidak boleh siklus.
- Kolom `is_admin` hanya cerminan `role = 'admin'` (legacy); keputusan izin memakai `role`.
- Filter jangkauan baca hanya lewat `inReach` dan `hideAdminsFromNonAdmin` di `worker/services/tenant-scope.ts`; aturan tulis hanya di `worker/policy.ts`.
- Deal bersama: satu project bisa dipegang beberapa divisi (`project_divisions`, owner per divisi). Baca project selalu lewat `projectVisible`; izin edit lewat `canEditSharedProject` (owner/atasan di salah satu divisi). Baris divisi asal dijaga trigger migrasi 0021.

## Istilah domain

- **TPS:** Technical Product Specialist. Juga dipakai untuk menyebut satu orang anggota tim.
- **Funnel / pipeline:** kumpulan project (peluang penjualan) yang ditangani TPS.
- **Project:** satu peluang di satu customer, dengan satu TPS pemilik dan satu atau lebih produk.
- **Stage:** tahap project, disimpan sebagai riwayat bertanggal:
  - Above Funnel: Presentation, Demo Solution
  - In Funnel: Sizing, Assessment, POC
  - Commit: Tech Proposal
  - Final: Close Won, Close Lost
- **POC:** Proof of Concept. Field terkait: POC Decision (pending/approved/rejected), POC start, POC end, dan Aging POC.
- **BANT:** skor kualifikasi, tiap komponen bernilai 0 atau 25, total 0 sampai 100.
  - Budget: 0 = belum ada budget, 25 = ada budget.
  - Authority: 0 = belum jelas/hanya user, 25 = langsung ke decision maker.
  - Need: 0 = belum jelas, 25 = critical/urgent.
  - Timeline: 0 = belum jelas, 25 = sudah ada target waktu.
- **Bundle:** project dengan 2 produk atau lebih.
- **Deal Value:** nilai project dalam rupiah (integer).
- **Sales / Sales Division:** account manager yang membawa project, dan divisinya: ERI, CI, FSI, ISD, CME.
- **Issuer (penerbit):** lembaga penerbit training/sertifikasi, contoh PearsonVue, Veeam University Partner, AWS Skill Builder.
- **Aging:** hitungan hari otomatis (Days Since Update, Aging Card, Aging POC). Definisinya ada di Metric Definitions pada `design.md`.

## Aturan bisnis inti

- Login hanya dengan akun Google `@berca.co.id` yang terdaftar dan aktif di tabel `personnel`.
- Staff wajib memegang minimal 1 produk. Setiap Anggota mengatur produk yang ia pegang dan boleh menambah produk baru ke katalog timnya (Profil Saya); produk orang lain serta ubah/nonaktifkan/hapus produk hanya oleh manager dan admin. Produk yang sama di divisi lain disamakan lewat nama (tanpa beda huruf besar/kecil).
- Pilihan produk di project hanya produk yang sedang dipegang pemilik project. Produk lama yang sudah dilepas boleh tetap ada di project lama.
- Customer dan sales boleh dibuat siapa pun lewat "cari atau tambah baru". Duplikat dicegah lewat `normalized_name`.
- Close Won dan Close Lost saling eksklusif. Satu stage hanya tercatat sekali per project.
- Nilai turunan (aging, last update, rekap) dihitung otomatis, bukan diinput.
- Staff wajib CC atasan di semua email kerja, dan atasan punya akses ke kalender bawahan. Karena itu AI milik atasan (SPV, manager, GM) bisa mencari bukti aktivitas bawahannya.
- AI hanya membaca mailbox dan kalender milik pengguna yang login, atau milik bawahannya di rantai organisasi. AI tidak pernah menulis data tanpa persetujuan pengguna.
- Semua penulisan data tercatat di `audit_log` dengan source `manual` atau `ai`.

## Tim yang diketahui

| Nama                  | Email                        | Role          | Catatan                                       |
| --------------------- | ---------------------------- | ------------- | --------------------------------------------- |
| Rizki Roihan Soeharto | rizki.soeharto@berca.co.id   | admin         | Seed. Sejak migrasi 0020 role `admin`         |
| Rizki Ardiansyah      | rizki.ardiansyah@berca.co.id | manager       | Seed                                          |

TPS lain dari sheet ditambahkan admin lewat UI (email belum diketahui): M. Syawalludin, Zoni Chandra, Sandika Virgo (panggilan "Virgo"), B Gunawan, Endra YP, Imam CS, M. Adenan.

## Bahasa

- UI: navigasi, form, dan pesan dalam Bahasa Indonesia. Label metrik mengikuti sheet (Projects Handled, Close Won, POC, Pipeline).
- AI menjawab dalam Bahasa Indonesia.
- Format angka dan tanggal `id-ID` (contoh "Rp25.916.857.000", "1 Mei 2026"). Zona waktu Asia/Jakarta.

## Di luar scope MVP

Mapping vendor → customer dari sheet Legend, sinkronisasi email otomatis (cron), domain-wide delegation, import data dari sheet (data mulai kosong), export laporan, dan halaman audit log.
