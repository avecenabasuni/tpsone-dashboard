// Service settings aplikasi (ambang aging, kurs USD, dan AI).
//
// - Baca: semua pengguna login membaca ambang dan kurs. Bagian AI hanya untuk admin.
// - Ubah: hanya admin (`canManageSettings`).
// - Setiap perubahan menulis `app_settings` dan `audit_log` dalam satu `db.batch()`.
// - `loadSettings` dipakai juga oleh perhitungan aging dan handler chat,
//   sehingga nilai selalu dibaca dari database dan tidak perlu deploy ulang.
import { inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  AI_DAILY_LIMIT_DEFAULT,
  AI_DAILY_LIMIT_MAX,
  AI_DAILY_LIMIT_MIN,
  type SettingsUpdateInput,
  USD_IDR_RATE_DEFAULT,
  USD_IDR_RATE_MAX,
  USD_IDR_RATE_MIN,
} from "../../shared/schemas/settings";
import type { PublicSettingsView, SettingsView } from "../../shared/types";
import { type Db, schema } from "../db/client";
import { AppError } from "../errors";
import { canManageSettings } from "../policy";
import { auditStatement } from "./audit";
import type { ServiceCtx } from "./context";

const { appSettings } = schema;

type SettingKey = keyof SettingsView;

/** Nilai default bila baris belum ada (seed di migrasi 0003 mengisi ambang). */
export const SETTINGS_DEFAULTS: SettingsView = {
  stale_days: 14,
  poc_warn_days: 30,
  usd_idr_rate: USD_IDR_RATE_DEFAULT,
  ai_model: null,
  ai_daily_limit: AI_DAILY_LIMIT_DEFAULT,
  ai_zdr_only: false,
};

const SETTING_KEYS = Object.keys(SETTINGS_DEFAULTS) as SettingKey[];

/** Parser per kunci. Mengembalikan `undefined` bila nilai tidak valid (pakai default). */
const PARSERS: {
  [K in SettingKey]: (raw: unknown) => SettingsView[K] | undefined;
} = {
  stale_days: parseInteger,
  poc_warn_days: parseInteger,
  usd_idr_rate: (raw) => {
    const n = parseInteger(raw);
    return n !== undefined && n >= USD_IDR_RATE_MIN && n <= USD_IDR_RATE_MAX
      ? n
      : undefined;
  },
  ai_model: (raw) =>
    raw === null || (typeof raw === "string" && raw.length > 0)
      ? raw
      : undefined,
  ai_daily_limit: (raw) => {
    const n = parseInteger(raw);
    return n !== undefined && n >= AI_DAILY_LIMIT_MIN && n <= AI_DAILY_LIMIT_MAX
      ? n
      : undefined;
  },
  ai_zdr_only: (raw) => (typeof raw === "boolean" ? raw : undefined),
};

function parseInteger(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isInteger(raw) ? raw : undefined;
}

/** Membaca settings dari `app_settings`. Nilai rusak jatuh ke default. */
export async function loadSettings(db: Db): Promise<SettingsView> {
  const rows = await db
    .select({ key: appSettings.key, valueJson: appSettings.valueJson })
    .from(appSettings)
    .where(inArray(appSettings.key, SETTING_KEYS));

  const result: SettingsView = { ...SETTINGS_DEFAULTS };
  for (const row of rows) {
    const key = row.key as SettingKey;
    try {
      const parsed = PARSERS[key](JSON.parse(row.valueJson));
      if (parsed !== undefined) {
        (result as Record<SettingKey, unknown>)[key] = parsed;
      }
    } catch {
      // Biarkan default bila JSON tidak valid.
    }
  }
  return result;
}

/** Ambang dan kurs, untuk pengguna yang bukan admin. */
export function toPublicSettings(settings: SettingsView): PublicSettingsView {
  return {
    stale_days: settings.stale_days,
    poc_warn_days: settings.poc_warn_days,
    usd_idr_rate: settings.usd_idr_rate,
  };
}

export async function getSettings(
  ctx: ServiceCtx,
): Promise<SettingsView | PublicSettingsView> {
  const settings = await loadSettings(ctx.db);
  return canManageSettings(ctx.actor) ? settings : toPublicSettings(settings);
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
    const value = patch[key] as SettingsView[SettingKey];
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
      auditStatement(ctx, null, "app_settings", key, "update", {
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
