// Keputusan allowlist login (fungsi murni, tanpa Better Auth dan tanpa DB).
//
// Dipanggil dari `worker/auth.ts` (validateUserInfo + database hooks). Dipisah
// supaya mudah diuji tanpa menjalankan alur OAuth.
//
// Kode error muncul sebagai `/login?error=<code>`; halaman login (task 2.6)
// memetakannya ke pesan.
import type { Personnel } from "./db/schema";

/** Domain Google Workspace yang diizinkan (klaim `hd` id token). */
export const ALLOWED_HOSTED_DOMAIN = "berca.co.id";

export const LOGIN_ERROR_CODES = [
  "domain_not_allowed",
  "not_registered",
  "inactive",
] as const;

export type LoginErrorCode = (typeof LOGIN_ERROR_CODES)[number];

/** Pesan default (Bahasa Indonesia) sesuai requirements 1.4, 1.5, 1.6. */
export const LOGIN_ERROR_MESSAGES: Record<LoginErrorCode, string> = {
  domain_not_allowed: "Gunakan akun Google @berca.co.id.",
  not_registered: "Akun Anda belum terdaftar. Hubungi admin untuk didaftarkan.",
  inactive: "Akun Anda dinonaktifkan. Hubungi admin.",
};

export type LoginDecision =
  | { ok: true }
  | { ok: false; code: LoginErrorCode; message: string };

type PersonnelStatus = Pick<Personnel, "active">;

function deny(code: LoginErrorCode): LoginDecision {
  return { ok: false, code, message: LOGIN_ERROR_MESSAGES[code] };
}

/**
 * Cek bagian personnel saja: harus terdaftar dan aktif. Dipakai di tempat yang
 * tidak punya klaim `hd` (database hooks).
 */
export function checkPersonnelAllowed(
  personnel: PersonnelStatus | null | undefined,
): LoginDecision {
  if (!personnel) return deny("not_registered");
  if (!personnel.active) return deny("inactive");
  return { ok: true };
}

/**
 * Keputusan login lengkap. Urutan: domain (klaim `hd`, domain email, email
 * terverifikasi), terdaftar, aktif.
 *
 * @param email email dari Google (dinormalisasi ke huruf kecil di sini)
 * @param hd klaim `hd` dari id token Google, `undefined` bila tidak ada
 * @param emailVerified klaim `email_verified`; hanya `true` yang lolos
 * @param personnel baris `personnel` untuk email tsb, `null` bila tidak ada
 */
export function checkLoginAllowed(
  email: string,
  hd: unknown,
  emailVerified: unknown,
  personnel: PersonnelStatus | null | undefined,
): LoginDecision {
  const domainOk =
    typeof hd === "string" &&
    hd.toLowerCase() === ALLOWED_HOSTED_DOMAIN &&
    emailVerified === true &&
    email.toLowerCase().endsWith(`@${ALLOWED_HOSTED_DOMAIN}`);

  if (!domainOk) return deny("domain_not_allowed");
  return checkPersonnelAllowed(personnel);
}

/**
 * Membaca klaim dari id token JWT (tanpa verifikasi tanda tangan).
 *
 * Aman karena token diterima langsung dari token endpoint Google lewat TLS
 * pada code exchange (OIDC Core 3.1.3.7), cara yang sama dengan decodeJwt
 * bawaan Better Auth. Mengembalikan `null` bila bentuk token tidak valid.
 */
export function decodeIdTokenClaims(
  idToken: string,
): Record<string, unknown> | null {
  const payload = idToken.split(".")[1];
  if (!payload) return null;

  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const bytes = Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
    const claims: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (
      typeof claims !== "object" ||
      claims === null ||
      Array.isArray(claims)
    ) {
      return null;
    }
    return claims as Record<string, unknown>;
  } catch {
    return null;
  }
}
