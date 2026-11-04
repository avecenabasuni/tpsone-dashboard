---
inclusion: always
---

# Peluncuran agent

- Pakai satu agent saja: `implementer`. Jangan meluncurkan `explorer`. Implementer mencari konteks sendiri lalu langsung mengimplementasikan.
- Setiap peluncuran `agent://implementer` wajib mengisi `modelId: "claude-haiku-5.5"`. Jangan mengisi `effortLevel`, karena dokumentasi Kiro belum mencantumkan dukungan effort untuk Haiku 5.5. Jangan mengandalkan default sesi, karena field `model` di file agent tidak dipakai jika `modelId` kosong.
- Orchestrator cukup menyusun brief dan memeriksa hasilnya.
- Luncurkan implementer baru per kelompok kerja di `tasks.md`, karena Haiku 5.5 lebih mahal saat satu permintaan melewati 100K token.
- Jika implementer gagal dua kali pada masalah yang sama, jangan diulang. Orchestrator yang mengambil alih.
