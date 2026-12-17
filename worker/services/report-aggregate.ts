// Agregasi laporan sebagai fungsi murni (tanpa D1).
//
// `reports.ts` mengambil baris dengan satu `db.batch()` yang sudah difilter
// Tenant, lalu memanggil `aggregateReport`. Semua angka mengikuti Metric
// Definitions di design.md (disalin ke docs/metrics.md). Tools AI memakai
// `reportSummary`, sehingga angka dashboard dan jawaban AI sama.
//
// Tahap_2 (Req 10.2 sampai 10.4): `by_tenant` (hanya saat Pilihan_Tenant > 1)
// dan baris breakdown per pasangan (Tenant, personnel) dengan `tenant`. KPI
// gabungan dihitung dari baris semua Tenant terpilih, jadi Win Rate gabungan
// dihitung ulang dari Close Won dan Close Lost gabungan.
import {
  agingPoc,
  daysSinceUpdate,
  isPocTooLong,
  isStale,
} from "../../shared/aging";
import { addDays, type IsoDate, todayJakarta } from "../../shared/dates";
import { EXPIRY_WARN_DAYS } from "../../shared/expiry";
import type { DealCurrency } from "../../shared/schemas/project";
import { STAGE_KEYS, STAGES, type StageKey } from "../../shared/stages";
import { TENANT_DIVISIONS, type TenantDivision } from "../../shared/tenant";
import type {
  ReportAttentionCert,
  ReportAttentionProject,
  ReportBreakdownRow,
  ReportCertCounts,
  ReportCertRow,
  ReportDivisionRow,
  ReportKpi,
  ReportPersonnel,
  ReportSummary,
  ReportTenantBreakdownRow,
  TenantRef,
} from "../../shared/types";

/** Batas bulan untuk satu periode. `start` null berarti tanpa batas (ALL). */
type Period = {
  label: string;
  start: IsoDate | null;
  end: IsoDate | null;
  /** Batas timestamp `created_at` (epoch ms), awal bulan sampai awal bulan berikutnya. */
  startMs: number | null;
  endMs: number | null;
};

/**
 * Satu baris per (project, divisi): `tenantId` dan `ownerId` adalah divisi
 * dan owner divisi itu. Deal bersama muncul sekali per divisi terpilih,
 * divisi asal lebih dulu.
 */
export type ReportProjectRow = {
  id: string;
  tenantId: string;
  ownerId: string;
  customerName: string;
  isClosed: boolean;
  currentStage: StageKey | null;
  dealValue: number;
  dealCurrency: DealCurrency;
  pocStart: string | null;
  pocEnd: string | null;
  createdAt: number;
  productCount: number;
};

export type ReportStageRow = {
  projectId: string;
  stage: StageKey;
  date: string;
};

export type ReportActivityRow = {
  tenantId: string;
  personnelId: string;
  date: string;
};

export type ReportCertRowInput = {
  id: string;
  personnelId: string;
  name: string;
  kind: "training" | "certification";
  status: string;
  date: string;
  expiry: string | null;
};

export type ReportPersonRow = {
  id: string;
  shortName: string;
  fullName: string;
  active: boolean;
  role: string;
};

/**
 * Pasangan (Tenant, personnel): keanggotaan aktif di Tenant terpilih, atau
 * Tenant tempat sertifikasi pemilik terlihat (`visibleCertOwnerTenants`).
 */
export type ReportMemberRow = {
  tenantId: string;
  personnelId: string;
};

export type ReportRows = {
  /** Project (tidak terhapus) di Tenant terpilih. */
  projects: ReportProjectRow[];
  stages: ReportStageRow[];
  activities: ReportActivityRow[];
  /** Sertifikasi yang terlihat dari Pilihan_Tenant. */
  certs: ReportCertRowInput[];
  personnel: ReportPersonRow[];
  activeMembers: ReportMemberRow[];
  /** Tenant terpilih tempat sertifikasi setiap pemilik terlihat. */
  certOwnerTenants: ReportMemberRow[];
};

export type ReportOptions = {
  /** `YYYY-MM-DD` Asia/Jakarta. */
  today: IsoDate;
  staleDays: number;
  pocWarnDays: number;
  /** Personnel yang dilaporkan. Null berarti semua (Management View). */
  scopeTps: string | null;
  /** Tenant di Pilihan_Tenant laporan ini (sudah dipersempit untuk Dashboard Saya). */
  tenants: TenantRef[];
  /** Divisi tiap Tenant (id → divisi). Tenant tanpa entri dianggap TPS. */
  divisions?: Readonly<Record<string, TenantDivision>>;
};

type OwnerMeasure = {
  projectsHandled: number;
  stages: Record<StageKey, number>;
};

const WEEKS_FOR_ALL = 12;
/** Jumlah bulan di `trend` (termasuk bulan terpilih). */
export const TREND_MONTHS = 6;

/** Kunci pasangan (Tenant, personnel). */
function pairKey(tenantId: string, personnelId: string): string {
  return `${tenantId}\u0000${personnelId}`;
}
const pad = (value: number) => String(value).padStart(2, "0");

function emptyStageCounts(): Record<StageKey, number> {
  return Object.fromEntries(STAGE_KEYS.map((key) => [key, 0])) as Record<
    StageKey,
    number
  >;
}

/** Batas bulan `YYYY-MM` di Asia/Jakarta. */
function parsePeriod(month: string): Period {
  if (month === "ALL") {
    return { label: "ALL", start: null, end: null, startMs: null, endMs: null };
  }
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  const start = `${year}-${pad(monthNumber)}-01`;
  // Indeks bulan JS 0-based, jadi Date.UTC(y, m, 1) adalah awal bulan berikutnya.
  const nextStart = new Date(Date.UTC(year, monthNumber, 1))
    .toISOString()
    .slice(0, 10);
  return {
    label: month,
    start,
    end: addDays(nextStart, -1),
    startMs: Date.parse(`${start}T00:00:00+07:00`),
    endMs: Date.parse(`${nextStart}T00:00:00+07:00`),
  };
}

function previousMonth(month: string): string {
  const [year = 0, monthNumber = 1] = month.split("-").map(Number);
  const prev = new Date(Date.UTC(year, monthNumber - 2, 1));
  return `${prev.getUTCFullYear()}-${pad(prev.getUTCMonth() + 1)}`;
}

/**
 * `count` bulan `YYYY-MM` berurutan naik yang berakhir di `last`.
 * Contoh: trendMonths("2026-02", 3) = ["2025-12", "2026-01", "2026-02"].
 */
export function trendMonths(last: string, count: number): string[] {
  const months = [last];
  while (months.length < count) {
    months.unshift(previousMonth(months[0] ?? last));
  }
  return months;
}

function inPeriod(date: IsoDate, period: Period): boolean {
  return (
    (period.start === null || date >= period.start) &&
    (period.end === null || date <= period.end)
  );
}

function createdInPeriod(createdAt: number, period: Period): boolean {
  return (
    period.startMs === null ||
    period.endMs === null ||
    (createdAt >= period.startMs && createdAt < period.endMs)
  );
}

/** Senin pada minggu yang memuat `date` (minggu dimulai Senin). */
function weekStartOf(date: IsoDate): IsoDate {
  const dayOfWeek = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((dayOfWeek + 6) % 7));
}

/** Daftar Senin untuk produktivitas: minggu yang beririsan dengan bulan, atau 12 minggu terakhir. */
function weeksFor(period: Period, today: IsoDate): IsoDate[] {
  const first =
    period.start === null
      ? addDays(weekStartOf(today), -7 * (WEEKS_FOR_ALL - 1))
      : weekStartOf(period.start);
  const last =
    period.end === null ? weekStartOf(today) : weekStartOf(period.end);
  const weeks: IsoDate[] = [];
  for (let week = first; week <= last; week = addDays(week, 7)) {
    weeks.push(week);
  }
  return weeks;
}

function toPersonnel(row: ReportPersonRow): ReportPersonnel {
  return {
    id: row.id,
    short_name: row.shortName,
    full_name: row.fullName,
    active: row.active,
  };
}

function sumCertRows(rows: ReportCertRow[], personnelInfo: ReportPersonnel) {
  const total: ReportCertCounts = {
    personnel: personnelInfo,
    training: 0,
    certification: 0,
    training_planned: 0,
    training_done: 0,
    certification_planned: 0,
    certification_passed: 0,
    certification_failed: 0,
    ongoing: 0,
  };
  for (const row of rows) {
    for (const key of Object.keys(total) as (keyof ReportCertCounts)[]) {
      if (key !== "personnel") {
        total[key] += row[key];
      }
    }
  }
  return total;
}

/** Ringkasan laporan untuk satu periode (`ALL` atau `YYYY-MM`) dari baris yang sudah difilter Tenant. */
export function aggregateReport(
  rows: ReportRows,
  month: string,
  options: ReportOptions,
): ReportSummary {
  const { today, scopeTps } = options;

  const personById = new Map<string, ReportPersonRow>(
    rows.personnel.map((row) => [row.id, row]),
  );
  const scopeProjects = rows.projects.filter(
    (project) => scopeTps === null || project.ownerId === scopeTps,
  );
  const scopeProjectIds = new Set(scopeProjects.map((project) => project.id));
  const eventsByProject = new Map<string, ReportStageRow[]>();
  for (const row of rows.stages) {
    if (!scopeProjectIds.has(row.projectId)) continue;
    const bucket = eventsByProject.get(row.projectId) ?? [];
    bucket.push(row);
    eventsByProject.set(row.projectId, bucket);
  }
  const certList = rows.certs.filter(
    (row) => scopeTps === null || row.personnelId === scopeTps,
  );

  /**
   * Angka funnel dan KPI untuk satu periode dari `projectList` (default semua
   * project dalam scope). `owners` berkunci pasangan (Tenant, personnel).
   */
  function measure(period: Period, projectList = scopeProjects) {
    const totals: OwnerMeasure = {
      projectsHandled: 0,
      stages: emptyStageCounts(),
    };
    const owners = new Map<string, OwnerMeasure>();
    const ownerOf = (id: string) => {
      const found = owners.get(id);
      if (found) return found;
      const created: OwnerMeasure = {
        projectsHandled: 0,
        stages: emptyStageCounts(),
      };
      owners.set(id, created);
      return created;
    };
    let bundle = 0;
    let pipelineCount = 0;
    // Rupiah dan USD tidak pernah dijumlahkan.
    let pipelineValueIdr = 0;
    let pipelineValueUsd = 0;
    // Deal bersama: dihitung per owner di setiap divisi, tapi sekali di total.
    const counted = new Set<string>();

    for (const project of projectList) {
      const firstRow = !counted.has(project.id);
      counted.add(project.id);
      const events = (eventsByProject.get(project.id) ?? []).filter((event) =>
        inPeriod(event.date, period),
      );
      const handled =
        period.start === null ||
        events.length > 0 ||
        createdInPeriod(project.createdAt, period);
      const owner = ownerOf(pairKey(project.tenantId, project.ownerId));
      for (const stage of new Set(events.map((event) => event.stage))) {
        owner.stages[stage] += 1;
        if (firstRow) totals.stages[stage] += 1;
      }
      if (!handled) continue;
      owner.projectsHandled += 1;
      if (!firstRow) continue;
      totals.projectsHandled += 1;
      if (project.productCount >= 2) bundle += 1;
      if (!project.isClosed) {
        pipelineCount += 1;
        if (project.dealCurrency === "IDR") {
          pipelineValueIdr += project.dealValue;
        } else {
          pipelineValueUsd += project.dealValue;
        }
      }
    }

    const won = totals.stages.close_won;
    const lost = totals.stages.close_lost;
    const kpi: ReportKpi = {
      projects_handled: totals.projectsHandled,
      close_won: won,
      close_lost: lost,
      poc: totals.stages.poc,
      bundle,
      pipeline_count: pipelineCount,
      pipeline_value_idr: pipelineValueIdr,
      pipeline_value_usd: pipelineValueUsd,
      win_rate: won + lost > 0 ? won / (won + lost) : null,
    };
    return { kpi, totals, owners };
  }

  const period = parsePeriod(month);
  const current = measure(period);

  // Tenant laporan urut nama (Req 10.3).
  const tenantList = [...options.tenants].sort(
    (a, b) => a.name.localeCompare(b.name, "id") || a.id.localeCompare(b.id),
  );

  // Baris per TPS per pasangan (Tenant, personnel) (Req 2.9, 10.3): Anggota
  // aktif ber-role staff di Tenant itu, ditambah personnel yang punya data di
  // Tenant itu pada periode walaupun personnel atau keanggotaannya nonaktif.
  // Anggota aktif ber-role manager tidak punya baris. Sertifikasi tidak punya
  // Tenant, jadi dihitung di Tenant tempat sertifikasi pemiliknya terlihat.
  const activePairs = new Set(
    rows.activeMembers.map((m) => pairKey(m.tenantId, m.personnelId)),
  );
  const certPairs = new Set(
    rows.certOwnerTenants.map((m) => pairKey(m.tenantId, m.personnelId)),
  );
  const isActiveMemberIn = (tenantId: string, row: ReportPersonRow) =>
    row.active && activePairs.has(pairKey(tenantId, row.id));
  const hasDataIn = (tenantId: string, personnelId: string) =>
    (current.owners.get(pairKey(tenantId, personnelId))?.projectsHandled ?? 0) >
      0 ||
    (certPairs.has(pairKey(tenantId, personnelId)) &&
      certList.some(
        (row) => row.personnelId === personnelId && inPeriod(row.date, period),
      )) ||
    rows.activities.some(
      (row) =>
        row.tenantId === tenantId &&
        row.personnelId === personnelId &&
        inPeriod(row.date, period),
    );
  const scopePeople = [...personById.values()]
    .filter((row) => scopeTps === null || row.id === scopeTps)
    .sort((a, b) => a.shortName.localeCompare(b.shortName, "id"));
  const tablePairs: { tenant: TenantRef; person: ReportPersonRow }[] = [];
  for (const person of scopePeople) {
    for (const tenant of tenantList) {
      const member = isActiveMemberIn(tenant.id, person);
      if (
        (person.role === "staff" && member) ||
        (!member && hasDataIn(tenant.id, person.id))
      ) {
        tablePairs.push({ tenant, person });
      }
    }
  }
  // Produktivitas dan Rekap_Training tetap per personnel: satu sertifikasi
  // dihitung sekali walaupun pemiliknya muncul di beberapa Tenant.
  const tablePeople = scopePeople.filter((person) =>
    tablePairs.some((pair) => pair.person.id === person.id),
  );

  const breakdownRows: ReportTenantBreakdownRow[] = tablePairs.map(
    ({ tenant, person }) => {
      const measured = current.owners.get(pairKey(tenant.id, person.id));
      return {
        personnel: {
          ...toPersonnel(person),
          active_member: isActiveMemberIn(tenant.id, person),
        },
        projects_handled: measured?.projectsHandled ?? 0,
        stages: measured?.stages ?? emptyStageCounts(),
        tenant: { id: tenant.id, name: tenant.name },
      };
    },
  );

  // KPI per Tenant hanya saat Pilihan_Tenant > 1 (Req 10.3).
  const byTenant =
    tenantList.length > 1
      ? tenantList.map((tenant) => ({
          tenant: { id: tenant.id, name: tenant.name },
          kpi: measure(
            period,
            scopeProjects.filter((project) => project.tenantId === tenant.id),
          ).kpi,
        }))
      : null;
  const breakdownTotal: ReportBreakdownRow = {
    personnel: {
      id: "total",
      short_name: "TOTAL",
      full_name: "TOTAL",
      active: true,
    },
    projects_handled: current.totals.projectsHandled,
    stages: current.totals.stages,
  };

  // Produktivitas: jumlah aktivitas per personnel per minggu.
  const weeks = weeksFor(period, today);
  const weekRanges = weeks.map((monday) => {
    const sunday = addDays(monday, 6);
    return {
      start:
        period.start !== null && monday < period.start ? period.start : monday,
      end: period.end !== null && sunday > period.end ? period.end : sunday,
    };
  });
  const weekIndex = new Map(weeks.map((week, index) => [week, index]));
  const counts = new Map<string, number[]>(
    tablePeople.map((row) => [row.id, weeks.map(() => 0)]),
  );
  for (const act of rows.activities) {
    if (!inPeriod(act.date, period)) continue;
    const bucket = counts.get(act.personnelId);
    const index = weekIndex.get(weekStartOf(act.date));
    if (bucket && index !== undefined) {
      bucket[index] = (bucket[index] ?? 0) + 1;
    }
  }

  // Rekap sertifikasi per personnel, berdasarkan tanggal di periode.
  const certRecapRows: ReportCertRow[] = tablePeople.map((row) => {
    const mine = certList.filter(
      (cert) => cert.personnelId === row.id && inPeriod(cert.date, period),
    );
    const ownerTenants = tenantList
      .filter((tenant) => certPairs.has(pairKey(tenant.id, row.id)))
      .map((tenant) => ({ id: tenant.id, name: tenant.name }));
    return {
      ...countCerts(toPersonnel(row), mine),
      tenants: ownerTenants,
    };
  });
  const certTotal = sumCertRows(certRecapRows, {
    id: "total",
    short_name: "TOTAL",
    full_name: "TOTAL",
    active: true,
  });

  // Perlu perhatian: kondisi saat ini, tidak dibatasi periode.
  // Last Update = tanggal stage paling baru. Fallback tanggal dibuat hanya
  // jika project belum punya stage. Aktivitas tidak terhubung ke project.
  const lastUpdateOf = (project: ReportProjectRow): IsoDate => {
    const dates = (eventsByProject.get(project.id) ?? []).map(
      (event) => event.date,
    );
    if (dates.length === 0) {
      return todayJakarta(project.createdAt);
    }
    // Tanggal berformat YYYY-MM-DD, jadi urutan leksikografis sama dengan urutan tanggal.
    const sorted = [...dates].sort();
    return sorted[sorted.length - 1] ?? today;
  };
  const attentionProject = (
    project: ReportProjectRow,
    days: number,
  ): ReportAttentionProject => ({
    id: project.id,
    customer_name: project.customerName,
    owner_id: project.ownerId,
    owner_short_name: personById.get(project.ownerId)?.shortName ?? "",
    days,
  });
  const stale: ReportAttentionProject[] = [];
  const pocTooLong: ReportAttentionProject[] = [];
  // Deal bersama sekali saja (baris pertama = divisi asal bila terpilih).
  const listed = new Set<string>();
  for (const project of scopeProjects) {
    if (listed.has(project.id)) continue;
    listed.add(project.id);
    const since = daysSinceUpdate(lastUpdateOf(project), today);
    if (
      isStale(
        { isClosed: project.isClosed, daysSinceUpdate: since },
        options.staleDays,
      )
    ) {
      stale.push(attentionProject(project, since));
    }
    const poc = agingPoc(project.pocStart, project.pocEnd, today);
    if (
      isPocTooLong(
        {
          currentStage: project.currentStage,
          isClosed: project.isClosed,
          agingPoc: poc,
        },
        options.pocWarnDays,
      ) &&
      poc !== null
    ) {
      pocTooLong.push(attentionProject(project, poc));
    }
  }
  // Paling lama dulu; jika sama, nama customer naik.
  const byDaysDesc = (a: ReportAttentionProject, b: ReportAttentionProject) =>
    b.days - a.days || a.customer_name.localeCompare(b.customer_name, "id");
  stale.sort(byDaysDesc);
  pocTooLong.sort(byDaysDesc);
  const soon = addDays(today, EXPIRY_WARN_DAYS);
  const expiringCerts: ReportAttentionCert[] = certList
    .filter(
      (cert) =>
        cert.expiry !== null && cert.expiry >= today && cert.expiry <= soon,
    )
    .map((cert) => ({
      id: cert.id,
      personnel_short_name: personById.get(cert.personnelId)?.shortName ?? "",
      name: cert.name,
      expiry: cert.expiry ?? today,
    }))
    .sort((a, b) => a.expiry.localeCompare(b.expiry));

  let previous: ReturnType<typeof measure> | null = null;
  let previousLabel: string | null = null;
  if (period.start !== null) {
    previousLabel = previousMonth(month);
    previous = measure(parsePeriod(previousLabel));
  }

  // Tren berakhir di bulan terpilih, atau bulan berjalan untuk "Semua".
  const trendEnd = period.start === null ? today.slice(0, 7) : month;
  const trendLabels = trendMonths(trendEnd, TREND_MONTHS);
  const trend = trendLabels.map((label) => ({
    month: label,
    kpi: measure(parsePeriod(label)).kpi,
  }));

  // Performa per divisi hanya saat Tenant terpilih mencakup > 1 divisi.
  const divisionOf = (tenantId: string): TenantDivision =>
    options.divisions?.[tenantId] ?? "tps";
  const divisionsPresent = TENANT_DIVISIONS.filter((division) =>
    tenantList.some((tenant) => divisionOf(tenant.id) === division),
  );
  const staleIds = new Set(stale.map((item) => item.id));
  const byDivision: ReportDivisionRow[] | null =
    divisionsPresent.length > 1
      ? divisionsPresent.map((division) => {
          const inDivision = (tenantId: string | undefined) =>
            tenantId !== undefined && divisionOf(tenantId) === division;
          const projects = scopeProjects.filter((project) =>
            inDivision(project.tenantId),
          );
          const members = new Set(
            rows.activeMembers
              .filter(
                (member) =>
                  inDivision(member.tenantId) &&
                  (scopeTps === null || member.personnelId === scopeTps),
              )
              .map((member) => member.personnelId),
          );
          return {
            division,
            tenants: tenantList
              .filter((tenant) => inDivision(tenant.id))
              .map((tenant) => ({ id: tenant.id, name: tenant.name })),
            members: members.size,
            // Deal bersama dihitung di setiap divisi yang ikut.
            stale: new Set(
              projects
                .filter((project) => staleIds.has(project.id))
                .map((project) => project.id),
            ).size,
            kpi: measure(period, projects).kpi,
            trend: trendLabels.map((label) => ({
              month: label,
              kpi: measure(parsePeriod(label), projects).kpi,
            })),
          };
        })
      : null;

  return {
    month: period.label,
    previous_month: previousLabel,
    kpi: current.kpi,
    trend,
    kpi_delta: previous ? diffKpi(current.kpi, previous.kpi) : null,
    funnel: STAGES.map((stage) => ({
      stage: stage.key,
      label: stage.label,
      count: current.totals.stages[stage.key],
    })),
    by_tenant: byTenant,
    by_division: byDivision,
    breakdown: { rows: breakdownRows, total: breakdownTotal },
    productivity: {
      weeks: weekRanges,
      series: tablePeople.map((row) => ({
        personnel_id: row.id,
        short_name: row.shortName,
        counts: counts.get(row.id) ?? weeks.map(() => 0),
      })),
    },
    cert_recap: { rows: certRecapRows, total: certTotal },
    attention: {
      stale,
      poc_too_long: pocTooLong,
      expiring_certs: expiringCerts,
    },
  };
}

function countCerts(
  person: ReportPersonnel,
  mine: ReportCertRowInput[],
): ReportCertCounts {
  const row: ReportCertCounts = {
    personnel: person,
    training: 0,
    certification: 0,
    training_planned: 0,
    training_done: 0,
    certification_planned: 0,
    certification_passed: 0,
    certification_failed: 0,
    ongoing: 0,
  };
  for (const cert of mine) {
    if (cert.kind === "training") {
      row.training += 1;
      if (cert.status === "planned") row.training_planned += 1;
      if (cert.status === "done") row.training_done += 1;
    } else {
      row.certification += 1;
      if (cert.status === "planned") row.certification_planned += 1;
      if (cert.status === "pass") row.certification_passed += 1;
      if (cert.status === "failed") row.certification_failed += 1;
    }
    if (cert.status === "ongoing") row.ongoing += 1;
  }
  return row;
}

/** Selisih KPI: bulan terpilih dikurangi bulan sebelumnya. Win rate null jika salah satu null. */
function diffKpi(current: ReportKpi, previous: ReportKpi): ReportKpi {
  return {
    projects_handled: current.projects_handled - previous.projects_handled,
    close_won: current.close_won - previous.close_won,
    close_lost: current.close_lost - previous.close_lost,
    poc: current.poc - previous.poc,
    bundle: current.bundle - previous.bundle,
    pipeline_count: current.pipeline_count - previous.pipeline_count,
    pipeline_value_idr:
      current.pipeline_value_idr - previous.pipeline_value_idr,
    pipeline_value_usd:
      current.pipeline_value_usd - previous.pipeline_value_usd,
    win_rate:
      current.win_rate !== null && previous.win_rate !== null
        ? current.win_rate - previous.win_rate
        : null,
  };
}
