// Body endpoint notifikasi dan jadwal otomatis. API Rust tetap memvalidasi
// ulang; schema ini menjaga bentuk kiriman klien.
import { z } from "zod";
import { NOTIFICATION_KINDS } from "../types";

export const NOTIFICATION_TABS = ["inbox", "unread", "snoozed"] as const;
export type NotificationTab = (typeof NOTIFICATION_TABS)[number];

/** `0` menampilkan lagi notifikasi yang ditunda. */
export const SNOOZE_DAYS = [0, 1, 3, 7] as const;
export type SnoozeDays = (typeof SNOOZE_DAYS)[number];

export const ESCALATE_DAYS_MAX = 90;
/** Yang bisa dijalankan admin. Pindai Google hanya berjalan malam hari. */
export const AUTOMATION_JOBS = ["reminders", "digest"] as const;
export type AutomationJob = (typeof AUTOMATION_JOBS)[number];

export const notificationListQuerySchema = z.object({
  tab: z.enum(NOTIFICATION_TABS).optional(),
  /** Kursor `next` dari halaman sebelumnya. */
  before: z.string().optional(),
  sort: z.enum(["priority", "newest"]).optional(),
  priority: z.enum(["urgent", "attention", "info"]).optional(),
});

export const notificationReadSchema = z.union([
  z.object({ ids: z.array(z.string()).min(1).max(100) }),
  z.object({ all: z.literal(true) }),
]);

export const notificationSnoozeSchema = z.object({
  days: z.literal(SNOOZE_DAYS),
});

/** Field email yang tidak dikirim tidak berubah. */
export const notificationPreferencesSchema = z.object({
  muted: z.array(z.enum(NOTIFICATION_KINDS)),
  email_digest: z.boolean().optional(),
  email_reminders: z.boolean().optional(),
});
export type NotificationPreferencesInput = z.infer<
  typeof notificationPreferencesSchema
>;

export const AUTOSCAN_USD_MAX = 100;
const DAYS_HINT = { error: "Isi 1 sampai 90 hari." };
const USD_HINT = { error: "Isi 0 sampai 100 USD." };
export const automationUpdateSchema = z
  .object({
    renewal_days: z.array(z.literal([120, 90, 60, 30])).max(4),
    escalate_days: z
      .number(DAYS_HINT)
      .int(DAYS_HINT)
      .min(1, DAYS_HINT)
      .max(ESCALATE_DAYS_MAX, DAYS_HINT),
    autoscan_daily_usd: z
      .number(USD_HINT)
      .min(0, USD_HINT)
      .max(AUTOSCAN_USD_MAX, USD_HINT),
  })
  .partial()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    error: "Tidak ada perubahan yang dikirim.",
  });
export type AutomationUpdateInput = z.infer<typeof automationUpdateSchema>;

export const automationRunSchema = z.object({ job: z.enum(AUTOMATION_JOBS) });
