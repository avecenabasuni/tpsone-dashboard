// Pilihan_Tenant di sisi browser (Req 9.3): daftar ID di memori, header
// `X-Tenant-Ids` untuk setiap request API, dan pemulihan saat pilihan basi.
// Nilai awal diisi dari `GET /api/me` (lihat `src/lib/me.ts`).
import { TENANT_FORBIDDEN_MESSAGE } from "../../shared/schemas/tenant";
import { TENANT_HEADER } from "../../shared/tenant";

let selected: string[] = [];
const listeners = new Set<() => void>();

/** Pilihan_Tenant yang sedang dipakai. */
export function getSelected(): readonly string[] {
  return selected;
}

/** Ganti pilihan di memori dan beri tahu pendengar (tanpa duplikat). */
export function setSelected(ids: readonly string[]): void {
  const next = [...new Set(ids)];
  if (
    next.length === selected.length &&
    next.every((id, i) => id === selected[i])
  ) {
    return;
  }
  selected = next;
  for (const listener of listeners) listener();
}

export function subscribeSelection(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Segmen paling depan query key Data_Per_Tenant, supaya cache satu pilihan
 * tidak terbaca oleh pilihan lain. ID diurutkan, supaya urutan pilihan tidak
 * membuat cache terpisah (design.md, "Query key").
 */
export function selectionKey(): string {
  return [...selected].sort().join(",");
}

/** Nilai header `X-Tenant-Ids`, atau `null` jika belum ada pilihan. */
export function tenantHeaderValue(): string | null {
  return selected.length > 0 ? selected.join(",") : null;
}

/** Header untuk `DefaultChatTransport`; dipanggil per request. */
export function tenantChatHeaders(): Record<string, string> {
  const value = tenantHeaderValue();
  return value === null ? {} : { [TENANT_HEADER]: value };
}

let recover: (() => Promise<void>) | null = null;
let recovering: Promise<void> | null = null;

/**
 * Daftarkan pemulihan pilihan basi: memuat ulang `/api/me` (yang mengisi
 * ulang `selected`) dan mengulang query bila pilihannya berubah.
 */
export function setSelectionRecovery(fn: (() => Promise<void>) | null): void {
  recover = fn;
}

function requestPath(input: RequestInfo | URL): string {
  const raw =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  return new URL(raw, globalThis.location?.origin ?? "http://localhost")
    .pathname;
}

async function isStaleSelection(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  try {
    const body = (await response.clone().json()) as {
      error?: { message?: string };
    };
    return body.error?.message === TENANT_FORBIDDEN_MESSAGE;
  } catch {
    return false;
  }
}

/**
 * `fetch` untuk klien Hono: menambah `X-Tenant-Ids`. Rute `/api/me` tidak
 * membaca header itu di server, jadi tidak dikirimi. Respons 403 karena
 * pilihan basi memicu pemulihan; respons aslinya tetap dikembalikan.
 */
export const tenantFetch: typeof fetch = async (input, init) => {
  // Header yang diisi pemanggil dipakai apa adanya, tanpa pemulihan pilihan
  // basi. Dipakai Settings > Tim untuk memuat produk satu Tenant yang belum
  // tentu ada di Pilihan_Tenant; server tetap memvalidasi header itu.
  if (new Headers(init?.headers).has(TENANT_HEADER)) {
    return fetch(input, init);
  }
  const path = requestPath(input);
  const isMe = path === "/api/me" || path.startsWith("/api/me/");
  const value = isMe ? null : tenantHeaderValue();
  let response: Response;
  if (value === null) {
    response = await fetch(input, init);
  } else {
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    headers.set(TENANT_HEADER, value);
    response = await fetch(input, { ...init, headers });
  }

  if (value !== null && recover && (await isStaleSelection(response))) {
    recovering ??= recover().finally(() => {
      recovering = null;
    });
    await recovering.catch(() => undefined);
  }
  return response;
};
