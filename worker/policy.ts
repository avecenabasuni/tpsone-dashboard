// Aturan otorisasi (fungsi murni `can*`).
//
// Semua keputusan izin lewat file ini, dipanggil dari service (termasuk saat
// tool AI dieksekusi). UI hanya menyembunyikan tombol.
//
// Model per Tenant (design.md multi-tenant, "Policy dan Authorization Matrix"):
// masukan fungsi data adalah actor, peran actor di Tenant pemilik data
// (`TenantRole`, dari `roleIn` di `services/tenant-scope.ts`), dan data.
// Admin_Global (`isAdmin`) punya semua hak manager dan Admin_Tenant di setiap
// Tenant aktif, walaupun bukan Anggota (peran `none`).
import type { Actor, Role, TenantRole } from "../shared/types";

// --- Hak global (hanya Admin_Global) -------------------------------------

/** Kelola Tenant, keanggotaan, dan peran Admin_Tenant. */
export function canManageTenants(actor: Actor): boolean {
  return actor.isAdmin;
}

/** Kelola user/personnel. */
export function canManageUsers(actor: Actor): boolean {
  return actor.isAdmin;
}

/** Ubah settings aplikasi dan AI. */
export function canManageSettings(actor: Actor): boolean {
  return actor.isAdmin;
}

/** Lihat daftar saran dan ubah statusnya. Kirim saran: semua dengan Tenant_Akses. */
export function canManageSuggestions(actor: Actor): boolean {
  return actor.isAdmin;
}

/** Tambah tipe aktivitas (Req 5.6). Memilih tipe: semua pengguna. */
export function canManageActivityTypes(actor: Actor): boolean {
  return actor.isAdmin;
}

/** Rename dan merge customer/sales. */
export function canRenameOrMergeMaster(actor: Actor): boolean {
  return actor.isAdmin;
}

/** Kelola divisi penjualan. */
export function canManageDivisions(actor: Actor): boolean {
  return actor.isAdmin;
}

// --- Hak per Tenant -------------------------------------------------------

/**
 * Kelola data bisnis milik siapa pun di Tenant itu (Req 4.3, 4.4, 4.6):
 * Admin_Global, Admin_Tenant Tenant itu, atau manager yang Anggota aktifnya.
 */
export function canManageTenantRecords(
  actor: Actor,
  role: TenantRole,
): boolean {
  return (
    actor.isAdmin ||
    role === "tenant_admin" ||
    (actor.role === "manager" && role !== "none")
  );
}

/** Produk dan penugasan produk Tenant itu. Sama dengan `canManageTenantRecords`. */
export function canManageProducts(actor: Actor, role: TenantRole): boolean {
  return canManageTenantRecords(actor, role);
}

/** Ubah atau hapus project: pengelola Tenant, atau pemilik yang Anggota aktif. */
export function canEditProject(
  actor: Actor,
  role: TenantRole,
  project: { ownerId: string },
): boolean {
  return (
    canManageTenantRecords(actor, role) ||
    (role !== "none" && project.ownerId === actor.personnelId)
  );
}

/** Ubah atau hapus aktivitas: pengelola Tenant, atau pencatatnya yang Anggota aktif. */
export function canEditActivity(
  actor: Actor,
  role: TenantRole,
  activity: { personnelId: string },
): boolean {
  return (
    canManageTenantRecords(actor, role) ||
    (role !== "none" && activity.personnelId === actor.personnelId)
  );
}

/** Tetapkan pemilik project. Staff non-pengelola hanya boleh dirinya sendiri. */
export function canAssignOwner(
  actor: Actor,
  role: TenantRole,
  personnelId: string,
): boolean {
  return (
    canManageTenantRecords(actor, role) ||
    (role !== "none" && personnelId === actor.personnelId)
  );
}

/** Tambah data di Tenant itu (pilihan Field_Tenant, Req 7.2). */
export function canCreateInTenant(actor: Actor, role: TenantRole): boolean {
  return actor.isAdmin || role !== "none";
}

/**
 * Ubah atau hapus training/sertifikasi. Sertifikasi tidak punya Tenant:
 * `ownerRoles` = peran actor di setiap Tenant tempat sertifikasi pemilik itu
 * terlihat (Tenant aktif pemilik di pilihan, atau Tenant Keanggotaan_Terakhir
 * untuk pemilik nonaktif).
 */
export function canEditCertification(
  actor: Actor,
  ownerRoles: readonly TenantRole[],
  certification: { personnelId: string },
): boolean {
  return (
    certification.personnelId === actor.personnelId ||
    actor.isAdmin ||
    ownerRoles.some((role) => canManageTenantRecords(actor, role))
  );
}

// --- Google dan chat ------------------------------------------------------

/**
 * Kalender: diri sendiri, atau manager untuk staff (bukan Admin_Global) yang
 * Anggota aktif Tenant terpilih (Req 10.9). Aturan memakai `role` actor, bukan
 * `isAdmin` actor atau Admin_Tenant.
 */
export function canReadCalendarOf(
  actor: Actor,
  target: {
    email: string;
    activeInSelection: boolean;
    role: Role;
    isAdmin: boolean;
  },
): boolean {
  if (target.email.toLowerCase() === actor.email.toLowerCase()) return true;
  return (
    actor.role === "manager" &&
    target.activeInSelection &&
    target.role === "staff" &&
    !target.isAdmin
  );
}

/** Filter mailbox mengikuti aturan yang sama dengan kalender. */
export function canFilterMailboxBy(
  actor: Actor,
  target: {
    email: string;
    activeInSelection: boolean;
    role: Role;
    isAdmin: boolean;
  },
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
