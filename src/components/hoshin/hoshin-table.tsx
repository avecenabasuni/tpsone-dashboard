// Tabel Hoshin Plan: satu baris per brand, kolom mengikuti file Hoshin Plan
// Product Specialist, ditambah target tiap bulan di bawah realisasinya.

import { formatDealValue, formatNumber } from "@shared/format";
import {
  type HoshinRow,
  hoshinTotals,
  MONTH_LABELS,
  sum,
} from "@shared/hoshin";
import type { DealCurrency } from "@shared/schemas/project";
import type { TargetView } from "@shared/types";
import { Check, Pencil } from "lucide-react";
import type { ReactNode } from "react";
import { IconAction } from "@/components/icon-action";
import { Disclosure } from "@/components/ui/disclosure";
import {
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCompactMoney } from "@/lib/insights";
import { cn } from "@/lib/utils";

const STICKY = "table-sticky sticky left-0 z-10 border-r";
const NUMBER = "text-right tabular-nums";

type TableProps = {
  rows: readonly HoshinRow[];
  year: number;
  currency: DealCurrency;
  sourceLabel: string;
  /** Jumlah bulan yang sudah lewat; bulan sesudahnya belum dinilai. */
  done: number;
  onEdit: ((row: HoshinRow) => void) | null;
};

/** "2026-11" menjadi "Nov 26". */
function shortMonth(value: string): string {
  const label = MONTH_LABELS[Number(value.slice(5, 7)) - 1] ?? "";
  return `${label} ${value.slice(2, 4)}`;
}

/** Tier dan kurs khusus brand, bila ada. */
function brandNote({ tier, usd_idr_rate }: TargetView): string {
  return [
    tier ? `Tier ${tier}` : "",
    usd_idr_rate ? `Kurs Rp${formatNumber(usd_idr_rate)}` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

function percent(ratio: number | null): string {
  return ratio === null ? "–" : `${Math.round(ratio * 100)}%`;
}

function Money({
  value,
  currency,
}: {
  value: number | null;
  currency: DealCurrency;
}) {
  if (value === null) {
    return (
      <span className="text-muted-foreground">
        <span aria-hidden>—</span>
        <span className="sr-only">Tidak tersedia</span>
      </span>
    );
  }
  return (
    <span title={formatDealValue(Math.round(value), currency)}>
      {formatCompactMoney(value, currency)}
    </span>
  );
}

/** Sisa ke target; target yang terlampaui ditulis sebagai kelebihan. */
function Gap({
  value,
  currency,
}: {
  value: number | null;
  currency: DealCurrency;
}) {
  if (value === null)
    return <span className="text-muted-foreground">Tanpa target</span>;
  if (Math.round(value) >= 0)
    return <Money value={value} currency={currency} />;
  return (
    <span
      className="text-positive"
      title={formatDealValue(Math.round(-value), currency)}
    >
      Surplus {formatCompactMoney(-value, currency)}
    </span>
  );
}

function MonthCell({
  actual,
  target,
  done,
  currency,
}: {
  actual: number;
  target: number;
  done: boolean;
  currency: DealCurrency;
}) {
  const reached = done && target > 0 && actual >= target;
  return (
    <TableCell className="px-2 text-right tabular-nums">
      <span className="flex items-center justify-end gap-1">
        {reached ? (
          <Check className="size-3.5 text-positive" aria-label="Tercapai" />
        ) : null}
        <span className="sr-only">Realisasi </span>
        <Money
          value={!done && actual === 0 ? null : actual}
          currency={currency}
        />
      </span>
      <span className="block text-muted-foreground text-xs">
        <span className="sr-only">Target </span>
        <Money value={target || null} currency={currency} />
      </span>
    </TableCell>
  );
}

export function HoshinTable({
  monthly,
  rows,
  year,
  currency,
  sourceLabel,
  done,
  onEdit,
}: TableProps & { monthly: boolean }) {
  const totals = hoshinTotals(rows);
  const cell = (value: number | null) => (
    <TableCell className={NUMBER}>
      <Money value={value} currency={currency} />
    </TableCell>
  );
  return (
    <section
      aria-label={`Target dan realisasi produk ${year}`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll this viewport.
      tabIndex={0}
      className="control-focus table-surface relative hidden max-h-[72svh] overflow-auto overscroll-x-contain scroll-pt-24 rounded-xl lg:block"
    >
      <table
        data-slot="table"
        className="w-full caption-bottom border-separate border-spacing-0 text-sm [&_td]:border-b [&_tr:last-child>td]:border-b-0"
      >
        <caption className="sr-only">
          Hoshin Plan {year},{" "}
          {monthly
            ? `${sourceLabel} per bulan`
            : "ringkasan target dan realisasi"}
        </caption>
        <TableHeader className="sticky -top-px z-20 bg-card-solid [&_th]:border-b">
          <TableRow>
            <TableHead rowSpan={2} className={cn(STICKY, "min-w-48")}>
              Brand
            </TableHead>
            {monthly ? (
              <TableHead colSpan={12} scope="colgroup" className="pl-8">
                Realisasi per Bulan ({sourceLabel})
              </TableHead>
            ) : (
              <>
                <TableHead colSpan={2} scope="colgroup" className="text-center">
                  FY Principal
                </TableHead>
                <TableHead rowSpan={2} className="text-right">
                  Target {year}
                </TableHead>
                <TableHead colSpan={3} scope="colgroup" className="text-center">
                  YTD Principal
                </TableHead>
                <TableHead rowSpan={2} className="text-right">
                  {sourceLabel}
                  <span className="block font-normal">YTD</span>
                </TableHead>
                <TableHead rowSpan={2} className="text-right">
                  Realisasi {year - 1}
                </TableHead>
              </>
            )}
          </TableRow>
          <TableRow>
            {monthly ? (
              MONTH_LABELS.map((month) => (
                <TableHead key={month} className="min-w-20 px-2 text-right">
                  {month}
                </TableHead>
              ))
            ) : (
              <>
                <TableHead>Periode</TableHead>
                <TableHead className="text-right">Sisa Bulan</TableHead>
                <TableHead className="text-right">Nilai</TableHead>
                <TableHead className="text-right">Pencapaian</TableHead>
                <TableHead className="text-right">Sisa Target</TableHead>
              </>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.item.id}>
              <TableCell className={STICKY}>
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block font-semibold [overflow-wrap:anywhere]">
                      {row.item.product_name}
                    </span>
                    {brandNote(row.item) ? (
                      <span className="block text-muted-foreground text-xs">
                        {brandNote(row.item)}
                      </span>
                    ) : null}
                  </span>
                  {onEdit ? (
                    <IconAction
                      variant="ghost"
                      size="icon-sm"
                      label={`Edit target ${row.item.product_name}`}
                      onClick={() => onEdit(row)}
                    >
                      <Pencil />
                    </IconAction>
                  ) : null}
                </div>
              </TableCell>
              {monthly ? (
                MONTH_LABELS.map((month, index) => (
                  <MonthCell
                    key={month}
                    actual={row.actualMonths[index] ?? 0}
                    target={row.targetMonths[index] ?? 0}
                    done={index < done}
                    currency={currency}
                  />
                ))
              ) : (
                <>
                  <TableCell className="text-muted-foreground">
                    {shortMonth(row.fiscal.start)} –{" "}
                    {shortMonth(row.fiscal.end)}
                  </TableCell>
                  <TableCell className={NUMBER}>
                    {row.fiscal.remaining}
                  </TableCell>
                  {cell(row.target || null)}
                  <TableCell className={NUMBER}>
                    <Money value={row.principalYtd} currency={currency} />
                    {row.principalEstimated && row.principalYtd > 0 ? (
                      <span className="block text-muted-foreground text-xs">
                        Estimasi dari Laporan DQ
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className={NUMBER}>{percent(row.ratio)}</TableCell>
                  <TableCell className={NUMBER}>
                    <Gap
                      value={row.ratio === null ? null : row.gap}
                      currency={currency}
                    />
                  </TableCell>
                  {cell(row.actualTotal)}
                  {cell(row.previousActual)}
                </>
              )}
            </TableRow>
          ))}
        </TableBody>
        <TableFooter className="sticky bottom-0 z-20 bg-card-solid [&_td]:border-t">
          <TableRow>
            <TableCell className={STICKY}>Total {rows.length} brand</TableCell>
            {monthly ? (
              MONTH_LABELS.map((month, index) => (
                <MonthCell
                  key={month}
                  actual={totals.actualMonths[index] ?? 0}
                  target={totals.targetMonths[index] ?? 0}
                  done={index < done}
                  currency={currency}
                />
              ))
            ) : (
              <>
                <TableCell colSpan={2} />
                {cell(totals.target || null)}
                {cell(totals.principalYtd)}
                <TableCell className={NUMBER}>
                  {percent(totals.ratio)}
                </TableCell>
                <TableCell className={NUMBER}>
                  <Gap
                    value={totals.ratio === null ? null : totals.gap}
                    currency={currency}
                  />
                </TableCell>
                {cell(totals.actualTotal)}
                {cell(totals.previousActual || null)}
              </>
            )}
          </TableRow>
        </TableFooter>
      </table>
    </section>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="font-semibold tabular-nums [overflow-wrap:anywhere]">
        {children}
      </dd>
    </div>
  );
}

/** Pengganti tabel di bawah lebar lg: satu kartu per brand, bulan bisa dibuka. */
export function HoshinCards({
  expandedBrand,
  rows,
  currency,
  sourceLabel,
  done,
  onEdit,
}: TableProps & { expandedBrand?: string }) {
  return (
    <ul className="flex flex-col gap-2 lg:hidden">
      {rows.map((row) => (
        <li key={row.item.id} className="record-card">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold [overflow-wrap:anywhere]">
                {row.item.product_name}
              </p>
              <p className="text-muted-foreground text-xs">
                {brandNote(row.item) ? (
                  <span className="block">{brandNote(row.item)}</span>
                ) : null}
                {shortMonth(row.fiscal.start)} – {shortMonth(row.fiscal.end)}
                {row.fiscal.remaining > 0
                  ? `, sisa ${row.fiscal.remaining} bulan`
                  : null}
              </p>
            </div>
            {onEdit ? (
              <IconAction
                variant="ghost"
                label={`Edit target ${row.item.product_name}`}
                onClick={() => onEdit(row)}
              >
                <Pencil />
              </IconAction>
            ) : null}
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
            <Stat label="Target">
              <Money value={row.target || null} currency={currency} />
            </Stat>
            <Stat label="YTD Principal">
              <Money value={row.principalYtd} currency={currency} />
              {row.ratio === null ? null : (
                <span className="ml-2 text-muted-foreground">
                  {percent(row.ratio)}
                </span>
              )}
            </Stat>
            <Stat label="Sisa Target">
              <Gap
                value={row.ratio === null ? null : row.gap}
                currency={currency}
              />
            </Stat>
            <Stat label={`${sourceLabel} YTD`}>
              <Money value={sum(row.actualMonths)} currency={currency} />
            </Stat>
          </dl>
          {row.ratio !== null && (
            <div
              aria-hidden="true"
              className="mt-3 h-2 overflow-hidden rounded-full bg-activity/15"
            >
              <div
                className="h-full rounded-full bg-activity"
                style={{
                  width: `${Math.max(0, Math.min(1, row.ratio)) * 100}%`,
                }}
              />
            </div>
          )}
          {row.principalEstimated && row.principalYtd > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              YTD Principal diestimasi dari Laporan DQ.
            </p>
          )}
          <Disclosure
            open={expandedBrand === row.item.product_name}
            label="Target dan Realisasi Bulanan"
            className="mt-3 border-t text-sm"
          >
            <table className="mt-2 w-full">
              <thead className="text-muted-foreground text-xs">
                <tr>
                  <th className="py-1 text-left font-medium">Bulan</th>
                  <th className="py-1 text-right font-medium">Realisasi</th>
                  <th className="py-1 text-right font-medium">Target</th>
                </tr>
              </thead>
              <tbody>
                {MONTH_LABELS.map((month, index) => {
                  const actual = row.actualMonths[index] ?? 0;
                  const target = row.targetMonths[index] ?? 0;
                  return (
                    <tr key={month}>
                      <td className="py-1">{month}</td>
                      <td className="py-1 text-right tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          {index < done && target > 0 && actual >= target ? (
                            <Check
                              className="size-3.5 text-positive"
                              aria-label="Tercapai"
                            />
                          ) : null}
                          <Money
                            value={
                              index >= done && actual === 0 ? null : actual
                            }
                            currency={currency}
                          />
                        </span>
                      </td>
                      <td className="py-1 text-right text-warning tabular-nums">
                        <Money value={target || null} currency={currency} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Disclosure>
        </li>
      ))}
    </ul>
  );
}
