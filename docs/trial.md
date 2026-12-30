# Uji Coba RADAR di Nutanix

Gunakan VM Linux khusus dengan Docker Engine lokal, plugin Compose yang mendukung
`up --wait --wait-timeout`, Python 3.9+, Git dan `flock`. Siapkan akses keluar untuk
mengunduh image, paket npm dan crate Rust saat build. Mulai dengan 4 vCPU, RAM 8 GiB
dan disk 60 GiB. Ini perkiraan awal, terutama untuk build pertama.

## Instalasi pertama

Dari checkout yang berisi fitur trial, jalankan sebagai operator Docker yang sama setiap kali.

```sh
./deploy.sh trial
./deploy.sh trial status
```

Secara default, hanya VM yang bisa membuka port 8080. Dari laptop, buat tunnel SSH
berikut dengan mengganti akun dan IP VM. Biarkan terminal ini terbuka.

```sh
ssh -N -L 127.0.0.1:8080:127.0.0.1:8080 radaradmin@10.10.10.50
```

Buka **http://127.0.0.1:8080/login**. Gunakan alamat tersebut persis agar origin
cocok. Masuk dengan `admin@trial.invalid` dan kata sandi acak yang ditampilkan saat
instalasi interaktif pertama. Jika perlu, jalankan `./deploy.sh trial credentials`
di terminal privat di VM. Sesi berlaku delapan jam. Keluar setelah demo.

## Data lengkap untuk demo Berca

Setelah Trial versi 1.16.0 atau lebih baru aktif, jalankan dari direktori instalasi yang sama.

```sh
./deploy.sh trial demo-full
```

Perintah ini menambahkan data ke Trial yang sudah ada, termasuk instalasi awal
`--seed empty`. Impor berjalan sekali dalam satu transaksi. Pengulangan tidak
menggandakan data atau mengembalikan contoh yang sudah diedit atau dihapus.
Jika ada konflik, seluruh impor dibatalkan. Data lama tetap ada.

Perintah yang sama meningkatkan demo V1 ke V2 tanpa reset. Penanda di `trial_imports` mencegah impor ulang untuk setiap paket.
Perubahan dan penghapusan contoh V1 tetap berlaku.

Jumlah berikut untuk paket lengkap pada tanggal impor, di luar data bawaan
instalasi dan data yang sudah ada di VM.

| Data | Jumlah |
| --- | ---: |
| Nama produk | 30 |
| Tim TPS, PS dan Marketing | 3, 3 dan 2 |
| Personel, termasuk 1 GM dan 8 manajer | 79 |
| Sales dan customer | 30 dan 200 |
| Project bersama TPS dan PS | 1.500 |
| Aktivitas tim, termasuk 240 kegiatan Marketing | 5.000 |
| Kontrak Renewals | 500 |
| Target produk dan KPI Marketing selama tiga tahun | 90 dan 60 |
| Sertifikasi dan pelatihan tim | 120 |
| Komentar dan catatan Project Intelligence | 60 dan 60 |
| Saran Next Steps, usulan Update Inbox dan notifikasi | 20, 20 dan 10 |

Untuk instalasi V1 atau V2, perbarui kode dan jalankan `./deploy.sh trial`
sebelum `./deploy.sh trial demo-full` agar backend laporan ikut diperbarui.
Paket `berca-org-v1` menghubungkan staf contoh ke manajer dan GM tanpa
mengganti atasan yang sudah dipilih. Admin tetap di luar hierarki.

Paket `berca-dq-v1` mengisi realisasi bulanan Laporan DQ sampai bulan impor
pada target demo yang belum diedit. YTD Principal dan realisasi tahun lalu
dihitung dari data bulanan tersebut. Kurs simulasi Rp16.000 per US$ hanya
ditambahkan jika kurs tahunan belum ada. Close Won RADAR tetap berasal dari deal.

Paket `berca-personal-v1` menambahkan 12 project historis yang sudah ditutup,
24 aktivitas, 4 sertifikasi dan 4 pelatihan untuk Admin Trial selama empat
bulan hingga bulan impor. Pilih TPS 1 atau semua tim untuk Laporan Saya.
Deal yang menang berkontribusi pada realisasi target produk yang sudah ada.
PIC deal aktif tetap staf. Jumlah contoh pribadi bisa berkurang jika produk,
customer atau Sales contoh sudah dihapus.

Nama produk mengacu pada [referensi RADAR](../shared/brands.ts) dan
[ekosistem teknologi Berca](https://www.berca.co.id/). Daftar ini merupakan
contoh portofolio. Orang, customer, nilai, target dan transaksi bersifat fiktif.
Personel tambahan tidak memiliki akun login. Target yang sudah ada dipertahankan.

Muat ulang Dashboard dan pilih semua tim. Untuk riwayat, gunakan rentang
12 bulan terakhir. Pilih PS untuk Renewals dan Marketing untuk KPI di Hoshin Plan.
Tanggal mengikuti hari impor di Jakarta. Target mencakup tahun sebelumnya,
tahun berjalan dan tahun berikutnya. Data bersifat statis. Saran Next Steps
dapat kedaluwarsa. Usulan manual dan notifikasi untuk Admin Trial bisa diperiksa
tanpa mengaktifkan integrasi eksternal.

## Pilihan saat instalasi pertama

- `./deploy.sh trial --seed empty` membuat admin dan data dasar dari migrasi tanpa contoh bisnis.
  Default `demo` menambahkan dua PIC, dua produk, dua customer, satu Sales, dua project
  bersama dan tiga aktivitas. Data contoh hanya dimuat saat tabel personel kosong.
- `./deploy.sh trial --port 8081` memilih port lain. Sesuaikan kedua port di tunnel dan URL.
- `./deploy.sh trial --bind 10.10.10.50` membuka HTTP di IP privat VM. Batasi akses di
  firewall Nutanix ke VLAN demo tepercaya sebelum deploy. HTTP LAN mengirim kata sandi
  dan cookie tanpa enkripsi. Gunakan tunnel SSH untuk akses pribadi. Untuk Cloudflare Tunnel, ikuti langkah berikut.

## Cloudflare Tunnel

Lindungi hostname dengan Cloudflare Access dan batasi pengguna yang boleh masuk.
Batasi port HTTP VM ke alamat konektor saja. Jika konektor berjalan langsung di VM,
gunakan loopback saat instalasi baru. Untuk VM lama dengan bind `192.168.2.160`,
arahkan layanan tunnel ke `http://192.168.2.160:8080` melalui jaringan tepercaya.
RADAR tidak membuat tunnel atau memeriksa kebijakan Access secara otomatis.

Dari direktori instalasi, ganti domain contoh dengan hostname milikmu.

```sh
git pull --ff-only
./deploy.sh trial --origin https://trial.example.com
```

Buka `https://trial.example.com/login`. Hanya satu origin login yang aktif.
Gunakan domain HTTPS tanpa port atau path. Cookie sesi memakai Secure.
Perintah ini menyimpan pilihan sebelum build dan menjalankan kembali trial,
termasuk setelah stop. Jika build gagal, ulangi deploy setelah memperbaiki penyebabnya.
Bind, port, kata sandi dan volume lama tetap digunakan. Ulangi dengan domain baru
untuk menggantinya. Untuk kembali ke HTTP internal, hapus route tunnel dahulu,
lalu jalankan `./deploy.sh trial --local-origin`.

Gunakan data fiktif saja. Semua pengguna akun ini memiliki hak admin yang sama.
Jangan masukkan kunci, alamat pelanggan atau berkas asli. Google OAuth, WhatsApp,
SMTP, AI, Datadog dan pekerjaan terjadwal tidak diaktifkan. Beberapa menu integrasi
tetap terlihat. API dan PostgreSQL hanya terhubung ke jaringan internal Docker.
API trial memakai image Distroless non-root.

## Operasi

```sh
./deploy.sh trial logs
./deploy.sh trial stop
./deploy.sh trial start
```

Jalankan ulang `./deploy.sh trial` untuk membangun ulang aplikasi. Project Compose
`radar-trial` menggunakan volume `radar-trial_pgdata`. Stop dan build ulang
mempertahankan data. Jangan hapus atau bagikan `.radar-trial.json` (mode 600).
File ini berisi kredensial dan pilihan instalasi. Gunakan direktori dan akun yang sama.
Jika file hilang, pulihkan salinannya. Jangan menghapus volume untuk memperbaiki login.
Trial tidak menyediakan backup terjadwal atau rollback production.

## Beralih ke production

Siapkan VM dan database baru mengikuti [panduan production](docker-vm.md).
Jangan salin volume trial, cookie, kredensial atau data uji. Image production
tidak menyertakan endpoint login lokal. Kedua jenis image memeriksa penanda
database sebelum migrasi. Perintah `./deploy.sh` tetap memakai konfigurasi
production termasuk OAuth dan Datadog.
