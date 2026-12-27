import { GOOGLE_WORKSPACE_SCOPES } from "@shared/google";
import { queryOptions } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "./api";
import { unwrap } from "./api-error";
import { authClient } from "./auth-client";
import { queryKeys } from "./query-keys";

/** Status koneksi Google Workspace milik pengguna yang login. */
export const googleStatusQueryOptions = queryOptions({
  queryKey: queryKeys.google.status,
  queryFn: () => unwrap(api.api.google.status.$get()),
  staleTime: 5 * 60_000,
});

/** Pindai Google otomatis milik pengguna yang login. */
export const autoScanQueryOptions = queryOptions({
  queryKey: queryKeys.google.autoScan,
  queryFn: () => unwrap(api.api["google-import"].auto.$get()),
});

/**
 * Hubungkan Google Workspace (Gmail dan Calendar read-only). `prompt=consent`
 * dan `access_type=offline` hanya dikirim di sini, supaya login biasa tetap
 * memakai pemilih akun. Sukses mengalihkan browser ke Google.
 */
export async function connectGoogleWorkspace(
  returnTo = "/settings?tab=profile",
): Promise<void> {
  const result = await authClient.linkSocial({
    provider: "google",
    scopes: [...GOOGLE_WORKSPACE_SCOPES],
    additionalParams: { access_type: "offline", prompt: "consent" },
    callbackURL: returnTo,
    // Rust menambahkan kode galat di akhir URL. Hindari kode masuk ke fragment.
    errorCallbackURL: returnTo.split("#", 1)[0],
  });
  if (result.error) {
    toast.error("Gagal menghubungkan Google Workspace.");
  }
}

/** Pesan untuk `?error=` di Settings > Profil setelah redirect dari Better Auth. */
export function googleConnectErrorMessage(code: string): string {
  if (code === "email_does_not_match") {
    return "Akun Google yang dipilih berbeda dengan email login.";
  }
  return "Gagal menghubungkan Google Workspace.";
}
