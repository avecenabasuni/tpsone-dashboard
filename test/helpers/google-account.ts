// Seed baris `account` Google dengan token terenkripsi seperti yang ditulis
// Better Auth (`encryptOAuthTokens: true`), untuk test integrasi Google.
import { env } from "cloudflare:workers";
import { symmetricEncrypt } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import {
  CALENDAR_READONLY_SCOPE,
  GMAIL_READONLY_SCOPE,
} from "../../shared/google";
import { getDb, schema } from "../../worker/db/client";

export const LOGIN_SCOPE = "openid,email,profile";
export const FULL_SCOPE = [
  "openid",
  "email",
  "profile",
  GMAIL_READONLY_SCOPE,
  CALENDAR_READONLY_SCOPE,
].join(",");

export type GoogleAccountSeed = {
  scope?: string;
  accessToken?: string | null;
  refreshToken?: string | null;
  /** Epoch ms; default 1 jam dari sekarang. */
  expiresAt?: number | null;
};

export async function seedGoogleAccount(
  userId: string,
  seed: GoogleAccountSeed = {},
): Promise<string> {
  const encrypt = (data: string) =>
    symmetricEncrypt({ key: env.BETTER_AUTH_SECRET, data });
  const accessToken =
    seed.accessToken === undefined ? "ya29.valid" : seed.accessToken;
  const refreshToken =
    seed.refreshToken === undefined ? "1//refresh" : seed.refreshToken;
  const id = crypto.randomUUID();
  await getDb(env)
    .insert(schema.account)
    .values({
      id,
      accountId: `google-${userId}`,
      providerId: "google",
      userId,
      scope: seed.scope ?? FULL_SCOPE,
      accessToken: accessToken === null ? null : await encrypt(accessToken),
      refreshToken: refreshToken === null ? null : await encrypt(refreshToken),
      accessTokenExpiresAt: new Date(
        seed.expiresAt === undefined
          ? Date.now() + 3_600_000
          : (seed.expiresAt ?? 0),
      ),
      updatedAt: new Date(),
    });
  return id;
}

export async function readRefreshToken(userId: string): Promise<string | null> {
  const rows = await getDb(env)
    .select({ refreshToken: schema.account.refreshToken })
    .from(schema.account)
    .where(
      and(
        eq(schema.account.userId, userId),
        eq(schema.account.providerId, "google"),
      ),
    );
  return rows[0]?.refreshToken ?? null;
}
