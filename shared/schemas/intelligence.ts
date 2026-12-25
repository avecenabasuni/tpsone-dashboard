import { z } from "zod";
import { isoDateSchema } from "./common";

export const updateKinds = {
  update: "Perkembangan",
  decision: "Keputusan",
  milestone: "Milestone",
  dependency: "Dependensi",
  action: "Tindak lanjut",
  blocker: "Kendala",
  resolution: "Penyelesaian",
  activity: "Aktivitas",
  funnel_status: "Status funnel",
  stage: "Stage teknis",
} as const;

export const updateSources = {
  manual: "Manual",
  whatsapp: "WhatsApp",
  gmail: "Gmail",
  calendar: "Calendar",
} as const;

export const updateStatuses = {
  pending: "Menunggu",
  applied: "Diterapkan",
  conflict: "Konflik",
  rejected: "Ditolak",
  dismissed: "Diabaikan",
  noop: "Tanpa perubahan",
} as const;

const id = z.string().min(1).max(64);
export const intelligenceQuery = z.object({
  project_id: id.optional(),
  projects_only: z.literal("1").optional(),
  status: z.string().optional(),
  source: z.string().optional(),
  kind: z.string().optional(),
  limit: z.string().optional(),
  offset: z.string().optional(),
  record_offset: z.string().optional(),
});
const recordFields = z.object({
  summary: z.string().trim().min(1).max(2000),
  assignee: z.string().trim().max(120).nullable(),
  deadline: isoDateSchema.nullable(),
  deadline_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullish(),
});
export const draftFields = recordFields.extend({
  kind: z.enum(Object.keys(updateKinds) as (keyof typeof updateKinds)[]),
  value: z.string().nullable(),
});
export const manualUpdate = draftFields.extend({
  tenant_id: id,
  project_id: id,
});
export const reviewUpdate = draftFields.partial().extend({
  action: z.enum([
    "edit",
    "approve",
    "reject",
    "dismiss",
    "rebase",
    "reconcile",
  ]),
  version: z.number().int(),
  confirmed: z.boolean().optional(),
  change_closed: z.boolean().optional(),
  funnel_revision: z.number().int().optional(),
  decision: z.enum(["attach", "reopen", "new"]).optional(),
  related_id: id.optional(),
  related_version: z.number().int().optional(),
  type_id: id.optional(),
  personnel_id: id.optional(),
  contribution_team: id.optional(),
  remember_sender: z.boolean().optional(),
});
export const editRecord = recordFields.extend({
  status: z.enum(["open", "resolved", "accepted"]),
  version: z.number().int(),
});

export const gatewayAction = z.object({
  action: z.enum(["connect", "status", "groups"]),
  account: z.string().optional(),
});
export type GatewayView = {
  status: string;
  qr?: string;
  account?: string;
  suffix?: string;
  linked?: boolean;
  mismatch?: boolean;
  groups?: { id: string; name: string }[];
};
export const whatsappAction = z.object({
  account: z.string().optional(),
  tenant_id: id,
  action: z.enum([
    "enable",
    "disable",
    "disconnect",
    "map",
    "unmap",
    "purge",
    "retry",
    "configure",
    "routines",
  ]),
  mode: z.enum(["shadow", "assisted"]).optional(),
  interval_minutes: z.number().int().min(15).max(30).optional(),
  window_minutes: z.number().int().min(5).max(120).optional(),
  confirmed: z.boolean().optional(),
  owner_id: id.optional(),
  routines: z
    .array(z.object({ kind: z.string(), summary: z.string() }))
    .optional(),
  sender: z.string().optional(),
  group_id: z.string().endsWith("@g.us").optional(),
  project_id: id.optional(),
});
export const whatsappMessages = z
  .array(
    z
      .object({
        id: z.string().trim().min(1).max(200),
        revision: z.number().int().nonnegative().optional(),
        withdrawn: z.literal(false).optional(),
        sender: z.string().trim().min(1).max(120),
        body: z.string().trim().min(1).max(4000),
        occurred_at: z.number().int().positive(),
      })
      .strict()
      .or(
        z
          .object({
            id: z.string().trim().min(1).max(200),
            occurred_at: z.number().int().positive(),
            withdrawn: z.literal(true),
            revision: z.number().int().positive(),
          })
          .strict(),
      ),
  )
  .min(1)
  .max(100);
export const whatsappImport = z.object({
  tenant_id: id,
  group_id: z.string().endsWith("@g.us"),
  approved: z.literal(true),
  messages: whatsappMessages,
});
export const googleExtraction = z.object({ version: z.number().int() });

export type DraftFields = z.infer<typeof draftFields>;
export type ReviewUpdate = z.infer<typeof reviewUpdate>;
export type WhatsAppAction = z.infer<typeof whatsappAction>;
export type ProjectOption = {
  origin?: boolean;
  customer?: string;
  products?: string[] | null;
  id: string;
  tenant_id: string;
  label: string;
  can_edit: boolean;
};
type Snapshot = {
  customer_id?: string;
  decision_at?: number;
  funnel_revision: number;
  funnel_status: string;
  current_stage: string | null;
};
type BaseUpdate = {
  id: string;
  tenant_id: string;
  project_id: string;
  source: keyof typeof updateSources;
  version: number;
};
type Contributor = { personnel_id: string; tenant_id: string; label: string };
export type Proposal = BaseUpdate &
  DraftFields & {
    status: keyof typeof updateStatuses;
    created_at: number;
    reported_contributor?: string | null;
    speaker?: Contributor | null;
    suggested?: Contributor | null;
    contributors?: Contributor[];
    remember_allowed?: boolean;
    sender_conflict?: boolean;
    processing_mode: "shadow" | "assisted" | null;
    automatic: boolean;
    classification: string | null;
    review_reason: string | null;
    policy_revision: number | null;
    batch_id: string | null;
    result_id: string | null;
    approved_at: number | null;
    related:
      | {
          unlinked?: boolean;
          id: string;
          version: number;
          summary: string;
          status?: string;
          date?: string;
          assignee?: string;
          deadline?: string;
          deadline_time?: string | null;
        }[]
      | null;
    conflict_code: string | null;
    reconciliation: boolean;
    evidence: {
      ingested_at: number;
      event_id: string;
      revision: number;
      sender: string | null;
      body: string | null;
      occurred_at: number;
    }[];
    baseline: Snapshot;
    current: Snapshot;
    reason: string | null;
  };
export type ProjectRecord = BaseUpdate &
  Omit<DraftFields, "value"> & {
    automatic?: boolean;
    status: "open" | "resolved" | "accepted";
    updated_at: number;
  };
export type IntelligenceView = {
  daily?: {
    date: string;
    activities: number;
    progress: number;
    new_blockers: number;
    resolved_blockers: number;
    outstanding_actions: number;
    pending_reviews: number;
    deadlines: {
      id: string;
      summary: string;
      deadline: string;
      deadline_time?: string | null;
    }[];
  } | null;
  items: Proposal[];
  has_more?: boolean;
  open_records?: ProjectRecord[];
  timeline_records?: ProjectRecord[];
  records_has_more?: boolean;
  pending_count?: number;
  latest_activity_at?: number | null;
  latest_record_at?: number | null;
  records: ProjectRecord[];
  projects: ProjectOption[];
};
export type WhatsAppConnection = {
  mode: "disabled" | "shadow" | "assisted";
  interval_minutes: number;
  window_minutes: number;
  tenant_id: string;
  status: "enabled" | "disabled" | "disconnected";
  gateway_state: string | null;
  gateway_at: number | null;
  last_event_at: number | null;
  last_error: string | null;
  gap_since: number | null;
  failed: number;
  queued: number;
  groups: {
    tenant_id?: string;
    group_id: string;
    project_id: string;
    enabled: boolean;
    owner_id: string;
    routine_owner: string | null;
    sender: string | null;
    routines: { kind: string; summary: string }[];
  }[];
};
export type WhatsAppView = {
  managed?: boolean;
  available: boolean;
  live: boolean;
  connections: WhatsAppConnection[];
};
