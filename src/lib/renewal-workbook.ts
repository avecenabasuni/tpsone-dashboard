type TableCell = string | number | null;
type Sheet = { sheet: string; rows: TableCell[][] };

export async function downloadWorkbook(name: string, sheets: Sheet[]) {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  await writeXlsxFile(
    sheets.map(({ sheet, rows }) => ({
      sheet,
      columns: (rows[0] ?? []).map((header) => ({
        width: Math.max(18, Math.min(40, String(header).length + 10)),
      })),
      stickyRowsCount: 1,
      data: rows.map((row, i) =>
        row.map((value) => {
          if (value === null) return null;
          if (i === 0)
            return {
              value: String(value),
              fontWeight: "bold" as const,
              backgroundColor: "#E1ECFF",
            };
          return typeof value === "number"
            ? { type: Number, value }
            : { type: String, value };
        }),
      ),
    })),
    { worker: false },
  ).toFile(name + ".xlsx");
}
