// Bahan dashboard per role yang dihitung dari ReportSummary: insight utama,
// daftar tugas, dan kesehatan anggota tim. Murni (tanpa React) supaya dites.
import type { ReportKpi, ReportSummary } from "../../shared/types";

export type DashboardRole = "staff" | "spv" | "manager" | "executive";

export type InsightAction = {
  label: string;
  to: "/funnel" | "/certifications" | "/activities";
  search?: Record<string, string>;
};

export type Insight = {
  /** Kunci stabil untuk "Nanti" (disembunyikan sampai isi berubah). */
  key: string;
  tone: "attention" | "good";
  title: string;
  body: string;
  action?: InsightAction;
};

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
};

/** Gabungan "Perlu perhatian" jadi satu daftar tugas, paling mendesak dulu per jenis. */
export function buildTasks(attention: ReportSummary["attention"]): TaskItem[] {
  return [
    ...attention.stale.map((p) => ({
      id: `stale-${p.id}`,
      kind: "stale" as const,
      title: p.customer_name,
      meta: `Belum diperbarui · ${p.owner_short_name}`,
      days: p.days,
      projectId: p.id,
    })),
    ...attention.poc_too_long.map((p) => ({
      id: `poc-${p.id}`,
      kind: "poc" as const,
      title: p.customer_name,
      meta: `POC berjalan lama · ${p.owner_short_name}`,
      days: p.days,
      projectId: p.id,
    })),
    ...attention.expiring_certs.map((c) => ({
      id: `cert-${c.id}`,
      kind: "cert" as const,
      title: c.name,
      meta: `Sertifikat segera expired · ${c.personnel_short_name}`,
      days: null,
      due: c.expiry,
    })),
  ];
}

export type MemberHealth = {
  id: string;
  shortName: string;
  fullName: string;
  projects: number;
  stale: number;
  pocLong: number;
  activities: number;
  /** Aktivitas per minggu, untuk sparkline. */
  weekly: number[];
};

/**
 * Kesehatan tiap anggota: project yang ditangani, berapa yang belum
 * diperbarui atau POC-nya terlalu lama, dan aktivitas per minggu. Satu
 * personnel bisa muncul di beberapa tim (Tenant); angkanya digabung.
 */
export function buildMemberHealth(report: ReportSummary): MemberHealth[] {
  const byId = new Map<string, MemberHealth>();
  for (const row of report.breakdown.rows) {
    const current = byId.get(row.personnel.id);
    if (current) {
      current.projects += row.projects_handled;
      continue;
    }
    byId.set(row.personnel.id, {
      id: row.personnel.id,
      shortName: row.personnel.short_name,
      fullName: row.personnel.full_name,
      projects: row.projects_handled,
      stale: 0,
      pocLong: 0,
      activities: 0,
      weekly: report.productivity.weeks.map(() => 0),
    });
  }
  for (const item of report.attention.stale) {
    const member = byId.get(item.owner_id);
    if (member) member.stale += 1;
  }
  for (const item of report.attention.poc_too_long) {
    const member = byId.get(item.owner_id);
    if (member) member.pocLong += 1;
  }
  for (const series of report.productivity.series) {
    const member = byId.get(series.personnel_id);
    if (!member) continue;
    member.weekly = series.counts.map(
      (count, i) => count + (member.weekly[i] ?? 0),
    );
    member.activities = member.weekly.reduce((sum, n) => sum + n, 0);
  }
  return [...byId.values()].sort(
    (a, b) =>
      b.stale + b.pocLong - (a.stale + a.pocLong) ||
      a.shortName.localeCompare(b.shortName, "id"),
  );
}

/** KPI yang dibandingkan, dan arah yang dianggap membaik. */
const KPI_MOVERS: Partial<
  Record<keyof ReportKpi, { label: string; better: "up" | "down" }>
> = {
  projects_handled: { label: "Projects handled", better: "up" },
  close_won: { label: "Close Won", better: "up" },
  close_lost: { label: "Close Lost", better: "down" },
  poc: { label: "POC", better: "up" },
  pipeline_count: { label: "Pipeline", better: "up" },
};

export type KpiMover = {
  key: keyof ReportKpi;
  label: string;
  value: number;
  /** True jika arah perubahan membaik (misalnya Close Lost turun). */
  improving: boolean;
};

/** KPI dengan perubahan terbesar dibanding bulan lalu (nilai mutlak). */
export function biggestMover(delta: ReportKpi | null): KpiMover | null {
  if (!delta) return null;
  let best: KpiMover | null = null;
  for (const [key, meta] of Object.entries(KPI_MOVERS) as [
    keyof ReportKpi,
    { label: string; better: "up" | "down" },
  ][]) {
    const value = delta[key];
    if (typeof value !== "number" || value === 0) continue;
    if (!best || Math.abs(value) > Math.abs(best.value)) {
      best = {
        key,
        label: meta.label,
        value,
        improving: value > 0 === (meta.better === "up"),
      };
    }
  }
  return best;
}

function plural(n: number, noun: string): string {
  return `${n.toLocaleString("id-ID")} ${noun}`;
}

/** Insight utama di deck, sesuai role. Selalu ada isinya (positif bila tak ada masalah). */
export function primaryInsight(
  role: DashboardRole,
  report: ReportSummary,
): Insight {
  const { stale, poc_too_long, expiring_certs } = report.attention;

  if (role === "spv" || role === "manager") {
    const worst = buildMemberHealth(report).find((m) => m.stale > 0);
    if (worst) {
      return {
        key: `member-stale-${worst.id}-${worst.stale}`,
        tone: "attention",
        title: `${worst.shortName} punya ${plural(worst.stale, "project")} tanpa update`,
        body: "Ajak update stage minggu ini supaya angka funnel tim tetap akurat.",
        action: {
          label: "Lihat project",
          to: "/funnel",
          search: { tps: worst.id, status: "needs_update" },
        },
      };
    }
  }

  if (role === "executive" || role === "manager") {
    const mover = biggestMover(report.kpi_delta);
    if (mover) {
      const up = mover.value > 0;
      return {
        key: `mover-${report.month}-${mover.key}-${mover.value}`,
        tone: mover.improving ? "good" : "attention",
        title: `${mover.label} ${up ? "naik" : "turun"} ${Math.abs(mover.value).toLocaleString("id-ID")} dari bulan lalu`,
        body: mover.improving
          ? "Perubahan terbesar bulan ini. Cek tim mana yang mendorongnya di Laporan lengkap."
          : "Perubahan terbesar bulan ini. Cek project yang tertahan di Funnel.",
        action: { label: "Buka Funnel", to: "/funnel" },
      };
    }
  }

  if (stale.length > 0) {
    const oldest = stale[0];
    return {
      key: `stale-${stale.length}-${oldest?.id ?? ""}`,
      tone: "attention",
      title: `${plural(stale.length, "project")} menunggu update`,
      body: oldest
        ? `Paling lama ${oldest.customer_name}, ${plural(oldest.days, "hari")} tanpa update.`
        : "Update stage supaya funnel tetap akurat.",
      action: {
        label: "Perbarui sekarang",
        to: "/funnel",
        search: { status: "needs_update" },
      },
    };
  }
  if (poc_too_long.length > 0) {
    return {
      key: `poc-${poc_too_long.length}`,
      tone: "attention",
      title: `${plural(poc_too_long.length, "POC")} berjalan terlalu lama`,
      body: "Tentukan hasil POC atau jadwalkan ulang dengan customer.",
      action: { label: "Buka Funnel", to: "/funnel", search: { stage: "poc" } },
    };
  }
  if (expiring_certs.length > 0) {
    return {
      key: `cert-${expiring_certs.length}`,
      tone: "attention",
      title: `${plural(expiring_certs.length, "sertifikat")} segera expired`,
      body: "Jadwalkan perpanjangan sebelum masa berlakunya habis.",
      action: { label: "Lihat sertifikasi", to: "/certifications" },
    };
  }
  return {
    key: `clear-${report.month}`,
    tone: "good",
    title: "Semua project sudah diperbarui",
    body: "Tidak ada project tertahan atau sertifikat yang segera expired.",
  };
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
