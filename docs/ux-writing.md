# Panduan Penulisan RADAR

Panduan ini berlaku untuk teks aplikasi, termasuk tooltip, label aksesibel, dan pesan yang disusun dari data API. Lihat [aturan kapitalisasi](../AGENTS.md) dan [panduan komponen](design-system.md).

## Utamakan tugas pengguna

Sebutkan objek yang sedang dikerjakan. Gunakan kata kerja yang menjelaskan hasil tindakan. Pertahankan istilah yang dikenal tim TPS dan PS seperti project, deal, customer, stage, dan funnel. Jangan menerjemahkan nama atau isi yang ditulis pengguna.

| Situasi                           | Contoh                                                                |
| --------------------------------- | --------------------------------------------------------------------- |
| Membuat data                      | Tambah project                                                        |
| Menghapus batasan hasil pencarian | Reset filter                                                          |
| Pencarian kosong                  | Tidak ada project yang cocok. Coba kata kunci lain atau reset filter. |
| Belum ada data                    | Belum ada project. Project yang ditangani tim akan muncul di sini.    |
| Perubahan bersamaan               | Data berubah. Periksa dan konfirmasikan kembali.                      |
| Perlu rekonsiliasi                | Periksa kembali catatan ini. Hasil sebelumnya tetap tersimpan.        |
| Konfirmasi                        | Ubah status funnel?                                                   |
| Sukses                            | Project berhasil disimpan.                                            |

Saat operasi gagal, sebutkan yang gagal dan cara melanjutkan yang benar-benar tersedia. Hanya nyatakan data aman atau tersimpan jika aplikasi dapat memastikannya. Pada konfirmasi penting, tampilkan objek, nilai sekarang, usulan, dan konsekuensinya sebelum tindakan utama.

## Kapan memakai ikon info

Gunakan [InfoHint](../src/components/info-hint.tsx) di samping judul untuk definisi, cara menghitung, aturan pengurutan, atau penjelasan tambahan. Pada DashboardCard dan ReportCardHeader, gunakan properti `info`. Beri tombol nama yang spesifik, misalnya “Dasar perhitungan per brand”. Hapus teks yang hanya mengulang judul.

Pertahankan periode, cakupan yang memengaruhi keputusan, status, peringatan, konsekuensi tindakan, dan petunjuk wajib di tampilan utama. Gunakan `subtitle` untuk konteks yang perlu selalu terlihat. Gunakan legenda untuk membaca simbol grafik. Jangan letakkan tombol info di dalam tombol lain, tautan, atau ringkasan yang bisa diklik.

## Pemisah dan tanda baca

- Jangan gunakan titik tengah (`·`) sebagai pemisah dalam teks buatan RADAR, termasuk metadata, tooltip, nama aksesibel, notifikasi, email, dan teks yang dirangkai API. Jangan menggantinya secara massal dengan `•`, `|`, atau tanda pisah.
- Pisahkan nama dan waktu dengan elemen berbeda. Letakkan status rilis dalam badge dan topiknya di samping badge. Tampilkan sumber grafik dan petunjuk membaca grafik pada baris tersendiri. Sembunyikan elemen yang nilainya kosong.
- Untuk pilihan yang hanya menerima satu string, gunakan tanda kurung untuk konteks singkat, misalnya `Dian (PS 1)`. Pertahankan informasi pembeda saat nama sama.
- Tampilkan atribut dan nilainya sebagai pasangan. Gunakan baris atau kolom terpisah untuk beberapa pasangan. Gunakan koma untuk daftar sejenis, misalnya `TPS 1, PS 1`.
- Tulis waktu dengan konteks, misalnya `27 Desember 2026 pukul 09.00 WIB`. Gunakan tanda kurung untuk penjelas singkat, misalnya `Dian (PS 1)`.
- Gunakan titik untuk kalimat lengkap dan tanda tanya untuk pertanyaan. Judul, label, tombol, dan status tidak memerlukan titik di akhir.
- Jangan mengganti pemisah secara global. Karakter dalam data master, pesan asli, ID, judul historis, contoh sintaks, serta file impor dan ekspor memiliki arti tersendiri.

## Istilah dan sumber label

| Konsep                       | Teks tampilan                                                               | Sumber                                                  |
| ---------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------- |
| PIC satu deal                | PIC Technical (TPS), PIC Commercial (PS)                                    | [Label project](../src/lib/project-labels.ts)           |
| Atribut deal                 | Nama Project, Divisi Sales, Nilai Deal, Target Close                        | [Label project](../src/lib/project-labels.ts)           |
| Target close                 | Mar 2027 dengan badge Q1 dan tooltip Maret 2027 (Q1 FY27)                   | [TargetClose](../src/components/target-close.tsx)       |
| Status funnel                | In Funnel, Commit, Won, Lost                                                | [Status funnel](../shared/funnel-status.ts)             |
| Stage teknis                 | Assessment, POC, Close Won, Close Lost                                      | [Stage](../shared/stages.ts)                            |
| Jenis dan status sertifikasi | Pelatihan, Sertifikasi, Terjadwal, Berlangsung, Selesai, Lulus, Tidak Lulus | [Skema sertifikasi](../shared/schemas/certification.ts) |
| Jenis usulan                 | Tindak Lanjut, Kendala, Status Funnel, Stage Teknis                         | [Skema Update Inbox](../shared/schemas/intelligence.ts) |

Di ruang sempit gunakan TPS dan PS bersama nama PIC. Tampilkan nama peran lengkap saat memilih atau melihat detail. Pertahankan `YYYY-MM` untuk penyimpanan dan `MAR-Q1-FY27` untuk ekspor yang mengikuti sheet PS. Gunakan keterangan kuartal di layar yang membahas periode fiskal.

## Pesan selama pekerjaan berlangsung

Letakkan objek dan hasil tindakan di awal. Hindari pengantar yang mengulang judul. Gunakan satu elipsis (…) untuk proses yang sedang berjalan. Hindari singkatan teknis yang tidak dikenal pengguna.

| Kondisi               | Contoh                                                                                | Perilaku                                                           |
| --------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Pemuatan awal         | Memuat project…                                                                       | Sediakan ruang untuk hasil. Hindari angka nol sementara.           |
| Pergantian periode    | Menampilkan data 2026 sambil memuat 2027…                                             | Pertahankan label tahun milik data lama sampai data baru tersedia. |
| Belum ada data        | Belum ada KPI untuk 2027.                                                             | Tawarkan tindakan yang tersedia sesuai izin.                       |
| Hasil filter kosong   | Tidak ada project yang sesuai dengan filter.                                          | Tawarkan Reset filter jika tersedia.                               |
| Validasi              | Pilih bulan target close.                                                             | Letakkan di dekat bidang dan pertahankan input lainnya.            |
| Akses terbatas        | Anda tidak memiliki izin untuk tindakan ini.                                          | Beri petunjuk meminta akses jika jalurnya diketahui.               |
| Penyimpanan           | Menyimpan perubahan…                                                                  | Cegah pengiriman ganda.                                            |
| Berhasil              | Perubahan tersimpan.                                                                  | Tampilkan setelah ada konfirmasi dari server.                      |
| Hasil belum diketahui | Status penyimpanan belum dapat dipastikan. Periksa data terbaru sebelum mencoba lagi. | Hindari meminta pengguna langsung mengirim ulang.                  |

Untuk kesalahan yang bisa diperbaiki, sebutkan bidang dan cara memperbaikinya. Untuk masalah layanan, jelaskan dampaknya. Sediakan kode bantuan hanya jika ada. Jangan tampilkan stack trace atau pesan mentah browser. Gunakan toast untuk hasil singkat. Pertahankan masalah yang masih perlu diselesaikan di dekat objeknya.

## Angka dan konteks

- Bedakan nol yang terukur, target yang belum ditetapkan, nilai yang tidak berlaku, dan kegagalan pemuatan. Gunakan “Belum ada target” jika target belum ditetapkan. Jangan menghitung persentase dengan penyebut nol.
- Nyatakan periode, satuan, sumber, dan cakupan bila diperlukan untuk membaca angka. Gunakan “3 dari 4 POC berhasil.” jika yang diukur adalah keberhasilan. Pisahkan target kuartalan dari target tahunan.
- Jika rasio naik dari 60% menjadi 65%, tulis “Naik 5 poin persentase dari kuartal sebelumnya.” Gunakan perubahan relatif hanya jika nilai pembandingnya tersedia dan tidak nol.
- Pertahankan konteks tim, PIC, dan periode di rincian. Nominal ringkas perlu memiliki nilai lengkap yang bisa diakses dengan keyboard dan sentuhan.

## Pemeriksaan perubahan

Baca contoh berisi data nyata yang disimulasikan, data kosong, nama panjang, dan beberapa tim. Pastikan pesan validasi, label aksi, dan hasil setelah tindakan saling sesuai. Cocokkan label grafik, tabel, kartu HP, serta nama aksesibel. Uji pencarian kosong hingga hasil kembali dan batalkan satu konfirmasi untuk memastikan tidak ada perubahan data.
