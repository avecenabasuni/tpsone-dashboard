// Service settings aplikasi (ambang aging).
//
// - Baca: semua pengguna login.
// - Ubah: hanya admin (`canManageSettings`).
// - Setiap perubahan menulis `app_settings` dan `audit_log` dalam satu `db.batch()`.
// - `loadSettings` dipakai juga oleh perhitungan aging, sehingga ambang selalu
//   dibaca dari database dan tidak perlu deploy ulang.
import { inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SettingsUpdateInput } from "../../shared/schemas/settings";
import type { SettingsView } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { AppError } from "../errors";
import { canManageSettings } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { appSettings } = schema;

type SettingKey = keyof SettingsView;

/** Nilai default bila baris belum ada (seed di migrasi 0003 mengisi keduanya). */
export const SETTINGS_DEFAULTS: SettingsView = {
  stale_days: 14,
  poc_warn_days: 30,
};

const SETTING_KEYS = Object.keys(SETTINGS_DEFAULTS) as SettingKey[];

/** Membaca ambang dari `app_settings`. Nilai rusak jatuh ke default. */
export async function loadSettings(db: Db): Promise<SettingsView> {
  const rows = await db
    .select({ key: appSettings.key, valueJson: appSettings.valueJson })
    .from(appSettings)
    .where(inArray(appSettings.key, SETTING_KEYS));

  const result: SettingsView = { ...SETTINGS_DEFAULTS };
  for (const row of rows) {
    const key = row.key as SettingKey;
    try {
      const parsed: unknown = JSON.parse(row.valueJson);
      if (typeof parsed === "number" && Number.isInteger(parsed)) {
        result[key] = parsed;
      }
    } catch {
      // Biarkan default bila JSON tidak valid.
    }
  }
  return result;
}

export async function getSettings(ctx: ServiceCtx): Promise<SettingsView> {
  return loadSettings(ctx.db);
}

export async function updateSettings(
  ctx: ServiceCtx,
  patch: SettingsUpdateInput,
): Promise<SettingsView> {
  if (!canManageSettings(ctx.actor)) {
    throw new AppError(
      "forbidden",
      "Hanya admin yang dapat mengubah settings.",
    );
  }

  const current = await loadSettings(ctx.db);
  const changed = SETTING_KEYS.filter(
    (key) => patch[key] !== undefined && patch[key] !== current[key],
  );
  if (changed.length === 0) {
    return current;
  }

  const writes: BatchItem<"sqlite">[] = changed.flatMap((key) => {
    const value = patch[key] as number;
    return [
      ctx.db
        .insert(appSettings)
        .values({
          key,
          valueJson: JSON.stringify(value),
          updatedAt: ctx.now,
          updatedBy: ctx.actor.personnelId,
        })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: {
            valueJson: JSON.stringify(value),
            updatedAt: ctx.now,
            updatedBy: ctx.actor.personnelId,
          },
        }),
      auditStatement(ctx, "app_settings", key, "update", {
        before: { value: current[key] },
        after: { value },
      }),
    ];
  });

  const [first, ...rest] = writes;
  if (!first) {
    return current;
  }
  await ctx.db.batch([first, ...rest]);
  return loadSettings(ctx.db);
}
