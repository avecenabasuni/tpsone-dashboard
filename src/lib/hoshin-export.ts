// Export Hoshin Plan ke XLSX. Sheet pertama memakai kolom yang sama dengan file
// Hoshin Plan Product Specialist, jadi bisa diimpor lagi; sheet kedua berisi
// target per bulan.
import {
  type HoshinRow,
  hoshinTotals,
  MONTH_LABELS,
  sum,
} from "@shared/hoshin";
import type { DealCurrency } from "@shared/schemas/project";
import writeXlsxFile from "write-excel-file/browser";

const ENGLISH_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const HEADER = "#83CAEB";
const HEADER_REPORT = "#F6B26B";
const HEADER_MONTH = "#FFC000";

function title(value: string, backgroundColor: string, columnSpan?: number) {
  return {
    value,
    fontWeight: "bold" as const,
    align: "center" as const,
    backgroundColor,
    ...(columnSpan ? { columnSpan } : {}),
  };
}

/** Awal bulan sebagai tanggal Excel; `end` memberi hari terakhir bulan itu. */
function date(month: string, end = false) {
  const [year = 0, m = 1] = month.split("-").map(Number);
  return {
    type: Date,
    value: new Date(end ? Date.UTC(year, m, 0) : Date.UTC(year, m - 1, 1)),
    format: "d mmm yyyy",
  };
}

export async function exportHoshin(
  rows: readonly HoshinRow[],
  year: number,
  currency: DealCurrency,
): Promise<void> {
  const money = (value: number | null) =>
    value === null
      ? null
      : { type: Number, value: Math.round(value), format: "#,##0" };
  const percent = (value: number | null) =>
    value === null ? null : { type: Number, value, format: "0%" };
  const totals = hoshinTotals(rows);

  const plan = [
    [
      title("No", HEADER),
      title("Tier Product", HEADER),
      title("Brand", HEADER),
      title("Fiscal Year Principal", HEADER, 2),
      null,
      title("Remaining Month Principal FY", HEADER),
      title("Target Principal", HEADER),
      title("YTD Performance (Principal)", HEADER, 2),
      null,
      title("Principal GAP to Go", HEADER),
      title("BHP Report - YTD (DQ Report by Brand PO)", HEADER_REPORT),
      ...Array.from({ length: 13 }, () => null),
    ],
    [
      ...["", "", "", "Start FY", "End FY", "", "", currency, "%", ""].map(
        (value) => title(value, HEADER),
      ),
      title("", HEADER_REPORT),
      title(`${year - 1} Achievement`, HEADER_MONTH),
      ...ENGLISH_MONTHS.map((month) => title(month, HEADER_MONTH)),
    ],
    ...rows.map((row, index) => [
      { type: Number, value: index + 1 },
      row.item.tier ? { type: String, value: `Tier ${row.item.tier}` } : null,
      { type: String, value: row.item.product_name },
      date(row.fiscal.start),
      date(row.fiscal.end, true),
      { type: Number, value: row.fiscal.remaining },
      money(row.target),
      money(row.principalYtd),
      percent(row.ratio),
      money(row.gap),
      money(row.actualTotal),
      money(row.previousActual),
      ...row.actualMonths.map(money),
    ]),
    [
      null,
      null,
      null,
      null,
      null,
      { type: String, value: "Total", fontWeight: "bold" as const },
      money(totals.target),
      money(totals.principalYtd),
      percent(totals.ratio),
      money(totals.gap),
      money(totals.actualTotal),
      money(totals.previousActual),
      ...totals.actualMonths.map(money),
    ],
  ];
  const monthly = [
    ["Brand", ...MONTH_LABELS, "Total", "Kurs USD-IDR"].map((value) =>
      title(value, HEADER),
    ),
    ...rows.map((row) => [
      { type: String, value: row.item.product_name },
      ...row.targetMonths.map(money),
      money(sum(row.targetMonths)),
      money(row.rate),
    ]),
  ];

  await writeXlsxFile(
    [
      {
        sheet: "Hoshin Plan",
        data: plan,
        columns: [5, 12, 24, 13, 13, 14, 16, 16, 8, 16, 20, 16]
          .concat(ENGLISH_MONTHS.map(() => 14))
          .map((width) => ({ width })),
        stickyRowsCount: 2,
        stickyColumnsCount: 3,
      },
      {
        sheet: "Target per bulan",
        data: monthly,
        columns: [24, ...MONTH_LABELS.map(() => 14), 16, 14].map((width) => ({
          width,
        })),
        stickyRowsCount: 1,
        stickyColumnsCount: 1,
      },
    ],
    { worker: false },
  ).toFile(`hoshin-plan-${year}-${currency}.xlsx`);
}
