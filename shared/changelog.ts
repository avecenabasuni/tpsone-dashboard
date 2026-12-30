// Changelog aplikasi, ditampilkan di halaman /changelog. Setiap kali versi di
// package.json dinaikkan, entri baru WAJIB ditambahkan di paling atas
// (tech.md, "Versi aplikasi"). Test changelog memastikan entri teratas sama
// dengan APP_VERSION.
//
// FORMAT (baca sebelum menambah atau mengubah entri)
// Acuan: Keep a Changelog 1.1.0 (https://keepachangelog.com/en/1.1.0/),
// disesuaikan untuk pengguna dashboard, bukan developer.
//
// Prinsip dari Keep a Changelog:
// - Ditulis untuk manusia. Jangan menyalin log git atau pesan commit; tulis
//   ulang dari sisi hasil yang dirasakan pengguna.
// - Satu entri per versi, versi terbaru paling atas, tanggal `YYYY-MM-DD`
//   (Asia/Jakarta, tanggal deploy ke produksi).
// - Perubahan sejenis dikelompokkan. Perubahan perilaku dan fitur yang
//   dihapus wajib disebut, jangan diselipkan.
// - Jangan menghilangkan perubahan penting.
//
// Kelompok (`sections`), dipilih yang relevan saja, urut seperti ini:
// 1. Kelompok fitur: per audiens ("Untuk semua pengguna", "Untuk admin") untuk
//    rilis besar, atau per area ("Funnel", "Asisten AI", "Tampilan", ...)
//    untuk rilis kecil. Setara "Added" dan "Changed" di Keep a Changelog.
// 2. "Perubahan aturan": perilaku yang berubah atau dibatasi, yang bisa
//    membingungkan jika terlewat. Setara "Changed", "Deprecated", "Removed".
// 3. "Perbaikan": bug yang dibetulkan. Setara "Fixed".
// Masalah keamanan ditulis umum di "Perbaikan", tanpa detail celahnya.
// Saran pengguna masuk `feedback` (tampil di "Saran yang diterapkan" bersama
// saran dari kotak saran), bukan di `sections`.
//
// Gaya penulisan:
// - Bahasa Indonesia, kalimat utuh, satu poin satu hal, singkat.
// - Tulis yang bisa dilakukan atau dirasakan pengguna, bukan cara
//   implementasinya. Detail teknis cukup diringkas di "Di balik layar".
// - `highlight` hanya untuk rilis besar (fitur utama baru, misalnya
//   multi-tenant di 1.4.0): `label` badge (misal "Baru"),
//   `title` satu kalimat, `text` penjelas opsional. Rilis kecil dan patch
//   (perbaikan, perapian tampilan, fitur kecil) TIDAK diberi `highlight`,
//   kecuali pemilik aplikasi memintanya secara eksplisit.
//   Efeknya: entri ber-`highlight` memunculkan badge "Baru" bergradien di
//   menu Changelog dan label sorotannya ikut bergradien selama
//   `CHANGELOG_BADGE_DAYS` hari sejak `date` (lihat `changelogBadgeVisible`),
//   jadi `date` harus sama dengan hari deploy.
// - Entri lama boleh dirapikan, tetapi versi dan tanggalnya tidak diubah.

/** Satu kelompok poin perubahan, misalnya "Untuk admin" atau "Funnel". */
export type ChangelogSection = {
  title: string;
  /** Poin perubahan singkat, ditulis untuk pengguna. */
  items: string[];
};

/** Sorotan rilis besar, tampil menonjol di atas kelompok perubahan. */
export type ChangelogHighlight = {
  /** Teks badge, misalnya "Baru". */
  label: string;
  topic?: string;
  /** Kalimat utama, ditebalkan. */
  title: string;
  /** Kalimat penjelas opsional sesudah judul. */
  text?: string;
};

export type ChangelogEntry = {
  version: string;
  /** Tanggal rilis ke produksi (Asia/Jakarta). */
  date: string;
  highlight?: ChangelogHighlight;
  sections: ChangelogSection[];
  /**
   * Masukan pengguna yang diterapkan tetapi tidak dikirim lewat kotak saran.
   * Tampil di "Saran yang diterapkan" bersama saran dari kotak saran.
   */
  feedback?: string[];
};

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "1.16.0",
    date: "2026-12-30",
    highlight: {
      label: "Baru",
      topic: "Renewals",
      title:
        "Pantau masa berlaku kontrak dan tindak lanjut perpanjangan di Renewals.",
      text: "Lihat layanan yang berakhir dalam 90 hari, periksa penanggung jawab, lalu buka deal terkait di Funnel.",
    },
    sections: [
      {
        title: "Renewals",
        items: [
          "Pantau periode Principal Support dan JSL Maintenance secara terpisah, termasuk saat keduanya berasal dari project yang sama.",
          "PS dapat mencatat kontrak lama, membuat deal perpanjangan atau menautkan deal yang sudah ada di Funnel.",
          "Periksa pratinjau impor Excel dan perbaiki baris yang bermasalah sebelum menyimpan kontrak.",
          "Unduh laporan sesuai filter dengan ringkasan bulanan dan nilai IDR serta USD yang dipisahkan.",
        ],
      },
      {
        title: "Pengingat Kontrak",
        items: [
          "PIC yang ditugaskan menerima pengingat sesuai tahap perpanjangan. Jadwal awal dimulai 120 hari sebelum kontrak berakhir.",
          "Admin dapat mengatur jadwal, memeriksa perkiraan penerima dan menentukan kapan pengingat diteruskan ke atasan.",
        ],
      },
      {
        title: "Dashboard dan Funnel",
        items: [
          "Buka rincian dari angka di Dashboard dan telusuri project yang masuk dalam laporan sesuai periode yang dipilih.",
          "Pilih kolom yang ingin ditampilkan di Funnel dan Renewals. Filter tetap aktif setelah panel detail ditutup.",
          "Buka profil penanggung jawab dari panel detail untuk menyalin alamat email atau nomor telepon.",
        ],
      },
      {
        title: "Perubahan aturan",
        items: [
          "Tim project mengikuti penugasan PIC dan produk yang dipilih. Jika ada beberapa penugasan yang sesuai, periksa nama tim saat memilih PIC.",
          "PS dapat memberi dan mencabut akses Marketing per kontrak. TPS dan Marketing yang ditugaskan dapat memantau layanan tanpa melihat nilai kontrak.",
          "Jika pemindaian Google, WhatsApp dan Tanya RADAR AI dinonaktifkan untuk organisasi, pengguna tetap bisa masuk dengan Google tanpa memberikan izin Gmail dan Calendar.",
        ],
      },
      {
        title: "Perbaikan",
        items: [
          "Jika orang lain lebih dulu memperbarui project, RADAR memperingatkan Anda dan mempertahankan draf agar perubahan bisa disalin.",
          "Persentase perpanjangan tetap terlihat saat Anda menyaring laporan berdasarkan status.",
          "Notifikasi yang dibaca atau ditunda ikut diperbarui di tab lain.",
          "Fokus keyboard kembali ke tombol asal setelah formulir project ditutup.",
        ],
      },
    ],
  },
  {
    version: "1.15.0",
    date: "2026-12-28",
    sections: [
      {
        title: "Funnel dan aktivitas",
        items: [
          "Setiap deal baru memiliki PIC Technical (TPS) dan PIC Commercial (PS). Keduanya berbagi satu project, nilai deal, dan riwayat perubahan.",
          "Saat menambah project, RADAR mencocokkan produk dan PIC dengan tim yang tersedia. Pilih tim atau PIC pasangan jika ada beberapa pilihan.",
          "Buka setiap pengingat secara terpisah, urutkan notifikasi berdasarkan prioritas, atau pilih tingkat prioritas yang ingin dilihat.",
        ],
      },
      {
        title: "Tampilan dan navigasi",
        items: [
          "Gunakan filter di layar kecil untuk menelusuri Funnel, aktivitas, dan laporan. Tampilan Dashboard dan grafik juga disesuaikan untuk ponsel.",
          "Buka Tentang RADAR dari menu akun atau pencarian untuk melihat informasi aplikasi dan tim yang berkontribusi.",
        ],
      },
      {
        title: "Untuk admin",
        items: [
          "Buka Pengaturan → Administrasi → Integrasi untuk mengelola WhatsApp, Email (SMTP), dan API & AI. Tautan lama ke WhatsApp dan API & AI tetap berfungsi.",
          "Atur pengirim email, uji koneksi SMTP, dan kirim email percobaan tanpa memulai ulang RADAR.",
          "Periksa konfigurasi Google OAuth, koneksi PostgreSQL, Datadog, dan backup terakhir di Status Sistem.",
          "Lihat siapa yang mengubah pengaturan atau menguji koneksi di Riwayat Audit. Pilih layanan untuk menyaring aktivitas.",
        ],
      },
      {
        title: "Perubahan aturan",
        items: [
          "Pengaturan SMTP yang ditetapkan di server hanya bisa dilihat dari RADAR.",
          "Masukkan kembali API key saat mengganti alamat provider AI.",
        ],
      },
      {
        title: "Perbaikan",
        items: [
          "Pengaturan email sebelumnya tetap berlaku jika koneksi SMTP yang baru gagal.",
          "Uji koneksi AI kini mengenali respons daftar model yang tidak valid.",
          "Perlindungan login Google dan sesi pengguna diperketat.",
        ],
      },
      {
        title: "Di balik layar",
        items: [
          "Operator dapat memasang dan memperbarui RADAR di Docker VM dengan satu perintah.",
          "Sebelum upgrade, RADAR membuat backup dan memeriksa hasil pemulihannya. Jika rilis baru gagal, RADAR mencoba kembali ke rilis sebelumnya selama riwayat migrasi masih cocok.",
        ],
      },
    ],
  },
  {
    version: "1.14.0",
    date: "2026-12-27",
    sections: [
      {
        title: "Pencarian dan navigasi",
        items: [
          "Ketuk ikon kaca pembesar di bilah atas untuk mencari di RADAR. Dengan papan ketik, tekan Ctrl+K atau ⌘K.",
          "Sebelum Anda mengetik, RADAR menampilkan halaman yang baru dibuka dan saran dari aktivitas Anda di tim yang dipilih.",
          "Di Aktivitas dan Sertifikasi, hasil pencarian diperbarui saat Anda mengetik. Buka Filter untuk mempersempit hasil atau hapus filter aktif satu per satu.",
        ],
      },
      {
        title: "Funnel dan laporan",
        items: [
          "Beri nama project untuk membedakan beberapa deal dari customer yang sama. Nama project boleh dikosongkan.",
          "Panel Funnel menampilkan nilai deal, stage, dan target atau tanggal penutupan. Pilih Edit project jika Anda punya izin untuk mengubahnya.",
          "Buka Riwayat perubahan untuk membandingkan nilai sebelum dan sesudah edit, melihat siapa yang mengubahnya, serta menelusuri stage yang dihapus.",
          "Dashboard dan Laporan Saya menampilkan tindak lanjut lebih awal. Dari Laporan Saya, Anda bisa langsung membuka project atau sertifikat terkait.",
          "Di Struktur Tim, pilih Daftar atau Diagram untuk melihat hubungan antaranggota. Buka profil anggota untuk melihat ringkasan sertifikasinya.",
        ],
      },
      {
        title: "Untuk admin",
        items: [
          "Kelola anggota melalui Pengaturan di bagian Keanggotaan Tim.",
          "Jika koneksi WhatsApp dikelola RADAR, admin bisa menghubungkan satu akun untuk TPS dan PS dari Pengaturan serta memilih grup yang boleh diproses.",
        ],
      },
      {
        title: "Perubahan aturan",
        items: [
          "Untuk mengirim pesan ke RADAR AI, pilih Tanya RADAR AI atau tekan Ctrl+J. Percakapan dibuka di panel kanan.",
          "Klik nama Anda di bagian bawah sidebar untuk membuka Profil Saya, Pengaturan, Catatan Rilis, Kirim saran, atau Keluar. Kelola Saran juga tersedia di sana jika Anda punya izin.",
          "Filter tanggal menggunakan format dd/mm/yyyy. Pemilih periode bulanan tetap memakai bulan dan tahun.",
        ],
      },
      {
        title: "Perbaikan",
        items: [
          "Kenaikan jumlah deal Close Lost kini ditandai sebagai penurunan kinerja di Laporan Saya.",
          "Riwayat nilai deal tetap menampilkan mata uang yang berlaku saat perubahan dicatat.",
          "Pemilih bulan dan label grafik kini mengikuti tema gelap. Semua tab panel Funnel bisa dijangkau di layar kecil.",
        ],
      },
    ],
  },
  {
    version: "1.13.0",
    date: "2026-12-24",
    sections: [
      {
        title: "Divisi Marketing",
        items: [
          "Hoshin Plan punya tab Marketing untuk tim Marketing, GM, dan admin. Isinya KPI utama yang bisa dibuka ke turunannya, dengan target dan capaian per bulan.",
          "PIC mengisi capaian KPI miliknya langsung di tabel, lengkap dengan link bukti dan catatan. Atasannya bisa mengisi untuk timnya.",
          "Dashboard Marketing menampilkan KPI yang tercapai, sesuai jadwal, dan tertinggal, target kuartal ini, serta progres per PIC.",
          "KPI bisa disaring menurut PIC, kategori, dan status, termasuk yang belum dilaporkan.",
        ],
      },
      {
        title: "Untuk admin",
        items: [
          "Tim bisa dibuat dengan divisi Marketing di Settings, tab Tim.",
          "Hoshin Plan Marketing bisa diimpor dari Excel, dengan pratinjau perubahan dan pencocokan PIC ke akun. Import ulang tidak menimpa capaian yang sudah diisi.",
          "KPI yang targetnya tidak sama dengan jumlah turunannya, atau satuannya berbeda, diberi tanda untuk dicek.",
        ],
      },
      {
        title: "Perubahan aturan",
        items: [
          "Tim Marketing tidak bisa menjadi pemilik deal, jadi tidak muncul di form deal, import deal, dan perbandingan tim.",
        ],
      },
    ],
  },
  {
    version: "1.12.1",
    date: "2026-12-24",
    sections: [
      {
        title: "Lebih ringan",
        items: [
          "Halaman yang sedang terbuka jauh lebih hemat CPU dan baterai. Animasi dan tampilannya tetap sama.",
          "Mengetik di pencarian, mencentang baris, dan menggulir di Funnel lebih responsif.",
          "Dashboard, Funnel, dan Hoshin Plan lebih cepat terbuka, terutama di laptop lama.",
        ],
      },
    ],
  },
  {
    version: "1.12.0",
    date: "2026-12-24",
    sections: [
      {
        title: "Asisten AI",
        items: [
          "Next action dan saran prioritas tampil sebagai kartu langkah berurutan, lengkap dengan deal, PIC, posisi stage, dan tenggatnya. Kartu deal bisa langsung dibuka.",
          'Tombol "Kerjakan dengan AI" di tiap langkah menyiapkan pesan berikutnya untuk Anda.',
          "Jawaban lebih ringkas dan tidak lagi memuat kode seperti nama kolom atau id deal, termasuk di chat lama.",
          "Proses membaca data diringkas menjadi satu baris yang bisa dibuka.",
        ],
      },
      {
        title: "Perbaikan",
        items: [
          "Chat otomatis turun ke pesan yang baru dikirim.",
          "Angka di grafik Status deal tidak lagi menimpa teks saat panel AI terbuka.",
        ],
      },
    ],
  },
  {
    version: "1.11.0",
    date: "2026-12-24",
    highlight: {
      label: "Baru",
      topic: "Tindak Lanjut",
      title: "AI menyarankan langkah berikutnya untuk deal Anda.",
      text: 'Tekan "Buat dengan AI" di detail deal, Dashboard, atau Funnel. Anda yang memutuskan; AI tidak mengirim apa pun.',
    },
    sections: [
      {
        title: "Untuk semua pengguna",
        items: [
          "Saran bisa berupa meeting, pesan ke sales, customer, atau rekan, dan tugas untuk Anda sendiri, lengkap dengan alasannya.",
          "Form Google Calendar dan draft Gmail terbuka dengan isi yang sudah siap. Pesan ke rekan dikirim sebagai komentar di deal.",
          "Saran yang disimpan masuk ke tindak lanjut deal, dan lonceng mengingatkan Anda mulai hari tenggatnya.",
          "Setiap permintaan saran dihitung dalam batas harian AI yang sama dengan chat.",
        ],
      },
      {
        title: "Untuk admin",
        items: [
          "Email sales bisa diisi di Settings, Master Data, supaya email dan undangan langsung terarah.",
          "DeepSeek dan provider AI lain yang belum mendukung JSON schema sekarang bisa dipakai untuk chat, saran, dan scan Google.",
        ],
      },
    ],
  },
  {
    version: "1.10.0",
    date: "2026-12-23",
    sections: [
      {
        title: "Untuk semua pengguna",
        items: [
          "Ringkasan Senin dan pengingat penting bisa dikirim ke email kantor, setelah admin mengaktifkan email di server. Keduanya bisa dimatikan di Settings, tab Notifikasi.",
        ],
      },
      {
        title: "Untuk admin",
        items: [
          "Tab Otomasi menampilkan status email dan backup, dan bisa mengirim email percobaan.",
          "Database bisa di-backup tiap hari dan hasilnya langsung diuji restore. Anda diberi tahu bila backup gagal atau terlambat.",
        ],
      },
    ],
  },
  {
    version: "1.9.0",
    date: "2026-12-23",
    sections: [
      {
        title: "Import Google",
        items: [
          "Agenda dan email bisa dipindai otomatis tiap malam. Aktifkan sendiri di halaman Import Google; secara bawaan nonaktif.",
          "Anda mendapat notifikasi saat ada usulan. Tidak ada yang tersimpan sebelum Anda menyetujuinya.",
          "Bila izin Google berakhir, Anda diminta menghubungkan ulang.",
        ],
      },
      {
        title: "Untuk admin",
        items: [
          "Batas biaya AI per hari untuk pindai otomatis bisa diatur di Settings, tab Otomasi.",
        ],
      },
    ],
  },
  {
    version: "1.8.0",
    date: "2026-12-23",
    sections: [
      {
        title: "Funnel",
        items: [
          "Deal Close Won yang lisensinya berakhir dalam 90 hari mendapat saran renewal. Isinya sudah diambil dari deal lama, tinggal disetujui, diubah, atau ditolak.",
          "Deal renewal dan deal asalnya saling tertaut di panel detail.",
          "Bila POC sudah Success, atau sudah mulai tetapi stage-nya belum dicatat, RADAR menyarankan stage berikutnya. Stage tidak berubah sebelum Anda menyetujuinya.",
        ],
      },
      {
        title: "Untuk admin",
        items: [
          "Ada pengingat bila angka DQ bulan lalu belum diisi di Hoshin Plan setelah tanggal 5.",
        ],
      },
      {
        title: "Perubahan aturan",
        items: [
          "Deal Close Won tidak lagi mendapat pengingat lisensi, karena diganti saran renewal.",
        ],
      },
    ],
  },
  {
    version: "1.7.0",
    date: "2026-12-23",
    highlight: {
      label: "Baru",
      topic: "Notifikasi",
      title: "RADAR mengingatkan Anda.",
      text: "Deal dan sertifikat yang perlu ditindak, komentar yang menyebut Anda, dan ringkasan tiap Senin ada di ikon lonceng.",
    },
    sections: [
      {
        title: "Untuk semua pengguna",
        items: [
          "Lonceng di bagian atas menampilkan jumlah notifikasi yang belum dibaca.",
          "Pengingat muncul untuk target close yang lewat, lisensi dan sertifikat yang segera berakhir, deal reg yang belum diisi, POC, dan deal yang lama tidak diupdate.",
          "Anda juga diberi tahu saat disebut di komentar atau saat deal diberikan kepada Anda.",
          "Notifikasi bisa ditandai dibaca atau ditunda sampai besok, 3 hari, atau 1 minggu.",
          "Setiap Senin pagi ada ringkasan minggu lalu dan hal yang perlu perhatian.",
          "Jenis notifikasi bisa dipilih di Settings, tab Notifikasi.",
        ],
      },
      {
        title: "Untuk atasan",
        items: [
          "Pengingat bawahan yang tidak ditindak beberapa hari diteruskan ke atasan langsung.",
        ],
      },
      {
        title: "Untuk admin",
        items: [
          "Tab Otomasi di Settings mengatur batas hari sebelum diteruskan, menampilkan jadwal, dan bisa menjalankannya sekarang.",
        ],
      },
    ],
  },
  {
    version: "1.6.0",
    date: "2026-12-22",
    highlight: {
      label: "Baru",
      topic: "Dashboard per Divisi",
      title: "Dashboard sesuai pekerjaan Anda.",
      text: "PS melihat target, commit, dan lisensi. TPS melihat POC, stage, dan sertifikasi.",
    },
    sections: [
      {
        title: "Dashboard",
        items: [
          "Tampilan PS berisi pencapaian target, commit, deal yang perlu ditutup, deal reg, dan lisensi yang segera berakhir.",
          "Tampilan TPS berisi POC yang berjalan, tingkat keberhasilan POC, lama deal di tiap stage, dan sertifikasi per brand.",
          "Staff melihat pekerjaannya sendiri, SPV dan Manager melihat timnya, GM dan admin bisa berganti antara Gabungan, PS, dan TPS.",
          "Angka utama dibandingkan dengan kuartal sebelumnya, dan bisa diklik untuk membuka daftar deal di Funnel.",
          "Admin melihat kelengkapan data: deal tanpa nilai, target close, jenis deal, atau distributor.",
        ],
      },
      {
        title: "Funnel",
        items: [
          'Dua grafik di atas tabel: "Status deal" dan "Produk teratas". Keduanya mengikuti filter, dan bisa diklik untuk memfilter tabel.',
          "Grafik bisa disembunyikan. Pilihannya diingat di perangkat Anda.",
          "Filter baru: tindak lanjut (misalnya target close lewat atau belum ada deal reg) dan kuartal penutupan.",
        ],
      },
      {
        title: "Asisten AI",
        items: [
          'RADAR AI bisa menjawab soal target, misalnya "Berapa gap Cisco bulan ini?". RADAR AI tidak bisa mengubah target.',
        ],
      },
      {
        title: "Perubahan aturan",
        items: [
          "Dashboard memakai periode kuartal. Laporan per bulan tetap ada di tab Laporan lengkap.",
          "Skor kesehatan anggota dihapus. Gantinya tabel per orang dengan jumlah deal, POC, dan deal yang perlu diperbarui.",
          'Filter dan kolom "TPS" di Funnel berganti nama menjadi "Pemilik", dan ikut menemukan deal bersama milik orang itu.',
        ],
      },
      {
        title: "Perbaikan",
        items: [
          "Deal bersama sekarang dihitung untuk pemilik di kedua divisi, bukan hanya pembuat deal.",
          "Angka pipeline di Dashboard sama dengan jumlah deal di Funnel.",
        ],
      },
    ],
  },
  {
    version: "1.5.0",
    date: "2026-12-22",
    highlight: {
      label: "Baru",
      topic: "Hoshin Plan",
      title: "Target dan realisasi per brand, per bulan.",
      text: "Buka menu Hoshin Plan untuk melihat target, realisasi, dan gap setiap brand.",
    },
    sections: [
      {
        title: "Untuk semua pengguna",
        items: [
          "Hoshin Plan menampilkan target dan realisasi per bulan, tahun fiskal principal, dan gap setiap brand. Realisasinya bisa dari laporan DQ atau Close Won di RADAR.",
          "Hoshin Plan bisa diekspor ke Excel.",
          "Form deal menampilkan produk Anda lebih dulu, lalu semua produk tim. Produk yang dipilih otomatis masuk daftar produk pemilik deal.",
          "Filter produk di Funnel menampilkan satu pilihan per brand, walaupun penulisan namanya berbeda antar tim.",
          'Deal punya isian opsional "Lisensi berakhir".',
        ],
      },
      {
        title: "Untuk admin",
        items: [
          "Target bisa diimpor dari file quota atau file Hoshin Plan, atau diisi per brand.",
          "Kurs dolar diisi per tahun, dan brand tertentu bisa memakai kurs khusus.",
          'Tombol "Samakan produk" menambahkan brand dari Hoshin Plan ke daftar produk setiap tim.',
        ],
      },
      {
        title: "Perubahan aturan",
        items: [
          "Settings > Target pindah ke menu Hoshin Plan. Link lama tetap berfungsi.",
          "Target disimpan per bulan. Target kuartal yang lama dibagi rata ke tiga bulannya.",
        ],
      },
      {
        title: "Perbaikan",
        items: [
          "Brand dengan beberapa penulisan nama tidak lagi dihitung dua kali.",
          "File ekspor dalam Rupiah tidak lagi bisa diimpor sebagai target dolar.",
        ],
      },
    ],
  },
  {
    version: "1.4.0",
    date: "2026-11-30",
    highlight: {
      label: "Baru",
      topic: "Multi-tenant",
      title: "Satu dashboard untuk banyak tim.",
      text: "Pilih tim di topbar untuk melihat datanya. Admin mengelola tim di Settings > Tim.",
    },
    sections: [
      {
        title: "Untuk semua pengguna",
        items: [
          "Pemilih tim di topbar: lihat satu tim, beberapa tim, atau semua tim sekaligus. Pilihan tersimpan di akun, jadi tetap sama saat login lagi.",
          "Kalau lebih dari satu tim dipilih, kolom Tim muncul di Funnel, Aktivitas, Sertifikasi, Produk, Breakdown per TPS, Rekap training, dan Kotak saran.",
          "Form tambah project, aktivitas, dan produk punya pilihan tim tujuan. Pilihan pemilik dan produk menyesuaikan tim itu.",
          "Sertifikasi melekat ke orangnya, jadi tetap terlihat walaupun orangnya pindah tim.",
          'Link project dari tim yang tidak sedang dipilih menampilkan "Project tidak ditemukan", tanpa mengganti pilihan tim.',
          'Akun yang belum masuk tim mana pun melihat halaman "Belum terdaftar di tim mana pun".',
        ],
      },
      {
        title: "Untuk admin",
        items: [
          "Settings > Tim: buat tim, ganti nama, dan arsip. Data tim yang diarsip tetap tersimpan.",
          "Aktifkan kembali tim yang diarsip, dengan pratinjau staff yang keanggotaannya akan dinonaktifkan.",
          "Hapus permanen tim yang diarsip, dengan rincian jumlah data, ketik ulang nama tim, dan centang konfirmasi.",
          "Halaman anggota per tim: tambah anggota, jadikan Admin Tim, nonaktifkan, dan aktifkan kembali. Anggota yang masih punya project open tidak bisa dinonaktifkan.",
          'Wizard "Pindahkan ke tim lain" dalam dua langkah, dengan hasil tiap langkah ditampilkan.',
          "Peran baru Admin Tim: mengelola data dan produk di timnya sendiri.",
          "Tambah personnel bisa langsung memilih tim dan produknya. Atur produk dilakukan per tim.",
        ],
      },
      {
        title: "Perubahan aturan",
        items: [
          "Tipe aktivitas baru hanya bisa ditambahkan admin. Anggota lain memilih dari daftar yang ada.",
          "Personnel baru tidak lagi otomatis masuk TPS 1. Admin memilih timnya saat menambah personnel, atau menambahkannya nanti di Settings > Tim.",
          "Staff hanya bisa aktif di satu tim. Manager boleh aktif di beberapa tim.",
        ],
      },
    ],
  },
  {
    version: "1.3.0",
    date: "2026-11-28",
    highlight: {
      label: "Persiapan",
      topic: "Multi-tenant",
      title: "Fondasi untuk banyak tim.",
      text: "Untuk TPS 1 tampilan dan angka tidak berubah. Dukungan banyak tim dibuka di v1.4.0.",
    },
    sections: [
      {
        title: "Yang terlihat",
        items: [
          'Nama tim ("TPS 1") tampil di topbar.',
          "Personnel baru dan personnel yang diaktifkan kembali otomatis masuk TPS 1.",
        ],
      },
      {
        title: "Di balik layar",
        items: [
          "Data project, aktivitas, dan produk sekarang tercatat per tim. Semua data lama masuk TPS 1.",
          "Setiap akun hanya bisa membuka data tim tempat ia jadi anggota, termasuk lewat asisten AI.",
          "Customer, sales, dan divisi tetap dipakai bersama semua tim.",
        ],
      },
    ],
  },
  {
    version: "1.2.0",
    date: "2026-11-27",
    sections: [
      {
        title: "Management View dan Dashboard Saya",
        items: [
          "Laporan langsung dibuka di bulan berjalan, dengan pemilih bulan yang lebih ringkas (Per bulan / Semua) dan pilihan bulan sampai tiga tahun ke belakang.",
          "Panel Perlu perhatian dibagi per tab, menampilkan 8 project yang paling perlu diupdate, bisa difilter per TPS, dan langsung membuka project di Funnel.",
          "Tabel Rekap training di Dashboard Saya tidak lagi menampilkan baris TOTAL.",
        ],
      },
      {
        title: "Grafik baru",
        items: [
          "Funnel per fase dengan warna per fase, legend, dan pilihan tampilan tabel.",
          "Breakdown per TPS: grafik Masih jalan / Won / Lost (Lost bergaris), heatmap per stage, dan tabel.",
          "Grafik aktivitas mingguan dalam bentuk heatmap, dengan label angka (maksimal 6 minggu supaya tidak bertumpuk).",
          "Rekap training dan sertifikasi dalam grafik, dengan ringkasan angka.",
        ],
      },
      {
        title: "Tampilan",
        items: ["Halaman laporan lebih nyaman dibuka di HP."],
      },
    ],
  },
  {
    version: "1.1.2",
    date: "2026-11-26",
    sections: [
      {
        title: "Funnel",
        items: [
          "Tabel setinggi layar: header tetap di atas dan scrollbar geser kanan-kiri selalu terlihat.",
          "Kolom Aksi, TPS, Customer, dan Produk tetap terlihat saat tabel digeser ke kanan.",
          "Menu Edit/Hapus project pindah ke kolom paling kiri.",
          "Pagination menampilkan nomor halaman, tetap rapi di layar sempit, dan disembunyikan kalau hanya satu halaman.",
        ],
      },
      {
        title: "Tampilan umum",
        items: [
          "Logo sidebar tidak terpotong saat sidebar diciutkan.",
          "Halaman Changelog baru untuk melihat perubahan di setiap versi.",
        ],
      },
      {
        title: "Untuk admin",
        items: [
          'Saran di Kotak saran bisa ditandai "Diterapkan" beserta versinya, lalu tampil otomatis di Changelog.',
        ],
      },
    ],
    feedback: [
      "Form tidak tertutup kalau tidak sengaja klik di luar, dan ada konfirmasi sebelum isinya dibuang. Ini berlaku di semua form, termasuk Atur produk dan Merge.",
      "Asisten AI tampil sebagai panel di samping (di layar lebar) tanpa menutupi halaman, dan percakapan tetap ada saat pindah halaman.",
    ],
  },
  {
    version: "1.1.1",
    date: "2026-11-12",
    sections: [
      {
        title: "Asisten AI",
        items: [
          "Bisa merangkum perubahan data terbaru pada hari atau rentang tanggal tertentu dalam sekali tanya.",
        ],
      },
    ],
  },
  {
    version: "1.1.0",
    date: "2026-11-06",
    sections: [
      {
        title: "Funnel",
        items: [
          "Status hasil POC (success atau failed) di form, tabel Funnel, dan detail project.",
          "Aging project yang sudah closed berhenti di tanggal close, jadi tidak terus bertambah.",
        ],
      },
      {
        title: "Aktivitas",
        items: ["Tipe aktivitas diambil dari daftar yang diatur admin."],
      },
      {
        title: "Perubahan aturan",
        items: [
          "Deal value sekarang dalam USD. Nilai lama dikonversi dengan kurs 16.500, dan kurs acuan diatur admin di Settings.",
          "Aktivitas berdiri sendiri dan tidak lagi terhubung ke project.",
        ],
      },
    ],
  },
  {
    version: "1.0.1",
    date: "2026-11-06",
    sections: [
      {
        title: "Perbaikan",
        items: [
          "Halaman tidak lagi gagal dimuat saat menambah project di Funnel.",
        ],
      },
    ],
  },
  {
    version: "1.0.0",
    date: "2026-11-06",
    highlight: {
      label: "Rilis pertama",
      title: "Dashboard data tim TPS.",
    },
    sections: [
      {
        title: "Pencatatan",
        items: [
          "Login dengan akun Google kantor. Hanya akun yang terdaftar yang bisa masuk.",
          'Funnel: project dengan customer, sales, produk, deal value, dan riwayat stage bertanggal. Aging dihitung otomatis, dan ada filter "Perlu diupdate" sebagai pengingat project yang belum diperbarui.',
          "Customer dan sales bisa dipilih atau ditambah langsung dari form.",
          "Catat aktivitas di luar funnel, seperti extra miles dan pekerjaan out of scope.",
          "Training dan sertifikasi dengan masa berlaku.",
        ],
      },
      {
        title: "Laporan",
        items: [
          "Management View.",
          "Dashboard Saya.",
          "Panel Perlu perhatian: pengingat project yang perlu diupdate, POC yang sudah lama berjalan, dan sertifikasi yang akan habis masa berlakunya dalam 90 hari.",
        ],
      },
      {
        title: "Asisten AI",
        items: [
          "Tanya jawab dalam bahasa sehari-hari tentang funnel, aktivitas, dan sertifikasi tim.",
          "Bisa membaca Gmail dan Kalender milik sendiri (hanya baca) untuk mencari informasi terkait project, lengkap dengan sumbernya.",
          "Bisa mengusulkan stage baru, yang baru tersimpan setelah disetujui.",
        ],
      },
      {
        title: "Untuk admin dan manager",
        items: [
          "Halaman Tim: profil personnel dan produk yang dipegang.",
          "Settings: master data (produk, divisi, customer, sales, termasuk menggabungkan data dobel) dan ambang aging.",
          "Riwayat perubahan data tersimpan, jadi data yang keliru mudah ditelusuri dan dibetulkan.",
        ],
      },
      {
        title: "Lainnya",
        items: [
          "Kotak saran untuk semua pengguna.",
          "Command palette untuk lompat cepat ke halaman dan data.",
        ],
      },
    ],
  },
];

/** Daftar versi yang bisa dipilih admin untuk saran yang diterapkan. */
export const CHANGELOG_VERSIONS: string[] = CHANGELOG.map(
  (entry) => entry.version,
);

/** Lama (hari) badge "Baru" di menu Changelog tampil sejak tanggal rilis. */
export const CHANGELOG_BADGE_DAYS = 10;

/**
 * True jika rilis ber-`highlight` terbaru masih dalam `CHANGELOG_BADGE_DAYS`
 * hari sejak tanggal rilisnya (hari rilis dihitung hari ke-0). Patch tanpa
 * highlight tidak memunculkan badge dan tidak memperpendek badge rilis besar.
 * `today` berupa tanggal Asia/Jakarta `YYYY-MM-DD` (lihat `todayJakarta`).
 */
export function changelogBadgeVisible(
  today: string,
  entries: ChangelogEntry[] = CHANGELOG,
): boolean {
  const latest = entries.find((entry) => entry.highlight);
  if (!latest) return false;
  // Kedua string diparse sebagai 00:00 UTC, jadi selisihnya hari utuh.
  const days = (Date.parse(today) - Date.parse(latest.date)) / 86_400_000;
  return days >= 0 && days < CHANGELOG_BADGE_DAYS;
}
