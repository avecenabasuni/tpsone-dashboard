# Aksesibilitas RADAR

Target produk adalah [WCAG 2.2 tingkat AA](https://www.w3.org/TR/WCAG22/). Daftar berikut memprioritaskan alur RADAR. Penilaian menyeluruh tetap mencakup seluruh kriteria A dan AA yang berlaku.

## Membaca dan mengoperasikan halaman

- Pertahankan bahasa dokumen Indonesia, urutan judul logis, satu area utama dan tautan Lewati navigasi. Urutan Tab harus mengikuti urutan kerja. Fokus tetap terlihat saat melewati topbar, header tabel dan kolom terkunci.
- Jaga kontras minimal 4,5:1 untuk teks biasa dan 3:1 untuk teks besar. Gunakan minimal 3:1 untuk informasi visual penting pada kontrol dan grafik sesuai kriteria. Ukur hasil komposisi kaca di kedua tema, termasuk saat menggulir.
- Periksa pembesaran teks 200% dan aliran ulang pada lebar 320 CSS px. Batasi gulir dua dimensi pada konten yang memerlukannya, seperti tabel. Pertahankan identitas record ketika label panjang.
- Target interaksi minimal 24 × 24 CSS px atau memenuhi [pengecualian WCAG](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum). Utamakan 44 × 44 px untuk kontrol sentuh utama. Sediakan alternatif klik atau ketuk dan keyboard untuk seret kartu Funnel.

## Kontrol, status dan dialog

- Gunakan nama aksesibel yang memuat teks yang terlihat. Ikon dekoratif disembunyikan dari pembaca layar. Pertahankan label saat pengguna mengetik. Jangan mengandalkan placeholder atau tooltip untuk instruksi penting.
- Hubungkan label, petunjuk, dan kesalahan dengan kontrol melalui ID unik. Tunjukkan bidang wajib dan aturan input. Pada kegagalan validasi, bantu pengguna mencapai bidang bermasalah pertama. Pertahankan input yang valid.
- Gunakan [pesan status](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) untuk perubahan asinkron tanpa memindahkan fokus. Hindari pengumuman ganda dari toast dan pesan lokal. Pakai alert untuk kesalahan yang memerlukan perhatian segera.
- Pastikan judul dialog terbaca, fokus tetap di dalamnya selama terbuka dan kembali ke pemicu atau tujuan logis setelah ditutup. Sediakan cara membatalkan sebelum tindakan berisiko. Pastikan tombol tetap terjangkau saat keyboard layar terbuka.
- Pertahankan label seri, satuan dan ringkasan grafik. Gunakan pola atau teks bersama warna. Sediakan informasi ekuivalen tanpa hover. Hormati pengurangan gerak dan sediakan kontrol jeda untuk gerakan otomatis jika diwajibkan WCAG.

## Bukti yang diperlukan

Catat alur, perangkat, tema, browser, pembaca layar, hasil dan kendala yang tersisa. Sertakan navigasi keyboard dua arah, sentuhan, hasil kosong, kegagalan, pergantian periode, proses simpan, pembatalan dan pemulihan fokus. Pemeriksaan otomatis hanya mencakup sebagian kriteria.
