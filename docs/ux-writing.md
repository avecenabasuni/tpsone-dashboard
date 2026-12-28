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

## Pemisah dan tanda baca

- Sisakan satu `·` jika dua keterangan pendek setara dan tetap masuk akal ketika dibaca terpisah, misalnya `Dian · 5 menit lalu`. Hilangkan pemisah ketika salah satu nilai kosong.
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

## Pemeriksaan perubahan

Baca contoh berisi data nyata yang disimulasikan, data kosong, nama panjang, dan beberapa tim. Pastikan pesan validasi, label aksi, dan hasil setelah tindakan saling sesuai. Cocokkan label grafik, tabel, kartu HP, serta nama aksesibel. Uji pencarian kosong hingga hasil kembali dan batalkan satu konfirmasi untuk memastikan tidak ada perubahan data.
