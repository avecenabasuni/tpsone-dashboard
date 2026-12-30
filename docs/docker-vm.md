# RADAR di Docker VM

Untuk VM Linux baru gunakan `compose.vm.yaml` sendiri. File ini membuat volume PostgreSQL 17 baru. Jangan gunakan untuk mengganti database eksternal yang sudah berisi data. Instalasi dengan PostgreSQL dan reverse proxy eksternal tetap memakai `compose.production.yaml` dan [panduan Agent](opentelemetry.md). Jangan gabungkan kedua file dengan Compose development.

Untuk mencoba aplikasi dengan data fiktif di VM terpisah, ikuti [Uji Coba RADAR](trial.md). Perintah tanpa argumen tetap untuk production.

## Instalasi baru

Jalankan langsung dari checkout Git bersih pada VM Linux dengan Docker Engine lokal, Compose yang mendukung `up --wait-timeout`, Git, Python 3.9+, util-linux (flock), dan OpenSSL. Aktifkan Docker saat boot. Gunakan direktori, akun operator, dan project Compose `radar-vm` yang sama. Mengganti nama project dapat membuat volume lain. Skrip mengelola satu stack per VM.

Anggaran awal skrip adalah 2 vCPU dan 4 GiB RAM, atau 5 GiB dengan WAHA. Sisakan ruang tambahan selama kompilasi Rust dan frontend. Skrip mencadangkan perhitungan 6 GiB untuk build serta setidaknya dua kali ukuran database untuk masing-masing lokasi backup dan Docker, minimum 1 GiB per lokasi. Jika keduanya satu filesystem, kedua kebutuhan dijumlahkan. Ini estimasi awal. Sesuaikan kapasitas berdasarkan data, beban dan jumlah snapshot yang disimpan.

```sh
umask 077
chmod +x deploy.sh
cp -n .env.production.example .env.production
chmod 600 .env.production
sudo install -d -m 700 /srv/radar-backups
# Jalankan sekali untuk setiap secret, lalu simpan hasil terpisah di pengelola secret.
openssl rand -hex 32
```

- Isi `RADAR_BACKUP_DIR=/srv/radar-backups`. Gunakan filesystem lokal yang mendukung flock. Lindungi disk dan simpan salinan terenkripsi di luar VM. Penyalinan off-site memerlukan tujuan penyimpanan tersendiri.
- Isi file dengan editor di VM. Simpan semua kredensial infrastruktur langsung di `.env.production`. Gunakan kutip tunggal untuk nilai literal yang mengandung `$` atau `#`. Hindari menyalin kredensial ke terminal bersama, Git, atau tiket dukungan.
- Buat nilai acak berbeda untuk `RADAR_DB_PASSWORD` (heksadesimal), `RADAR_DB_ADMIN_PASSWORD`, dan `BETTER_AUTH_SECRET`. Tambahkan `AI_PROVIDER_SECRET` terpisah jika menyimpan kunci provider. Perubahan password di file tidak merotasi akun PostgreSQL pada volume lama. Kehilangan secret aplikasi membuat token lama tak terbaca.
- Isi `RADAR_ORIGIN` dengan alamat publik HTTPS tanpa slash akhir. Daftarkan `<origin>/api/auth/callback/google` di Google OAuth lalu isi kedua kredensial. Gunakan alamat Workspace aktif yang berwenang di `RADAR_INITIAL_ADMIN`. Hanya tabel personel kosong yang mendapat satu admin global dan keanggotaan TPS 1. Kosongkan variabel itu setelah login pertama. Database berisi personel tidak akan mendapat promosi otomatis.
- Hanya Nginx dipublikasikan. Default `127.0.0.1:8080` cocok untuk akses lokal di VM. Untuk tunnel existing pada mesin lain, gunakan IP LAN VM pada `RADAR_BIND_IP`. Batasi port TCP tersebut dari sisi jaringan ke host tunnel dan periksa dari host lain. Tidak ada container tunnel di stack. Trafik LAN ke Nginx memakai HTTP.
- Datadog wajib aktif. Isi `DD_HOSTNAME` dengan nama VM yang unik dan stabil, serta `DD_SITE` sesuai [wilayah organisasi](https://docs.datadoghq.com/getting_started/site/). Isi `DD_API_KEY` langsung di `.env.production` dengan API key 32 digit heksadesimal. Hanya Agent yang menerima variabel ini. Pengguna dengan akses Docker dapat membaca nilainya lewat inspeksi container.
- Browser RUM bersifat opsional. Isi `DD_RUM_APPLICATION_ID` dan `DD_RUM_CLIENT_TOKEN` di `.env.production` dari aplikasi Browser RUM di organisasi `DD_SITE` yang sama. Keduanya terlihat di browser. Jangan masukkan API key atau application key. Kosongkan keduanya untuk menonaktifkan RUM. Setiap perubahan memerlukan build ulang image web dan penggantian container.
- Setelah rilis, buka RADAR dan periksa RUM Explorer dengan filter `service:radar-web env:production` dan versi aplikasi. Browser harus bisa mengakses host intake regional lewat HTTPS. RUM mengambil 100% sesi saat aktif, termasuk halaman login. Pastikan kebijakan privasi dan anggaran sesi mengizinkannya. Session Replay, pelacakan klik, dan identitas pengguna lintas sesi dinonaktifkan. URL halaman disaring dan pesan error diganti dengan jenis error. Error dengan penyebab bertingkat dilewati.
- Untuk mengelola SMTP dari Pengaturan → Administrasi → Integrasi, biarkan `RADAR_SMTP_HOST` kosong. Jika diisi, pengaturan server berlaku dan formulir terkunci. Pertahankan `BETTER_AUTH_SECRET` saat restore agar konfigurasi SMTP tetap terbaca. Lihat [panduan email](../MIGRATION.md#email).
- WhatsApp memakai impor manual secara default. Untuk pairing dari RADAR, ikuti [konfigurasi WAHA](#whatsapp-dengan-waha).
- Skrip mengabaikan variabel konfigurasi RADAR yang diwarisi dari shell dan menetapkan tag sendiri. Jangan bagikan keluaran `docker compose config` atau `docker inspect` karena keduanya bisa memuat secret.

```sh
./deploy.sh
./deploy.sh status
```

Perintah `./deploy.sh` memilih instalasi atau upgrade dari kondisi container. Tag image API dan web memakai versi aplikasi dan 12 karakter commit, misalnya `v1.14.0-0123456789ab`. Pasangan image lama yang sudah tercatat dipakai ulang hanya jika ID-nya cocok. Skrip menyimpan ID image, commit, sidik migrasi dan riwayat pergantian di `.radar-vm/`. Lindungi direktori ini dan cadangkan bersama arsip rilis. Simpan salinan terenkripsi file environment secara terpisah. Direktori tersebut tidak berisi salinan environment.

Sebelum menghentikan aplikasi lama, skrip memvalidasi konfigurasi kandidat API dan Nginx tanpa jaringan, memeriksa akses tulis backup, lalu membuat ulang Agent dan menunggu validasi API key, OTLP, APM dan log. Jika Agent gagal, periksa akses HTTPS keluar, site dan kunci. Pulihkan konfigurasi Agent sebelumnya bila perlu. Jangan bagikan keluaran mentah `agent status`.

API mengirim trace dan log terstruktur ke `http://datadog-agent:4318` di jaringan khusus. Port ini tidak dipublikasikan. Jika Agent kemudian berhenti, API tetap melayani permintaan. Telemetri selama gangguan dapat hilang. Setelah Agent pulih, ikuti [verifikasi pengiriman](opentelemetry.md#verify-delivery-and-recover) dan cek metrik host di Datadog. Status sehat lokal belum menjamin data sampai ke akun tujuan.

## Operasi harian

| Perintah                   | Kegunaan                                                                                                                                                          |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `./deploy.sh check`        | Memeriksa konfigurasi lokal, resource, alamat dan port tanpa membangun image.                                                                                     |
| `./deploy.sh status`       | Menampilkan rilis aktif, operasi tertunda, dan container termasuk profil WAHA.                                                                                    |
| `./deploy.sh history`      | Menampilkan riwayat lokal dengan waktu UTC.                                                                                                                       |
| `./deploy.sh logs`         | Menampilkan hingga 100 baris terakhir per layanan API, web, database dan backup. Redaksi informasi sensitif sebelum membagikan log.                               |
| `./deploy.sh integrations` | Menghubungi Google discovery, API WAHA jika dikelola, SMTP aktif dan katalog provider AI utama. Membaca status kesehatan Agent. Tidak mengirim pesan atau prompt. |
| `./deploy.sh backup`       | Membuat backup manual disertai pemeriksaan restore.                                                                                                               |
| `./deploy.sh restart`      | Memulai ulang API, web dan backup dengan konfigurasi container yang sudah ada. Untuk perubahan environment gunakan `./deploy.sh`.                                 |
| `./deploy.sh prune`        | Menampilkan tag image yang bisa dibersihkan. Tambahkan `--confirm` hanya setelah meninjau daftar.                                                                 |

Pembersihan hanya menyasar tag API dan web yang ID-nya cocok dengan catatan skrip, tidak digunakan container, dan berada di luar rilis aktif serta satu rilis sebelumnya. Arsipkan pasangan image yang masih diperlukan untuk pemulihan lama. Pembersihan tidak menghapus volume, snapshot atau cache build.

Semua layanan memakai `unless-stopped`. Container yang dihentikan manual dapat tetap berhenti setelah reboot. Status unhealthy saja tidak memicu restart. Log Docker dibatasi 4 file masing-masing 10 MB per layanan kecuali WAHA yang tidak merekam log. API dan database dibatasi masing-masing 2 CPU, layanan lain 1 CPU per container. Batas memori default untuk database 2 GiB, API, Agent, WAHA dan backup masing-masing 1 GiB, serta web 256 MiB. Sesuaikan empat batas pertama dengan `RADAR_DB_MEMORY`, `RADAR_API_MEMORY`, `RADAR_AGENT_MEMORY` dan `RADAR_WAHA_MEMORY`.

## Konfigurasi tambahan

| Variabel                                                    | Penggunaan                                                                                                         |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `RADAR_JOBS`                                                | `on` untuk scheduler. Gunakan `off` untuk menghentikan jadwal API. Container backup tetap memiliki jadwal sendiri. |
| `RADAR_BACKUP_HOUR`                                         | Jam backup 0–23 WIB.                                                                                               |
| `RADAR_BACKUP_KEEP_DAILY`, `RADAR_BACKUP_KEEP_WEEKLY`       | Jumlah hari dan minggu yang disimpan. Nilai 0 hanya untuk retensi mingguan.                                        |
| `RADAR_SMTP_HOST`, `RADAR_SMTP_PORT`, `RADAR_SMTP_SECURITY` | Override SMTP dari server. Gunakan `starttls` atau `tls` dan port sesuai penyedia.                                 |
| `RADAR_SMTP_USER`, `RADAR_SMTP_PASSWORD`, `RADAR_MAIL_FROM` | Isi username dan password berpasangan. Alamat pengirim wajib untuk override.                                       |
| `RADAR_RELEASE`                                             | Khusus skrip lama. Biarkan dikomentari untuk `deploy.sh`.                                                          |

### Rilis tanpa pemindaian Google, WhatsApp dan Tanya RADAR AI

Atur `VITE_RADAR_GOOGLE_WHATSAPP_AI=off` dan `RADAR_WHATSAPP=off` di `.env.production`. Jangan aktifkan profil `waha`. Bangun ulang image web. Tanpa pengaturan pertama, image web tetap memakai perilaku lengkap. Login Google, pengingat kontrak, SMTP dan tinjauan manual di Update Inbox tetap tersedia.

Pengaturan build menyembunyikan kontrol ketiga integrasi dan menutup jalur terkait di Nginx. Tetap batasi akses ke API melalui Nginx. Sebelum beralih dari instalasi yang sudah terhubung, nonaktifkan pemindaian otomatis, pastikan batas harian Pindai Google bernilai 0, putuskan WhatsApp dan pastikan tidak ada penyedia AI aktif. Pengaturan web tidak menghapus koneksi lama atau menghentikan pekerjaan latar belakang API. Pertahankan kredensial login Google dan kunci enkripsi yang diperlukan untuk pemulihan.

Periksa dengan akun yang hanya memiliki izin login Google. Pastikan Renewals dapat dibuka tanpa memberikan izin Gmail dan Calendar, tab integrasi yang dikecualikan tidak tersedia, dan admin tetap dapat membuka pengaturan email.

## WhatsApp dengan WAHA

Untuk mengaktifkan WAHA, isi empat variabel berikut di `.env.production`. Jalankan `openssl rand -hex 32` dua kali dan gunakan hasil berbeda untuk kedua kunci. Hanya API dan WAHA yang menerima keduanya. Pengguna dengan akses Docker dapat membaca nilainya.

```dotenv
COMPOSE_PROFILES=waha
RADAR_WHATSAPP=managed
RADAR_WAHA_API_KEY=
RADAR_WAHA_HMAC=
```

1. Jalankan `./deploy.sh` dalam waktu maintenance.
2. Buka **Pengaturan → Administrasi → Integrasi → Kelola WhatsApp** sebagai admin. Tunggu WAHA siap, lalu pilih **Hubungkan WhatsApp**. Pindai QR dari perangkat tertaut di ponsel organisasi. Periksa empat digit terakhir sebelum memilih **Aktifkan WhatsApp**.
3. Setujui grup dan project sesuai [panduan Project Intelligence](project-intelligence.md). Aktivasi pertama memakai Shadow. Keanggotaan grup tidak memberikan akses project.

WAHA memerlukan koneksi keluar ke WhatsApp. Port 3000 tidak dipublikasikan. Webhook bertanda tangan HMAC-SHA512 dikirim langsung ke API melalui jaringan Docker. Nginx menolak akses publik ke endpoint ini. Log container WAHA dinonaktifkan karena image dapat mencetak kredensial saat startup. Periksa status container dan halaman WhatsApp. Jika layanan belum siap, pilih **Coba lagi**. Jika sesi berhenti, pilih **Hubungkan ulang**.

Volume `wa_sessions` menyimpan sesi saat container dibuat ulang. Lindungi volume seperti kredensial. Backup PostgreSQL tidak menyertakannya. Setelah pemulihan, periksa akun dan persetujuan grup sebelum melanjutkan. Jika volume hilang, cabut perangkat lama lewat ponsel lalu tautkan kembali.

Untuk kembali ke impor manual, kosongkan `COMPOSE_PROFILES`, set `RADAR_WHATSAPP=manual`, lalu jalankan `./deploy.sh`. Gunakan `off` untuk menonaktifkan WhatsApp sepenuhnya. Skrip menghentikan WAHA dan mempertahankan sesi. Untuk mencabut izin grup dan menghapus sesi, pilih **Putuskan koneksi** saat WAHA masih aktif.

## RADAR AI

AI bersifat opsional. Untuk provider yang dikelola admin, isi `AI_PROVIDER_SECRET` di `.env.production` dengan hasil `openssl rand -hex 32` yang berbeda dari secret autentikasi. Pertahankan nilainya saat upgrade dan pemulihan agar API key di database bisa dibaca. Untuk OpenRouter bawaan, isi `OPENROUTER_API_KEY` dan pilih model di Pengaturan → Administrasi → Integrasi → Kelola API & AI.

Tambahkan provider, uji koneksi, lalu atur urutannya di API & AI. Jika alamat provider berubah, masukkan kembali API key. Uji koneksi membaca daftar model dengan batas 10 detik. Lakukan percakapan singkat untuk memeriksa akses model dan streaming secara menyeluruh. Satu permintaan inferensi beserta percobaan ke provider cadangan dibatasi 150 detik. RADAR tidak mengalihkan jawaban yang sudah mulai tampil ke provider lain.

## Keamanan dan pemantauan

- Gunakan satu origin HTTPS untuk SPA dan API melalui tunnel. Pertahankan header `Origin` dan `Sec-Fetch-Site`. Dalam mode production, permintaan perubahan memerlukan origin yang sesuai atau, jika origin tidak ada, `Sec-Fetch-Site: same-origin`. Webhook WAHA internal menggunakan tanda tangan terpisah.
- Nginx membatasi permintaan untuk memulai login, menautkan akun dan menguji koneksi menjadi tiga per detik per alamat penghubung dengan toleransi lonjakan 30 permintaan. Beberapa pengguna dapat berbagi kuota ini jika melewati tunnel yang sama. Jika menerima HTTP 429, tunggu sebelum mencoba kembali.
- Di Pengaturan → Administrasi → Status Sistem, gunakan **Periksa lagi** untuk membaca status backup, memeriksa konfigurasi Google OAuth dan menjangkau port Agent. Kegagalan ekspor dalam lima menit terakhir dihitung sejak proses API dijalankan. Gunakan **Buka Datadog** untuk memastikan telemetri sampai ke akun tujuan. Jika database tidak dapat dibaca, pemeriksaan yang memerlukan sesi juga dapat gagal. Periksa `/api/ready` dan log PostgreSQL langsung dari VM.
- **Riwayat Audit** memuat perubahan integrasi dan hasil uji yang dicatat RADAR, 25 per halaman. Filter berdasarkan layanan. Perubahan file environment di host berada di luar riwayat aplikasi.

## Upgrade dan pemulihan

Jadwalkan maintenance dan hentikan akses pengguna melalui tunnel. Pastikan ada ruang untuk dump, salinan restore, dan database sebelumnya. Arsipkan konfigurasi, commit, metadata rilis dan pasangan image lama. Dari checkout yang sama jalankan perintah berikut.

```sh
git pull --ff-only
./deploy.sh
```

Skrip memeriksa identitas image aktif, kredensial database, dan kunci enkripsi lama. Rilis lama dari `scripts/radar-vm.sh` dapat diadopsi jika API, web, dan database masih berjalan sehat dengan tag yang cocok. Gunakan satu jalur operasi setelah beralih. Mengganti container melalui Compose secara manual dapat membuat metadata rilis tidak sesuai.

Upgrade menghentikan web, scheduler backup, dan API sebelum snapshot. Catat baris `Rollback point` yang memuat tag lama dan nama dump. Jika snapshot gagal, skrip mencoba menyalakan kembali container lama. SQLx menjalankan migrasi saat API kandidat mulai. Web baru dijalankan setelah API sehat. Skrip memeriksa `/api/ready` melalui port Nginx dan mencocokkan ID image.

Jika kandidat gagal, skrip menghentikannya dan memeriksa seluruh versi, status dan checksum migrasi SQLx. Jika masih cocok, skrip mencoba mengaktifkan image lama dengan konfigurasi VM saat ini. Perintah deployment tetap mengembalikan kegagalan agar operator mengetahui upgrade gagal. Periksa status dan riwayat. Jika kode lama memerlukan konfigurasi berbeda, kembalikan environment yang sesuai. Pemeriksaan ini tidak mendeteksi perubahan SQL manual atau perubahan makna data di luar migrasi.

Untuk kembali ke rilis sebelumnya tanpa mengganti data, jalankan `./deploy.sh rollback`. Skrip membuat snapshot baru dan menolak perpindahan jika riwayat migrasi berbeda. Jika operasi terputus, periksa `./deploy.sh status`. Setelah penyebabnya diperbaiki, `./deploy.sh resume` dapat melanjutkan instalasi awal atau memulihkan rilis sebelumnya yang masih sesuai dengan database. Jangan menghapus penanda operasi tertunda.

Backup otomatis berjalan pukul 01.00 WIB dengan retensi 14 hari dan 8 minggu. Dump harian terbaru dapat menggantikan dump manual pada hari yang sama. Snapshot pra-upgrade di `releases/<tag>/` tidak dipangkas otomatis. Arsipkan dan bersihkan setelah periode rollback disepakati. Cadangkan juga konfigurasi dan secret secara terpisah. Sesi login dan token verifikasi sengaja dikecualikan. Backup tidak mencakup layanan eksternal.

**Pemulihan dengan dump dapat membuat perubahan setelah waktu backup tidak terlihat.** Pertahankan maintenance, simpan data terkini jika masih bisa dibaca, tentukan batas kehilangan data yang disetujui, dan pulihkan konfigurasi yang cocok. Gunakan hanya arsip tepercaya. Untuk restore biasa letakkan dump harian dan file pendamping `.sha256` di direktori backup. Untuk rollback gunakan nama dari snapshot di `releases/TAG_LAMA/`. Pilih satu perintah berikut, ganti placeholder dengan nilai asli.

```sh
./deploy.sh restore TAG_COCOK radar-YYYYMMDD-HHMMSS.dump --confirm
./deploy.sh rollback TAG_LAMA radar-YYYYMMDD-HHMMSS.dump --confirm
```

Pada VM pengganti, siapkan checkout, salinan privat `.radar-vm/`, image yang cocok dengan ID tercatat, environment dan arsip backup. Skrip memeriksa checksum sebelum penghentian aplikasi, lalu memulihkan ke database kandidat. Skrip memeriksa migrasi, admin dan sesi sebelum menukar nama database dalam transaksi. Database sebelumnya tetap tersedia dengan nama `radar_previous_<UTC>`. Jika pemulihan terputus, periksa database aktif dan kandidat terlebih dahulu. Skrip tidak mengulangi restore melalui `resume`. Hapus database lama hanya setelah verifikasi dan persetujuan operator.

## Penanganan masalah

| Gejala                                  | Langkah operator                                                                                                                                                                                |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout berubah atau tag sudah dipakai | Simpan perubahan lokal. Pastikan kedua image berasal dari commit yang benar. Jika build parsial meninggalkan tag, periksa ID dan pemakai sebelum mengarsipkan atau mengganti tag tersebut.      |
| Port tidak tersedia                     | Periksa IP lokal dan pemilik port dengan `ss -ltnp`. Jika port berubah, perbarui tujuan tunnel.                                                                                                 |
| Agent belum sehat                       | Periksa DNS, akses HTTPS keluar, `DD_SITE`, dan izin API key. Jangan bagikan log Agent mentah.                                                                                                  |
| API tidak sehat                         | Periksa `./deploy.sh logs`, database, migrasi dan konfigurasi SMTP. `/api/live` hanya memeriksa proses. `/api/ready` dan `/api/health` memberi 503 jika database gagal atau melewati dua detik. |
| Backup gagal                            | Periksa ruang Docker dan volume backup, hak tulis, lock dan hasil restore. Jangan melanjutkan upgrade tanpa snapshot yang lolos pemeriksaan.                                                    |
| Login Google gagal                      | Cocokkan `RADAR_ORIGIN`, redirect URI, domain Workspace dan keaktifan personel. Periksa juga header yang diteruskan tunnel.                                                                     |
| Riwayat migrasi berbeda                 | Pertahankan maintenance. Pilih perbaikan maju atau pemulihan dump yang disetujui. Jangan menjalankan paksa image lama pada skema baru.                                                          |

## Checklist go-live

Checklist ini disediakan untuk tahap verifikasi terpisah. Catat hasil, waktu, rilis dan nama operator sebelum membuka akses pengguna.

- [ ] Konfigurasi privat, kunci asli, backup di luar VM, dan pasangan image pemulihan tersedia.
- [ ] Hasil `./deploy.sh status` menunjukkan rilis tujuan tanpa operasi tertunda. PostgreSQL, API, Nginx, backup, dan Datadog berjalan stabil.
- [ ] Tunnel menuju IP dan port yang benar. Hanya Nginx dapat dijangkau dari host tunnel.
- [ ] Login dan logout Google berhasil untuk akun berizin. Akun nonadmin tidak dapat mengubah integrasi.
- [ ] Hasil `./deploy.sh integrations` sesuai layanan yang diaktifkan. Verifikasi telemetri di akun Datadog, email percobaan, sesi WhatsApp dan streaming AI sesuai kebutuhan.
- [ ] Backup manual dan pemulihan terisolasi berhasil. Periksa jumlah data penting dan pastikan sesi lama tidak ikut pulih.
- [ ] Upgrade dan rollback lintas versi, gangguan layanan, serta reboot VM telah diverifikasi di lingkungan terisolasi.
- [ ] Operator menyetujui hasil verifikasi sebelum akses pengguna dibuka.

## Uji terisolasi

Dari root repo, jalankan `sh scripts/test-vm-integrations.sh` untuk uji backend dengan PostgreSQL sementara, Google dan provider AI simulasi, serta streaming melalui Nginx. Skrip memakai jaringan Docker terpisah tanpa port host. Untuk antarmuka, jalankan `npm run build` lalu `node scripts/admin-system-smoke.mjs` dengan Chromium Playwright yang sudah terpasang. Data browser bersifat simulasi.

Jalankan pada host Linux Docker lokal dengan curl, ruang kosong dan image lokal yang sudah dibangun. Skrip membuat project, kredensial dummy, volume dan port loopback sementara, lalu menghapus sumber daya uji. Agent asli berjalan di jaringan internal dengan endpoint validasi lokal dan kunci acak. Uji mencakup penghentian Agent saat API aktif. Pengiriman ke Datadog eksternal tidak diuji. Kedua tag uji memakai binary yang sama. Uji migrasi lintas rilis tetap memerlukan snapshot versi sebelumnya yang representatif.

```sh
sh scripts/test-radar-vm.sh radar-api:TAG radar-web:TAG
```
