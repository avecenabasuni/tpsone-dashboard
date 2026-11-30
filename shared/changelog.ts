// Changelog aplikasi, ditampilkan di halaman /changelog. Setiap kali versi di
// package.json dinaikkan, entri baru WAJIB ditambahkan di paling atas
// (tech.md, "Versi aplikasi"). Test changelog memastikan entri teratas sama
// dengan APP_VERSION.

export type ChangelogEntry = {
  version: string;
  /** Tanggal rilis ke produksi (Asia/Jakarta). */
  date: string;
  /** Poin perubahan singkat, ditulis untuk pengguna. */
  changes: string[];
  /** Masukan pengguna yang diterapkan tetapi tidak dikirim lewat kotak saran. */
  feedback?: string[];
  /** Sorotan rilis, tampil menonjol dengan badge "Baru" di atas daftar perubahan. */
  highlight?: string;
};

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "1.4.0",
    date: "2026-11-30",
    highlight:
      "Baru: satu dashboard untuk banyak tim. Pilih tim di topbar, admin mengelola tim di Settings > Tim.",
    changes: [
      "Pemilih tim di topbar: lihat satu tim, beberapa tim, atau semua tim sekaligus.",
      "Pengelolaan tim untuk admin: buat, ganti nama, arsip, aktifkan kembali, hapus permanen, atur anggota, dan pindahkan anggota ke tim lain.",
      "Laporan per tim: Management View menampilkan KPI per tim dan kolom Tim saat lebih dari satu tim dipilih.",
      "Tipe aktivitas baru hanya bisa ditambahkan admin; anggota lain memilih dari daftar.",
    ],
  },
  {
    version: "1.3.0",
    date: "2026-11-28",
    changes: [
      "Nama tim tampil di topbar.",
      "Data dashboard kini tercatat per tim, sebagai persiapan dukungan banyak tim. Untuk TPS 1 tidak ada yang berubah.",
    ],
  },
  {
    version: "1.2.0",
    date: "2026-11-27",
    changes: [
      "Management View dan Dashboard Saya dibuka di bulan berjalan, dengan pemilih bulan yang lebih ringkas (Per bulan / Semua).",
      "Panel Perlu perhatian dibagi per tab, menampilkan 8 yang paling lama, dan bisa difilter per TPS.",
      "Grafik baru untuk Funnel per fase, Breakdown per TPS (plus heatmap stage), Produktivitas (heatmap per TPS), dan Rekap training.",
      "Halaman laporan lebih nyaman dibuka di HP.",
    ],
  },
  {
    version: "1.1.2",
    date: "2026-11-26",
    changes: [
      "Tabel Funnel setinggi layar: scrollbar geser kanan-kiri selalu terlihat, header tetap di atas.",
      "Kolom Aksi, TPS, Customer, dan Produk tetap terlihat saat tabel Funnel digeser ke kanan.",
      "Menu Edit/Hapus project pindah ke kolom paling kiri.",
      "Pagination Funnel menampilkan nomor halaman dan disembunyikan jika hanya satu halaman.",
      "Logo sidebar tidak terpotong saat sidebar diciutkan.",
      "Halaman Changelog baru, dan admin bisa mencatat versi saran yang diterapkan.",
    ],
    feedback: [
      "Form tidak tertutup saat klik di luar, dan ada konfirmasi sebelum isi form dibuang.",
      "Panel Asisten AI tidak menutupi halaman, dan chat tetap ada saat pindah halaman.",
    ],
  },
  {
    version: "1.1.1",
    date: "2026-11-12",
    changes: [
      "Asisten AI bisa merekap siapa saja yang menginput data pada hari atau rentang tanggal tertentu.",
    ],
  },
  {
    version: "1.1.0",
    date: "2026-11-06",
    changes: [
      "Deal value dalam USD, dengan kurs acuan rupiah yang diatur di Settings.",
      "Status POC (success atau failed) di form, tabel Funnel, dan detail project.",
      "Aging project closed berhenti di tanggal close.",
      "Aktivitas berdiri sendiri, tidak lagi terhubung ke project, dengan tipe aktivitas yang diatur admin.",
    ],
  },
  {
    version: "1.0.1",
    date: "2026-11-06",
    changes: [
      "Perbaikan halaman gagal dimuat saat menambah project di Funnel.",
    ],
  },
  {
    version: "1.0.0",
    date: "2026-11-06",
    changes: [
      "Rilis pertama: Funnel project dan stage, Aktivitas, Sertifikasi, Management View, Dashboard Saya, Tim, dan Settings.",
      "Asisten AI yang membaca data dashboard, serta Gmail dan Kalender (hanya baca), dan bisa mengusulkan stage dengan persetujuan.",
      "Kotak saran untuk semua pengguna.",
    ],
  },
];

/** Daftar versi yang bisa dipilih admin untuk saran yang diterapkan. */
export const CHANGELOG_VERSIONS: string[] = CHANGELOG.map(
  (entry) => entry.version,
);
