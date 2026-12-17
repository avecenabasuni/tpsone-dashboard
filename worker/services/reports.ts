// Service laporan (Management View dan Dashboard Saya).
//
// Semua angka mengikuti Metric Definitions di design.md (disalin ke docs/metrics.md).
// Data Tenant terpilih diambil dengan satu `db.batch()`, lalu dihitung di memori
// oleh `aggregateReport` (report-aggregate.ts). Tools AI memakai fungsi ini juga,
// sehingga angka dashboard dan jawaban AI sama.
//
// Dashboard Saya memakai `tps` = actor dan hanya menghitung Tenant terpilih
// tempat actor menjadi Anggota aktif (MT-11). Management View memakai `tps`
// kosong (semua personnel di Tenant terpilih).
//
// Semua baris dibatasi jangkauan organisasi actor (`inReach`): staff hanya
// dirinya, SPV/manager timnya, GM semua kecuali admin. `tps` di luar
// jangkauan menghasilkan laporan kosong, bukan data orang lain.
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { todayJakarta } from "../../shared/dates";
import { reachIncludes } from "../../shared/org";
import type { ReportSummaryQuery } from "../../shared/schemas/report";
import type { ReportSummary, TenantRef } from "../../shared/types";
import { schema } from "../db/client";
import type { ServiceCtx } from "./context";
import {
  aggregateReport,
  type ReportActivityRow,
  type ReportCertRowInput,
  type ReportMemberRow,
  type ReportPersonRow,
  type ReportProjectRow,
  type ReportStageRow,
} from "./report-aggregate";
import { loadSettings } from "./settings";
import {
  activeMembershipsInSelection,
  inReach,
  inSelectedTenants,
  inVisibleCertOwners,
  projectVisible,
  selectedMemberTenantIds,
  visibleCertOwnerTenants,
} from "./tenant-scope";

const {
  activities,
  certifications,
  customers,
  personnel,
  projectDivisions,
  projectProducts,
  projects,
  projectStages,
} = schema;

/** Ringkasan laporan untuk periode dan (opsional) satu TPS. */
export async function reportSummary(
  ctx: ServiceCtx,
  query: ReportSummaryQuery,
): Promise<ReportSummary> {
  const today = todayJakarta(ctx.now);
  const settings = await loadSettings(ctx.db);
  const scopeTps = query.tps ?? null;

  // Dashboard Saya: hanya Tenant terpilih tempat actor Anggota aktif (MT-11).
  const scopeCtx: ServiceCtx =
    scopeTps !== null && scopeTps === ctx.actor.personnelId
      ? {
          ...ctx,
          tenants: { ...ctx.tenants, selected: selectedMemberTenantIds(ctx) },
        }
      : ctx;

  const [
    projectRows,
    stageRows,
    activityRows,
    certRows,
    personRows,
    members,
    certOwners,
  ] = await ctx.db.batch([
    // Satu baris per (project, divisi) di Pilihan_Tenant dengan owner divisi
    // itu di jangkauan actor: deal bersama dikreditkan ke owner setiap divisi.
    // Divisi asal lebih dulu; total dihitung sekali per project di agregasi.
    ctx.db
      .select({
        id: projects.id,
        tenantId: projectDivisions.tenantId,
        ownerId: projectDivisions.ownerId,
        customerName: customers.name,
        isClosed: projects.isClosed,
        currentStage: projects.currentStage,
        dealValue: projects.dealValue,
        dealCurrency: projects.dealCurrency,
        pocStart: projects.pocStart,
        pocEnd: projects.pocEnd,
        createdAt: projects.createdAt,
        productCount: sql<number>`(SELECT COUNT(*) FROM ${projectProducts} pp WHERE pp.project_id = ${projects.id})`,
      })
      .from(projectDivisions)
      .innerJoin(projects, eq(projects.id, projectDivisions.projectId))
      .innerJoin(customers, eq(customers.id, projects.customerId))
      .where(
        and(
          isNull(projects.deletedAt),
          inSelectedTenants(scopeCtx, projectDivisions.tenantId),
          inReach(ctx, projectDivisions.ownerId),
        ),
      )
      .orderBy(
        projects.id,
        desc(sql`${projectDivisions.tenantId} = ${projects.tenantId}`),
      ),
    ctx.db
      .select({
        projectId: projectStages.projectId,
        stage: projectStages.stage,
        date: projectStages.date,
      })
      .from(projectStages)
      // Stage project bersama dicap divisi asal; ikut terlihat lewat project-nya.
      .where(projectVisible(scopeCtx, projectStages.projectId)),
    ctx.db
      .select({
        tenantId: activities.tenantId,
        personnelId: activities.personnelId,
        date: activities.date,
      })
      .from(activities)
      .where(
        and(
          inSelectedTenants(scopeCtx, activities.tenantId),
          inReach(ctx, activities.personnelId),
        ),
      ),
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
      .from(certifications)
      .where(
        and(
          inVisibleCertOwners(scopeCtx, certifications.personnelId),
          inReach(ctx, certifications.personnelId),
        ),
      ),
    ctx.db
      .select({
        id: personnel.id,
        shortName: personnel.shortName,
        fullName: personnel.fullName,
        active: personnel.active,
        role: personnel.role,
      })
      .from(personnel)
      .where(inReach(ctx, personnel.id)),
    activeMembershipsInSelection(scopeCtx),
    visibleCertOwnerTenants(scopeCtx),
  ]);

  // Nama Tenant dari Tenant_Akses; setiap Tenant terpilih ada di sana.
  const names = new Map(ctx.tenants.access.map((t) => [t.id, t.name]));
  const tenants: TenantRef[] = scopeCtx.tenants.selected.map((id) => ({
    id,
    name: names.get(id) ?? "",
  }));

  return aggregateReport(
    {
      projects: projectRows as ReportProjectRow[],
      stages: stageRows as ReportStageRow[],
      activities: activityRows as ReportActivityRow[],
      certs: certRows as ReportCertRowInput[],
      personnel: personRows as ReportPersonRow[],
      activeMembers: (members as ReportMemberRow[]).filter((member) =>
        reachIncludes(ctx.org.reach, member.personnelId),
      ),
      certOwnerTenants: certOwners as ReportMemberRow[],
    },
    query.month,
    {
      today,
      staleDays: settings.stale_days,
      pocWarnDays: settings.poc_warn_days,
      scopeTps,
      tenants,
      divisions: ctx.tenants.divisions,
    },
  );
}
