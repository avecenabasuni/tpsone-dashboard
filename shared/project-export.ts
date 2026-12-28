// Baris export Funnel (CSV/XLSX). Kolom depan mengikuti sheet PS supaya file
// bisa langsung dipakai tim PS; kolom RADAR (stage, BANT, POC, aging) di
// belakang. Fungsi murni: dites tanpa browser.
import { DEAL_TYPE_LABELS, formatTargetClose } from "./deal-fields";
import { FUNNEL_STATUS_LABELS } from "./funnel-status";
import { DEAL_ROLES, dealParticipant } from "./project-owners";
import {
  POC_DECISION_LABELS,
  POC_RESULT_LABELS,
  PRIORITY_LABELS,
} from "./schemas/project";
import { stageOf } from "./stages";
import { TENANT_DIVISION_LABELS } from "./tenant";
import type { ProjectView } from "./types";

export type ExportCell = string | number | null;

type ExportColumn = {
  header: string;
  value: (project: ProjectView) => ExportCell;
};

const PS_COLUMNS: ExportColumn[] = [
  { header: "Customer Name", value: (p) => p.customer.name },
  { header: "AM", value: (p) => p.owner.full_name },
  { header: "Sales Division", value: (p) => p.sales_division?.code ?? null },
  { header: "Sales Name", value: (p) => p.sales_person?.name ?? null },
  {
    header: "New/Renewal",
    value: (p) => (p.deal_type ? DEAL_TYPE_LABELS[p.deal_type] : null),
  },
  {
    header: "Target Close Date",
    value: (p) =>
      p.target_close_month ? formatTargetClose(p.target_close_month) : null,
  },
  {
    header: "Value (IDR)",
    value: (p) => (p.deal_currency === "IDR" ? p.deal_value : null),
  },
  {
    header: "Value (USD)",
    value: (p) => (p.deal_currency === "USD" ? p.deal_value : null),
  },
  { header: "Deal Reg", value: (p) => p.deal_reg },
  { header: "Disty", value: (p) => p.distributor },
  { header: "Opt Status", value: (p) => FUNNEL_STATUS_LABELS[p.funnel_status] },
  { header: "Status Update", value: (p) => p.notes },
];

const RADAR_COLUMNS: ExportColumn[] = [
  {
    header: "Tim",
    value: (p) => p.divisions.map((d) => d.tenant.name).join(", "),
  },
  {
    header: DEAL_ROLES.tps,
    value: (p) => dealParticipant(p, "tps")?.owner.full_name ?? null,
  },
  {
    header: DEAL_ROLES.ps,
    value: (p) => dealParticipant(p, "ps")?.owner.full_name ?? null,
  },
  {
    header: "Divisi ikut",
    value: (p) =>
      p.divisions
        .map(
          (d) =>
            `${TENANT_DIVISION_LABELS[d.division]} (${d.owner.short_name})`,
        )
        .join(", "),
  },
  { header: "Produk", value: (p) => p.products.map((x) => x.name).join(", ") },
  {
    header: "Stage",
    value: (p) => (p.current_stage ? stageOf(p.current_stage).label : null),
  },
  { header: "BANT", value: (p) => p.bant_total },
  { header: "Priority", value: (p) => PRIORITY_LABELS[p.priority] },
  { header: "POC Decision", value: (p) => POC_DECISION_LABELS[p.poc_decision] },
  { header: "POC Start", value: (p) => p.poc_start },
  { header: "POC End", value: (p) => p.poc_end },
  {
    header: "Status POC",
    value: (p) => (p.poc_result ? POC_RESULT_LABELS[p.poc_result] : null),
  },
  { header: "First Activity", value: (p) => p.first_activity },
  { header: "Last Update", value: (p) => p.last_update },
  { header: "Days Since Update", value: (p) => p.days_since_update },
  { header: "Aging Card", value: (p) => p.aging_card },
  { header: "Aging POC", value: (p) => p.aging_poc },
  { header: "Ditutup", value: (p) => p.closed_on },
  { header: "Lisensi berakhir", value: (p) => p.license_end ?? null },
];

export const EXPORT_COLUMNS = [...PS_COLUMNS, ...RADAR_COLUMNS];
export const EXPORT_HEADERS = EXPORT_COLUMNS.map((column) => column.header);

/** Satu baris per project, urutan kolom = `EXPORT_HEADERS`. */
export function exportRows(projects: ProjectView[]): ExportCell[][] {
  return projects.map((project) =>
    EXPORT_COLUMNS.map((column) => {
      const value = column.value(project);
      return value === "" ? null : value;
    }),
  );
}

/** Sel CSV; teks yang diawali = + - @ diberi petik supaya tidak jadi formula. */
export function csvCell(value: ExportCell): string {
  if (value === null) return "";
  const text = String(value);
  const safe =
    typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV UTF-8 dengan BOM supaya Excel membaca huruf Indonesia dengan benar. */
export function toCsv(projects: ProjectView[]): string {
  const lines = [EXPORT_HEADERS, ...exportRows(projects)].map((row) =>
    row.map(csvCell).join(","),
  );
  return `﻿${lines.join("\r\n")}\r\n`;
}
