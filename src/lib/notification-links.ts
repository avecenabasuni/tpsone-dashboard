// Tujuan klik di panel notifikasi. Fungsi murni dengan impor relatif.
import type { DigestCounts, NotificationItem } from "../../shared/types";

/**
 * Pilihan_Tenant baru bila deal di item itu ada di luar pilihan sekarang,
 * `null` bila tidak perlu diubah.
 */
export function teamsToOpen(
  { project }: Pick<NotificationItem, "project">,
  selected: readonly string[],
): string[] | null {
  if (!project || selected.includes(project.tenant_id)) return null;
  return [...selected, project.tenant_id];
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
    ["overdue", "Lewat target close", funnel({ focus: "overdue" })],
    [
      "closing",
      "Target close kuartal ini",
      funnel({ status: "open", target_quarter: quarter }),
    ],
    ["license", "Lisensi segera berakhir", funnel({ focus: "license" })],
    ["deal_reg", "Belum ada deal reg", funnel({ focus: "no_deal_reg" })],
    ["poc", "POC perlu perhatian", funnel({ focus: "poc" })],
    ["stale", "Deal perlu diupdate", funnel({ status: "needs_update" })],
    ["certification", "Sertifikat segera berakhir", { to: "/certifications" }],
    ["open", "Deal open", funnel({ status: "open" })],
  ];
  return rows.flatMap(([key, label, link]) => {
    const count = counts[key] ?? 0;
    return count > 0 ? [{ key, label, count, link }] : [];
  });
}
