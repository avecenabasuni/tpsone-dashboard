---
inclusion: always
---

# Product: TPS One Dashboard

## Tujuan

Dashboard internal untuk tim TPS (Technical Product Specialist) Berca. Dashboard ini menggantikan Google Sheets "TPS - Pipeline & Activity Tracking" untuk tracking funnel, aktivitas, dan training/sertifikasi. AI chat di dalamnya menjawab pertanyaan dengan bukti dari database, Gmail, dan Google Calendar.

Spec lengkap: `.kiro/specs/tpsone-dashboard/` (requirements.md, design.md, tasks.md).

## Pengguna dan role

| Role              | Siapa                        | Inti hak akses                                                                                     |
| ----------------- | ---------------------------- | -------------------------------------------------------------------------------------------------- |
| `staff`           | Anggota tim TPS              | Melihat semua data, mengedit data milik sendiri saja                                               |
| `manager`         | Atasan tim TPS (bos)         | Melihat dan mengedit semua data, mengelola produk dan penugasan produk staff                       |
| `is_admin` (flag) | Developer/pengelola aplikasi | Semua hak manager, ditambah kelola user, rename/merge master data, sales division, dan settings AI |

Role (`staff`/`manager`) dan `is_admin` adalah atribut terpisah. Admin bisa ber-role `staff`, dan tetap muncul di laporan sebagai TPS.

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
- Staff wajib memegang minimal 1 produk. Penugasan produk hanya diatur oleh manager dan admin. Daftar produk mulai kosong dan dikelola lewat dashboard.
- Pilihan produk di project hanya produk yang sedang dipegang pemilik project. Produk lama yang sudah dilepas boleh tetap ada di project lama.
- Customer dan sales boleh dibuat siapa pun lewat "cari atau tambah baru". Duplikat dicegah lewat `normalized_name`.
- Close Won dan Close Lost saling eksklusif. Satu stage hanya tercatat sekali per project.
- Nilai turunan (aging, last update, rekap) dihitung otomatis, bukan diinput.
- Staff wajib CC manager di semua email kerja, dan manager punya akses ke kalender staff. Karena itu AI milik manager bisa mencari bukti aktivitas staff di mailbox manager sendiri.
- AI hanya membaca mailbox dan kalender milik pengguna yang login (manager juga kalender staff). AI tidak pernah menulis data tanpa persetujuan pengguna.
- Semua penulisan data tercatat di `audit_log` dengan source `manual` atau `ai`.

## Tim yang diketahui

| Nama                  | Email                        | Role          | Catatan                                       |
| --------------------- | ---------------------------- | ------------- | --------------------------------------------- |
| Rizki Roihan Soeharto | rizki.soeharto@berca.co.id   | staff + admin | Seed. Produk diatur lewat dashboard           |
| Rizki Ardiansyah      | rizki.ardiansyah@berca.co.id | manager       | Seed                                          |

TPS lain dari sheet ditambahkan admin lewat UI (email belum diketahui): M. Syawalludin, Zoni Chandra, Sandika Virgo (panggilan "Virgo"), B Gunawan, Endra YP, Imam CS, M. Adenan.

## Bahasa

- UI: navigasi, form, dan pesan dalam Bahasa Indonesia. Label metrik mengikuti sheet (Projects Handled, Close Won, POC, Pipeline).
- AI menjawab dalam Bahasa Indonesia.
- Format angka dan tanggal `id-ID` (contoh "Rp25.916.857.000", "1 Mei 2026"). Zona waktu Asia/Jakarta.

## Di luar scope MVP

Mapping vendor → customer dari sheet Legend, sinkronisasi email otomatis (cron), domain-wide delegation, import data dari sheet (data mulai kosong), export laporan, dan halaman audit log.
