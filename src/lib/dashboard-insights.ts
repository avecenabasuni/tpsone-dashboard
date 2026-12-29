// Bahan dashboard per role: daftar tugas dari ReportSummary dan role yang dipakai. Murni (tanpa React) supaya dites.
import type { ReportSummary } from "../../shared/types";

export type DashboardRole = "staff" | "spv" | "manager" | "executive";

export type TaskItem = {
  id: string;
  kind: "stale" | "poc" | "cert";
  title: string;
  meta: string;
  /** Hari tanpa update / lama POC; null untuk sertifikat. */
  days: number | null;
  /** Tanggal expiry sertifikat (YYYY-MM-DD). */
  due?: string;
  projectId?: string;
  certificateId?: string;
};

function taskMeta(text: string, person: string) {
  const name = person?.trim();
  return name ? `${text} (${name})` : text;
}

/** Gabungan "Perlu perhatian" jadi satu daftar tugas, paling mendesak dulu per jenis. */
export function buildTasks(attention: ReportSummary["attention"]): TaskItem[] {
  return [
    ...attention.stale.map((p) => ({
      id: `stale-${p.id}`,
      kind: "stale" as const,
      title: p.customer_name,
      meta: taskMeta("Belum diperbarui", p.owner_short_name),
      days: p.days,
      projectId: p.id,
    })),
    ...attention.poc_too_long.map((p) => ({
      id: `poc-${p.id}`,
      kind: "poc" as const,
      title: p.customer_name,
      meta: taskMeta("POC melewati batas waktu", p.owner_short_name),
      days: p.days,
      projectId: p.id,
    })),
    ...attention.expiring_certs.map((c) => ({
      id: `cert-${c.id}`,
      kind: "cert" as const,
      title: c.name,
      meta: taskMeta("Sertifikat segera berakhir", c.personnel_short_name),
      days: null,
      due: c.expiry,
      certificateId: c.id,
    })),
  ];
}

export const DASHBOARD_ROLES: DashboardRole[] = [
  "executive",
  "manager",
  "spv",
  "staff",
];

export const DASHBOARD_ROLE_LABELS: Record<DashboardRole, string> = {
  executive: "Eksekutif",
  manager: "Manager",
  spv: "SPV",
  staff: "Staff",
};

/** Dashboard bawaan per role akun. GM dan Admin memakai dashboard eksekutif. */
export function defaultDashboardRole(
  role: "staff" | "spv" | "manager" | "gm" | "admin",
): DashboardRole {
  if (role === "gm" || role === "admin") return "executive";
  return role;
}

/**
 * Tampilan yang dipakai: pilihan `requested` hanya berlaku untuk GM dan Admin
 * (pratinjau susunan role lain). Data tetap mengikuti hak akses akun.
 */
export function resolveDashboardRole(
  role: "staff" | "spv" | "manager" | "gm" | "admin",
  requested: DashboardRole | undefined,
): DashboardRole {
  const canPreview = role === "gm" || role === "admin";
  return canPreview && requested ? requested : defaultDashboardRole(role);
}
