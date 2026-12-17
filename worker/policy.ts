// Aturan otorisasi (fungsi murni `can*`).
//
// Semua keputusan izin lewat file ini, dipanggil dari service (termasuk saat
// tool AI dieksekusi). UI hanya menyembunyikan tombol.
//
// Model per Tenant (design.md multi-tenant, "Policy dan Authorization Matrix"):
// masukan fungsi data adalah actor, peran actor di Tenant pemilik data
// (`TenantRole`, dari `roleIn` di `services/tenant-scope.ts`), dan data.
// Admin_Global (`isAdmin`, role `admin`) punya semua hak di setiap Tenant
// aktif, walaupun bukan Anggota (peran `none`).
//
// RBAC hierarki (`shared/org.ts`): data bisnis (project, stage, aktivitas,
// sertifikasi) hanya boleh diubah pemiliknya atau atasannya (SPV, manager, GM
// di rantai atasan). Jangkauan baca diterapkan di query lewat `inReach`.
import { roleRank } from "../shared/org";
import type { Actor, OrgScope, TenantRole } from "../shared/types";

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

/**
 * Menu API: tambah/ubah provider AI dan API key-nya. Khusus admin, karena
 * API key memberi akses ke layanan berbayar dan semua data yang dikirim AI.
 */
export function canManageAiProviders(actor: Actor): boolean {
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
 * Kelola master data Tenant (produk dan penugasan produk): Admin_Global,
 * Admin_Tenant Tenant itu, atau manager/GM yang Anggota aktifnya.
 */
export function canManageTenantRecords(
  actor: Actor,
  role: TenantRole,
): boolean {
  return (
    actor.isAdmin ||
    role === "tenant_admin" ||
    (role !== "none" && roleRank(actor.role) >= roleRank("manager"))
  );
}

/** Produk dan penugasan produk Tenant itu. Sama dengan `canManageTenantRecords`. */
export function canManageProducts(actor: Actor, role: TenantRole): boolean {
  return canManageTenantRecords(actor, role);
}

/**
 * Tambah produk baru ke katalog Tenant: setiap Anggota aktif Tenant itu (TPS
 * dan PS menambah sendiri produk yang mereka pegang) atau pengelola produk.
 * Ubah, nonaktifkan, dan hapus produk tetap lewat `canManageProducts`.
 */
export function canAddProduct(actor: Actor, role: TenantRole): boolean {
  return canManageProducts(actor, role) || role !== "none";
}

/**
 * Atur produk yang dipegang `personnelId` di Tenant itu: pengelola produk,
 * atau Anggota aktif untuk dirinya sendiri.
 */
export function canSetProductsOf(
  actor: Actor,
  role: TenantRole,
  personnelId: string,
): boolean {
  return (
    canManageProducts(actor, role) ||
    (role !== "none" && personnelId === actor.personnelId)
  );
}

/**
 * Actor bekerja lintas departemen walaupun bukan Anggota Tenant itu:
 * Admin_Global dan GM (Tenant_Akses keduanya semua Tenant aktif).
 */
function spansAllTenants(actor: Actor): boolean {
  return actor.isAdmin || actor.role === "gm";
}

/**
 * Kelola data bisnis milik `ownerId` di Tenant dengan peran `role`:
 * Admin_Global, pemiliknya sendiri, atau atasannya di rantai organisasi.
 * Selain GM, actor non-admin wajib Anggota aktif Tenant data itu.
 */
export function canManageRecordOf(
  actor: Actor,
  role: TenantRole,
  org: OrgScope,
  ownerId: string,
): boolean {
  if (actor.isAdmin) return true;
  if (role === "none" && !spansAllTenants(actor)) return false;
  return ownerId === actor.personnelId || org.subordinateIds.includes(ownerId);
}

/** Actor punya bawahan (atau admin), jadi boleh memilih pemilik data selain dirinya. */
export function canManageOthers(actor: Actor, org: OrgScope): boolean {
  return actor.isAdmin || org.subordinateIds.length > 0;
}

/** Ubah atau hapus project: pemilik, atasannya, atau Admin_Global. */
export function canEditProject(
  actor: Actor,
  role: TenantRole,
  org: OrgScope,
  project: { ownerId: string },
): boolean {
  return canManageRecordOf(actor, role, org, project.ownerId);
}

/** Peran actor di satu divisi project dan owner project di divisi itu. */
export type ProjectDivisionAccess = { role: TenantRole; ownerId: string };

/**
 * Ubah atau hapus project yang bisa dipegang beberapa divisi: owner atau
 * atasan owner di salah satu divisinya (dengan peran actor di divisi itu),
 * atau Admin_Global.
 */
export function canEditSharedProject(
  actor: Actor,
  org: OrgScope,
  divisions: ProjectDivisionAccess[],
): boolean {
  return divisions.some((division) =>
    canEditProject(actor, division.role, org, division),
  );
}

/**
 * Hapus project bersama: hanya divisi asal (owner asal, atasannya di divisi
 * itu, atau Admin_Global). Divisi yang bergabung keluar lewat "lepas deal",
 * supaya bergabung ke deal tidak memberi hak menghapus deal divisi lain.
 */
export function canDeleteSharedProject(
  actor: Actor,
  org: OrgScope,
  origin: ProjectDivisionAccess,
): boolean {
  return canEditProject(actor, origin.role, org, origin);
}

/** Ubah atau hapus aktivitas: pencatat, atasannya, atau Admin_Global. */
export function canEditActivity(
  actor: Actor,
  role: TenantRole,
  org: OrgScope,
  activity: { personnelId: string },
): boolean {
  return canManageRecordOf(actor, role, org, activity.personnelId);
}

/** Tetapkan pemilik data: diri sendiri, bawahan, atau siapa pun untuk admin. */
export function canAssignOwner(
  actor: Actor,
  role: TenantRole,
  org: OrgScope,
  personnelId: string,
): boolean {
  return canManageRecordOf(actor, role, org, personnelId);
}

/** Tambah data di Tenant itu (pilihan Field_Tenant, Req 7.2). */
export function canCreateInTenant(actor: Actor, role: TenantRole): boolean {
  return spansAllTenants(actor) || role !== "none";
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
  org: OrgScope,
  certification: { personnelId: string },
): boolean {
  return (
    certification.personnelId === actor.personnelId ||
    ownerRoles.some((role) =>
      canManageRecordOf(actor, role, org, certification.personnelId),
    ) ||
    actor.isAdmin
  );
}

// --- Google dan chat ------------------------------------------------------

/** Target pembacaan kalender/mailbox. */
export type GoogleTarget = {
  personnelId: string;
  email: string;
  activeInSelection: boolean;
  isAdmin: boolean;
};

/**
 * Kalender: diri sendiri, atau atasan (SPV, manager, GM) untuk bawahannya di
 * rantai organisasi yang Anggota aktif Tenant terpilih (Req 10.9). Akun admin
 * tidak pernah bisa dibaca orang lain. Admin_Global tidak mendapat hak ini
 * karena role-nya, hanya untuk bawahannya sendiri (biasanya tidak ada).
 */
export function canReadCalendarOf(
  actor: Actor,
  org: OrgScope,
  target: GoogleTarget,
): boolean {
  if (target.email.toLowerCase() === actor.email.toLowerCase()) return true;
  return (
    target.activeInSelection &&
    !target.isAdmin &&
    org.subordinateIds.includes(target.personnelId)
  );
}

/** Filter mailbox mengikuti aturan yang sama dengan kalender. */
export function canFilterMailboxBy(
  actor: Actor,
  org: OrgScope,
  target: GoogleTarget,
): boolean {
  return canReadCalendarOf(actor, org, target);
}

/** Akses thread chat AI: hanya pemilik, termasuk untuk manager dan admin. */
export function canAccessThread(
  actor: Actor,
  thread: { personnelId: string },
): boolean {
  return thread.personnelId === actor.personnelId;
}
