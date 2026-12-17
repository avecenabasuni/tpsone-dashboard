// Tool AI untuk membaca database. Semua tool memanggil service yang sama
// dengan dashboard (source = "ai"), jadi angkanya identik. Tool tidak
// mengakses DB langsung.
import { tool } from "ai";
import { z } from "zod";
import { daysBetween, todayJakarta } from "../../../shared/dates";
import { STAGE_KEYS } from "../../../shared/stages";
import { listExpiringCertifications } from "../../services/certifications";
import type { ServiceCtx } from "../../services/context";
import { listProducts } from "../../services/products";
import { getProject, listProjects } from "../../services/projects";
import {
  RECENT_CHANGE_ENTITIES,
  summarizeRecentChanges,
} from "../../services/recent-changes";
import { reportSummary } from "../../services/reports";
import type { TeamPerson } from "../../services/team";
import { DB_BUDGET_EXHAUSTED_MESSAGE, TurnBudget } from "../budget";
import { runTool, toolFailure } from "./result";

const SEARCH_LIMIT_MAX = 20;
const CERT_LIMIT = 20;
const RECENT_CHANGES_MAX_DAYS = 31;
const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Query D1 terburuk per panggilan tool (satu `batch()` = 1), dipesan dari
 * `TurnBudget` sebelum tool berjalan.
 * - search_projects: produk, settings, count, daftar, produk project.
 * - get_project: project, produk, settings, stage.
 * - funnel_summary: settings + satu batch laporan.
 * - cert_summary: funnel_summary + sertifikasi segera expired.
 * - recent_changes: satu query agregat `audit_log`.
 */
const DB_QUERY_COST = {
  search_projects: 5,
  get_project: 4,
  funnel_summary: 2,
  cert_summary: 3,
  recent_changes: 1,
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

/** Epoch ms → `YYYY-MM-DD HH:mm` Asia/Jakarta (UTC+7 tanpa DST). */
function jakartaDateTime(epochMs: number): string {
  return new Date(epochMs + JAKARTA_OFFSET_MS)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ");
}

type ActionCounts = { create: number; update: number; delete: number };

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
              funnel_status: p.funnel_status,
              origin_team: p.tenant.name,
              // Tim lain yang ikut deal bersama ini (kosong = tidak bersama).
              shared_with: p.divisions
                .filter((division) => !division.is_origin)
                .map((division) => division.tenant.name),
              deal_value: p.deal_value,
              deal_currency: p.deal_currency,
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
        "Detail satu project: ringkasan dan riwayat stage. Aktivitas TPS tidak terhubung ke project.",
      inputSchema: z.object({ project_id: z.string().min(1).max(64) }),
      execute: ({ project_id }) =>
        run("get_project", async () => {
          const project = await getProject(ctx, project_id);
          return {
            project: {
              id: project.id,
              customer: project.customer.name,
              tps: project.owner.short_name,
              sales: project.sales_person?.name ?? null,
              sales_division: project.sales_division?.code ?? null,
              products: project.products.map((p) => p.name),
              is_bundle: project.is_bundle,
              deal_value: project.deal_value,
              deal_currency: project.deal_currency,
              bant_total: project.bant_total,
              priority: project.priority,
              poc_decision: project.poc_decision,
              poc_start: project.poc_start,
              poc_end: project.poc_end,
              poc_result: project.poc_result,
              aging_poc: project.aging_poc,
              current_stage: project.current_stage,
              is_closed: project.is_closed,
              funnel_status: project.funnel_status,
              divisions: project.divisions.map((division) => ({
                team: division.tenant.name,
                division: division.division,
                owner: division.owner.short_name,
                origin: division.is_origin,
              })),
              last_update: project.last_update,
              days_since_update: project.days_since_update,
              notes: project.notes,
              stages: project.stages.map((s) => ({
                stage: s.stage,
                date: s.date,
              })),
            },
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
    recent_changes: tool({
      description:
        "Siapa yang menginput atau mengubah data (project, stage, aktivitas, training/sertifikasi) pada rentang tanggal tertentu, berdasarkan waktu input di audit log. Mengembalikan jumlah perubahan per orang dan daftar anggota tim yang tidak punya perubahan. Pakai ini untuk pertanyaan 'siapa yang sudah/belum input/update hari ini' dalam satu panggilan.",
      inputSchema: z.object({
        from: z.iso
          .date({ error: "from harus tanggal YYYY-MM-DD." })
          .optional(),
        to: z.iso.date({ error: "to harus tanggal YYYY-MM-DD." }).optional(),
        tps_email: z.string().max(200).optional(),
      }),
      execute: (input) =>
        run("recent_changes", async () => {
          const today = todayJakarta(ctx.now);
          const from = input.from ?? today;
          const to = input.to ?? from;
          if (to < from) {
            return toolFailure("validation", "to tidak boleh sebelum from.");
          }
          if (to > today) {
            return toolFailure(
              "validation",
              `Tanggal tidak boleh melewati hari ini (${today}).`,
            );
          }
          if (daysBetween(from, to) + 1 > RECENT_CHANGES_MAX_DAYS) {
            return toolFailure(
              "validation",
              `Rentang maksimal ${RECENT_CHANGES_MAX_DAYS} hari.`,
            );
          }
          let actorId: string | undefined;
          if (input.tps_email) {
            const person = findByEmail(team, input.tps_email);
            if (!person) {
              return toolFailure(
                "not_found",
                `TPS dengan email ${input.tps_email} tidak ditemukan di tim aktif.`,
              );
            }
            actorId = person.id;
          }

          const rows = await summarizeRecentChanges(ctx, { from, to, actorId });
          type Person = {
            tps: string;
            email: string | null;
            total: number;
            via_ai: number;
            last_at: number;
            by_entity: Partial<Record<string, ActionCounts>>;
          };
          const byActor = new Map<string, Person>();
          for (const row of rows) {
            let person = byActor.get(row.actorId);
            if (!person) {
              const member = team.find((m) => m.id === row.actorId);
              person = {
                tps: member?.shortName ?? "(nonaktif)",
                email: member?.email ?? null,
                total: 0,
                via_ai: 0,
                last_at: 0,
                by_entity: {},
              };
              byActor.set(row.actorId, person);
            }
            person.total += row.count;
            if (row.source === "ai") person.via_ai += row.count;
            person.last_at = Math.max(person.last_at, row.lastAt);
            const counts = person.by_entity[row.entity] ?? {
              create: 0,
              update: 0,
              delete: 0,
            };
            person.by_entity[row.entity] = counts;
            // "merge" tidak dipakai entitas ini; dihitung sebagai update.
            const action = row.action === "merge" ? "update" : row.action;
            counts[action] += row.count;
          }

          const people = [...byActor.values()]
            .sort((a, b) => b.last_at - a.last_at)
            .map(({ last_at, ...person }) => ({
              ...person,
              last_change_at: jakartaDateTime(last_at),
            }));
          return {
            from,
            to,
            entities: [...RECENT_CHANGE_ENTITIES],
            people,
            ...(actorId
              ? {}
              : {
                  no_changes: team
                    .filter((m) => !byActor.has(m.id))
                    .map((m) => m.shortName),
                }),
          };
        }),
    }),
  };
}
