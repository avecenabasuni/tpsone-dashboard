import { describe, expect, it } from "vitest";
import {
  buildTasks,
  resolveDashboardRole,
} from "../../src/lib/dashboard-insights";

const staleA = {
  id: "p1",
  customer_name: "Bank A",
  owner_id: "a",
  owner_short_name: "Ani",
  days: 40,
};

describe("buildTasks", () => {
  it("tidak menyisakan pemisah saat nama PIC kosong", () => {
    const tasks = buildTasks({
      stale: [{ ...staleA, owner_short_name: " " }],
      poc_too_long: [{ ...staleA, owner_short_name: "" }],
      expiring_certs: [
        {
          id: "c1",
          personnel_short_name: "",
          name: "VMCE",
          expiry: "2027-01-10",
        },
      ],
    });
    expect(tasks.map(({ meta }) => meta)).toEqual([
      "Belum diperbarui",
      "POC melewati batas waktu",
      "Sertifikat segera berakhir",
    ]);
  });
  it("menggabungkan stale, POC, dan sertifikat", () => {
    const tasks = buildTasks({
      stale: [staleA],
      poc_too_long: [{ ...staleA, id: "p2", days: 70 }],
      expiring_certs: [
        {
          id: "c1",
          personnel_short_name: "Ani",
          name: "VMCE",
          expiry: "2027-01-10",
        },
      ],
    });
    expect(tasks.map((t) => t.kind)).toEqual(["stale", "poc", "cert"]);
    expect(tasks[0]?.meta).toBe("Belum diperbarui (Ani)");
    expect(tasks[0]?.projectId).toBe("p1");
    expect(tasks[2]?.certificateId).toBe("c1");
    expect(tasks[2]?.due).toBe("2027-01-10");
  });
});

describe("resolveDashboardRole", () => {
  it("default per role, GM/Admin eksekutif", () => {
    expect(resolveDashboardRole("staff", undefined)).toBe("staff");
    expect(resolveDashboardRole("spv", undefined)).toBe("spv");
    expect(resolveDashboardRole("manager", undefined)).toBe("manager");
    expect(resolveDashboardRole("gm", undefined)).toBe("executive");
    expect(resolveDashboardRole("admin", undefined)).toBe("executive");
  });

  it("pratinjau role lain hanya untuk GM dan Admin", () => {
    expect(resolveDashboardRole("gm", "staff")).toBe("staff");
    expect(resolveDashboardRole("admin", "spv")).toBe("spv");
    expect(resolveDashboardRole("manager", "executive")).toBe("manager");
    expect(resolveDashboardRole("staff", "executive")).toBe("staff");
  });
});
