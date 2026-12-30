// Tujuan klik di panel notifikasi. Fungsi murni dengan impor relatif.
import type { DigestCounts, NotificationItem } from "../../shared/types";

/**
 * Pilihan_Tenant baru bila deal di item itu ada di luar pilihan sekarang,
 * `null` bila tidak perlu diubah.
 */
export function teamsToOpen(
  { project, contract }: Pick<NotificationItem, "project" | "contract">,
  selected: readonly string[],
): string[] | null {
  const team = contract?.tenant_id ?? project?.tenant_id;
  if (!team || selected.includes(team)) return null;
  return [...selected, team];
}

export type DigestLink =
  | { to: "/funnel"; search: Record<string, string> }
  | { to: "/certifications" };

export type DigestRow = {
  key: keyof DigestCounts;
  label: string;
  count: number;
  link: DigestLink;
};

const funnel = (search: Record<string, string>): DigestLink => ({
  to: "/funnel",
  search,
});

/** Baris ringkasan yang jumlahnya di atas nol, dengan filter yang sama seperti dashboard. */
export function digestRows(counts: DigestCounts, week: string): DigestRow[] {
  const quarter = `${week.slice(0, 4)}-Q${Math.ceil(Number(week.slice(5, 7)) / 3)}`;
  const rows: [keyof DigestCounts, string, DigestLink][] = [
    ["overdue", "Lewat Target Close", funnel({ focus: "overdue" })],
    [
      "closing",
      "Target Close Kuartal Ini",
      funnel({ status: "open", target_quarter: quarter }),
    ],
    ["license", "Lisensi Segera Berakhir", funnel({ focus: "license" })],
    ["deal_reg", "Belum Ada Deal Reg", funnel({ focus: "no_deal_reg" })],
    ["poc", "POC Perlu Perhatian", funnel({ focus: "poc" })],
    ["stale", "Deal Perlu Diupdate", funnel({ status: "needs_update" })],
    ["certification", "Sertifikat Segera Berakhir", { to: "/certifications" }],
    ["open", "Deal Open", funnel({ status: "open" })],
  ];
  return rows.flatMap(([key, label, link]) => {
    const count = counts[key] ?? 0;
    return count > 0 ? [{ key, label, count, link }] : [];
  });
}
