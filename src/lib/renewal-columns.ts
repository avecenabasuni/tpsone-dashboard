import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import { PIC_LABELS, PROJECT_LABELS, SALES_PIC_LABEL } from "./project-labels";
import { type Contract, expiry, serviceLabels, statusLabels } from "./renewals";

export const columns = [
  { id: "product", label: "Produk" },
  { id: "kind", label: "Jenis Renewal" },
  { id: "amount", label: "Nilai Kontrak" },
  { id: "starts_on", label: "Tanggal Mulai" },
  { id: "ends_on", label: "Tanggal Berakhir" },
  { id: "remaining", label: "Sisa Waktu" },
  { id: "status", label: "Status Renewal" },
  { id: "next_reminder", label: "Pengingat Berikutnya", extra: true },
  { id: "contract_number", label: "Nomor Kontrak", extra: true },
  { id: "sales_person", label: SALES_PIC_LABEL, extra: true },
  {
    id: "sales_division",
    label: PROJECT_LABELS.sales_division_id,
    extra: true,
  },
  { id: "team", label: "Tim", extra: true },
  { id: "distributor", label: "Distributor", extra: true },
  { id: "funnel_status", label: PROJECT_LABELS.funnel_status, extra: true },
  {
    id: "target_close_month",
    label: PROJECT_LABELS.target_close_month,
    extra: true,
  },
  {
    id: "quotation_sent_on",
    label: PROJECT_LABELS.quotation_sent_on,
    extra: true,
  },
  { id: "updated_at", label: PROJECT_LABELS.last_update, extra: true },
] as const;
export type ColumnId = (typeof columns)[number]["id"];
export const compact: string[] = columns
  .filter((c) => "extra" in c)
  .map((c) => c.id);
export function availableColumns(commercial: boolean) {
  return columns.filter(
    (c) =>
      commercial ||
      ![
        "amount",
        "contract_number",
        "quotation_sent_on",
        "sales_person",
        "sales_division",
        "team",
        "distributor",
      ].includes(c.id),
  );
}
export function columnValue(item: Contract, id: ColumnId) {
  switch (id) {
    case "kind":
      return serviceLabels[item.kind];
    case "status":
      return statusLabels[item.status];
    case "remaining":
      return item.status === "stopped" || item.status === "renewed"
        ? null
        : expiry(item.ends_on).label;
    case "funnel_status":
      return item.funnel_status
        ? FUNNEL_STATUS_LABELS[item.funnel_status]
        : null;
    case "updated_at":
      return item.updated_at
        ? new Date(item.updated_at).toLocaleString("id-ID", {
            timeZone: "Asia/Jakarta",
            dateStyle: "medium",
            timeStyle: "short",
          })
        : null;
    default:
      return item[id] ?? null;
  }
}
export function exportTable(items: Contract[], visible: readonly ColumnId[]) {
  const headers = [
    PIC_LABELS.tps,
    PIC_LABELS.ps,
    "Customer",
    PROJECT_LABELS.project_name,
  ];
  for (const c of columns)
    if (visible.includes(c.id)) {
      // Pertahankan nama kolom file lama meski label layar berubah.
      headers.push(c.id === "sales_person" ? "Sales" : c.label);
      if (c.id === "amount") headers.push(PROJECT_LABELS.deal_currency);
    }
  return [
    headers,
    ...items.map((item) => {
      const row: (string | number | null)[] = [
        item.technical_owner ?? null,
        item.owner,
        item.customer,
        item.project_name ?? null,
      ];
      for (const c of columns)
        if (visible.includes(c.id)) {
          row.push(columnValue(item, c.id));
          if (c.id === "amount") row.push(item.currency ?? null);
        }
      return row;
    }),
  ];
}
