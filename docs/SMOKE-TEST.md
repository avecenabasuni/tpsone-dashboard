# Checklist smoke test

Jalankan di produksi (`https://tpsone-dashboard.rroihans.id`) setelah deploy. Lakukan per role. Akun yang dipakai:

- Staff: akun staff dengan minimal satu produk.
- Manager: akun dengan role manager.
- Admin: akun dengan flag admin (boleh staff atau manager).

Catat hasil dengan `[x]` atau tulis catatan jika ada yang gagal.

## Semua role

- [ ] Login dengan akun `@berca.co.id` yang aktif berhasil dan langsung masuk ke halaman yang sesuai role.
- [ ] Login dengan akun di luar `@berca.co.id` atau personnel nonaktif ditolak dan kembali ke `/login` dengan pesan.
- [ ] Banner reconnect Google tidak muncul kecuali koneksi memang perlu disambung ulang.
- [ ] Di halaman mana pun, saat data sedang dimuat tampil skeleton, bukan area kosong.

## Staff

- [ ] Funnel: buat project baru dengan customer dan sales (ketik nama baru lalu pilih "tambah baru"). Pilihan produk hanya produk yang dipegang.
- [ ] Funnel: tambah stage ke project (misalnya Presentation), lalu stage POC dengan tanggal mulai dan selesai. Angka aging di tabel ikut berubah.
- [ ] Funnel: project yang belum diupdate lebih lama dari ambang tampil merah.
- [ ] Funnel: filter, pencarian customer, dan pagination berfungsi. Buka drawer project dan lihat timeline.
- [ ] Aktivitas: catat aktivitas dari halaman Aktivitas dan dari drawer project. Ubah dan hapus aktivitas milik sendiri.
- [ ] Aktivitas: aktivitas milik TPS lain tidak bisa diubah atau dihapus.
- [ ] Sertifikasi: tambah training dan sertifikasi dengan masa berlaku. Filter expiry berfungsi.
- [ ] Dashboard Saya: angka sesuai dengan project dan aktivitas sendiri. Filter bulan mengubah angka.
- [ ] Profil Saya: menampilkan produk yang dipegang. Tidak ada tombol untuk mengubah produk.
- [ ] Connect Google di Profil Saya: setelah disetujui, "Tes koneksi" menampilkan email dan event.
- [ ] Panel AI: tanya "berapa close won bulan ini". Jawaban memuat angka dan menyebut sumber.
- [ ] Panel AI: minta usulan stage untuk project sendiri. Kartu usulan muncul, lalu klik Setujui. Stage tersimpan dan kartu menampilkan "Tersimpan".
- [ ] Panel AI: minta usulan stage lain, lalu klik Tolak. Tidak ada perubahan di project.

## Manager

- [ ] Dashboard (Management View): KPI, funnel, breakdown per TPS, produktivitas, dan rekap sertifikasi tampil. Filter bulan mengubah semua angka.
- [ ] Funnel: edit project milik staff manapun. Tidak ada batasan kepemilikan untuk manager.
- [ ] Settings > Produk: tambah produk, nonaktifkan, dan aktifkan lagi.
- [ ] Tim: atur produk untuk staff. Mengosongkan semua produk staff ditolak server, karena staff wajib memegang minimal satu produk.
- [ ] Panel AI: tanya "berapa project Veeam bulan ini" atau pertanyaan serupa. Jawaban memakai data tim.
- [ ] Panel AI: usulan stage untuk project staff lain. Setujui dan Tolak berfungsi sama seperti staff.

## Admin

- [ ] Tim: tambah personnel baru dengan produk aktif, lalu cek muncul di daftar dengan status belum login.
- [ ] Tim: ubah role atau nonaktifkan personnel. Jika admin aktif terakhir diturunkan atau dinonaktifkan, muncul pesan "Harus tersisa minimal satu admin aktif".
- [ ] Settings > Divisi dan Settings > Customer/Sales: rename dan merge berfungsi. Merge sales lintas divisi ditolak.
- [ ] Settings > Ambang: ubah ambang project perlu diupdate, lalu tampilan Funnel ikut berubah.
- [ ] Settings > AI: pilih model OpenRouter, atur batas harian dan ZDR, simpan. Pemakaian AI tampil per orang.
- [ ] Settings > Google Workspace: connect dan tes koneksi berfungsi untuk admin sendiri.
- [ ] Panel AI: ulangi tanya AI dan usulan stage dengan model yang baru dipilih.

## Tampilan 360 px

Buka di lebar 360 px (misalnya DevTools atau ponsel):

- [ ] Dashboard: KPI dalam dua kolom, tabel breakdown bisa digeser ke samping di dalam kotaknya saja.
- [ ] Funnel: filter dan tombol aksi turun ke baris berikutnya. Tabel bisa digeser di dalam kotaknya. Pagination tetap terbaca.
- [ ] Panel AI: tampil penuh di layar. Teks dan URL panjang tidak keluar dari kotak pesan.
- [ ] Kartu usulan stage: nama customer dan alasan dari AI terbaca tanpa terpotong.
- [ ] Tidak ada halaman yang bisa digeser ke samping secara keseluruhan.

## Setelah smoke test

- [ ] Catat hasil dan tanggal di catatan rilis.
- [ ] Bila ada yang gagal, cek log di Cloudflare Workers Observability dengan `requestId` dari pesan error. Lihat `docs/OPERATIONS.md`.
