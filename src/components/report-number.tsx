const defaultFormat = (value: number) =>
  Math.round(value).toLocaleString("id-ID");

export function ReportNumber({
  value,
  format = defaultFormat,
}: {
  value: number;
  format?: (value: number) => string;
}) {
  return <span data-slot="report-number">{format(value)}</span>;
}
