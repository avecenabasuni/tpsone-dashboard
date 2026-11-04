// Konfigurasi Better Auth untuk login Google @berca.co.id.
//
// `createAuth(env)` dipanggil per request supaya binding Workers (D1) dan
// secret (dari `.dev.vars` lokal atau `wrangler secret` produksi) selalu
// terbaca dari `env`. Secret tidak pernah di-hardcode di sini.
//
// Allowlist personnel (database hooks) dan middleware session dikerjakan di
// task berikutnya; file ini hanya menyiapkan konfigurasi dasar Better Auth
// beserta Google provider.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb, schema } from "./db/client";

/**
 * Daftar origin tepercaya untuk CSRF/callback Better Auth. Selalu menyertakan
 * origin produksi, ditambah origin dari `BETTER_AUTH_URL` (biasanya origin dev
 * lokal, misalnya `http://localhost:5173`).
 */
function buildTrustedOrigins(baseUrl: string): string[] {
  const origins = new Set<string>(["https://tpsone-dashboard.rroihans.id"]);

  try {
    origins.add(new URL(baseUrl).origin);
  } catch {
    // `BETTER_AUTH_URL` belum di-set atau tidak valid: cukup pakai origin
    // produksi. Better Auth akan memvalidasi callback terhadap daftar ini.
  }

  return [...origins];
}

export function createAuth(env: Env) {
  const db = getDb(env);
  const baseURL = env.BETTER_AUTH_URL;

  return betterAuth({
    // `BETTER_AUTH_SECRET` dipakai untuk menandatangani session dan mengenkripsi
    // token OAuth. Dibaca dari env; tidak pernah di-commit.
    secret: env.BETTER_AUTH_SECRET,
    // `baseURL` menentukan origin callback. Lokal: http://localhost:5173,
    // produksi: https://tpsone-dashboard.rroihans.id (dari BETTER_AUTH_URL).
    baseURL,
    // Handler di-mount di Hono dengan basePath `/api`, lalu `/auth/*`, jadi
    // endpoint Better Auth berada di bawah `/api/auth`.
    basePath: "/api/auth",
    trustedOrigins: buildTrustedOrigins(baseURL),
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema,
    }),
    account: {
      // Enkripsi access/refresh token Google at-rest memakai BETTER_AUTH_SECRET.
      // Token hanya didekripsi di server saat memanggil Google API.
      encryptOAuthTokens: true,
    },
    session: {
      // Cache session di cookie 5 menit untuk mengurangi query D1. Middleware
      // `withSession` (task berikutnya) tetap memuat personnel setiap request
      // sehingga penonaktifan user langsung berlaku.
      cookieCache: {
        enabled: true,
        maxAge: 5 * 60,
      },
    },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        // `hd` dikirim sebagai hint ke Google dan juga ditegakkan terhadap klaim
        // `hd` id token di server, sehingga hanya akun @berca.co.id yang lolos.
        hd: "berca.co.id",
        // Selalu tampilkan pemilih akun Google saat login.
        prompt: "select_account",
        // Scope login minimal. Scope read-only Gmail/Calendar ditambahkan nanti
        // saat connect (linkSocial) di task Google Workspace.
        scope: ["openid", "email", "profile"],
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
