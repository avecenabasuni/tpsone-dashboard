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

/**
 * Kelola daftar produk dan penugasan produk ke personnel: manager atau admin.
 * Staff dengan `is_admin` ikut dihitung admin (role `staff` tidak mengurangi hak).
 */
export function canManageProducts(actor: Actor): boolean {
  return actor.role === "manager" || actor.isAdmin;
}

/** Ubah settings aplikasi dan AI: hanya admin. */
export function canManageSettings(actor: Actor): boolean {
  return actor.isAdmin;
}

/** Lihat daftar saran dan ubah statusnya: hanya admin. Kirim saran: semua login. */
export function canManageSuggestions(actor: Actor): boolean {
  return actor.isAdmin;
}

/**
 * Kelola data bisnis milik siapa pun (project, stage, aktivitas, sertifikasi):
 * manager atau admin.
 */
export function canManageAllRecords(actor: Actor): boolean {
  return actor.role === "manager" || actor.isAdmin;
}

/** Ubah atau hapus project: pemilik, manager, atau admin. */
export function canEditProject(
  actor: Actor,
  project: { ownerId: string },
): boolean {
  return canManageAllRecords(actor) || project.ownerId === actor.personnelId;
}

/**
 * Ubah atau hapus aktivitas: manager, admin, atau personnel yang mencatatnya
 * (`personnelId` aktivitas). Aktivitas staff hanya milik staff itu.
 */
export function canEditActivity(
  actor: Actor,
  activity: { personnelId: string },
): boolean {
  return (
    canManageAllRecords(actor) || activity.personnelId === actor.personnelId
  );
}

/** Tetapkan pemilik project. Staff non-admin hanya boleh dirinya sendiri. */
export function canAssignOwner(actor: Actor, personnelId: string): boolean {
  return canManageAllRecords(actor) || personnelId === actor.personnelId;
}

/** Rename dan merge customer/sales: hanya admin. */
export function canRenameOrMergeMaster(actor: Actor): boolean {
  return actor.isAdmin;
}

/** Kelola divisi penjualan: hanya admin. */
export function canManageDivisions(actor: Actor): boolean {
  return actor.isAdmin;
}

/**
 * Ubah atau hapus training/sertifikasi: manager, admin, atau personnel
 * pemiliknya. Data staff hanya milik staff itu (requirements 8.8).
 */
export function canEditCertification(
  actor: Actor,
  certification: { personnelId: string },
): boolean {
  return (
    canManageAllRecords(actor) ||
    certification.personnelId === actor.personnelId
  );
}

/** Aturan Google memakai `role`, bukan `isAdmin` (design.md, Authorization Matrix). */
export function canReadCalendarOf(
  actor: Actor,
  target: { email: string; active: boolean },
): boolean {
  if (target.email.toLowerCase() === actor.email.toLowerCase()) return true;
  return actor.role === "manager" && target.active;
}

/** Filter mailbox mengikuti aturan yang sama dengan kalender. */
export function canFilterMailboxBy(
  actor: Actor,
  target: { email: string; active: boolean },
): boolean {
  return canReadCalendarOf(actor, target);
}

/** Akses thread chat AI: hanya pemilik, termasuk untuk manager dan admin. */
export function canAccessThread(
  actor: Actor,
  thread: { personnelId: string },
): boolean {
  return thread.personnelId === actor.personnelId;
}
