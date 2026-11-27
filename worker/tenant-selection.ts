// Resolusi Tenant_Akses dan Pilihan_Tenant (design.md multi-tenant, "Resolusi
// Pilihan_Tenant"). Fungsi murni: tanpa D1 dan tanpa Hono, supaya bisa diuji
// dengan property test. `withSession` memanggilnya setelah memuat data.
import { tenantHeaderSchema } from "../shared/schemas/tenant";
import type { TenantRef } from "../shared/types";

/** Hasil membaca header `X-Tenant-Ids`. */
export type TenantHeader =
  | { kind: "absent" }
  | { kind: "invalid" }
  | { kind: "ids"; ids: string[] };

/**
 * Baca nilai header `X-Tenant-Ids`. `undefined` berarti header tidak dikirim.
 * Header yang dikirim tetapi kosong atau formatnya salah bernilai `invalid`.
 */
export function parseTenantHeader(raw: string | undefined): TenantHeader {
  if (raw === undefined) return { kind: "absent" };
  const parsed = tenantHeaderSchema.safeParse(raw);
  if (!parsed.success) return { kind: "invalid" };
  return { kind: "ids", ids: parsed.data };
}

export type AccessInput = {
  isAdmin: boolean;
  tenants: readonly (TenantRef & { status: "active" | "archived" })[];
  memberships: readonly { tenantId: string; active: boolean }[];
};

/**
 * Tenant_Akses actor, urut nama. Admin_Global: semua Tenant aktif. Personnel
 * lain: Tenant aktif tempat ia punya keanggotaan aktif. Tenant diarsip tidak
 * pernah masuk (Req 16.2).
 */
export function computeAccess(input: AccessInput): TenantRef[] {
  const activeMember = new Set(
    input.memberships.filter((m) => m.active).map((m) => m.tenantId),
  );
  return input.tenants
    .filter((t) => t.status === "active")
    .filter((t) => input.isAdmin || activeMember.has(t.id))
    .map((t) => ({ id: t.id, name: t.name }))
    .sort(compareTenantRef);
}

function compareTenantRef(a: TenantRef, b: TenantRef): number {
  const byName = a.name.localeCompare(b.name, "id");
  if (byName !== 0) return byName;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export type SelectionResult =
  | { ok: true; selected: string[] }
  | { ok: false; code: "validation" | "forbidden" };

/**
 * Pilihan_Tenant untuk satu request:
 * - `access` kosong: pilihan kosong (rute data dibalas 403 oleh middleware).
 * - header ada: format salah 400, ID di luar `access` 403, selain itu isi
 *   header tanpa duplikat.
 * - header tidak ada: `stored ∩ access` (Req 9.4), atau seluruh `access` jika
 *   irisannya kosong (Req 9.5).
 */
export function resolveSelection(
  header: TenantHeader,
  stored: readonly string[],
  access: readonly TenantRef[],
): SelectionResult {
  if (access.length === 0) return { ok: true, selected: [] };
  const accessIds = new Set(access.map((t) => t.id));

  if (header.kind === "invalid") return { ok: false, code: "validation" };
  if (header.kind === "ids") {
    if (!header.ids.every((id) => accessIds.has(id))) {
      return { ok: false, code: "forbidden" };
    }
    return { ok: true, selected: [...new Set(header.ids)] };
  }

  const kept = [...new Set(stored)].filter((id) => accessIds.has(id));
  if (kept.length > 0) return { ok: true, selected: kept };
  return { ok: true, selected: access.map((t) => t.id) };
}
