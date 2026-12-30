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

### Umpan balik dan stabilitas

- Gunakan satu tindakan utama per kelompok. Pertahankan posisi tombol saat label berubah. Gunakan [SaveLabel](../src/components/save-label.tsx) untuk penyimpanan dan [ConfirmDialog](../src/components/confirm-dialog.tsx) untuk konfirmasi. Jaga agar label panjang dapat dibaca pada layar sempit.
- Hubungkan [FormField](../src/components/form-field.tsx) dan kontrol utamanya dengan ID yang sama. Input, Textarea, SelectTrigger dan Button dengan ID yang cocok menerima petunjuk, status wajib dan kesalahan. Kontrol khusus harus menyediakan hubungan yang setara.
- Pada pemuatan awal, ikuti bentuk dan susunan akhir kartu atau baris. Saat memperbarui, pertahankan konten yang masih relevan beserta konteksnya. Gunakan [EmptyState](../src/components/empty-state.tsx) setelah pemuatan berhasil dan [QueryError](../src/components/query-error.tsx) saat gagal.
- Tempatkan informasi yang dibutuhkan untuk mengambil keputusan di halaman. Tooltip hanya memberi rincian tambahan. Sediakan label atau ringkasan tekstual untuk grafik. Batasi gulir horizontal ke area data.
- Notifikasi singkat tampil selama 5 detik secara default. Kesalahan dari `toastApiError` tampil selama 8 detik. Sediakan tombol tutup dan tampilkan masalah yang perlu ditangani di dalam alur terkait.

### Gerakan

Pertahankan animasi sinyal radar saat login dan pendar bergerak Tanya RADAR AI. Gunakan token motion yang ada. Utamakan perubahan opacity dan transform untuk transisi, tanggapi input sebelum animasi selesai, dan sediakan kondisi akhir yang jelas saat gerakan dikurangi. Durasi animasi dan waktu respons interaksi diukur terpisah. Ikuti [panduan performa](performance.md) dan [aksesibilitas](accessibility.md).

### Ukuran dan fokus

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

Gunakan [DataTooltip dan DataPopover](../src/components/charts/data-popup.tsx) untuk angka grafik. Tooltip memberi ringkasan saat hover atau fokus. Letakkan tautan dan aksi dalam popover atau panel rincian. Arahkan pengguna ke daftar terfilter hanya jika cakupan dan periode sama dengan angka yang dipilih.

Pada formulir project dan kontrak, kelompokkan informasi utama dan penanggung jawab dengan judul serta jarak tanpa garis pemisah. Pertahankan tombol simpan saat isi bergulir. Tampilkan tim bersama PIC jika perlu membedakan penugasan.

Periksa tampilan terang dan gelap, layar sempit, serta navigasi keyboard. Pastikan baris yang membungkus tetap jelas milik atribut yang mana. Jangan menyembunyikan informasi penting hanya dalam tooltip atau mengandalkan warna untuk menyampaikan status.

Jalankan [uji tampilan](../scripts/refinement-smoke.mjs) dan [uji ruang kerja](../scripts/workspace-smoke.mjs) dengan preview sintetis lokal. Periksa heading, jarak, pemilih tim, fokus, tabel, dan dialog. Gunakan `RADAR_SHOTS` untuk menyimpan tangkapan layar saat meninjau perubahan visual.

## Panel Samping

Gunakan judul panel 18 px dengan bobot 600, judul bagian 16 px dengan bobot 600, isi 15 px, dan keterangan 14 px. Sejajarkan tepi teks header, tab, dan isi dengan padding 16 px yang naik menjadi 24 px mulai lebar layar 640 px. Sisakan ruang untuk tombol tutup.

Gunakan jarak 4 px dari label ke nilai, 8 px dari judul ke daftar, dan 12 sampai 16 px antarkelompok bidang. Untuk baris interaktif dengan padding sendiri, sisakan 4 px antarbaris dan pertahankan tinggi area klik minimal 44 px. Gunakan `PanelField` dan `panelFieldGrid` untuk pasangan label dan nilai di Detail Project, Rincian Renewal, dan Detail Kontrak. Gunakan `PanelPeople` untuk daftar Penanggung Jawab dan `panelTabViewport` untuk area gulir tab. Baris Sales PIC membuka profil dari data master Sales. Baris email dan nomor HP menyalin kontak dan menampilkan konfirmasi setelah penyalinan berhasil.

Pilih pola berdasarkan pekerjaan pengguna. Gunakan `Sheet` untuk wadah dan komponen di `src/components/panel-patterns.tsx` untuk isi yang berulang.

| Pola          | Kapan digunakan                                                                                                                                 | Contoh                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| A — Ringkas   | Pengguna perlu membaca satu jawaban atau memeriksa satu record. Dahulukan nilai atau identitas utama, lalu konteks dan tautan terkait.          | Rincian metrik Dashboard, detail hasil pencarian                 |
| B — Tab       | Pengguna perlu berpindah di antara beberapa kelompok informasi untuk objek yang sama. Pertahankan identitas di atas `PanelTabs`.                | Detail Project, Detail Kontrak, Profil Anggota                   |
| C — Aktivitas | Pengguna perlu menelusuri kejadian atau menindaklanjuti pekerjaan. Tampilkan pelaku atau ikon jenis kejadian, waktu, isi, dan tindakan terkait. | Perkembangan, Riwayat Perubahan, Saran Tindak Lanjut, Notifikasi |

Dalam Detail Kontrak, gunakan A pada tab Detail dan C pada tab Aktivitas serta Riwayat. Hilangkan pemilih tab jika hanya Detail yang tersedia. Tampilkan hanya data dan tindakan sesuai hak akses.

- Pertahankan Sapphire Glass pada wadah. Pisahkan bagian dengan jarak dan bobot teks. Hindari garis pemisah dekoratif dan kartu bertumpuk.
- Gunakan `PanelPerson` untuk penanggung jawab serta `PanelActivity` dan `PanelChange` untuk aktivitas dan riwayat perubahan. Klik baris perubahan untuk membuka rincian jika tersedia. Pisahkan tindakan yang mengubah data dari area navigasi. Dampingi inisial dengan nama yang terbaca. Pertahankan urutan prioritas saat sumber data mengelompokkan pekerjaan.
- Pilih satu tujuan utama untuk setiap baris. Seluruh baris Penanggung Jawab membuka profil dan seluruh baris aktivitas membuka detail aktivitas, termasuk saat nama atau tanggal diklik. Gunakan hover untuk menyorot area klik, dengan dukungan ketukan dan keyboard. Pada atribut mandiri, jadikan nilai yang sudah tampil sebagai tautan ketika tersedia tujuan yang relevan. Nama personel membuka profil berdasarkan ID, stage membuka Funnel terfilter, dan identitas kontrak membuka detailnya. Hindari tombol duplikat dan tautan berdasarkan tebakan identitas. Pertahankan konteks panel saat profil ditutup. Gunakan gaya hover dan fokus keyboard yang terlihat.
- Beri ruang untuk tombol tutup, nama panjang, nominal, dan tab yang membungkus di layar sempit. Hindari tombol Tutup kedua pada panel baca.
- Pertahankan navigasi keyboard, fokus yang terlihat, Escape, dan pengembalian fokus ke pemicu. Gunakan token tema dan transisi bersama yang mengikuti preferensi pengurangan gerakan.

## Adaptasi Desain Analitik

Gunakan FigCraft untuk menentukan susunan informasi dan bentuk grafik. Pertahankan komponen RADAR untuk interaksi yang sudah dikenal. Ringkasan dan Laporan Tim memakai [SegmentedControl](../src/components/segmented-control.tsx). Gunakan [FunnelStatusBadge](../src/components/funnel-status-badge.tsx) untuk status deal serta token `--viz-won` dan `--viz-commit` untuk warna realisasi dan Commit pada grafik.

### Tata Letak Dashboard dan Laporan

Terapkan panduan ini pada Dashboard Eksekutif dan divisi, Laporan Saya, Laporan Tim, Hoshin Plan, serta bagian analitik Funnel. Urutkan konten berdasarkan keputusan pengguna. Dahulukan ringkasan dan tindakan yang perlu segera dilakukan, lalu perbandingan, tren, dan rincian. Pertahankan urutan baca yang sama saat konten menjadi satu kolom.

#### Memilih susunan

Gunakan 12 kolom sebagai acuan proporsi untuk area yang cukup lebar. Gunakan kembali grid dan komponen yang ada. Pertahankan proporsi khusus `SummaryPanel` di bagian berikutnya.

| Isi                                         | Susunan awal                 | Kapan perlu diubah                                                      |
| ------------------------------------------- | ---------------------------- | ----------------------------------------------------------------------- |
| Tiga atau empat KPI setara                  | 4 + 4 + 4 atau 3 + 3 + 3 + 3 | Kurangi jumlah kolom jika label, angka, atau satuan terpotong.          |
| Dua grafik yang perlu dibandingkan          | 6 + 6                        | Tumpuk jika legenda atau sumbu sulit dibaca.                            |
| Grafik utama dan ringkasan pendukung        | 8 + 4                        | Jika tinggi sangat berbeda, pindahkan ringkasan ke baris tersendiri.    |
| Daftar tindakan singkat                     | 12, dengan kategori berjajar | Susun vertikal saat label dan jumlah tidak lagi muat.                   |
| Tabel, heatmap, dan perbandingan banyak tim | 12                           | Pertahankan identitas baris dan akses ke semua nilai pada layar sempit. |

**Contoh Laporan Tim.** Letakkan Tindak Lanjut Hari Ini selebar kontainer di atas Perbandingan Tim. Saat ada tiga kategori, sejajarkan Project Perlu Diperbarui, POC Lewat Batas, dan Sertifikat Segera Berakhir dalam satu kartu. Setiap kategori memiliki label, jumlah, dan tombol untuk membuka rincian. Sesuaikan kolom dengan jumlah kategori yang tampil. Jika Perbandingan Tim tidak tersedia, lanjutkan langsung ke bagian berikutnya.

#### Jarak dan tinggi

- Ikuti [token jarak](#tipografi-dan-jarak). Gunakan jarak antarwidget 16 px pada ruang sempit dan 24 px pada ruang lebar. Beri jarak 12–16 px dari judul ke isi dan 8–12 px antarkelompok informasi dalam daftar. Pertahankan area sentuh yang memadai.
- Periksa batas bawah kartu yang berdampingan. Jika ruang kosong di bawah kartu pendek cukup untuk menampung beberapa baris isinya, tinjau ulang pasangannya. Pindahkan kartu ke baris sendiri atau kelompokkan dengan informasi terkait yang memang diperlukan.
- Hindari meregangkan jarak antarbaris, menambah kartu pengisi, atau menetapkan tinggi minimum hanya untuk meratakan tepi. Mengubah lebar kolom saja belum tentu menyelesaikan perbedaan tinggi.
- Pertahankan periode, cakupan, status, dan legenda yang diperlukan untuk membaca data. Pindahkan definisi dan cara hitung ke [ikon info](ux-writing.md#kapan-memakai-ikon-info).

#### Stabilitas saat data berubah

- Samakan struktur awal skeleton dengan konten akhir. Saat memperbarui data, pertahankan konteks periode dan tim yang sedang ditampilkan. Jaga posisi judul, filter, dan kontrol Grafik/Tabel.
- Saat berganti tampilan, gunakan area yang sama jika kedua tampilan muat dengan nyaman. Gunakan paginasi untuk tabel panjang. Hindari gulir bertumpuk dan ruang kosong permanen untuk mengantisipasi jumlah data maksimum.
- Buka rincian tambahan di dialog atau panel samping jika perlu menjaga posisi baca. Kembalikan fokus ke pemicu saat ditutup.
- Bedakan ruang kosong yang sudah ada sejak awal dari pergeseran saat konten berubah. Catat keduanya secara terpisah. Nilai CLS mengikuti [panduan pengukuran performa](performance.md).

#### Pemeriksaan sebelum rilis

Periksa kedua tema pada ponsel, tablet, dan desktop, termasuk saat sidebar berubah lebar. Coba tanpa data, satu tim, enam tim, banyak tim, serta nama panjang. Pastikan jumlah tetap terbaca, tidak ada kolom kosong untuk widget yang disembunyikan, dan halaman tidak bergulir horizontal. Ulangi saat mengganti periode, beralih Grafik/Tabel, serta membuka dan menutup rincian dengan keyboard.

### Dashboard per Divisi dan Laporan Tim

Gunakan [SummaryPanel](../src/components/dashboard/summary-panel.tsx) untuk ringkasan Eksekutif, PS, TPS, Marketing, dan Laporan Tim. Mulai lebar kontainer 900 px, metrik dan grafik berbagi satu permukaan Sapphire Glass dengan proporsi 39% dan 61%. Pada lebar yang lebih kecil, tampilkan metrik lalu grafik dalam dua kartu. Hindari kartu tambahan di dalam panel. PS dan Eksekutif menggunakan [TargetScale](../src/components/dashboard/target-scale.tsx) yang sama.

Di ponsel, tampilkan pilihan tampilan dan periode di bawah judul. Tempatkan kontrol tambahan di Pengaturan tampilan dashboard. Laporan Tim mengikuti tim yang dipilih dan divisi aktif. Perbandingan Tim memakai skala yang sama untuk tiap tim, tanpa persentase kontribusi lintas divisi karena satu deal bisa ditangani bersama. Rincian per Anggota memuat delapan baris per halaman dengan total untuk seluruh anggota.

## Titik Fokus

Gunakan satu [Titik Fokus](../src/components/focus-point.tsx) berukuran 24 px per grafik utama. Dua lengkung safir mengapit titik data. Penanda tetap diam saat halaman dibuka.

- Pada Pencapaian Target, titik menunjukkan realisasi. Garis tegak menandai target. Skala mengikuti realisasi di atas 100%. Sembunyikan skala jika target belum diatur.
- Pada Tren Kinerja, pilih bulan terakhir saat periode atau metrik berubah. Pengguna bisa memilih bulan lewat klik, sentuhan, atau tombol panah. Pindahkan penanda dalam 170 ms dan lewati transisi saat pengguna mengurangi gerakan. Biarkan garis terputus saat nilai tidak tersedia.

## Palet Warna

Sapphire Glass memakai kanvas biru muda pada tema terang dan hitam kebiruan pada tema gelap, kilau biru es, dan gradien safir untuk aksi utama. Gunakan `text-link` untuk tautan, `text-activity` untuk aktivitas dan progres, serta `text-intelligence` untuk RADAR AI. Pada tema gelap, pertahankan dasar hampir hitam pada kartu dan navigasi. Batasi pendar safir pada sudut dan aksen. Pertahankan animasi cahaya pada tombol Tanya RADAR AI.

Kartu memakai `glass-panel bg-card`. Untuk Ringkasan Eksekutif, gunakan `glass-card` pada panel gabungan mulai lebar kontainer 900 px dan pada tiap kartu di bawahnya. Hindari menumpuk dua lapisan kaca. Pada layar mulai 768 px, kartu di dalam `.dashboard-groups` mempertahankan warna transparan, kilau tepi, dan bayangan tanpa menghitung ulang blur kanvas saat sidebar berubah lebar. Sidebar, dialog, dan kartu pada layar kecil tetap memakai blur.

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
