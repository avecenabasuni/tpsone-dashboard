import { describe, expect, it } from "vitest";
import type { CertificationView } from "../../shared/types";
import { loadCertificationBatches } from "../../src/lib/certification-batches";
import { memberCertifications } from "../../src/lib/member-certifications";

function certification(
  id: string,
  patch: Partial<CertificationView> = {},
): CertificationView {
  return {
    id,
    name: id,
    personnel: { id: "p1", full_name: "Raka Demo", short_name: "Raka" },
    kind: "certification",
    status: "pass",
    issuer: "Academy",
    product: null,
    date: "2026-01-01",
    expiry: null,
    expiry_status: null,
    can_edit: false,
    tenants: [],
    created_at: 0,
    updated_at: 0,
    ...patch,
  };
}

describe("memberCertifications", () => {
  it("memisahkan riwayat, pelatihan, dan sertifikat anggota lain dari yang aktif", () => {
    const items = [
      certification("tanpa tanggal kedaluwarsa"),
      certification("valid", { expiry: "2028-01-01", expiry_status: "valid" }),
      certification("segera", {
        expiry: "2027-01-01",
        expiry_status: "expiring",
      }),
      certification("lama", { expiry: "2026-10-01", expiry_status: "expired" }),
      certification("gagal", { status: "failed" }),
      certification("kursus", { kind: "training", status: "ongoing" }),
      certification("lain", {
        personnel: { id: "p2", full_name: "Bima Demo", short_name: "Bima" },
      }),
    ];
    const result = memberCertifications(items, "p1");
    expect(result.active.map((item) => item.id)).toEqual([
      "segera",
      "valid",
      "tanpa tanggal kedaluwarsa",
    ]);
    expect(result.history.map((item) => item.id)).toEqual(["lama", "gagal"]);
    expect(result.ongoing).toEqual([]);
  });

  it("memisahkan yang berlangsung dan mengurutkan rencana dari yang terdekat", () => {
    const result = memberCertifications(
      [
        certification("proses", { status: "ongoing" }),
        certification("nanti", { status: "planned", date: "2028-04-01" }),
        certification("dekat", { status: "planned", date: "2027-01-01" }),
      ],
      "p1",
    );
    expect(result.ongoing.map((item) => item.id)).toEqual(["proses"]);
    expect(result.planned.map((item) => item.id)).toEqual(["dekat", "nanti"]);
    expect(result.active).toEqual([]);
  });
});

describe("loadCertificationBatches", () => {
  it("menggabungkan semua halaman, termasuk rencana setelah batas 200", async () => {
    const progress: number[] = [];
    const offsets: (string | undefined)[] = [];
    const result = await loadCertificationBatches(
      async (offset) => {
        offsets.push(offset);
        return offset === undefined
          ? {
              items: Array.from({ length: 200 }, (_, i) =>
                certification(String(i)),
              ),
              has_more: true,
            }
          : {
              items: [
                certification("199"),
                certification("baru", { status: "planned" }),
              ],
              has_more: false,
            };
      },
      new AbortController().signal,
      (count) => progress.push(count),
    );
    expect(progress).toEqual([200]);
    expect(offsets).toEqual([undefined, "200"]);
    expect(result.items).toHaveLength(201);
    expect(memberCertifications(result.items, "p1").planned[0].id).toBe("baru");
  });

  it("tidak meneruskan ke offset ketika API lama tidak mengirim has_more", async () => {
    const first = {
      items: Array.from({ length: 200 }, (_, i) => certification(String(i))),
    };
    const result = await loadCertificationBatches(async (offset) => {
      expect(offset).toBeUndefined();
      return first;
    }, new AbortController().signal);
    expect(result).toBe(first);
  });

  it("berhenti bila server mengulang halaman yang sama", async () => {
    await expect(
      loadCertificationBatches(
        async () => ({
          items: [certification("sama")],
          has_more: true,
        }),
        new AbortController().signal,
      ),
    ).rejects.toThrow("halaman berikutnya");
  });
});
