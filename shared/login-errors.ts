// Kode dan pesan penolakan login, dipakai Worker (keputusan allowlist) dan
// browser (halaman `/login?error=<code>`). Agnostik runtime: hanya konstanta
// dan pure function.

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

/**
 * Pesan untuk kode error yang tidak dikenal. Better Auth juga bisa mengirim
 * kode OAuth lain (contoh `state_not_found`, `validation_failed`).
 */
export const LOGIN_ERROR_FALLBACK_MESSAGE =
  "Login gagal. Silakan coba lagi atau hubungi admin.";

export function isLoginErrorCode(value: string): value is LoginErrorCode {
  return (LOGIN_ERROR_CODES as readonly string[]).includes(value);
}

/**
 * Pesan untuk nilai query `?error=`. Nilai itu berasal dari URL (tidak
 * tepercaya), jadi kode yang tidak dikenal tidak pernah ditampilkan apa adanya.
 */
export function getLoginErrorMessage(code: string): string {
  return isLoginErrorCode(code)
    ? LOGIN_ERROR_MESSAGES[code]
    : LOGIN_ERROR_FALLBACK_MESSAGE;
}
