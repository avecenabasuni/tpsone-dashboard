// Tool AI untuk membaca database. Semua tool memanggil service yang sama
// dengan dashboard (source = "ai"), jadi angkanya identik. Tool tidak
// mengakses DB langsung.
import { tool } from "ai";
import { z } from "zod";
import { STAGE_KEYS } from "../../../shared/stages";
import { listActivities } from "../../services/activities";
import { listExpiringCertifications } from "../../services/certifications";
import type { ServiceCtx } from "../../services/context";
import { listProducts } from "../../services/products";
import { getProject, listProjects } from "../../services/projects";
import { reportSummary } from "../../services/reports";
import type { TeamPerson } from "../../services/team";
import { DB_BUDGET_EXHAUSTED_MESSAGE, TurnBudget } from "../budget";
import { runTool, toolFailure } from "./result";

const SEARCH_LIMIT_MAX = 20;
const ACTIVITY_LIMIT = 10;
const CERT_LIMIT = 20;

/**
 * Query D1 terburuk per panggilan tool (satu `batch()` = 1), dipesan dari
 * `TurnBudget` sebelum tool berjalan.
 * - search_projects: produk, settings, count, daftar, produk project.
 * - get_project: project, produk, settings, stage, aktivitas (maks 200),
 *   evidence (2 potongan @100 id).
 * - funnel_summary: settings + satu batch laporan.
 * - cert_summary: funnel_summary + sertifikasi segera expired.
 */
const DB_QUERY_COST = {
  search_projects: 5,
  get_project: 7,
  funnel_summary: 2,
  cert_summary: 3,
} as const;

type DbToolName = keyof typeof DB_QUERY_COST;

export type DbToolOptions = { requestId?: string; budget?: TurnBudget };

function findByEmail(
  team: TeamPerson[],
  email: string,
): TeamPerson | undefined {
  const lower = email.trim().toLowerCase();
  return team.find((person) => person.email === lower);
}

const MONTH_PATTERN = /^(all|\d{4}-(0[1-9]|1[0-2]))$/i;

function normalizeMonth(value: string | undefined): string {
  const month = value?.trim() ?? "all";
  return month.toLowerCase() === "all" ? "ALL" : month;
}

const monthSchema = z
  .string()
  .regex(MONTH_PATTERN, { error: "month harus 'all' atau YYYY-MM." });

export function createDbTools(
  ctx: ServiceCtx,
  team: TeamPerson[],
  options: DbToolOptions = {},
) {
  const budget = options.budget ?? new TurnBudget();
  const run = <T extends object>(
    name: DbToolName,
    fn: () => Promise<T | ReturnType<typeof toolFailure>>,
  ) =>
    runTool(name, options.requestId, async () => {
      if (!budget.tryDb(DB_QUERY_COST[name])) {
        return toolFailure("budget_exhausted", DB_BUDGET_EXHAUSTED_MESSAGE);
      }
      return fn();
    });

  return {
    search_projects: tool({
      description:
        "Cari project di funnel. Filter opsional: kata kunci customer, email TPS, nama produk, stage saat ini, dan status (open, closed, all, atau needs_update = 'Perlu diupdate': project open yang Days Since Update-nya melewati ambang settings, sama dengan filter di halaman Funnel).",
      inputSchema: z.object({
        q: z.string().max(200).optional(),
        tps_email: z.string().max(200).optional(),
        product: z.string().max(100).optional(),
        stage: z.enum(STAGE_KEYS).optional(),
        status: z
          .enum(["open", "closed", "all", "needs_update"])
          .default("open"),
        limit: z.number().int().min(1).max(SEARCH_LIMIT_MAX).default(10),
      }),
      execute: (input) =>
        run("search_projects", async () => {
          let tpsId: string | undefined;
          if (input.tps_email) {
            const person = findByEmail(team, input.tps_email);
            if (!person) {
              return toolFailure(
                "not_found",
                `TPS dengan email ${input.tps_email} tidak ditemukan di tim aktif.`,
              );
            }
            tpsId = person.id;
          }
          let productId: string | undefined;
          if (input.product) {
            const wanted = input.product.trim().toLowerCase();
            const product = (
              await listProducts(ctx, { activeOnly: true })
            ).find((p) => p.name.toLowerCase() === wanted);
            if (!product) {
              return toolFailure(
                "not_found",
                `Produk "${input.product}" tidak ditemukan.`,
              );
            }
            productId = product.id;
          }
          const result = await listProjects(ctx, {
            q: input.q,
            tps: tpsId,
            product: productId,
            stage: input.stage,
            status: input.status === "all" ? undefined : input.status,
            // "Perlu diupdate": yang paling lama tidak diupdate lebih dulu,
            // seperti sort Funnel untuk filter yang sama.
            sort:
              input.status === "needs_update" ? "stale_desc" : "updated_desc",
            page: 1,
            page_size: input.limit,
          });
          return {
            total: result.total,
            projects: result.items.map((p) => ({
              id: p.id,
              customer: p.customer.name,
              tps: p.owner.short_name,
              products: p.products.map((product) => product.name),
              current_stage: p.current_stage,
              deal_value_usd: p.deal_value_usd,
              last_update: p.last_update,
              days_since_update: p.days_since_update,
              is_stale: p.is_stale,
              poc_start: p.poc_start,
              poc_end: p.poc_end,
              poc_result: p.poc_result,
            })),
          };
        }),
    }),

    get_project: tool({
      description:
        "Detail satu project: ringkasan, riwayat stage, 10 aktivitas terbaru beserta ringkasan bukti.",
      inputSchema: z.object({ project_id: z.string().min(1).max(64) }),
      execute: ({ project_id }) =>
        run("get_project", async () => {
          const project = await getProject(ctx, project_id);
          const activities = (
            await listActivities(ctx, { project: project_id })
          )
            .sort((a, b) => b.date.localeCompare(a.date))
            .slice(0, ACTIVITY_LIMIT);
          return {
            project: {
              id: project.id,
              customer: project.customer.name,
              tps: project.owner.short_name,
              sales: project.sales_person?.name ?? null,
              sales_division: project.sales_division?.code ?? null,
              products: project.products.map((p) => p.name),
              is_bundle: project.is_bundle,
              deal_value_usd: project.deal_value_usd,
              bant_total: project.bant_total,
              priority: project.priority,
              poc_decision: project.poc_decision,
              poc_start: project.poc_start,
              poc_end: project.poc_end,
              poc_result: project.poc_result,
              aging_poc: project.aging_poc,
              current_stage: project.current_stage,
              is_closed: project.is_closed,
              last_update: project.last_update,
              days_since_update: project.days_since_update,
              notes: project.notes,
              stages: project.stages.map((s) => ({
                stage: s.stage,
                date: s.date,
              })),
            },
            activities: activities.map((a) => ({
              date: a.date,
              type: a.type,
              tps: a.personnel.short_name,
              summary: a.summary,
              source: a.source,
              evidence: a.evidence.map((e) => ({
                kind: e.kind,
                subject: e.subject,
                from_addr: e.from_addr,
                occurred_at: e.occurred_at,
              })),
            })),
          };
        }),
    }),

    funnel_summary: tool({
      description:
        "Ringkasan funnel (KPI, selisih bulan, funnel per stage, breakdown per TPS) untuk satu bulan atau semua periode. Angkanya sama dengan dashboard.",
      inputSchema: z.object({
        month: monthSchema.default("all"),
        tps_email: z.string().max(200).optional(),
      }),
      execute: (input) =>
        run("funnel_summary", async () => {
          let tps: string | undefined;
          if (input.tps_email) {
            const person = findByEmail(team, input.tps_email);
            if (!person) {
              return toolFailure(
                "not_found",
                `TPS dengan email ${input.tps_email} tidak ditemukan di tim aktif.`,
              );
            }
            tps = person.id;
          }
          const summary = await reportSummary(ctx, {
            month: normalizeMonth(input.month),
            tps,
          });
          return {
            month: summary.month,
            kpi: summary.kpi,
            kpi_delta: summary.kpi_delta,
            funnel: summary.funnel,
            breakdown: summary.breakdown,
          };
        }),
    }),

    cert_summary: tool({
      description:
        "Rekap training dan sertifikasi per TPS, ditambah sertifikasi yang segera expired (maks 20).",
      inputSchema: z.object({
        month: monthSchema.default("all"),
        tps_email: z.string().max(200).optional(),
        expiring_within_days: z.number().int().min(1).max(365).default(90),
      }),
      execute: (input) =>
        run("cert_summary", async () => {
          let tps: string | undefined;
          if (input.tps_email) {
            const person = findByEmail(team, input.tps_email);
            if (!person) {
              return toolFailure(
                "not_found",
                `TPS dengan email ${input.tps_email} tidak ditemukan di tim aktif.`,
              );
            }
            tps = person.id;
          }
          const summary = await reportSummary(ctx, {
            month: normalizeMonth(input.month),
            tps,
          });
          const expiring = await listExpiringCertifications(ctx, {
            tpsId: tps,
            withinDays: input.expiring_within_days,
            limit: CERT_LIMIT,
          });
          return {
            cert_recap: summary.cert_recap,
            expiring: expiring.map((c) => ({
              id: c.id,
              tps: c.personnel.short_name,
              name: c.name,
              issuer: c.issuer,
              expiry: c.expiry,
              status: c.status,
            })),
          };
        }),
    }),
  };
}
