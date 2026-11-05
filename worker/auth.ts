// Konfigurasi Better Auth untuk login Google @berca.co.id.
//
// `createAuth(env)` dipanggil per request supaya binding Workers (D1) dan
// secret (dari `.dev.vars` lokal atau `wrangler secret` produksi) selalu
// terbaca dari `env`. Secret tidak pernah di-hardcode di sini.
//
// Allowlist login: hanya personnel aktif ber-email @berca.co.id yang boleh
// masuk. Keputusan ada di `login-allowlist.ts` (fungsi murni); file ini
// menyambungkannya ke Better Auth lewat `user.validateUserInfo` (satu-satunya
// tempat yang melihat klaim `hd` id token) dan database hooks.
//
// Penolakan dilempar sebagai `APIError` ber-`code`. Callback OAuth mengubahnya
// menjadi redirect ke `onAPIError.errorURL` dengan `?error=<code>`.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { getDb, schema } from "./db/client";
import {
  checkLoginAllowed,
  checkPersonnelAllowed,
  decodeIdTokenClaims,
  type LoginDecision,
} from "./login-allowlist";
import {
  findPersonnelByEmail,
  findPersonnelForUser,
  linkPersonnelToUser,
} from "./services/personnel-auth";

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

/** Halaman tujuan redirect saat login ditolak: `/login?error=<code>`. */
const LOGIN_ERROR_URL = "/login";

/** Lempar APIError 403 ber-`code` bila keputusan menolak. */
function assertAllowed(decision: LoginDecision): void {
  if (!decision.ok) {
    throw new APIError("FORBIDDEN", {
      code: decision.code,
      message: decision.message,
    });
  }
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
    // Token Google hanya dipakai server (`auth.api.getAccessToken` di
    // `worker/google/token.ts`, tidak terpengaruh opsi ini). Endpoint HTTP
    // bawaan ini mengembalikan access token dan refresh token ke browser yang
    // punya session, jadi ditutup (404).
    disabledPaths: ["/get-access-token", "/refresh-token"],
    trustedOrigins: buildTrustedOrigins(baseURL),
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema,
    }),
    // Error callback OAuth (termasuk penolakan allowlist) dialihkan ke
    // `/login?error=<code>` alih-alih halaman error bawaan Better Auth.
    onAPIError: {
      errorURL: LOGIN_ERROR_URL,
    },
    user: {
      // Gerbang utama allowlist. Dipanggil untuk create-user, link-account, dan
      // sign-in OAuth, dan menerima profil Google mentah (klaim `hd`), yang
      // tidak tersedia di database hooks.
      validateUserInfo: async ({ user, source }) => {
        const email = typeof user.email === "string" ? user.email : "";
        const personnel = email ? await findPersonnelByEmail(db, email) : null;
        const decision = checkLoginAllowed(
          email,
          source.oauth?.profile?.hd,
          user.emailVerified,
          personnel,
        );
        if (!decision.ok) {
          return { error: decision.code, errorDescription: decision.message };
        }
      },
    },
    databaseHooks: {
      user: {
        create: {
          // Pagar kedua: tolak pembuatan user untuk email yang tidak terdaftar
          // atau nonaktif, apa pun jalur pembuatannya.
          before: async (newUser) => {
            assertAllowed(
              checkPersonnelAllowed(
                await findPersonnelByEmail(db, newUser.email),
              ),
            );
          },
          // Login pertama: tautkan personnel ke user yang baru dibuat.
          after: async (createdUser) => {
            if (!createdUser) return;
            const row = await findPersonnelByEmail(db, createdUser.email);
            if (row) await linkPersonnelToUser(db, row.id, createdUser.id);
          },
        },
      },
      session: {
        create: {
          // Tolak session baru untuk personnel nonaktif. Sekaligus menautkan
          // `personnel.user_id` bila hook `user.create.after` terlewat, supaya
          // `withSession` (yang mencari lewat user_id) tidak 401 selamanya.
          before: async (newSession) => {
            const row = await findPersonnelForUser(db, newSession.userId);
            assertAllowed(checkPersonnelAllowed(row));
            if (row && row.userId !== newSession.userId) {
              await linkPersonnelToUser(db, row.id, newSession.userId);
            }
          },
        },
      },
    },
    account: {
      // Enkripsi access/refresh token Google at-rest memakai BETTER_AUTH_SECRET.
      // Token hanya didekripsi di server saat memanggil Google API.
      encryptOAuthTokens: true,
    },
    session: {
      // Cache session di cookie 5 menit untuk mengurangi query D1. Middleware
      // `withSession` tetap memuat personnel setiap request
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
        // Better Auth menambahkan scope default (email, profile, openid) di depan
        // `scope` di bawah. Opsi ini mematikannya supaya scope tidak duplikat
        // di URL login. Scope login ditentukan sepenuhnya oleh `scope` di bawah.
        disableDefaultScope: true,
        // Scope login minimal. Scope read-only Gmail/Calendar ditambahkan nanti
        // saat connect (linkSocial) di task Google Workspace.
        scope: ["openid", "email", "profile"],
        // Pengganti getUserInfo bawaan. Bawaan menolak `hd` yang salah dengan
        // `null`, sehingga callback hanya melihat `unable_to_get_user_info`.
        // Di sini profil selalu diteruskan, lalu `validateUserInfo` menolak
        // dengan kode `domain_not_allowed` yang bisa dipetakan ke pesan.
        getUserInfo: async (token) => {
          const claims = token.idToken
            ? decodeIdTokenClaims(token.idToken)
            : null;
          if (
            !claims ||
            typeof claims.sub !== "string" ||
            typeof claims.email !== "string"
          ) {
            return null;
          }
          return {
            user: {
              email: claims.email,
              name: typeof claims.name === "string" ? claims.name : "",
              image:
                typeof claims.picture === "string" ? claims.picture : undefined,
              emailVerified: claims.email_verified === true,
            },
            // Tipe `data` adalah GoogleProfile (tidak diekspor dari package
            // publik). Isinya memang klaim id token yang sama; `sub` sudah
            // diperiksa di atas karena dipakai sebagai account id.
            data: claims as never,
          };
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
