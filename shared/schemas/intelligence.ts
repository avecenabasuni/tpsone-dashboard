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
});
const recordFields = z.object({
  summary: z.string().trim().min(1).max(2000),
  assignee: z.string().trim().max(120).nullable(),
  deadline: isoDateSchema.nullable(),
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
  action: z.enum(["edit", "approve", "reject", "dismiss", "rebase"]),
  version: z.number().int(),
  confirmed: z.boolean().optional(),
  type_id: id.optional(),
});
export const editRecord = recordFields.extend({
  status: z.enum(["open", "resolved"]),
  version: z.number().int(),
});

export const whatsappAction = z.object({
  tenant_id: id,
  action: z.enum([
    "enable",
    "disable",
    "disconnect",
    "map",
    "unmap",
    "purge",
    "retry",
  ]),
  group_id: z.string().endsWith("@g.us").optional(),
  project_id: id.optional(),
});
export const whatsappMessages = z
  .array(
    z
      .object({
        id: z.string().trim().min(1).max(200),
        sender: z.string().trim().min(1).max(120),
        body: z.string().trim().min(1).max(4000),
        occurred_at: z.number().int().positive(),
      })
      .strict(),
  )
  .min(1)
  .max(100);
export const whatsappImport = z.object({
  tenant_id: id,
  group_id: z.string().endsWith("@g.us"),
  approved: z.literal(true),
  messages: whatsappMessages,
});
export const googleExtraction = z.object({});

export type DraftFields = z.infer<typeof draftFields>;
export type ReviewUpdate = z.infer<typeof reviewUpdate>;
export type WhatsAppAction = z.infer<typeof whatsappAction>;
export type ProjectOption = {
  id: string;
  tenant_id: string;
  label: string;
  can_edit: boolean;
};
type Snapshot = { funnel_status: string; current_stage: string | null };
type BaseUpdate = {
  id: string;
  tenant_id: string;
  project_id: string;
  source: keyof typeof updateSources;
  version: number;
};
export type Proposal = BaseUpdate &
  DraftFields & {
    status: keyof typeof updateStatuses;
    created_at: number;
    evidence: {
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
    status: "open" | "resolved" | "accepted";
    updated_at: number;
  };
export type IntelligenceView = {
  items: Proposal[];
  records: ProjectRecord[];
  projects: ProjectOption[];
};
export type WhatsAppConnection = {
  tenant_id: string;
  status: "enabled" | "disabled" | "disconnected";
  gateway_state: string | null;
  gateway_at: number | null;
  last_event_at: number | null;
  last_error: string | null;
  gap_since: number | null;
  failed: number;
  queued: number;
  groups: { group_id: string; project_id: string; enabled: boolean }[];
};
export type WhatsAppView = {
  available: boolean;
  live: boolean;
  connections: WhatsAppConnection[];
};
