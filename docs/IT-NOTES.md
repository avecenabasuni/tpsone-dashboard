# Catatan untuk Tim IT Berca: RADAR (Report & Daily Activity Record)

Dokumen ini menjelaskan bagaimana RADAR (sebelumnya TPS One Dashboard) mengakses Google Workspace berca.co.id, apa yang perlu dicek oleh tim IT sekarang, dan apa yang direkomendasikan untuk tahap berikutnya.

## Ringkasan aplikasi

- **Apa:** dashboard internal tim TPS (Technical Product Specialist) untuk tracking funnel, aktivitas, dan training/sertifikasi. Dashboard ini dilengkapi asisten AI yang mencari bukti aktivitas di Gmail dan Google Calendar.
- **Alamat:** `https://tpsone-dashboard.rroihans.id` (Cloudflare Workers + D1).
- **Login:** hanya Google Sign-In dengan akun `@berca.co.id` yang terdaftar di aplikasi. Klaim `hd` (hosted domain) dicek di server.
- **Status:** prototipe. Pengelola: Rizki Roihan Soeharto (rizki.soeharto@berca.co.id).

## 1. Kondisi saat ini

- OAuth client berada di Google Cloud project `tpsone-dashboard` (ID `tpsone-dashboard-513610`) di bawah organisasi **berca.co.id**, dengan user type **Internal** (Google Auth Platform → Audience).
- Dampaknya:
  - Hanya akun di organisasi Berca yang bisa memberi izin ke aplikasi. Akun Google pribadi sudah ditolak oleh Google.
  - Refresh token tidak hangus mingguan, tidak perlu mendaftarkan test users, dan tidak ada layar peringatan "Google hasn't verified this app".
  - Tidak perlu verifikasi aplikasi oleh Google, termasuk untuk scope Gmail.
- User type Internal berlaku untuk semua karyawan di organisasi. Karena itu aplikasi tetap membatasi akses sendiri: klaim `hd` harus `berca.co.id`, dan email harus terdaftar di daftar personnel aplikasi (hanya tim TPS).
- Project dimiliki organisasi, jadi admin Google Cloud Berca bisa melihat dan mengelolanya, dan project tetap ada walaupun pengelola aplikasi berganti.

## 2. Perlu dicek sekarang: API controls di Admin Console

Lokasi: **Admin Console → Security → Access and data control → API controls**.

- Pastikan **Settings → Trust internal, domain-owned apps** dalam keadaan aktif. App internal milik organisasi biasanya mendapat akses trusted secara default, tetapi Super Admin bisa mematikan setting ini.
- Jika setting itu mati dan domain membatasi akses aplikasi (misalnya hanya mengizinkan "Sign in with Google"), maka **login bisa berhasil tetapi akses Gmail dan Calendar akan gagal**.
- Alternatifnya, tambahkan OAuth Client ID aplikasi ini di **Manage Third-Party App Access** dan tandai sebagai **Trusted**, atau minimal izinkan scope Gmail dan Calendar yang tercantum di bagian 5.

Mohon informasikan ke pengelola apakah pembatasan ini aktif, karena hal ini menentukan apakah fitur AI bisa berjalan.

## 3. Pertimbangan di masa depan: domain-wide delegation

Saat ini aplikasi tidak memakai domain-wide delegation. Cakupan data tim untuk manager didapat dari dua aturan kantor:

- Staff wajib CC manager di semua email kerja, sehingga email tersebut ada di mailbox manager.
- Staff membagikan kalendernya ke manager.

Jika aturan ini tidak cukup (misalnya balasan customer sering tidak menyertakan CC manager), opsi berikutnya adalah **domain-wide delegation** lewat service account. Opsi ini memungkinkan aplikasi membaca mailbox staff secara langsung. Ini membutuhkan:

- Persetujuan Super Admin Workspace.
- Keputusan privasi yang jelas dan dikomunikasikan ke tim.
- Pembatasan scope seketat mungkin (read-only).

Belum ada permintaan untuk mengaktifkan ini sekarang.

## 4. Data governance: data yang dikirim ke penyedia AI

- Saat pengguna bertanya ke asisten AI, aplikasi dapat mengirim **metadata email** (pengirim, penerima, subjek, tanggal, cuplikan pendek) dan, jika perlu, **isi satu email yang dipotong maksimal sekitar 3.000 karakter** ke penyedia model bahasa melalui **OpenRouter**.
- Mitigasi yang diterapkan:
  - Preferensi provider `data_collection: "deny"`, sehingga OpenRouter hanya memakai penyedia model yang tidak menyimpan atau melatih model dengan data prompt.
  - Opsi **ZDR (zero data retention)** yang bisa diaktifkan admin aplikasi untuk membatasi ke endpoint tanpa retensi data.
  - Isi email lengkap tidak disimpan di database aplikasi. Yang disimpan hanya metadata dan cuplikan maksimal 500 karakter sebagai bukti.
  - AI tidak bisa mengubah data tanpa persetujuan eksplisit pengguna, dan semua perubahan tercatat di audit log.
- **Perlu persetujuan:** kebijakan pengiriman data email kerja ke penyedia AI pihak ketiga perlu disetujui manajemen dan tim IT sebelum dipakai secara luas.

## 5. Scope OAuth yang diminta

| Scope                                               | Kapan diminta                                      | Tujuan                                            |
| --------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------- |
| `openid`, `email`, `profile`                        | Saat login                                         | Identitas pengguna dan verifikasi domain          |
| `https://www.googleapis.com/auth/gmail.readonly`    | Saat pengguna menekan "Hubungkan Google Workspace" | Mencari dan membaca email sebagai bukti aktivitas |
| `https://www.googleapis.com/auth/calendar.readonly` | Saat pengguna menekan "Hubungkan Google Workspace" | Membaca event kalender sebagai bukti aktivitas    |

Semua scope bersifat **read-only**. Aplikasi tidak bisa mengirim, menghapus, atau mengubah email maupun event. Token disimpan terenkripsi dan hanya dipakai di server.

## 6. Pengaturan kalender oleh staff

Agar manager (dan asisten AI milik manager) bisa membaca kalender staff, setiap staff perlu membagikan kalendernya ke manager dengan izin **"See all event details"**. Izin "See only free/busy" tidak cukup karena judul dan detail event tidak terbaca.

Langkah untuk staff: Google Calendar → Settings → pilih kalender → **Share with specific people or groups** → tambahkan email manager → pilih **See all event details**.

Jika kebijakan domain membatasi berbagi kalender di luar level free/busy, mohon tim IT menyesuaikan setting **Calendar sharing options** untuk internal domain.

## Kontak

Pertanyaan teknis: Rizki Roihan Soeharto (rizki.soeharto@berca.co.id).
