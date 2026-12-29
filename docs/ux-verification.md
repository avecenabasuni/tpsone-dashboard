# Verifikasi UX RADAR

29 Desember 2026. Pengujian lokal di Windows, Node.js 24 dan Chromium melalui Playwright. Perubahan lokal di atas 7722ecc. Angka dari preview memakai data fiktif. Tes integrasi memakai database terisolasi. Tidak ada pengujian terhadap akun atau integrasi produksi.

## Temuan dan perbaikan

| Area                   | Temuan                                                                                    | Hasil setelah perbaikan                                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Aktivitas (390 px)     | Pemuatan menyediakan tempat untuk kontrol rentang yang tidak tampil pada halaman pertama. | Pergeseran baris pertama dari 56 menjadi 0 px.                                                                                                 |
| Sertifikasi (1366 px)  | Ringkasan status baru muncul setelah daftar selesai dimuat.                               | Pergeseran baris pertama dari 56 menjadi 0 px pada fixture lengkap.                                                                            |
| Update Inbox (1366 px) | Petunjuk J dan K menambah tinggi di atas daftar.                                          | Pergeseran baris pertama dari 35,7 menjadi 0 px untuk beberapa usulan.                                                                         |
| Hoshin Plan Produk     | Pergantian ke Per Bulan menambah paragraf sebelum tabel.                                  | Petunjuk masuk ke ikon info. Posisi tabel saat berpindah dengan keyboard memenuhi toleransi 4 px.                                              |
| Copy                   | Tanda rentang, nilai kosong dan elipsis rusak pada 23 baris di 10 berkas.                 | Karakter dipulihkan. Pemeriksaan copy juga mengenali pola kerusakan encoding yang ditemukan.                                                   |
| Keyboard               | Beberapa kontainer gulir memakai elemen tanpa semantik yang sesuai.                       | Bagian bernama dapat menerima fokus. Tautan Lewati navigasi memakai target bawaan browser. Fokus kembali setelah dialog Tindak Lanjut ditutup. |

Pengukuran posisi menggunakan koordinat baris pertama saat skeleton dan setelah data tampil. Sampel desktop dan ponsel mencakup Funnel, Aktivitas, Sertifikasi dan Update Inbox. Selisih terbesar pada pengujian setelah perbaikan kurang dari 1,5 px. Hasil ini terpisah dari CLS. Jumlah status sertifikasi atau usulan yang berbeda dapat mengubah tinggi akhir.

## Ukuran dan waktu

- Dibandingkan build b2beeb6 dengan dependensi lokal yang sama, JavaScript awal turun dari 874.044 menjadi 616.152 byte. Ukuran gzip turun dari 273.465 menjadi 195.317 byte. Perbandingan memakai entry HTML dan impor statis. Build pembanding dari direktori sementara memberi peringatan resolusi font. Angka hanya mencakup JavaScript.
- Lima sampel Dashboard PS pada build akhir adalah 621, 582, 565, 497 dan 532 ms. P75 sebesar 582 ms. Pergantian PS ke TPS pada Laporan Tim menghasilkan 242, 226, 233, 181 dan 269 ms. P75 sebesar 242 ms.
- P75 Dashboard PS pada dua putaran sebelumnya mencapai 2.144 dan 1.880 ms saat beban mesin berbeda. Hindari menarik kesimpulan tentang kenaikan kecepatan dari selisih antarputaran. Lihat [metode pengukuran](performance.md).
- Vite masih memperingatkan chunk di atas 500 kB, termasuk entry serta Mermaid yang dimuat terpisah.

## Cakupan

- Matriks otomatis mencakup 56 kombinasi dari tujuh tampilan, empat lebar dan dua tema. Skenario dashboard tambahan mencakup staf, supervisor, manajer dan tampilan eksekutif, pemilihan tim, perubahan periode dan navigasi halaman. Kombinasi ini tidak mencakup setiap permutasi izin dan perangkat.
- Pemeriksaan Funnel mencakup satu record dengan nama panjang pada 320, 768 dan 1366 px, hasil kosong, daftar besar, Kanban, CSV, kedua PIC, formulir dan pembatalan. Alur tambahan mencakup Hoshin Plan, profil, tim, pengaturan, notifikasi, penyimpanan Update Inbox, kegagalan 403, penyimpanan ulang dan draf.
- Tes paritas membandingkan 104 rute dan 108 sampel sukses antara Worker dan Axum dengan PostgreSQL. Tes browser integrasi mencakup pengalihan anonim, pembacaan Funnel, persistensi aktivitas dan pencarian global. Tes ini dijalankan sebelum penyesuaian akhir pada skeleton dan teks.
- Login memakai respons autentikasi simulasi. Pengujian meliputi kedua tema, lebar 320 sampai 1920 px, motion, reduced motion, callback, status menunggu dan kegagalan. Pengujian tidak mencakup login Google sungguhan.

## Hasil akhir dan batas pengukuran

- Build produksi dan pemeriksaan copy lulus. Lint tanpa error dengan 16 peringatan. Vitest menyelesaikan 144 berkas dengan 1.503 dari 1.504 tes lulus. Satu ekspektasi tanda baca pada status pemuatan notifikasi diperbarui. Seluruh 9 tes berkas tersebut lulus saat diulang. Tidak ada putaran penuh kedua.
- Pada build preview akhir, 43 skenario dashboard, 22 pemeriksaan Dashboard Eksekutif dan Laporan Saya, 4 skenario pemuatan dan disclosure serta 18 pemeriksaan modul lulus. Angka ini terpisah dari matriks 56 kombinasi dan beberapa alur tumpang tindih.
- Sampel Laporan Tim menggunakan web-vitals lokal, satu dokumen per ukuran. Urutannya membuka laporan PS, mengikuti tautan Lewati navigasi, membuka dialog Project Perlu Diperbarui dengan Enter lalu menutup dengan Escape. Nilai terakhir yang teramati sebelum halaman ditutup pada lebar 1366 px adalah LCP 632 ms, CLS 0 dan INP 256 ms. Pada 390 px hasilnya LCP 488 ms, CLS 0 dan INP 152 ms. INP desktop melampaui target 200 ms. Pengukuran ini bukan p75 pengguna nyata.
- Dalam 20 kali buka dan tutup sidebar pada Chromium headless 1366 px, p95 respons awal 48 ms dan interval frame 50 ms. Dengan reduced motion hasilnya 61 dan 33 ms. Kedua interval melampaui acuan 20 ms untuk 60 Hz. Refresh rate fisik tidak diukur. Orbit AI terdeteksi aktif pada mode biasa dan berhenti pada mode pengurangan gerak.
- Tindak lanjut yang paling berguna adalah merekam biaya render dialog dan sidebar pada perangkat fisik. Periksa juga pembaca layar, zoom, kontras aktual pada permukaan kaca dan data p75 pengguna nyata. Hasil lokal belum membuktikan kepatuhan WCAG atau kelulusan Core Web Vitals.

## Phase 7.1

Pengukuran lokal lanjutan pada 29 Desember 2026. Semua alur browser menggunakan data sintetis di Chromium headless. Variasi beban mesin dan perbaikan pengamat membatasi perbandingan dengan angka Phase 7.

- JavaScript awal produksi berkurang dari 616.152 menjadi 565.464 byte (8,2%). Setelah gzip, ukurannya berubah dari 195.317 menjadi 177.285 byte (9,2%). Validasi filter Saran hanya mengimpor daftar status. Pemeriksaan status Google tidak lagi ikut memuat klien autentikasi pada entry. Selisih ukuran ini tidak menjelaskan seluruh transfer jaringan sesudah pengguna masuk.
- Panel chat kini memuat 137.471 byte kode panel dan menunda pemformat jawaban sebesar 502.247 byte. Sebelumnya keduanya berada dalam satu chunk sebesar 639.907 byte. Total keduanya hampir sama saat jawaban pertama dibuka. Vite tetap memperingatkan ukuran entry dan pemformat di atas 500 kB. Pengujian riwayat simulasi memastikan pemformat belum diminta saat chat kosong, teks tebal dirender dan gambar eksternal tidak diminta.
- Pada 20 kali buka-tutup sidebar 1366 px, p95 interval frame mencapai 33 ms. Acuan 20 ms belum terpenuhi. P95 respons awal 38 ms. Dengan pengurangan gerak, hasilnya 17 ms dan 27 ms. Tidak ada tugas panjang yang tercatat. Lebar konten hanya berubah sekali per klik. Orbit AI tetap aktif pada mode biasa dan berhenti saat gerak dikurangi.
- Pengamat lokal semula menggunakan satu objek opsi untuk tiga metrik. Pada build dengan pengukuran aktif, web-vitals menggunakan ulang status internal yang salah dan memicu galat saat interaksi. Setelah objek dipisah, 43 skenario dashboard lulus dengan pengamat aktif. Angka INP Phase 7 tidak dapat dijadikan pembanding langsung tanpa memastikan metode pengambilan sampelnya.
- Dialog Tindak Lanjut kini memakai kembali hasil render ringkasan dan rincian saat data tidak berubah. Pengukuran awal setelah perbaikan pada lebar 1366 px menghasilkan INP 168, 136, 160, 136 dan 232 ms. P75 sebesar 168 ms. Satu kunjungan melampaui 200 ms.
- Putaran kedua memakai [skrip interaksi laporan](../scripts/report-interaction-smoke.mjs) dengan lima dokumen baru per lebar. Pada 1366 px, sampelnya 136, 176, 208, 144 dan 136 ms (p75 176 ms). Pada 390 px, sampelnya 88, 104, 128, 120 dan 88 ms (p75 120 ms). Skrip membaca nilai INP terakhir setelah Escape, memeriksa parameter antrean dan memastikan fokus kembali ke pemicu.
- Build produksi, TypeScript, pemeriksaan copy, 49 tes terkait dan 56 kombinasi tampilan lulus. P75 Dashboard PS 571 ms dan pergantian PS ke TPS 175 ms pada preview standar. Pemeriksaan visual Laporan Tim mencakup kedua tema pada 1366 px. Pengujian tidak mencakup seluruh suite Phase 7, layanan produksi atau perangkat fisik.
