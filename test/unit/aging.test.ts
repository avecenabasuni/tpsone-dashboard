import { describe, expect, it } from "vitest";
import {
  agingCard,
  agingPoc,
  agingReferenceDate,
  daysSinceUpdate,
  isPocTooLong,
  isStale,
} from "../../shared/aging";
import { addDays, todayJakarta } from "../../shared/dates";

describe("addDays", () => {
  it("mundur melewati awal bulan", () => {
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("maju melewati akhir tahun", () => {
    expect(addDays("2025-12-31", 1)).toBe("2026-01-01");
  });

  it("mundur 14 hari", () => {
    expect(addDays("2026-11-04", -14)).toBe("2026-10-21");
  });
});

describe("agingReferenceDate", () => {
  it("project open dihitung sampai hari ini", () => {
    expect(agingReferenceDate(null, "2026-05-15")).toBe("2026-05-15");
  });

  it("project closed dibekukan di tanggal close", () => {
    expect(agingReferenceDate("2026-05-01", "2026-05-15")).toBe("2026-05-01");
  });
});

describe("daysSinceUpdate", () => {
  it("selisih hari antara Last Update dan hari ini", () => {
    expect(daysSinceUpdate("2026-05-01", "2026-05-15")).toBe(14);
    expect(daysSinceUpdate("2026-05-15", "2026-05-15")).toBe(0);
  });

  it("melewati akhir bulan dan tahun dengan benar", () => {
    expect(daysSinceUpdate("2025-12-31", "2026-01-01")).toBe(1);
    expect(daysSinceUpdate("2026-02-27", "2026-03-01")).toBe(2);
  });
});

describe("agingCard", () => {
  it("memakai First Activity jika ada", () => {
    expect(agingCard("2026-05-01", "2026-04-01", "2026-05-11")).toBe(10);
  });

  it("memakai tanggal dibuat jika belum ada aktivitas", () => {
    expect(agingCard(null, "2026-05-06", "2026-05-11")).toBe(5);
  });
});

describe("agingPoc", () => {
  it("kosong jika poc_start belum diisi", () => {
    expect(agingPoc(null, null, "2026-05-11")).toBeNull();
    expect(agingPoc(null, "2026-05-01", "2026-05-11")).toBeNull();
  });

  it("memakai hari ini jika poc_end kosong", () => {
    expect(agingPoc("2026-05-01", null, "2026-05-11")).toBe(10);
  });

  it("memakai poc_end jika sudah diisi", () => {
    expect(agingPoc("2026-05-01", "2026-05-08", "2026-05-20")).toBe(7);
  });
});

describe("isStale", () => {
  it("project open yang melewati ambang ditandai basi", () => {
    expect(isStale({ isClosed: false, daysSinceUpdate: 15 }, 14)).toBe(true);
  });

  it("tepat di ambang belum basi", () => {
    expect(isStale({ isClosed: false, daysSinceUpdate: 14 }, 14)).toBe(false);
  });

  it("project closed tidak pernah basi", () => {
    expect(isStale({ isClosed: true, daysSinceUpdate: 90 }, 14)).toBe(false);
  });
});

describe("isPocTooLong", () => {
  it("POC aktif yang melewati ambang ditandai", () => {
    expect(
      isPocTooLong({ currentStage: "poc", isClosed: false, agingPoc: 31 }, 30),
    ).toBe(true);
  });

  it("hanya stage poc yang dihitung, dan project closed dikecualikan", () => {
    expect(
      isPocTooLong(
        { currentStage: "sizing", isClosed: false, agingPoc: 60 },
        30,
      ),
    ).toBe(false);
    expect(
      isPocTooLong({ currentStage: "poc", isClosed: true, agingPoc: 60 }, 30),
    ).toBe(false);
  });

  it("aging POC kosong tidak ditandai", () => {
    expect(
      isPocTooLong(
        { currentStage: "poc", isClosed: false, agingPoc: null },
        30,
      ),
    ).toBe(false);
  });
});

describe("pergantian hari Asia/Jakarta", () => {
  // 23:59 WIB pada 1 Mei 2026 sama dengan 16:59 UTC.
  const at2359 = Date.parse("2026-05-01T16:59:00Z");
  // 00:01 WIB pada 2 Mei 2026 sama dengan 17:01 UTC pada 1 Mei.
  const at0001 = Date.parse("2026-05-01T17:01:00Z");

  it("todayJakarta berganti tepat di tengah malam WIB", () => {
    expect(todayJakarta(at2359)).toBe("2026-05-01");
    expect(todayJakarta(at0001)).toBe("2026-05-02");
  });

  it("Days Since Update ikut berganti hari, tidak mengikuti UTC", () => {
    const lastUpdate = "2026-04-20";
    const before = daysSinceUpdate(lastUpdate, todayJakarta(at2359));
    const after = daysSinceUpdate(lastUpdate, todayJakarta(at0001));
    expect(before).toBe(11);
    expect(after).toBe(12);

    // Dengan ambang 11, project tepat basi pada 23:59 WIB dan menjadi basi
    // setelah lewat tengah malam.
    expect(isStale({ isClosed: false, daysSinceUpdate: before }, 11)).toBe(
      false,
    );
    expect(isStale({ isClosed: false, daysSinceUpdate: after }, 11)).toBe(true);
  });
});
