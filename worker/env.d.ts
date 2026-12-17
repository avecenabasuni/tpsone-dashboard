// Augmentasi tipe `Env` untuk secret yang tidak dihasilkan `wrangler types`.
//
// `worker-configuration.d.ts` hanya memuat binding dan `vars` dari
// `wrangler.jsonc`. Secret di-set lewat `.dev.vars` (lokal) atau
// `wrangler secret put` (produksi), jadi namanya dideklarasikan di sini supaya
// `env.BETTER_AUTH_SECRET` dan teman-temannya bertipe `string`.
//
// `BETTER_AUTH_URL` adalah `var` di `wrangler.jsonc` (produksi) yang ditimpa
// `.dev.vars` saat lokal, jadi bertipe `string`, bukan literal. Deklarasi di
// sini menjaga tipe tetap benar walau `worker-configuration.d.ts` belum
// dibuat ulang lewat `npx wrangler types`.
//
// File ini hanya berisi NAMA secret, tidak pernah nilainya.

interface Env {
  /** Origin aplikasi untuk callback OAuth Better Auth. */
  BETTER_AUTH_URL: string;
  /** Secret penandatangan session + enkripsi token OAuth Better Auth. */
  BETTER_AUTH_SECRET: string;
  /** OAuth client Google (Web). */
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** API key OpenRouter (dipakai task AI). */
  OPENROUTER_API_KEY: string;
  /**
   * Kunci enkripsi API key provider AI yang disimpan admin di menu API
   * (AES-GCM, minimal 32 karakter acak). Mengganti nilainya membuat API key
   * yang tersimpan tidak bisa dibaca lagi dan harus diisi ulang.
   */
  AI_PROVIDER_SECRET: string;
}
