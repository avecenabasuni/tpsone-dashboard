# Catatan awal UX RADAR

Lihat [hasil verifikasi fase 7](ux-verification.md) untuk pengukuran setelah perubahan dan temuan yang masih terbuka.

29 Desember 2026. Pemeriksaan sumber lokal sebelum dan selama perbaikan komponen bersama. Tidak ada pengujian aplikasi, build baru, pengukuran browser atau pengumpulan data produksi dalam putaran ini.

## Bukti yang tersedia

| Area       | Temuan                                                                                                                                                                                                    | Batas kesimpulan                                                                                                         |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| JavaScript | Artefak lokal lama di dist pada 13.30 memuat entry index-DmuXFonc.js sebesar 875.229 byte. Chunk mermaid terpisah sebesar 667.694 byte.                                                                   | Ukuran mentah. Belum diketahui jumlah transfer saat membuka tiap halaman. Jangan menjumlahkan chunk sebagai muatan awal. |
| Sidebar    | [Catatan 27 Desember](motion-remediation.md) melaporkan p95 respons pertama 82 ms dan interval frame 100 ms pada sesi terisolasi dengan motion normal. Dengan pengurangan gerak tercatat 34 ms dan 67 ms. | Data historis. Interval melampaui target internal pada kedua sesi. Penyebab belum dipastikan.                            |
| Navigasi   | [Konfigurasi Vite](../vite.config.ts) mengaktifkan pemisahan kode rute. [Layout](../src/routes/_authed.tsx) menunda panel chat sampai dibuka.                                                             | Dampak terhadap LCP dan waktu navigasi belum diukur.                                                                     |
| Bahasa     | Pencarian literal Memuat... dan Menyimpan... menemukan 20 kemunculan di 17 berkas TSX, termasuk Hoshin Plan dan pengaturan.                                                                               | Sampel dua frasa. Audit alur per modul masih diperlukan.                                                                 |
| Tema       | [Token kaca](../src/index.css) memakai permukaan kartu putih dengan opasitas 56% atau gelap dengan opasitas 64%.                                                                                          | Kontras bergantung pada latar komposit. Perlu pengukuran hasil render.                                                   |

## Temuan pada komponen bersama

| Sumber                                             | Kondisi awal                                                           | Perubahan dalam fase 3                                              |
| -------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| [Navigasi](../src/routes/_authed.tsx)              | Pengguna keyboard harus melewati navigasi berulang.                    | Tautan menuju konten utama dan status navigasi lambat.              |
| [FormField](../src/components/form-field.tsx)      | Petunjuk dan kesalahan belum terhubung otomatis dengan kontrol.        | Hubungan deskripsi, status wajib dan validasi berdasarkan ID.       |
| [Konfirmasi](../src/components/confirm-dialog.tsx) | Panjang label tindakan berubah saat proses berlangsung.                | Ruang bersama untuk label awal dan proses, serta pengumuman status. |
| [Tabel](../src/components/ui/table.tsx)            | Area gulir belum menyediakan fokus eksplisit saat tabel melebar.       | Fokus keyboard hanya saat konten melebihi lebar area.               |
| [Grafik](../src/components/ui/chart.tsx)           | Outline grafik disembunyikan dan format angka bergantung pada browser. | Indikator fokus, format Indonesia dan batas lebar tooltip.          |
| [Notifikasi](../src/components/ui/sonner.tsx)      | Nama bawaan berbahasa Inggris dan belum ada tombol tutup bersama.      | Label Indonesia, durasi dan akses tutup.                            |

## Pengukuran yang masih terbuka

Gunakan [prosedur performa](performance.md) dan [panduan aksesibilitas](accessibility.md). Catat nilai sebelum dan sesudah dari build yang dapat dibandingkan. Belum ada angka baru untuk LCP, INP, CLS, navigasi, filter, pencarian, pembukaan modal atau penyimpanan.

- Desktop 1366 × 768, tablet 768 × 1024, dan ponsel 390 × 844 serta 320 px untuk aliran ulang. Sertakan kedua tema, keyboard dan sentuhan.
- Buka dashboard PS, TPS dan Marketing. Ganti tahun dan tim lalu cocokkan KPI dengan rincian. Ukur waktu sampai data benar.
- Buka Funnel, cari project, geser tabel, buka detail dan batalkan edit. Periksa fokus dan nama panjang.
- Tinjau Update Inbox serta Hoshin Plan Produk dan Marketing. Bedakan hasil kosong, validasi, koneksi terputus, sukses dan hasil yang belum terkonfirmasi.
- Periksa animasi login dan Tanya RADAR AI dalam mode biasa dan pengurangan gerak. Pertahankan identitas keduanya saat menelusuri biaya rendering.
