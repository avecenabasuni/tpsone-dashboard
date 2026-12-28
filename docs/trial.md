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

## Pilihan saat instalasi pertama

- `./deploy.sh trial --seed empty` membuat admin dan data dasar dari migrasi tanpa contoh bisnis.
  Default `demo` menambahkan dua PIC, dua produk, dua customer, satu Sales, dua project
  bersama dan tiga aktivitas. Data contoh hanya dimuat saat tabel personel kosong.
- `./deploy.sh trial --port 8081` memilih port lain. Sesuaikan kedua port di tunnel dan URL.
- `./deploy.sh trial --bind 10.10.10.50` membuka HTTP di IP privat VM. Batasi akses di
  firewall Nutanix ke VLAN demo tepercaya sebelum deploy. HTTP LAN mengirim kata sandi
  dan cookie tanpa enkripsi. Gunakan tunnel SSH untuk akses pribadi. Jangan arahkan
  domain publik, reverse proxy publik atau Cloudflare Tunnel ke trial.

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
