// Token Google Workspace.
//
// Status koneksi diturunkan dari baris `account` (provider `google`) milik
// user, tanpa kolom atau tabel baru:
//   - tidak ada baris, atau scope tidak memuat kedua scope Workspace → not_connected
//   - scope lengkap tetapi refresh_token null                        → reconnect_required
//   - selain itu                                                     → connected
//
// Token diambil lewat `auth.api.getAccessToken` (auto-refresh, dekripsi).
// Token tidak pernah dicatat ke log.
import { and, eq } from "drizzle-orm";
import {
  GOOGLE_WORKSPACE_SCOPES,
  type GoogleStatus,
} from "../../shared/google";
import { type Db, schema } from "../db/client";

export type GoogleTokenResult =
  | { ok: true; accessToken: string }
  | { ok: false; code: "google_not_connected" | "google_reconnect_required" };

type AccountScopeRow = {
  id: string;
  scope: string | null;
  refreshToken: string | null;
};

export function deriveGoogleStatus(
  row: Pick<AccountScopeRow, "scope" | "refreshToken"> | null,
): GoogleStatus {
  if (!row?.scope) return "not_connected";
  const granted = new Set(row.scope.split(/[,\s]+/).filter(Boolean));
  const complete = GOOGLE_WORKSPACE_SCOPES.every((s) => granted.has(s));
  if (!complete) return "not_connected";
  if (!row.refreshToken) return "reconnect_required";
  return "connected";
}

async function readAccountRow(
  db: Db,
  userId: string,
): Promise<AccountScopeRow | null> {
  const rows = await db
    .select({
      id: schema.account.id,
      scope: schema.account.scope,
      refreshToken: schema.account.refreshToken,
    })
    .from(schema.account)
    .where(
      and(
        eq(schema.account.userId, userId),
        eq(schema.account.providerId, "google"),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function readGoogleStatus(
  db: Db,
  userId: string,
): Promise<GoogleStatus> {
  return deriveGoogleStatus(await readAccountRow(db, userId));
}

/**
 * Kosongkan token supaya status menjadi `reconnect_required` sampai user
 * menghubungkan ulang.
 */
export async function markGoogleReconnectRequired(
  db: Db,
  userId: string,
): Promise<void> {
  await db
    .update(schema.account)
    .set({
      accessToken: null,
      refreshToken: null,
      accessTokenExpiresAt: null,
    })
    .where(
      and(
        eq(schema.account.userId, userId),
        eq(schema.account.providerId, "google"),
      ),
    );
}

function apiErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const body = (error as { body?: unknown }).body;
  if (typeof body !== "object" || body === null) return null;
  const code = (body as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

export async function getGoogleAccessToken(
  env: Env,
  db: Db,
  userId: string,
): Promise<GoogleTokenResult> {
  // better-auth 1.7.x memilih akun lewat id baris `account`, bukan providerId.
  const row = await readAccountRow(db, userId);
  const status = deriveGoogleStatus(row);
  if (!row || status === "not_connected") {
    return { ok: false, code: "google_not_connected" };
  }
  if (status === "reconnect_required") {
    return { ok: false, code: "google_reconnect_required" };
  }

  // Impor dinamis: graf better-auth hanya dimuat saat benar-benar dipakai.
  const { createAuth } = await import("../auth");
  const auth = createAuth(env);
  // `asResponse: true` mengembalikan Response (400 + body `{ code }` saat gagal)
  // alih-alih melempar APIError ke pemanggil. Di runtime Workers, Better Auth
  // tetap melaporkan satu unhandled rejection internal saat refresh gagal,
  // karena itu `vitest.config.ts` mengabaikan error persis itu.
  const response = await auth.api.getAccessToken({
    body: { accountId: row.id, userId },
    asResponse: true,
  });
  if (!response.ok) {
    const code = await response
      .json()
      .then((body: unknown) => apiErrorCode({ body }))
      .catch(() => null);
    if (code === "ACCOUNT_NOT_FOUND") {
      return { ok: false, code: "google_not_connected" };
    }
    // FAILED_TO_GET_ACCESS_TOKEN: refresh gagal (invalid_grant, token dicabut).
    await markGoogleReconnectRequired(db, userId);
    return { ok: false, code: "google_reconnect_required" };
  }
  const data = (await response.json()) as { accessToken?: string };
  if (!data.accessToken) {
    await markGoogleReconnectRequired(db, userId);
    return { ok: false, code: "google_reconnect_required" };
  }
  return { ok: true, accessToken: data.accessToken };
}
