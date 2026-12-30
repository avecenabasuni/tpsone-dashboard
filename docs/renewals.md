# Renewals di RADAR

Funnel tetap menjadi satu-satunya sumber nilai opportunity, forecast dan realisasi Hoshin. Satu baris Renewals mewakili satu layanan. Dua layanan bisa memiliki project asal atau penerus yang sama.

## Halaman Renewals

Buka **Renewals** dari menu utama atau pencarian RADAR. Pilih **Berakhir dalam 90 Hari** untuk menyaring daftar, lalu pilih customer untuk melihat detail. Pencarian dan filter tetap aktif saat panel ditutup. Ringkasan mengikuti cakupan tim. Untuk pengguna tanpa tim PS yang dipilih, **Diperpanjang** menggantikan **Nilai Kontrak Aktif**.

PS dapat mencatat kontrak lama melalui **Tambah kontrak**. Pilih **Buat renewal** untuk memeriksa nilai deal dan target close. Setelah tersimpan, RADAR membuka project di Funnel. Jika ada kandidat, pilih **Tinjau deal** untuk menautkan project yang sudah ada atau membuat deal terpisah. Panel detail juga menyediakan tindakan untuk melepas tautan sebelum finalisasi, menghentikan pemantauan dengan alasan, dan melanjutkannya kembali.

Pratinjau statis hanya menampilkan data contoh. Uji penyimpanan memerlukan API Rust dan PostgreSQL dengan migrasi Renewals.

Pencarian, filter, nomor halaman, dan kontrak yang dibuka mengikuti URL. Saat kembali dari Funnel atau Aktivitas, daftar mempertahankan konteks tersebut. Ringkasan mencakup seluruh lingkup data. Gunakan ikon info di samping **Nilai Kontrak Aktif** untuk melihat nominal lengkap per mata uang. Daftar menampilkan status renewal dan status Funnel secara terpisah.

Tabel mengikuti pola Funnel. Menu aksi, PIC dan Customer tetap tersedia. Produk memiliki kolom sendiri. Pilih **Kolom** untuk menampilkan nomor kontrak, Sales, divisi, tim, distributor, status Funnel, target close, tanggal kirim quotation dan waktu pembaruan terakhir sesuai hak akses. Pilih **Ekspor** untuk mengunduh semua hasil filter sebagai Excel atau CSV dengan kolom yang dipilih. Centang kontrak satu per satu atau gunakan kotak centang di header untuk memilih semua kontrak di halaman ini. **Ekspor pilihan** hanya mengunduh kontrak yang dicentang. Pilihan direset saat berpindah halaman, mengubah urutan, atau mengganti pencarian maupun filter. Pada ponsel, daftar memakai kartu dan ekspor mengikuti tampilan ringkas.

**Jenis Renewal** mencakup License (lisensi berjangka), Subscription, Principal Support, JSL Maintenance, Managed Services dan Lainnya. Lisensi permanen termasuk sekali beli. Catat dukungan berjangka secara terpisah jika bisa diperpanjang. Hindari menghitung dua kali dukungan yang sudah termasuk dalam harga paket.

Tanggal mulai boleh kosong. Isi **Catatan Kontrak** bila perlu mencatat kuantitas, satuan atau cakupan paket. Catatan hanya muncul di detail komersial dan tidak ikut diekspor. Jika hanya ada satu produk yang bisa dipilih, formulir langsung mengisinya. Nomor kontrak dan Sales PIC dapat dikosongkan.

Pada **Tambah kontrak**, pilih produk untuk melihat PS yang memegangnya. Formulir mengutamakan pengguna yang sedang masuk jika penugasannya cocok. Jika satu PS memiliki beberapa penugasan yang sesuai, pilih nama PIC beserta timnya. TPS yang aktif dan memegang produk yang sama muncul di **PIC Technical (TPS)**. Jika hanya ada satu, formulir mengisinya otomatis. Jika tidak ada, kontrak tetap dapat dicatat. Ketika membuat project renewal, RADAR memeriksa kembali penugasan TPS.

Migrasi `0026_renewal_technical_owner.sql` menambahkan pasangan `technical_team_id` dan `technical_owner_id` untuk kontrak manual. Keduanya boleh kosong. Penunjukan TPS tidak memberikan akses baru ke data komersial. Untuk kontrak dari Funnel, PIC Technical mengikuti project sumber.

## Pengingat Kontrak

Di **Pengaturan → Otomasi**, admin memilih jadwal dan menyimpan perubahan. Jadwal awal mengikuti waktu Jakarta.

| Waktu | Penerima internal                       |
| ----- | --------------------------------------- |
| H-120 | PS                                      |
| H-90  | PS dan TPS terkait                      |
| H-60  | PS, TPS, dan Marketing yang ditugaskan  |
| H-30  | PIC yang sama dengan prioritas mendesak |

PS yang berwenang dapat mengelola **Akses Marketing** di Detail Kontrak. Pilih nama beserta tim lalu konfirmasikan. Pilih **Tanpa PIC Marketing** untuk mencabut penugasan. Sales dan customer tidak menerima pengingat.

- **Perbarui simulasi** menghitung layanan dan perkiraan notifikasi PIC baru berdasarkan jadwal tersimpan. Angka ini tidak menghitung eskalasi dan tidak memicu pengiriman. **Jalankan sekarang** pada Pengingat Harian menjalankan pemeriksaan sungguhan untuk seluruh organisasi.
- Saat pekerjaan otomatis aktif, pemeriksaan berjalan setiap hari pukul 07.00 WIB. Layanan yang terlambat dicatat hanya masuk tahap terdekat yang sudah tercapai. Batas pemantauan pengingat adalah 90 hari setelah tanggal berakhir. Menonaktifkan semua jadwal menghentikan pengingat dan eskalasi kontrak.
- Hanya layanan **Belum Diproses** yang dipantau. Kandidat yang belum ditautkan tidak menghentikan pengingat. Tautan deal, periode baru atau penghentian pemantauan menutup pengingat lama. Pemeriksaan berikutnya menyesuaikan tanggal, PIC atau tautan yang berubah. Setiap kombinasi penerima, layanan, periode, tanggal berakhir dan tahap hanya mempunyai satu pengingat aktif.
- Bila H-30 dipilih, pengingat PS yang belum ditindaklanjuti diteruskan sekali ke atasan langsung setelah tenggat eskalasi organisasi, secara bawaan 7 hari sejak pengingat H-30 dicatat. Membaca notifikasi saja tidak menghentikannya. Hak akses diperiksa ulang saat membuka notifikasi. Jika atasan juga PIC penerima, tidak ada eskalasi tambahan.
- Preferensi **Pengingat Kontrak** dan **Tindak Lanjut Tim** mengikuti akun masing-masing. Menonaktifkan notifikasi pribadi tidak menghentikan eskalasi. Jika email diaktifkan, ringkasan email penting hari kerja dapat mencakup pengingat H-30 dan eskalasi yang belum dibaca dan tidak ditunda.
- Kolom opsional **Pengingat Berikutnya** menunjukkan tanggal pemeriksaan yang diperkirakan berdasarkan jadwal. PS dapat melihat **Riwayat → Riwayat Pengingat** untuk menelusuri notifikasi yang dibuat. Riwayat ini tidak mengonfirmasi bahwa email terkirim atau dibaca.

## Impor Excel dan Laporan

Di **Renewals → Impor Excel**, unduh template dan gunakan lembar pertama. Batas setiap file .xlsx adalah 5 MB dan 100 baris data. Kolom wajib adalah PIC Commercial (PS), Customer, Produk, Jenis Renewal, dan Tanggal Berakhir. Gunakan tanggal Excel atau teks YYYY-MM-DD. Gunakan format teks untuk nomor kontrak dengan nol di depan. Isi nilai bulat dalam IDR atau USD. Mata uang kosong menggunakan IDR. Nilai kosong berarti belum diketahui.

Nama harus cocok dengan data master. Tim mengikuti penugasan produk. Gunakan Tim PS dan Tim TPS untuk membedakan penugasan yang bernama sama. PIC Technical (TPS) dan Sales PIC bersifat opsional. Impor tidak membuat data master atau project Funnel. Pemberian akses Marketing dilakukan terpisah melalui Detail Kontrak.

Periksa nomor baris dan perbaiki kesalahan di file sebelum mengunggahnya kembali. Pratinjau server menjalankan validasi dalam transaksi yang dibatalkan. Saat dikonfirmasi, server memeriksa ulang seluruh baris dan hanya menyimpan jika semuanya valid. Duplikat dalam file atau terhadap register membatalkan seluruh impor. Jika koneksi terputus saat menyimpan, periksa register terlebih dahulu. Preview statis hanya membaca file secara lokal.

**Laporan** mengelompokkan periode berdasarkan tahun tanggal berakhir. Filter bulan, jenis, PIC PS dan status berlaku pada laporan dan file Excel yang diunduh. PIC mengikuti penanggung jawab layanan saat ini. Setiap periode yang sudah memiliki periode penerus dihitung sebagai diperpanjang. Persentase memakai seluruh periode dalam filter sebelum memilih status tertentu. Periode yang dihentikan juga masuk penyebut. Laporan PS mencakup periode historis sesuai izin. TPS dan Marketing hanya mendapat periode register yang boleh dipantau, tanpa nominal dan quotation. Pilih baris untuk membuka Detail Kontrak saat ini.

**Unduh Excel** menghasilkan lembar Ringkasan per bulan dan Periode. Nilai layanan dipisahkan menurut mata uang. Angka ini tidak ditambahkan ke forecast atau realisasi Funnel.

## Funnel dan Aktivitas

PS bekerja di **Tambah project** atau **Edit project**. Project yang ditutup dari tabel juga bisa dilengkapi melalui **Edit project**.

- Untuk penjualan sekali beli, simpan seperti biasa atau pilih **Sekali Beli**. Pilih **Jenis Renewal** saat Close Won jika ada kontrak berulang. Untuk License, Subscription atau Principal Support tunggal, periksa tanggal berakhir yang diisi dari tanggal lisensi. Pilih **Gunakan nilai deal** hanya jika seluruh nilai merupakan biaya layanan.
- Untuk paket, pilih **Tambah layanan** dan isi tanggal serta nilai tiap layanan. Pilih produk jika ada beberapa pilihan. Biaya sekali beli boleh tersisa di luar alokasi. Nominal kosong tetap berarti belum diketahui.
- Pada deal Renewal terbuka, tinjau kecocokan layanan di bawah **Jenis Deal**. Pilih hanya layanan yang dicakup lalu simpan tautannya sebelum menutup deal. Jika hanya sebagian yang menang, lepas tautan lainnya dari detail kontrak terlebih dahulu. **Tanggal Kirim Quotation** mencatat pengiriman yang sudah dilakukan.
- Saat Won, tanggal mulai mengikuti hari setelah akhir periode lama dan bisa digeser jika ada jeda. Isi tanggal akhir untuk tiap layanan atau pilih **Tanggal belum tersedia**. Buka kembali project yang sama untuk melengkapinya. Gunakan **Koreksi periode** dengan alasan jika ada kesalahan pada periode terakhir yang belum memiliki penerus.
- **Detail Kontrak** memuat hingga tiga aktivitas terbaru per project asal dan penerus yang terlihat. Tautan membuka Aktivitas dengan filter project. Form **Catat aktivitas** memilih project tersebut jika tersedia untuk tim aktif. Aktivitas tetap tersimpan sekali pada project, termasuk bila beberapa layanan berbagi project. Periode terdahulu mempunyai tautan ke aktivitas masing-masing jika project dapat diakses.

## Alur API PS

1. Simpan project Close Won melalui `POST /api/projects` atau `PATCH /api/projects/{id}`. Tambahkan `renewal_services` jika jenis renewal sudah dikonfirmasi. Project sekali beli tidak perlu mengirim field tambahan.
2. Baca `GET /api/renewals/{id}`. Tinjau `candidates` sebelum membuat atau menautkan deal. Nilai `revision` pada respons digunakan untuk perubahan berikutnya.
3. Perbarui progres dan tanggal kirim quotation pada project renewal. Saat menang, isi tanggal akhir baru. Jika belum tersedia, layanan masuk `awaiting_date`. Lengkapi tanggal melalui project yang sama.
4. Buka detail layanan untuk melihat periode aktif, periode berikutnya dan riwayat. Tanggal dihitung berdasarkan Asia/Jakarta.

Contoh bagian dari satu penyimpanan project senilai Rp1,4 miliar.

```json
{
  "funnel_status": "won",
  "deal_value": 1400000000,
  "deal_currency": "IDR",
  "renewal_services": [
    { "kind": "principal", "ends_on": "2027-12-31", "amount": 1200000000 },
    { "kind": "jsl", "ends_on": "2028-06-30", "amount": 200000000 }
  ]
}
```

Customer, Sales PIC, tim PS, PIC PS dan mata uang mengikuti project. Untuk satu brand, server mencari produk tim PS yang sesuai. Kirim `product_id` milik PS bila ada beberapa produk. Untuk satu License, Subscription atau Principal Support, `ends_on` dapat diambil dari `license_end`. JSL Maintenance, Managed Services dan Lainnya memakai tanggal berakhir sendiri. Kirim `full_value: true` hanya jika seluruh nilai deal merupakan nilai layanan. Bagian biaya sekali beli dapat dikecualikan. Alokasi yang melebihi nilai deal membatalkan seluruh transaksi.

## API Monitoring

Semua rute memakai sesi RADAR dan pilihan tim yang berlaku. Semua ID berupa string. Tanggal menggunakan YYYY-MM-DD. Nilai uang berupa bilangan bulat sesuai batas Funnel. Nilai kosong berarti belum diketahui.

| Metode dan rute                      | Perilaku                                                                                                                                                                                                                                                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/renewals`                  | Mengembalikan `items`, `total`, `page`, `limit` dan `summary`. Urutan tanggal akhir terdekat lalu ID.                                                                                                                                                                                             |
| `GET /api/renewals/report?year=2027` | Daftar periode yang berakhir pada tahun pilihan, dalam cakupan akses pengguna.                                                                                                                                                                                                                    |
| `POST /api/renewals/import`          | Kirim `rows` dari template dan `commit: false` untuk pratinjau. Gunakan `commit: true` setelah konfirmasi. Respons memuat hasil per baris dan `saved`.                                                                                                                                            |
| `GET /api/renewals/{id}`             | Detail sesuai izin. PS mendapat `periods`, `history` dan maksimal 20 kandidat deal terbuka.                                                                                                                                                                                                       |
| `POST /api/renewals`                 | Kontrak lama tanpa project. Wajib mengirim `customer_id`, `product_id`, `owner_id`, `kind` dan `ends_on`. Sertakan `tenant_id` jika memilih lebih dari satu tim. Opsional `starts_on`, `notes`, `sales_person_id`, `contract_number`, `amount`, `currency` (default IDR) dan penugasan Marketing. |
| `PATCH /api/renewals/{id}`           | Kirim `revision` dan `action` sesuai tabel berikut.                                                                                                                                                                                                                                               |
| `POST /api/renewals/{id}/deal`       | Kirim `revision`. Buat satu deal renewal beserta tautannya. Isi atau sesuaikan `deal_value`, `sales_person_id`, `project_name`, `partner` dan `target_close_month` jika diperlukan. Bila ada kandidat, tinjau lalu tautkan atau nyatakan `separate_deal: true`.                                   |

Filter daftar mencakup `q`, `kind` (`license`, `subscription`, `principal`, `jsl`, `managed_services`, `other`), `owner_id`, `customer_id` (PS), `project_id`, `month` (YYYY-MM), `status`, `sort` (`latest` untuk tanggal terjauh lebih dulu), `page` dan `limit` (1–200). Filter hanya memengaruhi daftar dan total hasil. Ringkasan menghitung seluruh cakupan yang diizinkan.

- `active` menghitung layanan yang masih dipantau dan berlaku hari ini. Nominal aktif serta jumlah nominal yang belum diketahui dikelompokkan menurut jenis dan mata uang.
- `upcoming` mencakup hari ini sampai H-90 secara inklusif. `expired` dan `in_progress` dapat berlaku bersamaan.
- Status operasional terdiri dari `pending`, `in_progress`, `awaiting_date`, `renewed` dan `stopped`. Filter dan hitungan `renewed` mencakup semua layanan yang sudah memiliki setidaknya satu periode penerus. Setelah pergantian periode, status operasional mengikuti siklus baru.

| Aksi               | Data dan aturan                                                                                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `edit`             | Nomor kontrak dapat dikoreksi. Untuk kontrak manual tanpa penerus, PS juga dapat mengubah tanggal akhir, nominal, mata uang, Sales PIC dan PIC PS dalam kewenangannya. |
| `link`             | Kirim `project_id` deal renewal terbuka dengan customer, brand, tim dan PIC PS yang sama. `full_value` opsional. Kecocokan saja tidak mengubah data.                   |
| `unlink`           | Lepas tautan sebelum periode baru disimpan. Deal dan Activities tetap ada.                                                                                             |
| `stop`, `resume`   | Hentikan atau lanjutkan pemantauan saat tidak ada tautan penerus. Penghentian memerlukan `reason`.                                                                     |
| `assign_marketing` | Tentukan `marketing_team_id` dan `marketing_owner_id` aktif atau kosongkan keduanya untuk mencabut akses.                                                              |

## Integrasi Funnel

- Kirim `renewal_links` berupa daftar objek dengan `id` layanan dan `revision` untuk menautkan layanan saat menyimpan project renewal terbuka. Gunakan aturan pemilihan pasangan Funnel yang berlaku. Bila terdapat kandidat penggabungan project, periksa dulu pilihan pengguna.
- Kirim `quotation_sent_on` pada project renewal untuk mencatat tanggal kirim. Nilai null menghapus tanggal. Tanggal masa depan ditolak. Pencatatan tidak mengirim pesan atau mengubah status.
- Deal tunggal yang dibuat melalui aksi cepat memakai nilai deal saat menang. Tanggal lisensi hanya berlaku untuk License, Subscription dan Principal Support. Untuk deal yang ditautkan, nilai penuh hanya diwarisi jika dikonfirmasi. Untuk deal gabungan, kirim `renewal_periods` per layanan. Objek berisi `id`, `revision`, `ends_on`, serta `amount` atau `full_value`. Tanggal `starts_on` dapat diisi untuk jeda. Default sehari setelah periode lama. Periode tidak boleh tumpang tindih.
- Layanan yang belum dilengkapi tanggalnya setelah menang menunggu tanggal. Lepas tautan yang salah sebelum finalisasi. Close Lost dan Drop melepas tautan terbuka dan mengembalikan pemantauan. Riwayat menyimpan hasil sebelumnya.
- Koreksi periode terakhir dari project sumber memakai `renewal_periods` dengan `reason`. Pertahankan kesesuaian `license_end` jika digunakan. Perubahan langsung tanggal lisensi tunggal yang cocok mengikuti layanan terkait. Untuk beberapa layanan, tentukan periode yang dikoreksi secara eksplisit. Project yang masih terikat riwayat tidak dapat dihapus.
- Revisi usang, duplikasi dan konflik alokasi menghasilkan HTTP 409. Muat ulang detail sebelum mencoba lagi. Setelah koneksi putus, periksa hasil simpan lewat detail layanan. Server mengunci layanan dan menyimpan perubahan dalam transaksi yang sama dengan project.

## Hak Akses dan Migrasi

PS mengelola layanan sesuai pilihan tim, cakupan personel dan hak edit. TPS yang dapat membuka project sumber bisa memantau layanan. Untuk kontrak manual tanpa project, pemantauan mengikuti penugasan TPS aktif, tim terpilih dan cakupan personel. Marketing memerlukan penugasan eksplisit yang masih aktif. Keduanya tidak menerima nominal, quotation atau histori komersial dari API Renewals. Hak Funnel untuk TPS tetap mengikuti aturan sebelumnya. Sales PIC hanya referensi master data. Tidak ada rute publik baru.

Migrasi `0025_renewal_kinds_and_notes.sql` memperluas jenis renewal tanpa mengubah kategori lama. Saat membuat kontrak manual atau mengirim `renewal_services`, `starts_on` tidak boleh melampaui `ends_on`. Batas `notes` adalah 2.000 karakter dan `contract_number` 64 karakter.

Migrasi `0024_renewals.sql` mempertahankan project historis dan relasi `renewed_from`. Data lama tanpa jenis terkonfirmasi tidak diklasifikasikan otomatis. Untuk project yang sudah menjadi sumber periode, saran pembuatan renewal lama tingkat project dinonaktifkan agar tidak membuat deal kedua. Perpanjangan administratif tanpa deal memerlukan aturan terpisah.

Migrasi `0027_renewal_reminders.sql` memerlukan migrasi 0024 sampai 0026. Migrasi menambahkan jadwal dan riwayat pengingat. Admin memakai `GET /api/automation` untuk melihat simulasi dan `PATCH /api/automation` dengan `renewal_days` untuk menyimpan jadwal. Gunakan daftar kosong untuk menonaktifkan semua tahap.

Jalankan `cargo test --locked http_tests::renewals` dari direktori backend dengan PostgreSQL pengujian terisolasi. Uji memakai data sintetis dan sesi lokal. Jalankan regresi penuh dengan `cargo test --locked -- --test-threads=4`.
