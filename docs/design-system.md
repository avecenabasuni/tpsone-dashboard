# Panduan Komponen RADAR

Gunakan komponen bersama untuk mempertahankan identitas RADAR di tema terang dan gelap. Aturan bahasa ada di [Panduan Penulisan RADAR](ux-writing.md).

## Tipografi dan jarak

Gunakan Urbanist dan token tema di [index.css](../src/index.css). Ukuran berikut berlaku pada pengaturan browser standar.

| Fungsi                                 | Ukuran dan bobot                                  | Komponen                                        |
| -------------------------------------- | ------------------------------------------------- | ----------------------------------------------- |
| Judul halaman                          | 28 px, naik menjadi 32 px mulai 768 px, bobot 600 | [PageHeader](../src/components/page-header.tsx) |
| Judul kartu, dialog, dan panel samping | 18 px, bobot 600                                  | CardTitle, DialogTitle, SheetTitle              |
| Teks antarmuka dan isi tabel           | 15 px, bobot dasar 450                            | `text-sm`                                       |
| Label formulir dan tombol              | 15 px, bobot 600                                  | Label, Button                                   |
| Keterangan dan header tabel            | 14 px, bobot 600 untuk header                     | `text-xs`, TableHead                            |
| Input teks                             | 16 px di HP dan 15 px mulai 768 px                | Input, Textarea                                 |

Gunakan `page-stack` untuk susunan utama halaman. Jarak antarbagian 16 px dan naik menjadi 24 px mulai 1024 px. Di dalam kartu, `--panel-space` memberi ruang 16 px dan naik menjadi 24 px mulai 640 px. Gunakan 4–8 px untuk label dengan isinya atau aksi yang berhubungan, 12–16 px untuk kelompok bidang, dan 32 px untuk memisahkan kelompok besar seperti navigasi pengaturan dan isinya.

## Permukaan dan tabel

- `bg-card` dan `bg-popover` hanya memberi warna. Gunakan [Card](../src/components/ui/card.tsx) atau `glass-panel bg-card` untuk panel utama, `table-surface` untuk pembungkus tabel, dan `glass-popup bg-popover` untuk lapisan mengambang. Hindari menumpuk efek kaca di dalam panel.
- Gunakan `record-card` untuk daftar kartu berulang di HP. Garis tipis di sisi dalam memisahkan setiap entri tanpa menambah lebar atau blur.
- Pertahankan header [Table](../src/components/ui/table.tsx) sebagai satu bidang dengan satu garis pemisah. Tinggi standar header 44 px. Sel menggunakan padding 12 px. Ratakan angka ke kanan dan gunakan angka tabular agar digit sejajar. Saat tabel digeser, gunakan `table-sticky` pada sel yang harus tetap terlihat.
- Gunakan `text-muted-foreground` untuk teks sekunder dan placeholder. Periksa kontras pada latar yang terlihat di kedua tema. Usahakan rasio minimal 4,5 banding 1 untuk teks biasa.

## Kontrol dan interaksi

| Situasi                              | Tombol teks | Tombol ikon           | Tinggi |
| ------------------------------------ | ----------- | --------------------- | ------ |
| Toolbar dan formulir                 | default     | `icon`                | 40 px  |
| Aksi ringkas di tabel dan pagination | `sm`        | `icon-sm`             | 32 px  |
| Aksi besar dan tombol tutup di HP    | `lg`        | area sentuh diperluas | 44 px  |

Gunakan [IconAction](../src/components/icon-action.tsx) untuk menyamakan nama aksesibel dan tooltip. Pertahankan jarak yang cukup di antara target sentuh. Tombol utama menggunakan gradien safir. Untuk aksi destruktif gunakan varian `destructive` yang membedakan warna latar tombol dari warna teks validasi.

Gunakan `control-focus` untuk garis fokus keyboard 2 px. Pastikan fokus terlihat saat tabel digeser dan setelah dialog ditutup. Gunakan `disabled` untuk mencegah pengiriman ganda dan `aria-busy` saat menunggu respons. Sediakan keterangan proses yang tetap terbaca saat animasi dikurangi. Gunakan [Skeleton](../src/components/ui/skeleton.tsx) untuk mempertahankan ruang konten selama pemuatan.

## Penyajian informasi

Di Funnel, tampilkan produk dan status di baris terpisah. Pasangkan nama TPS dan PS dengan tim masing-masing. Pertahankan posisi Nilai Deal, Target Close, Jenis Deal, dan Terakhir Diperbarui saat data kosong dengan tanda `—`. Tampilkan bulan, tahun, serta badge kuartal tanpa mengubah format ekspor.

Tentukan jumlah kolom terkunci dari lebar konten Funnel. Aksi dan PIC tetap di kiri. Customer ikut terkunci mulai 48 rem dan Produk mulai 68 rem jika ditampilkan. RADAR AI menggunakan panel di atas halaman jika posisi berdampingan menyisakan ruang konten kurang dari 48 rem.

| Komponen      | Penyajian                                                                                                                                                    | Contoh implementasi                                                                         |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Kartu project | Utamakan customer dan nama project. Tampilkan kedua PIC bersama. Tempatkan tim dan divisi di baris berikutnya.                                               | [ProjectTable](../src/components/project-table.tsx)                                         |
| Atribut       | Gunakan label yang lebih redup dan nilai yang jelas. Biarkan teks panjang membungkus pada layar sempit.                                                      | [Detail Project](../src/components/project-drawer.tsx)                                      |
| Data kosong   | Bedakan daftar kosong dari hasil filter kosong. Letakkan tindakan pemulihan di dekat pesan dan gunakan fungsi reset yang sama dengan toolbar.                | [EmptyState](../src/components/empty-state.tsx), [Funnel](../src/routes/_authed/funnel.tsx) |
| Perbandingan  | Letakkan nilai awal dan terkini dalam urutan atribut yang sama. Susun vertikal jika ruang terbatas. Pertahankan usulan dan dampak perubahan saat konfirmasi. | [Update Inbox](../src/components/update-inbox.tsx)                                          |
| Metrik        | Gunakan satu sumber label untuk ringkasan, legenda, tooltip, tabel, dan daftar HP. Pertahankan satuan dan mata uang.                                         | [Rekap pelatihan dan sertifikasi](../src/components/cert-recap-chart.tsx)                   |
| Aksi          | Gunakan tombol teks untuk keputusan utama. Tombol ikon tetap memiliki nama aksesibel yang menjelaskan tindakan.                                              | [Filter Funnel](../src/components/funnel-filters.tsx)                                       |

Periksa tampilan terang dan gelap, layar sempit, serta navigasi keyboard. Pastikan baris yang membungkus tetap jelas milik atribut yang mana. Jangan menyembunyikan informasi penting hanya dalam tooltip atau mengandalkan warna untuk menyampaikan status.

Jalankan [uji tampilan](../scripts/refinement-smoke.mjs) dan [uji ruang kerja](../scripts/workspace-smoke.mjs) dengan preview sintetis lokal. Periksa heading, jarak, pemilih tim, fokus, tabel, dan dialog. Gunakan `RADAR_SHOTS` untuk menyimpan tangkapan layar saat meninjau perubahan visual.

## Adaptasi Desain Analitik

Gunakan FigCraft untuk menentukan susunan informasi dan bentuk grafik. Pertahankan komponen RADAR untuk interaksi yang sudah dikenal. Ringkasan dan Laporan Tim memakai [SegmentedControl](../src/components/segmented-control.tsx). Gunakan [FunnelStatusBadge](../src/components/funnel-status-badge.tsx) untuk status deal serta token `--viz-won` dan `--viz-commit` untuk warna realisasi dan Commit pada grafik.

## Titik Fokus

Gunakan satu [Titik Fokus](../src/components/focus-point.tsx) berukuran 24 px per grafik utama. Dua lengkung safir mengapit titik data. Penanda tetap diam saat halaman dibuka.

- Pada Pencapaian Target, titik menunjukkan realisasi. Garis tegak menandai target. Skala mengikuti realisasi di atas 100%. Sembunyikan skala jika target belum diatur.
- Pada Tren Kinerja, pilih bulan terakhir saat periode atau metrik berubah. Pengguna bisa memilih bulan lewat klik, sentuhan, atau tombol panah. Pindahkan penanda dalam 170 ms dan lewati transisi saat pengguna mengurangi gerakan. Biarkan garis terputus saat nilai tidak tersedia.

## Palet Warna

Sapphire Glass memakai kanvas biru muda pada tema terang dan hitam kebiruan pada tema gelap, kilau biru es, dan gradien safir untuk aksi utama. Gunakan `text-link` untuk tautan, `text-activity` untuk aktivitas dan progres, serta `text-intelligence` untuk RADAR AI. Pada tema gelap, pertahankan dasar hampir hitam pada kartu dan navigasi. Batasi pendar safir pada sudut dan aksen. Pertahankan animasi cahaya pada tombol Tanya RADAR AI.

Kartu memakai `glass-panel bg-card`. Untuk Ringkasan Eksekutif, gunakan `glass-card` pada panel gabungan mulai lebar kontainer 900 px dan pada tiap kartu di bawahnya. Keduanya memakai blur, kilau tepi, dan bayangan yang sama dengan Card. Hindari menumpuk dua lapisan kaca.

| Status       | Warna          | Token Grafik    |
| ------------ | -------------- | --------------- |
| Above Funnel | Steel Blue     | `--viz-above`   |
| In Funnel    | Ocean Blue     | `--viz-in`      |
| Commit       | Royal Sapphire | `--viz-commit`  |
| Close Won    | Emerald        | `--viz-won`     |
| Close Lost   | Ruby Red       | `--viz-lost`    |
| Dropped      | Slate Grey     | `--viz-dropped` |

Gunakan [warna status](../src/lib/status-colors.ts) untuk teks, badge, stage, dan hasil POC. Teks memakai nada yang lebih kontras daripada bidang grafik. Pertahankan label dan arsiran Close Lost. Gunakan amber untuk peringatan, merah untuk kesalahan dan tenggat yang terlewat, serta hijau untuk keberhasilan.

Gunakan `--chart-1` sampai `--chart-5` untuk seri umum. Bedakan garis dengan pola yang sama pada grafik dan legenda. Heatmap memakai skala safir opak agar kontras angka stabil di atas kaca. Warna produk mengikuti data master.
