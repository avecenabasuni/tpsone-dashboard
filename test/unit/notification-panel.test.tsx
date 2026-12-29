import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NotificationList } from "../../src/components/notifications/notification-list";
import { ApiError } from "../../src/lib/api-error";
import { item, view } from "../helpers/notification-fixtures";

type Props = Parameters<typeof NotificationList>[0];

function render(extra: Partial<Props>): string {
  return renderToStaticMarkup(
    createElement(NotificationList, {
      tab: "inbox",
      items: [],
      error: null,
      today: "2026-12-22",
      now: Date.parse("2026-12-22T05:00:00Z"),
      hasMore: false,
      loadingMore: false,
      onRetry: vi.fn(),
      onLoadMore: vi.fn(),
      onOpenItem: vi.fn(),
      onFollow: vi.fn(),
      onRead: vi.fn(),
      onSnooze: vi.fn(),
      ...extra,
    }),
  );
}

describe("daftar notifikasi", () => {
  it("punya keadaan kosong per tab", () => {
    expect(render({})).toContain("Tidak ada notifikasi");
    expect(render({ tab: "unread" })).toContain("Semua sudah dibaca");
    expect(render({ tab: "snoozed" })).toContain("Tidak ada yang ditunda");
  });

  it("menampilkan error dengan tombol coba lagi", () => {
    const html = render({
      items: undefined,
      error: new ApiError(500, "internal", "Server bermasalah."),
    });
    expect(html).toContain("Server bermasalah.");
    expect(html).toContain("Coba lagi");
  });

  it("menampilkan kerangka selama dimuat", () => {
    const html = render({ items: undefined });
    expect(html).toContain('role="status"');
    expect(html).toContain("Memuat notifikasi…");
    expect(html).toContain('data-slot="skeleton"');
  });

  it("menandai yang belum dibaca dengan label, bukan hanya warna", () => {
    const unread = render({ items: [view()] });
    expect(unread).toContain(">Belum dibaca<");
    expect(unread).toContain("Tandai dibaca");
    const read = render({ items: [view({ read_at: 1 })] });
    expect(read).not.toContain(">Belum dibaca<");
    expect(read).not.toContain("Tandai dibaca");
  });

  it("memisahkan lisensi kedaluwarsa dari lisensi mendatang meskipun yang mendatang lebih baru", () => {
    const license = (id: string, due: string) =>
      view({
        kind: "license",
        id,
        items: [item({ kind: "license", id, due })],
      });
    const html = render({
      items: [license("future", "2027-01-02"), license("past", "2026-12-01")],
    });
    expect(html).toContain("Mendesak");
    expect(html).toContain("Lisensi Globex kedaluwarsa");
    expect(html.indexOf("Lisensi Globex kedaluwarsa")).toBeLessThan(
      html.indexOf("Perlu Perhatian"),
    );
    expect(html).toContain("Buka project");
  });

  it("memuat tiga item dulu dan menyebut yang tidak dikirim", () => {
    const items = ["a", "b", "c", "d"].map((id) => item({ id, excerpt: null }));
    expect(render({ items: [view({ items, total: 4 })] })).toContain(
      "Tampilkan 1 lainnya",
    );
    expect(
      render({ items: [view({ items: items.slice(0, 2), total: 9 })] }),
    ).toContain("Menampilkan 2 dari 9 item.");
  });

  it("menampilkan nama tim tujuan hanya jika ada di daftar akses", () => {
    const items = [view({ items: [item()] })];
    expect(
      render({ items, teamNames: new Map([["ps", "Tim Solusi"]]) }),
    ).toContain("Tim Solusi");
    expect(
      render({ items, teamNames: new Map([["other", "Tim Solusi"]]) }),
    ).not.toContain("Tim Solusi");
  });

  it("menyebut pemilik pada eskalasi", () => {
    const person = { id: "p", short_name: "Sari", full_name: "Sari Contoh" };
    const html = render({
      items: [view({ kind: "escalation", items: [item({ person })] })],
    });
    expect(html).toContain("Deal Globex perlu ditindaklanjuti");
    expect(html).toContain(
      "Deal yang ditangani Sari Contoh telah melewati target close Oktober 2026.",
    );
    expect(html).not.toContain(" · ");
  });

  it("menawarkan memunculkan lagi yang ditunda dan memuat halaman berikutnya", () => {
    const snoozed_until = Date.parse("2026-12-24T00:00:00Z");
    const html = render({
      tab: "snoozed",
      items: [view({ snoozed_until })],
      hasMore: true,
    });
    expect(html).toContain("Ditunda sampai 24 Des");
    expect(html).toContain("Tampilkan sekarang");
    expect(html).toContain("Muat lagi");
  });
});
