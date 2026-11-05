// Service laporan (Management View dan Dashboard Saya).
//
// Semua angka mengikuti Metric Definitions di design.md (disalin ke docs/metrics.md).
// Data diambil dengan satu `db.batch()`, lalu dihitung di memori. Tools AI memakai
// fungsi ini juga, sehingga angka dashboard dan jawaban AI sama.
//
// Dashboard Saya memakai `tps` = actor. Management View memakai `tps` kosong (semua).
import { eq, isNull, sql } from "drizzle-orm";
import {
  agingPoc,
  daysSinceUpdate,
  isPocTooLong,
  isStale,
} from "../../shared/aging";
import { addDays, type IsoDate, todayJakarta } from "../../shared/dates";
import { EXPIRY_WARN_DAYS } from "../../shared/expiry";
import type { ReportSummaryQuery } from "../../shared/schemas/report";
import { STAGE_KEYS, STAGES, type StageKey } from "../../shared/stages";
import type {
  ReportAttentionCert,
  ReportAttentionProject,
  ReportBreakdownRow,
  ReportCertRow,
  ReportKpi,
  ReportPersonnel,
  ReportSummary,
} from "../../shared/types";
import { schema } from "../db/client";
import type { ServiceCtx } from "./context";
import { loadSettings } from "./settings";

const {
  activities,
  certifications,
  customers,
  personnel,
  projectProducts,
  projects,
  projectStages,
} = schema;

/** Batas bulan untuk satu periode. `start` null berarti tanpa batas (ALL). */
type Period = {
  label: string;
  start: IsoDate | null;
  end: IsoDate | null;
  /** Batas timestamp `created_at` (epoch ms), awal bulan sampai awal bulan berikutnya. */
  startMs: number | null;
  endMs: number | null;
};

type ProjectRow = {
  id: string;
  ownerId: string;
  customerName: string;
  isClosed: boolean;
  currentStage: StageKey | null;
  dealValueIdr: number;
  pocStart: string | null;
  pocEnd: string | null;
  createdAt: number;
  productCount: number;
};

type StageEvent = { projectId: string; stage: StageKey; date: string };
type ActivityRow = {
  personnelId: string;
  projectId: string | null;
  date: string;
};
type CertRow = {
  id: string;
  personnelId: string;
  name: string;
  kind: "training" | "certification";
  status: string;
  date: string;
  expiry: string | null;
};
type PersonRow = {
  id: string;
  shortName: string;
  fullName: string;
  active: boolean;
  role: string;
};

type OwnerMeasure = {
  projectsHandled: number;
  stages: Record<StageKey, number>;
};

const WEEKS_FOR_ALL = 12;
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

function toPersonnel(row: PersonRow): ReportPersonnel {
  return {
    id: row.id,
    short_name: row.shortName,
    full_name: row.fullName,
    active: row.active,
  };
}

function sumCertRows(rows: ReportCertRow[], personnelInfo: ReportPersonnel) {
  const total: ReportCertRow = {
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
    for (const key of Object.keys(total) as (keyof ReportCertRow)[]) {
      if (key !== "personnel") {
        total[key] += row[key];
      }
    }
  }
  return total;
}

/** Ringkasan laporan untuk periode dan (opsional) satu TPS. */
export async function reportSummary(
  ctx: ServiceCtx,
  query: ReportSummaryQuery,
): Promise<ReportSummary> {
  const today = todayJakarta(ctx.now);
  const settings = await loadSettings(ctx.db);
  const scopeTps = query.tps ?? null;

  const [projectRows, stageRows, activityRows, certRows, personRows] =
    await ctx.db.batch([
      ctx.db
        .select({
          id: projects.id,
          ownerId: projects.ownerId,
          customerName: customers.name,
          isClosed: projects.isClosed,
          currentStage: projects.currentStage,
          dealValueIdr: projects.dealValueIdr,
          pocStart: projects.pocStart,
          pocEnd: projects.pocEnd,
          createdAt: projects.createdAt,
          productCount: sql<number>`(SELECT COUNT(*) FROM ${projectProducts} pp WHERE pp.project_id = ${projects.id})`,
        })
        .from(projects)
        .innerJoin(customers, eq(customers.id, projects.customerId))
        .where(isNull(projects.deletedAt)),
      ctx.db
        .select({
          projectId: projectStages.projectId,
          stage: projectStages.stage,
          date: projectStages.date,
        })
        .from(projectStages),
      ctx.db
        .select({
          personnelId: activities.personnelId,
          projectId: activities.projectId,
          date: activities.date,
        })
        .from(activities),
      ctx.db
        .select({
          id: certifications.id,
          personnelId: certifications.personnelId,
          name: certifications.name,
          kind: certifications.kind,
          status: certifications.status,
          date: certifications.date,
          expiry: certifications.expiry,
        })
        .from(certifications),
      ctx.db
        .select({
          id: personnel.id,
          shortName: personnel.shortName,
          fullName: personnel.fullName,
          active: personnel.active,
          role: personnel.role,
        })
        .from(personnel),
    ]);

  const personById = new Map<string, PersonRow>(
    personRows.map((row) => [row.id, row]),
  );
  const projectList = projectRows as ProjectRow[];
  const scopeProjects = projectList.filter(
    (project) => scopeTps === null || project.ownerId === scopeTps,
  );
  const scopeProjectIds = new Set(scopeProjects.map((project) => project.id));
  const eventsByProject = new Map<string, StageEvent[]>();
  for (const row of stageRows as StageEvent[]) {
    if (!scopeProjectIds.has(row.projectId)) continue;
    const bucket = eventsByProject.get(row.projectId) ?? [];
    bucket.push(row);
    eventsByProject.set(row.projectId, bucket);
  }
  const actsByProject = new Map<string, ActivityRow[]>();
  for (const row of activityRows as ActivityRow[]) {
    if (row.projectId === null || !scopeProjectIds.has(row.projectId)) continue;
    const bucket = actsByProject.get(row.projectId) ?? [];
    bucket.push(row);
    actsByProject.set(row.projectId, bucket);
  }
  const certList = (certRows as CertRow[]).filter(
    (row) => scopeTps === null || row.personnelId === scopeTps,
  );

  /** Angka funnel dan KPI untuk satu periode. */
  function measure(period: Period) {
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
    let pipelineValue = 0;

    for (const project of scopeProjects) {
      const events = (eventsByProject.get(project.id) ?? []).filter((event) =>
        inPeriod(event.date, period),
      );
      const acts = (actsByProject.get(project.id) ?? []).filter((act) =>
        inPeriod(act.date, period),
      );
      const handled =
        period.start === null ||
        events.length > 0 ||
        acts.length > 0 ||
        createdInPeriod(project.createdAt, period);
      const owner = ownerOf(project.ownerId);
      for (const stage of new Set(events.map((event) => event.stage))) {
        owner.stages[stage] += 1;
        totals.stages[stage] += 1;
      }
      if (!handled) continue;
      owner.projectsHandled += 1;
      totals.projectsHandled += 1;
      if (project.productCount >= 2) bundle += 1;
      if (!project.isClosed) {
        pipelineCount += 1;
        pipelineValue += project.dealValueIdr;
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
      pipeline_value_idr: pipelineValue,
      win_rate: won + lost > 0 ? won / (won + lost) : null,
    };
    return { kpi, totals, owners };
  }

  const period = parsePeriod(query.month);
  const current = measure(period);

  // Personnel di tabel: staff aktif, ditambah personnel nonaktif yang punya data di periode.
  const hasDataInPeriod = (personnelId: string) =>
    (current.owners.get(personnelId)?.projectsHandled ?? 0) > 0 ||
    certList.some(
      (row) => row.personnelId === personnelId && inPeriod(row.date, period),
    ) ||
    (activityRows as ActivityRow[]).some(
      (row) => row.personnelId === personnelId && inPeriod(row.date, period),
    );
  const tablePeople = [...personById.values()]
    .filter((row) => scopeTps === null || row.id === scopeTps)
    .filter(
      (row) =>
        (row.role === "staff" && row.active) ||
        (!row.active && hasDataInPeriod(row.id)),
    )
    .sort((a, b) => a.shortName.localeCompare(b.shortName, "id"));

  const breakdownRows: ReportBreakdownRow[] = tablePeople.map((row) => {
    const measured = current.owners.get(row.id);
    return {
      personnel: toPersonnel(row),
      projects_handled: measured?.projectsHandled ?? 0,
      stages: measured?.stages ?? emptyStageCounts(),
    };
  });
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
  for (const act of activityRows as ActivityRow[]) {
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
    return countCerts(toPersonnel(row), mine);
  });
  const certTotal = sumCertRows(certRecapRows, {
    id: "total",
    short_name: "TOTAL",
    full_name: "TOTAL",
    active: true,
  });

  // Perlu perhatian: kondisi saat ini, tidak dibatasi periode.
  // Last Update = tanggal stage/aktivitas paling baru. Fallback tanggal dibuat hanya
  // jika project belum punya stage maupun aktivitas.
  const lastUpdateOf = (project: ProjectRow): IsoDate => {
    const dates = [
      ...(eventsByProject.get(project.id) ?? []).map((event) => event.date),
      ...(actsByProject.get(project.id) ?? []).map((act) => act.date),
    ];
    if (dates.length === 0) {
      return todayJakarta(project.createdAt);
    }
    // Tanggal berformat YYYY-MM-DD, jadi urutan leksikografis sama dengan urutan tanggal.
    const sorted = [...dates].sort();
    return sorted[sorted.length - 1] ?? today;
  };
  const attentionProject = (
    project: ProjectRow,
    days: number,
  ): ReportAttentionProject => ({
    id: project.id,
    customer_name: project.customerName,
    owner_short_name: personById.get(project.ownerId)?.shortName ?? "",
    days,
  });
  const stale: ReportAttentionProject[] = [];
  const pocTooLong: ReportAttentionProject[] = [];
  for (const project of scopeProjects) {
    const since = daysSinceUpdate(lastUpdateOf(project), today);
    if (
      isStale(
        { isClosed: project.isClosed, daysSinceUpdate: since },
        settings.stale_days,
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
        settings.poc_warn_days,
      ) &&
      poc !== null
    ) {
      pocTooLong.push(attentionProject(project, poc));
    }
  }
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
    previousLabel = previousMonth(query.month);
    previous = measure(parsePeriod(previousLabel));
  }

  return {
    month: period.label,
    previous_month: previousLabel,
    kpi: current.kpi,
    kpi_delta: previous ? diffKpi(current.kpi, previous.kpi) : null,
    funnel: STAGES.map((stage) => ({
      stage: stage.key,
      label: stage.label,
      count: current.totals.stages[stage.key],
    })),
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

function countCerts(person: ReportPersonnel, mine: CertRow[]): ReportCertRow {
  const row: ReportCertRow = {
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
    win_rate:
      current.win_rate !== null && previous.win_rate !== null
        ? current.win_rate - previous.win_rate
        : null,
  };
}
