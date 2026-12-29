# Performa RADAR

Gunakan [catatan awal](ux-baseline.md) untuk membedakan bukti historis, risiko dari kode, dan pengukuran baru. Target berikut belum menyatakan hasil aplikasi.

## Anggaran pengalaman pengguna

| Metrik                    | Target      | Batas pengukuran                                              |
| ------------------------- | ----------- | ------------------------------------------------------------- |
| LCP                       | ≤ 2,5 detik | Konten terbesar yang terlihat saat memuat dokumen             |
| INP                       | ≤ 200 ms    | Respons interaksi sampai tampilan berikutnya                  |
| CLS                       | ≤ 0,1       | Skor pergeseran tata letak yang tidak terduga                 |
| Respons visual kontrol    | ≤ 100 ms    | Input sampai perubahan visual pertama                         |
| Navigasi dengan cache     | ≤ 500 ms    | Perubahan rute sampai tampilan tujuan dirender                |
| Data utama dashboard      | ≤ 2 detik   | Buka dashboard sampai KPI sesuai cakupan terbaca              |
| Filter                    | ≤ 1 detik   | Pilihan diterapkan sampai hasil baru dapat dibaca             |
| Penyimpanan biasa         | ≤ 2 detik   | Kirim sampai hasil terkonfirmasi tampil, di luar impor dan AI |
| Interval frame pada 60 Hz | ≤ 20 ms     | p95 selama transisi, termasuk sidebar                         |

Tiga baris pertama mengikuti [Web Vitals](https://web.dev/articles/vitals). Nilai ketiganya pada p75 kunjungan nyata, terpisah untuk desktop dan ponsel. Metrik lainnya adalah target internal awal. Gunakan p75 per tugas kecuali interval frame. Catat kegagalan dan jumlah sampel secara terpisah agar permintaan gagal yang cepat tidak memperbaiki angka keberhasilan.

## Diagnostik lokal

Aktifkan `VITE_RADAR_PERF=true` di lingkungan Vite saat memulai pengembangan atau membuat build khusus pengukuran. Muat ulang halaman dan filter konsol dengan `[RADAR]`. Hilangkan variabel lalu mulai ulang atau buat ulang build untuk menonaktifkannya. Build biasa tidak mengaktifkan pengamat ini.

Untuk mengukur dialog Laporan Tim, buat build sintetis dengan variabel tersebut melalui `npx vite build --config preview/vite.config.ts`. Jalankan `npx vite preview --config preview/vite.config.ts --host 127.0.0.1 --port 5188 --strictPort` lalu `node scripts/report-interaction-smoke.mjs` di terminal lain. Skrip mengambil lima sampel per lebar, memeriksa URL dan pengembalian fokus, serta menolak hasil tanpa INP. Setiap metrik memerlukan objek opsi tersendiri karena web-vitals memakai identitas objek itu untuk menyimpan status pengamat.

- [Pengamat lokal](../src/lib/local-performance.ts) memuat `web-vitals` secara dinamis. Untuk tiap pasangan nama metrik dan ID, simpan hanya nilai terakhir. LCP dan INP menggunakan milidetik. CLS tidak bersatuan. Berinteraksilah dengan halaman dan pindahkan tab ke latar agar browser dapat melaporkan nilai terakhir. Metrik tanpa sampel tidak bernilai nol.
- `route-render` mengukur perubahan pathname yang teramati sejak pengamat aktif sampai router memberi sinyal render. Pengukuran ini tidak mencakup pergantian filter dalam URL yang sama, waktu cat layar berikutnya, atau penyelesaian permintaan data. Catat status cache sendiri. Pisahkan dari [metrik dokumen SPA](https://web.dev/articles/vitals-spa-faq).
- Pengamat hanya mencetak ringkasan ke konsol. Jangan mengirim URL, teks pencarian, nama pengguna, nilai transaksi, isi elemen, atau payload API. Belum ada agregasi data pengguna nyata.

## Membandingkan perubahan

1. Catat revisi, build, peran, ukuran data sintetis, perangkat, refresh rate, browser, jaringan, tema dan preferensi gerakan. Pisahkan kunjungan pertama dari navigasi dengan cache. Gunakan kondisi yang sama saat mengulang.
2. Catat waktu data siap melalui rekaman Performance untuk alur yang belum diukur otomatis. Mulai saat tindakan pengguna dan akhiri setelah hasil sesuai tim dan periode terlihat. Skeleton atau toast proses belum menandai penyelesaian.
3. Untuk sidebar, bandingkan respons awal, interval frame dan tugas panjang dari [skrip motion](../scripts/motion-smoke.mjs). Gunakan rekaman untuk membedakan biaya JavaScript, layout dan paint. Pertahankan animasi radar login dan Tanya RADAR AI.
4. Bandingkan berkas entry dan impor awal per rute, ukuran mentah dan transfer terkompresi, terpisah dari chunk yang dimuat sesuai kebutuhan. Selidiki kenaikan di atas 10% pada JS awal terhadap build pembanding yang setara. Ini ambang peninjauan internal, bukan batas mutlak.
5. Catat hasil dan batasannya. Jangan menyimpulkan p75 produksi dari satu sesi lokal atau menyamakan durasi animasi dengan INP.

## Pemeriksaan regresi otomatis

[Workflow RADAR](../.github/workflows/ci.yml) menjalankan pemeriksaan berikut pada pull request ke main dan push ke main. Jalankan dari root proyek setelah npm ci. Untuk pemeriksaan browser, pasang Chromium dengan `npx playwright install chromium`.

| Perintah               | Cakupan                                                                                                                                                                       | Hasil yang perlu ditindaklanjuti                                                                                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check:copy`   | Sumber frontend, shared, Worker dan backend Rust. Memeriksa titik tengah, label bisnis utama dan kapitalisasi beberapa bentuk label mandiri di TSX.                           | Kegagalan menunjukkan lokasi atau nilai label. Dua header CSV tetap dipertahankan. Periksa konteks jika temuan berasal dari data literal.                                                    |
| `npm run check:ux`     | Build preview sintetis pada 127.0.0.1 port 5188. Dashboard Eksekutif, PS, TPS, Marketing, Laporan Tim, Laporan Saya dan Funnel pada 320, 390, 1024 dan 1366 px di kedua tema. | Gagal jika halaman tidak siap, ada error JavaScript, teks bertitik tengah, overflow halaman atau konten utama, atau masalah aksesibilitas yang diperiksa. Gulir lokal tabel tetap diizinkan. |
| `npm run check:bundle` | Build produksi dengan manifest Vite. Menjumlahkan entry dan seluruh impor statis JS satu kali per berkas, mentah dan gzip.                                                    | Kenaikan di atas 10% pada salah satu ukuran memberi peringatan. Impor dinamis dan permintaan setelah navigasi tidak dihitung.                                                                |

CI membandingkan build dengan commit dasar PR atau commit sebelum push. Untuk perbandingan lokal, arahkan `RADAR_BASE_DIST` ke folder dist terpisah dari revisi pembanding yang dibangun dengan `npm run build -- --manifest`. Tanpa pembanding, log hanya mencatat ukuran saat ini.

Pemeriksaan browser memakai Chromium dengan pengurangan gerak. Pemeriksaan mencakup bahasa dokumen, satu landmark utama, nama aksesibel beberapa jenis kontrol, atribut alt dan tabindex positif. Teks hasil render hanya diperiksa pada data sintetis. Jangan gunakan pemeriksaan ini untuk menyaring isi asli pengguna.

Pada desktop 1366 px tema terang, skrip mengambil lima sampel per alur setelah matriks tampilan. Waktu Dashboard PS dihitung dari awal navigasi dokumen hingga panel KPI terlihat, font siap dan dua frame berlalu. Waktu filter Laporan Tim dihitung sejak klik pilihan TPS hingga TPS 1 terlihat dan PS 1 hilang, termasuk waktu otomasi dan dua frame. P75 memakai sampel keempat setelah diurutkan. Batas masing-masing 2 detik dan 1 detik. Kegagalan alur atau pelampauan batas menggagalkan pemeriksaan. Bandingkan log pada kondisi setara sebelum menyimpulkan penyebabnya.

Sampel sintetis tidak mengukur latensi API produksi atau membuktikan kelulusan Core Web Vitals maupun WCAG. Lanjutkan [pemeriksaan aksesibilitas manual](accessibility.md) dan pengukuran pengguna nyata secara terpisah.
