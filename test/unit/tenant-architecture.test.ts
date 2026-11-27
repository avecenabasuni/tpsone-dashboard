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
