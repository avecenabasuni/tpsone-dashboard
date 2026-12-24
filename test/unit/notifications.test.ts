import { describe, expect, it } from "vitest";
import type {
  NotificationItem,
  NotificationList,
  NotificationView,
} from "../../shared/types";
import {
  applyRead,
  applySnooze,
  unreadAmong,
} from "../../src/lib/notification-cache";
import { digestRows, teamsToOpen } from "../../src/lib/notification-links";
import {
  autoScanText,
  backupStatusText,
  badgeLabel,
  bellLabel,
  emailStatusText,
  gapText,
  itemName,
  itemState,
  notificationTitle,
  relativeTime,
  weekRange,
} from "../../src/lib/notification-text";
import { item, view } from "../helpers/notification-fixtures";

const TODAY = "2026-12-22";
const state = (extra: Partial<NotificationItem>) =>
  itemState(item(extra), TODAY);
// Intl memisahkan mata uang dan angka dengan spasi tak-putus.
const plain = (text: string) => text.replaceAll("\u00a0", " ");

describe("judul notifikasi", () => {
  it.each([
    ["overdue", 3, "3 deal lewat target close"],
    ["license", 2, "2 lisensi segera berakhir"],
    ["deal_reg", 1, "1 deal belum ada deal reg"],
    ["poc", 1, "1 POC perlu perhatian"],
    ["stale", 5, "5 deal perlu diupdate"],
    ["certification", 1, "1 sertifikat segera berakhir"],
    ["renewal", 2, "2 deal siap dibuatkan renewal"],
    ["next_stage", 1, "1 deal bisa lanjut stage"],
    ["dq", 1, "DQ bulan lalu belum diisi"],
    ["follow_up", 2, "2 tindak lanjut jatuh tempo"],
    ["assigned", 2, "2 deal diberikan kepada Anda"],
    ["mention", 1, "Anda disebut di 1 komentar"],
    ["escalation", 4, "4 hal di tim Anda belum ditindak"],
  ] as const)("%s dengan %i item", (kind, total, title) => {
    expect(notificationTitle({ kind, total, digest: null, items: [] })).toBe(
      title,
    );
  });

  it("memakai jumlah seluruhnya, bukan jumlah item yang dikirim", () => {
    expect(notificationTitle(view({ total: 1200 }))).toBe(
      "1.200 deal lewat target close",
    );
  });

  it("menamai ringkasan dengan rentang minggunya", () => {
    expect(weekRange("2026-12-21")).toBe("21–27 Des");
    expect(weekRange("2026-12-28")).toBe("28 Des – 3 Jan");
  });
});

describe("pindai Google otomatis", () => {
  const batch = item({
    kind: "google",
    project: null,
    due: "2026-12-21",
    count: 3,
    batch_id: "b",
  });
  const reconnect = item({
    kind: "google",
    project: null,
    due: null,
    state: "reconnect",
  });

  it("membedakan usulan dari izin yang berakhir", () => {
    const title = (items: NotificationItem[]) =>
      notificationTitle(view({ kind: "google", items }));
    expect(title([batch, reconnect])).toBe("Usulan dari Google siap ditinjau");
    expect(title([reconnect])).toBe("Izin Google perlu dihubungkan ulang");
    expect([itemName(batch), itemState(batch, TODAY)]).toEqual([
      "Agenda dan email 21 Des",
      "3 usulan menunggu tinjauan",
    ]);
    expect(itemName(reconnect)).toBe("Koneksi Google");
  });

  it("menjelaskan hasil pindai terakhir", () => {
    const at = Date.parse("2026-12-21T19:10:00Z");
    const text = (
      last_state: Parameters<typeof autoScanText>[0]["last_state"],
    ) => autoScanText({ last_run_at: at, last_state });
    expect(text("ok")).toContain("22 Des 2026");
    expect(text("failed")).toContain("Dicoba lagi");
    expect(text("budget")).toContain("Batas biaya AI habis");
    expect(text("reconnect")).toContain("Hubungkan ulang");
    expect(autoScanText({ last_run_at: null, last_state: null })).toBe(
      "Pindai pertama berjalan malam ini.",
    );
  });
});

describe("status email dan backup", () => {
  const at = Date.parse("2026-12-21T18:00:00Z");
  const last = {
    started_at: at,
    finished_at: at,
    state: "ok" as const,
    size_bytes: 48 * 1_048_576,
    restore_checked: true,
    error_code: null,
  };

  it("memberi tahu cara mengaktifkan yang belum diatur", () => {
    const off = { configured: false, queued: 0, failed: 0, last_sent_at: null };
    expect(emailStatusText(off)).toContain("SMTP");
    expect(emailStatusText({ ...off, configured: true, failed: 2 })).toBe(
      "Belum ada yang terkirim, 0 menunggu, 2 gagal dalam 7 hari terakhir.",
    );
    expect(backupStatusText({ state: "none", last: null })).toContain(
      "RADAR_BACKUP_DIR",
    );
  });

  it("menjelaskan backup yang berhasil, terlambat, dan gagal", () => {
    expect(backupStatusText({ state: "ok", last })).toContain(
      "berhasil dan sudah diuji restore (48 MB).",
    );
    expect(backupStatusText({ state: "late", last })).toContain(
      "Belum ada backup baru",
    );
    const failed = {
      ...last,
      state: "failed" as const,
      size_bytes: null,
      error_code: "write_failed" as const,
    };
    expect(backupStatusText({ state: "failed", last: failed })).toContain(
      "sisa disk",
    );
  });

  it("menandai backup bermasalah di panel", () => {
    const backup = item({
      kind: "backup",
      project: null,
      due: null,
      state: "failed",
    });
    expect([itemName(backup), itemState(backup, TODAY)]).toEqual([
      "Backup terakhir gagal",
      "Belum pernah berhasil",
    ]);
  });
});

describe("lencana lonceng", () => {
  it("berhenti di 99+", () => {
    expect([badgeLabel(1), badgeLabel(99), badgeLabel(100)]).toEqual([
      "1",
      "99",
      "99+",
    ]);
  });

  it("menyebut jumlah belum dibaca hanya bila ada", () => {
    expect(bellLabel(0)).toBe("Notifikasi");
    expect(bellLabel(1)).toBe("Notifikasi, 1 belum dibaca");
  });
});

describe("keadaan item", () => {
  it("menulis bulan target dan sisa hari lisensi", () => {
    expect(state({ kind: "overdue", due: "2026-10" })).toBe(
      "Target close Okt 2026",
    );
    expect(state({ kind: "license", due: "2027-01-03" })).toBe(
      "Berakhir 12 hari lagi",
    );
    expect(state({ kind: "license", due: "2026-12-19" })).toBe("Lewat 3 hari");
    expect(state({ kind: "certification", due: TODAY })).toBe(
      "Berakhir hari ini",
    );
  });

  it("membedakan keadaan POC", () => {
    const poc = (s: string, due: string) =>
      state({ kind: "poc", state: s, due });
    expect(poc("overdue", "2026-12-20")).toBe("POC lewat tenggat 2 hari");
    expect(poc("soon", "2026-12-24")).toBe("POC berakhir 2 hari lagi");
    expect(poc("long", "2026-10-01")).toBe("POC berjalan terlalu lama");
    expect(poc("unresolved", "2026-12-01")).toBe("POC belum ada hasil");
  });

  it("menghitung hari sejak update terakhir", () => {
    expect(state({ kind: "stale", due: "2026-12-01" })).toBe(
      "Belum diupdate 21 hari",
    );
  });

  it("menulis waktu relatif", () => {
    const now = Date.parse("2026-12-22T05:00:00Z");
    const ago = (ms: number) => relativeTime(now - ms, now);
    expect(ago(10_000)).toBe("Baru saja");
    expect(ago(5 * 60_000)).toBe("5 menit lalu");
    expect(ago(3 * 3_600_000)).toBe("3 jam lalu");
    expect(ago(30 * 3_600_000)).toBe("Kemarin");
    expect(ago(3 * 86_400_000)).toBe("3 hari lalu");
    expect(ago(12 * 86_400_000)).toBe("10 Des");
  });
});

describe("ringkasan", () => {
  it("menulis gap brand dengan uang ringkas", () => {
    const gap = { brand: "Acme", currency: "USD", month: 1 } as const;
    expect(plain(gapText({ ...gap, target: 100, actual: 40 }))).toBe(
      "Acme: US$40 dari US$100, kurang US$60",
    );
  });

  it("hanya menampilkan angka di atas nol, dengan filter Funnel dashboard", () => {
    const rows = digestRows(
      { open: 3, stale: 0, overdue: 1, deal_reg: 2, closing: 1 },
      "2026-12-21",
    );
    expect(rows.map(({ key, link }) => [key, link])).toEqual([
      ["overdue", { to: "/funnel", search: { focus: "overdue" } }],
      [
        "closing",
        {
          to: "/funnel",
          search: { status: "open", target_quarter: "2026-Q4" },
        },
      ],
      ["deal_reg", { to: "/funnel", search: { focus: "no_deal_reg" } }],
      ["open", { to: "/funnel", search: { status: "open" } }],
    ]);
  });
});

describe("tim yang perlu ditambahkan saat membuka item", () => {
  it("menambah tim deal yang ada di luar pilihan", () => {
    expect(teamsToOpen(item(), ["tps"])).toEqual(["tps", "ps"]);
  });

  it("tidak mengubah pilihan yang sudah memuat tim itu atau item tanpa deal", () => {
    expect(teamsToOpen(item(), ["ps"])).toBeNull();
    expect(teamsToOpen(item({ project: null }), [])).toBeNull();
  });
});

describe("perubahan optimistis", () => {
  const list = (items: NotificationView[]): NotificationList => ({
    unread: 2,
    snoozed: 0,
    items,
    next: null,
  });
  const two = list([view({ id: "a" }), view({ id: "b" })]);

  it("menandai dibaca dan mengeluarkannya dari tab Belum dibaca", () => {
    const inbox = applyRead(two, "inbox", ["a"], 5);
    expect(inbox.items.map((i) => i.read_at)).toEqual([5, null]);
    expect(inbox.unread).toBe(1);
    expect(applyRead(two, "unread", ["a"], 5).items.map((i) => i.id)).toEqual([
      "b",
    ]);
    expect(applyRead(two, "unread", null, 5)).toMatchObject({
      unread: 0,
      items: [],
    });
  });

  it("memindahkan notifikasi yang ditunda dan sebaliknya", () => {
    expect(applySnooze(two, "inbox", "a", 3)).toMatchObject({
      unread: 1,
      snoozed: 1,
      items: [{ id: "b" }],
    });
    const snoozed = { ...list([view({ id: "a" })]), snoozed: 1 };
    expect(applySnooze(snoozed, "snoozed", "a", 0)).toMatchObject({
      snoozed: 0,
      items: [],
    });
    expect(applySnooze(two, "inbox", "missing", 1)).toBe(two);
  });

  it("menghitung satu notifikasi sekali walau ada di dua tab", () => {
    expect(unreadAmong([two, two], ["a"])).toBe(1);
  });
});
