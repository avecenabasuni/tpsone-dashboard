// Metadata tool AI untuk panel chat: ikon + kalimat langkah, dan parser
// output/preview yang toleran. Kontrak server bisa belum lengkap, jadi semua
// field di sini opsional dan gagal-parse berarti "tidak ada", bukan error.
import type { ToolUIPart, UIMessage } from "ai";
import {
  BadgeCheck,
  CalendarDays,
  ChartColumn,
  ClipboardPen,
  Clock3,
  FolderOpen,
  FolderPlus,
  ListChecks,
  type LucideIcon,
  Mail,
  MailOpen,
  MessageSquareText,
  PencilLine,
  Search,
  Target,
  TrendingUp,
  Wrench,
} from "lucide-react";
import { z } from "zod";

export function isToolPart(
  part: UIMessage["parts"][number],
): part is ToolUIPart {
  return part.type.startsWith("tool-");
}

export function toolNameOf(part: ToolUIPart): string {
  return part.type.slice("tool-".length);
}

/** Tool tulis yang selalu minta persetujuan. */
export const APPROVAL_TOOLS: ReadonlySet<string> = new Set([
  "add_stage",
  "update_project",
  "create_project",
]);

/** Tool tulis ringan yang jalan langsung, tapi bisa diturunkan ke persetujuan. */
export const AUTO_WRITE_TOOLS: ReadonlySet<string> = new Set([
  "log_activity",
  "add_comment",
]);

type ToolMeta = {
  icon: LucideIcon;
  running: string;
  done: string;
};

const TOOL_META: Record<string, ToolMeta> = {
  search_projects: {
    icon: Search,
    running: "Mencari project…",
    done: "Project dicari",
  },
  get_project: {
    icon: FolderOpen,
    running: "Membuka detail project…",
    done: "Detail project dibuka",
  },
  funnel_summary: {
    icon: TrendingUp,
    running: "Merangkum funnel…",
    done: "Funnel dirangkum",
  },
  target_summary: {
    icon: Target,
    running: "Membandingkan target…",
    done: "Target dibandingkan",
  },
  cert_summary: {
    icon: BadgeCheck,
    running: "Memeriksa sertifikasi…",
    done: "Sertifikasi diperiksa",
  },
  recent_changes: {
    icon: Clock3,
    running: "Melihat perubahan terbaru…",
    done: "Perubahan terbaru dilihat",
  },
  list_activities: {
    icon: ListChecks,
    running: "Melihat aktivitas…",
    done: "Aktivitas dilihat",
  },
  search_email: {
    icon: Mail,
    running: "Mencari email…",
    done: "Email dicari",
  },
  read_email: {
    icon: MailOpen,
    running: "Membaca email…",
    done: "Email dibaca",
  },
  list_events: {
    icon: CalendarDays,
    running: "Membaca kalender…",
    done: "Kalender dibaca",
  },
  show_chart: {
    icon: ChartColumn,
    running: "Menyiapkan grafik…",
    done: "Grafik disiapkan",
  },
  show_steps: {
    icon: ListChecks,
    running: "Menyusun langkah…",
    done: "Langkah disusun",
  },
  add_stage: {
    icon: PencilLine,
    running: "Menyiapkan perubahan…",
    done: "Perubahan disiapkan",
  },
  update_project: {
    icon: PencilLine,
    running: "Menyiapkan perubahan…",
    done: "Perubahan disiapkan",
  },
  create_project: {
    icon: FolderPlus,
    running: "Menyiapkan deal baru…",
    done: "Deal baru disiapkan",
  },
  log_activity: {
    icon: ClipboardPen,
    running: "Mencatat aktivitas…",
    done: "Aktivitas dicatat",
  },
  add_comment: {
    icon: MessageSquareText,
    running: "Menambah komentar…",
    done: "Komentar ditambahkan",
  },
};

export function toolMeta(name: string): ToolMeta {
  const known = TOOL_META[name];
  if (known) return known;
  const readable = name.replaceAll("_", " ");
  return { icon: Wrench, running: `Menjalankan ${readable}…`, done: readable };
}

const receiptSchema = z.object({
  title: z.string(),
  detail: z.string().nullish(),
  project_id: z.string().nullish(),
});

export type Receipt = z.infer<typeof receiptSchema>;

const outputSchema = z.object({
  ok: z.boolean().optional(),
  code: z.string().optional(),
  message: z.string().optional(),
  receipt: receiptSchema.optional().catch(undefined),
  project_id: z.string().nullish().catch(undefined),
});

export type ToolOutcome = z.infer<typeof outputSchema>;

/** Hasil tool yang berhasil di-parse, atau null bila bentuknya tidak dikenali. */
export function parseOutcome(output: unknown): ToolOutcome | null {
  const parsed = outputSchema.safeParse(output);
  return parsed.success ? parsed.data : null;
}

const BUDGET_MESSAGES: Record<string, string> = {
  budget_exhausted: "Kuota AI habis untuk periode ini.",
  write_budget_exhausted: "Batas aksi tulis AI sudah tercapai.",
};

/** Pesan gagal untuk pengguna: pesan server, lalu pesan kode, lalu default. */
export function failureText(outcome: ToolOutcome | null, fallback: string) {
  if (outcome?.message) return outcome.message;
  if (outcome?.code && BUDGET_MESSAGES[outcome.code]) {
    return BUDGET_MESSAGES[outcome.code];
  }
  return fallback;
}

const changeSchema = z.object({
  field: z.string().optional(),
  label: z.string(),
  before: z.unknown().optional(),
  after: z.unknown().optional(),
});

const fieldSchema = z.object({
  label: z.string(),
  value: z.unknown().optional(),
});

const previewSchema = z.object({
  title: z.string().optional().catch(undefined),
  project_id: z.string().optional().catch(undefined),
  customer: z.string().optional().catch(undefined),
  changes: z.array(changeSchema).optional().catch(undefined),
  fields: z.array(fieldSchema).optional().catch(undefined),
});

export type Preview = z.infer<typeof previewSchema>;

/** `input.preview` dari server; null bila tidak ada atau bentuknya salah. */
export function parsePreview(input: unknown): Preview | null {
  if (typeof input !== "object" || input === null) return null;
  const raw = (input as { preview?: unknown }).preview;
  if (raw === undefined) return null;
  const parsed = previewSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const MAX_VALUE_CHARS = 240;
const numberFormat = new Intl.NumberFormat("id-ID");

/** Nilai preview sebagai teks aman (selalu dirender sebagai teks biasa). */
export function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string") return clip(value);
  if (typeof value === "number") return numberFormat.format(value);
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  try {
    return clip(JSON.stringify(value));
  } catch {
    return "—";
  }
}

function clip(text: string): string {
  return text.length > MAX_VALUE_CHARS
    ? `${text.slice(0, MAX_VALUE_CHARS)}…`
    : text;
}

/** `project_id` dari input tool, bila ada. */
export function projectIdOfInput(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  const id = (input as { project_id?: unknown }).project_id;
  return typeof id === "string" && id ? id : undefined;
}
