// Test arsitektur multi-tenant (design.md multi-tenant, Testing Strategy):
// - filter Tenant hanya ditulis di `worker/services/tenant-scope.ts` (MT-5);
// - route tidak mengambil keputusan izin sendiri (Req 4.7).
/// <reference types="vite/client" />
import { describe, expect, it } from "vitest";

// Isi file dibaca saat build oleh Vite (`?raw`), karena runtime Workers tidak
// punya akses file system.
const serviceFiles = import.meta.glob<string>("../../worker/services/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});
const routeFiles = import.meta.glob<string>("../../worker/routes/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});
// Semua kode aplikasi (Worker, shared, SPA), untuk penjaga Tenant sementara.
const appFiles = import.meta.glob<string>(
  [
    "../../worker/**/*.ts",
    "../../shared/**/*.ts",
    "../../src/**/*.ts",
    "../../src/**/*.tsx",
    "!../../src/routeTree.gen.ts",
  ],
  { query: "?raw", import: "default", eager: true },
);

/** Path relatif dari root repo, contoh `worker/services/personnel.ts`. */
function repoPath(path: string): string {
  return path.replace(/^(\.\.\/)+/, "");
}

/**
 * File yang boleh memuat `FIRST_TENANT_ID` atau literal `"tnt_tps1"`. Setiap
 * pengecualian ditulis per file dengan alasannya. Nilai sementara dari task 2.4
 * dan 5.1 sudah diganti Tenant dari `resolveWriteTenant` atau baris yang dimuat
 * lewat scope, jadi file lain tidak boleh memakainya lagi.
 */
const FIRST_TENANT_ALLOWED: Record<string, string> = {
  "shared/tenant.ts": "Definisi konstanta FIRST_TENANT_ID.",
  "worker/services/tenant-members.ts":
    "Keanggotaan TPS 1 otomatis Tahap_1 (MT-15, Req 19.8): sah sampai Tahap_2 task 22 menggantinya.",
};

/**
 * File yang boleh memakai alias `AUTO_MEMBERSHIP_TENANT_ID` (= Tenant
 * keanggotaan otomatis Tahap_1, didefinisikan di tenant-members.ts).
 */
const AUTO_MEMBERSHIP_ALLOWED: Record<string, string> = {
  "worker/services/tenant-members.ts": "Definisi alias.",
  "worker/services/personnel.ts":
    "Tahap_1 (MT-15): produk personnel baru dan syarat produk saat diaktifkan kembali memakai Tenant keanggotaan otomatis. Dihapus di task 22.2.",
};

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

describe("arsitektur multi-tenant", () => {
  it("membaca file service dan route", () => {
    expect(Object.keys(serviceFiles).map(fileName)).toContain(
      "tenant-scope.ts",
    );
    expect(Object.keys(serviceFiles).length).toBeGreaterThan(10);
    expect(Object.keys(routeFiles).length).toBeGreaterThan(10);
    for (const source of Object.values(serviceFiles)) {
      expect(source.length).toBeGreaterThan(0);
    }
    // Pemeriksaan di bawah benar-benar melihat isi file: helper filter memuatnya.
    const scope = Object.entries(serviceFiles).find(
      ([path]) => fileName(path) === "tenant-scope.ts",
    );
    expect(scope?.[1]).toContain("json_each(");
  });

  it("hanya tenant-scope.ts yang memuat json_each(", () => {
    const offenders = Object.entries(serviceFiles)
      .filter(([path]) => fileName(path) !== "tenant-scope.ts")
      .filter(([, source]) => source.includes("json_each("))
      .map(([path]) => fileName(path));
    expect(offenders).toEqual([]);
  });

  it("tidak ada FIRST_TENANT_ID atau 'tnt_tps1' sementara di luar pengecualian", () => {
    const paths = Object.keys(appFiles).map(repoPath);
    expect(paths).toContain("shared/tenant.ts");
    expect(paths).toContain("worker/services/projects.ts");
    expect(paths.some((p) => p.startsWith("src/"))).toBe(true);
    expect(paths).not.toContain("src/routeTree.gen.ts");

    const offenders = Object.entries(appFiles)
      .map(([path, source]) => [repoPath(path), source] as const)
      .filter(([path]) => !(path in FIRST_TENANT_ALLOWED))
      .filter(
        ([, source]) =>
          /\bFIRST_TENANT_ID\b/.test(source) || /["']tnt_tps1["']/.test(source),
      )
      .map(([path]) => path);
    expect(offenders).toEqual([]);

    const aliasOffenders = Object.entries(appFiles)
      .map(([path, source]) => [repoPath(path), source] as const)
      .filter(([path]) => !(path in AUTO_MEMBERSHIP_ALLOWED))
      .filter(([, source]) => /\bAUTO_MEMBERSHIP_TENANT_ID\b/.test(source))
      .map(([path]) => path);
    expect(aliasOffenders).toEqual([]);
  });

  it("route tidak memanggil fungsi can* dari policy.ts", () => {
    const offenders = Object.entries(routeFiles)
      .filter(
        ([, source]) =>
          /from\s+["'][./]*policy["']/.test(source) ||
          /\bcan[A-Z]\w*\s*\(/.test(source),
      )
      .map(([path]) => fileName(path));
    expect(offenders).toEqual([]);
  });
});
