// Aturan otorisasi (fungsi murni `can*`).
//
// Semua keputusan izin lewat file ini, dipanggil dari service (termasuk saat
// tool AI dieksekusi). UI hanya menyembunyikan tombol. Fungsi lain di
// Authorization Matrix (design.md) ditambahkan bertahap di task berikutnya.
import type { Actor } from "../shared/types";

/** Kelola user/personnel: hanya admin. */
export function canManageUsers(actor: Actor): boolean {
  return actor.isAdmin;
}

/** Ubah settings aplikasi dan AI: hanya admin. */
export function canManageSettings(actor: Actor): boolean {
  return actor.isAdmin;
}
