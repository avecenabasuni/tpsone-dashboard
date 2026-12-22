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
export const AUTOMATION_JOBS = ["reminders", "digest"] as const;
export type AutomationJob = (typeof AUTOMATION_JOBS)[number];

export const notificationListQuerySchema = z.object({
  tab: z.enum(NOTIFICATION_TABS).optional(),
  /** Kursor `next` dari halaman sebelumnya. */
  before: z.string().optional(),
});

export const notificationReadSchema = z.union([
  z.object({ ids: z.array(z.string()).min(1).max(100) }),
  z.object({ all: z.literal(true) }),
]);

export const notificationSnoozeSchema = z.object({
  days: z.literal(SNOOZE_DAYS),
});

export const notificationPreferencesSchema = z.object({
  muted: z.array(z.enum(NOTIFICATION_KINDS)),
});

export const automationUpdateSchema = z.object({
  escalate_days: z
    .number({ error: "Isi 1 sampai 90 hari." })
    .int({ error: "Isi 1 sampai 90 hari." })
    .min(1, { error: "Isi 1 sampai 90 hari." })
    .max(ESCALATE_DAYS_MAX, { error: "Isi 1 sampai 90 hari." }),
});
export type AutomationUpdateInput = z.infer<typeof automationUpdateSchema>;

export const automationRunSchema = z.object({ job: z.enum(AUTOMATION_JOBS) });
