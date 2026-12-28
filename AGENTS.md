# Panduan kontribusi RADAR

## Penulisan antarmuka

- Ikuti [Panduan Penulisan RADAR](docs/ux-writing.md) dan [Panduan Komponen RADAR](docs/design-system.md). Gunakan bahasa Indonesia yang langsung menjelaskan apa yang terjadi dan apa yang bisa dilakukan pengguna.
- Gunakan paling banyak satu titik tengah (`·`) per kelompok keterangan sekunder yang pendek. Untuk label dan nilai, metrik, instruksi, konfirmasi, serta perbandingan perubahan, gunakan struktur komponen atau kalimat utuh.
- Periksa teks dinamis dari API sampai tampilan akhir. Hindari pengulangan, pemisah tanpa isi, kode mentah, dan hilangnya konteks saat data kosong. Pertahankan identitas record yang dibutuhkan untuk membedakan pilihan.

## Kapitalisasi teks antarmuka

Tentukan kapitalisasi berdasarkan **makna teks dalam konteksnya**. Satu komponen dapat memuat beberapa gaya. Terapkan aturan ini pada rancangan, contoh alur, implementasi, dan pengujian UI RADAR.

| Fungsi teks                                                                                  | Gaya          | Contoh                                                                                                  |
| -------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------- |
| Nama halaman, modul, bagian, tab, dan judul modal berupa nama                                | Title Case    | `Struktur Tim`, `Update Inbox`, `Informasi Project`, `Penanggung Jawab`, `Detail Project`               |
| Nama atribut, kolom, filter, metrik, kategori, status bisnis, dan peran yang berdiri sendiri | Title Case    | `Jenis Deal`, `Nilai Deal`, `Target Close`, `Win Rate`, `In Funnel`, `Close Won`, `PIC Technical (TPS)` |
| Tindakan, termasuk tombol dan judul modal berupa tindakan                                    | Sentence case | `Tambah project`, `Edit project`, `Simpan perubahan`, `Buka Keanggotaan Tim`                            |
| Instruksi, placeholder, pilihan umum, penjelasan, pertanyaan, notifikasi, dan pesan validasi | Sentence case | `Pilih jenis deal`, `Semua produk`, `Belum ada project`, `Jenis deal wajib dipilih.`                    |
| Singkatan dan kode yang ditulis kapital                                                      | UPPERCASE     | `RADAR AI`, `TPS`, `PS`, `PIC`, `POC`, `BANT`, `KPI`, `IDR`, `USD`                                      |
| Kata umum yang melanjutkan kalimat dan penanda opsional                                      | lowercase     | `jenis deal` dalam `Pilih jenis deal`, `(opsional)` dalam `Nama Project (opsional)`                     |

- Dalam Title Case, kapitalkan kata utama. Kata tugas seperti `dan`, `atau`, `di`, `ke`, `dari`, `per`, `untuk`, dan `yang` tetap kecil kecuali di awal. Dalam sentence case, kapitalkan awal kalimat dan pertahankan nama resmi serta singkatan.
- Contoh satu filter. Labelnya `Status Funnel`, pilihan umumnya `Semua status funnel`, nilai bisnisnya `In Funnel`, dan petunjuknya `Pilih status funnel`. Bedakan judul metrik `Nilai Deal` dari penjelasan `Nilai deal yang masih aktif`.
- Pertahankan ejaan merek, produk, satuan, nama orang, customer, project, dan data master sesuai sumbernya. Contohnya `Datadog`, `WhatsApp`, `Rp`, dan `Tanya RADAR AI`. Jangan mengubah ID, kunci API, nilai enum, atau kontrak file untuk mengatur tampilan.
- Gunakan satu sumber label untuk konsep yang sama di desktop, mobile, navigasi, pencarian, formulir, tabel, grafik, dan nama aksesibel. Pisahkan bentuk label mandiri dari bentuk di tengah kalimat. Hindari transformasi kapitalisasi massal lewat CSS atau manipulasi string.
- Sebelum menyelesaikan perubahan UI, periksa teks di seluruh alur yang disentuh, termasuk kondisi kosong, validasi, dan pesan sukses. Perbarui pengujian yang mencocokkan label secara persis dan cek tampilan pada layar sempit.
