// Pemanasan Better Auth untuk test integrasi.
//
// Pemuatan pertama `better-auth` dan `./auth` di runtime test bisa lebih lama
// dari timeout default Vitest (5 detik). Panggil `warmUpAuth` di `beforeAll`
// dengan `AUTH_WARMUP_TIMEOUT_MS` supaya request pertama tidak gagal karena
// timeout. Pola yang sama dipakai di `test/integration/auth.test.ts`.
export const AUTH_WARMUP_TIMEOUT_MS = 30_000;

export async function warmUpAuth(): Promise<void> {
  await Promise.all([
    import("../../worker/auth"),
    import("better-auth/plugins"),
  ]);
}
