import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import type { DealCurrency } from "@shared/schemas/project";
import type { InsightsResponse } from "@shared/types";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { pickMoney } from "@/components/charts/currency-toggle";
import { DataPopover } from "@/components/charts/data-popup";
import { Card } from "@/components/ui/card";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { SALES_LABELS } from "@/lib/dashboard-labels";
import { formatCompactMoney } from "@/lib/insights";

type Props = { targets: InsightsResponse; currency: DealCurrency };
function Legend({
  commit = true,
  potential = false,
}: {
  commit?: boolean;
  potential?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
      <span className="flex items-center gap-2">
        <i className="size-2.5 rounded-[3px] bg-[var(--viz-won)]" />
        {SALES_LABELS.actual}
      </span>
      {commit && (
        <span className="flex items-center gap-2">
          <i className="size-2.5 rounded-[3px] bg-[var(--viz-commit)]" />
          {FUNNEL_STATUS_LABELS.commit}
        </span>
      )}
      {potential && (
        <span className="flex items-center gap-2">
          <i className="size-2.5 rounded-[3px] bg-[var(--viz-in)]" />
          {FUNNEL_STATUS_LABELS.in_funnel}
        </span>
      )}
      <span className="flex items-center gap-2">
        <i
          className={
            potential
              ? "h-[3px] w-3.5 bg-foreground"
              : "h-3.5 w-[3px] bg-foreground"
          }
        />
        Target
      </span>
    </div>
  );
}
export function SalesChart({
  targets,
  currency,
  potential = false,
  rateLabel,
}: Props & { potential?: boolean; rateLabel?: string }) {
  const title = potential ? "Realisasi dan Potensi" : "Kinerja Penjualan";
  const rows = targets.quarters.map((q) => {
    const won = pickMoney(q.won, currency),
      commit = pickMoney(q.commit, currency);
    const inFunnel = potential ? pickMoney(q.in_funnel, currency) : 0;
    return {
      q: q.quarter,
      won,
      commit,
      inFunnel,
      total: won + commit + inFunnel,
      target: pickMoney(q.target, currency),
    };
  });
  const peak = Math.max(1, ...rows.flatMap((r) => [r.total, r.target]));
  const base = 10 ** Math.floor(Math.log10(peak / 3));
  const step =
    base *
    ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => 3 * n * base >= peak) ??
      10);
  const max = step * 3;
  const unit = max >= 1e9 ? 1e9 : max >= 1e6 ? 1e6 : max >= 1e3 ? 1e3 : 1;
  const denom =
    unit === 1e9
      ? "Miliar"
      : unit === 1e6
        ? "Juta"
        : unit === 1e3
          ? "Ribu"
          : "";
  const fmt = (v: number) =>
    (v / unit).toLocaleString("id-ID", { maximumFractionDigits: 1 });
  const money = (v: number) => formatCompactMoney(v, currency);
  return (
    <section
      aria-label={title}
      className="relative flex min-w-0 flex-1 flex-col gap-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {title} {targets.year}
        </h2>
        <Legend potential={potential} />
      </div>
      <p className="text-xs text-muted-foreground">
        {denom
          ? `${denom} ${currency === "IDR" ? "rupiah" : "dolar AS"}`
          : currency === "IDR"
            ? "Rupiah"
            : "Dolar AS"}
      </p>
      <div className="mb-8 mt-6 flex min-h-36 flex-1 pl-9 tabular-nums @min-[900px]/dashboard:min-h-52">
        <div className="relative flex flex-1">
          {[0, 1, 2, 3].map((n) => (
            <div
              key={n}
              className="absolute w-full border-t border-border/70"
              style={{ bottom: `${(n * 100) / 3}%` }}
            >
              <span className="absolute right-full mr-2 -translate-y-1/2 text-xs text-muted-foreground">
                {fmt(n * step)}
              </span>
            </div>
          ))}
          {rows.map(({ q, won, commit, inFunnel, total, target }) => {
            const values = [
              [SALES_LABELS.actual, money(won)],
              [FUNNEL_STATUS_LABELS.commit, money(commit)],
              [SALES_LABELS.forecast, money(won + commit)],
              ...(potential
                ? [
                    [FUNNEL_STATUS_LABELS.in_funnel, money(inFunnel)],
                    [SALES_LABELS.potential, money(total)],
                  ]
                : []),
              ["Target", target ? money(target) : "Belum ditetapkan"],
            ];
            const detail = `Q${q} ${targets.year}. ${values.map(([label, value]) => `${label} ${value}`).join(". ")}.`;
            return (
              <div key={q} className="relative flex min-w-0 flex-1">
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-label={detail}
                      aria-current={q === targets.quarter ? "true" : undefined}
                      className="group relative flex flex-1 justify-center rounded-md control-focus hover:bg-primary/5"
                    >
                      <span
                        className="data-column absolute bottom-0 flex w-1/2 max-w-[74px] flex-col justify-end overflow-hidden rounded-t-md bg-[var(--viz-commit)]"
                        style={{ height: `${(total / max) * 100}%` }}
                      >
                        {potential && (
                          <span
                            className="data-segment absolute inset-x-0 top-0 bg-[var(--viz-in)]"
                            style={{
                              height: total
                                ? `${(inFunnel / total) * 100}%`
                                : "0%",
                            }}
                          />
                        )}
                        <span
                          className="data-segment w-full bg-[var(--viz-won)]"
                          style={{
                            height: total ? `${(won / total) * 100}%` : "0%",
                          }}
                        />
                      </span>
                      {target > 0 && (
                        <span
                          className="column-marker absolute h-[3px] w-3/5 max-w-[84px] translate-y-1/2 rounded-full bg-foreground"
                          style={{ bottom: `${(target / max) * 100}%` }}
                        />
                      )}
                      <span
                        className="column-marker absolute mb-1.5 text-xs font-semibold sm:text-sm"
                        style={{
                          bottom: `${((target > total && (target - total) / max < 0.19 ? target : total) / max) * 100}%`,
                        }}
                      >
                        {fmt(total)}
                      </span>
                    </button>
                  </PopoverTrigger>
                  <DataPopover
                    aria-label={`Kinerja Q${q} ${targets.year}`}
                    className="max-w-64 space-y-2 text-sm"
                  >
                    <strong>
                      Kinerja Q{q} {targets.year}
                    </strong>
                    {values.map(([label, amount]) => (
                      <div key={label} className="flex justify-between gap-4">
                        <span>{label}</span>
                        <span className="font-semibold">{amount}</span>
                      </div>
                    ))}
                    {rateLabel && (
                      <p className="text-xs text-muted-foreground">
                        {rateLabel}
                      </p>
                    )}
                    <Link
                      className="radar-action-row flex items-center justify-between gap-2 px-2 font-semibold text-link"
                      to="/funnel"
                      search={{
                        funnel_status: "won",
                        closed_quarter: `${targets.year}-Q${q}`,
                      }}
                    >
                      Lihat Close Won Q{q} {targets.year}
                      <ArrowRight aria-hidden className="size-4" />
                    </Link>
                  </DataPopover>
                </Popover>
                <Link
                  to="/funnel"
                  search={{
                    funnel_status: "won",
                    closed_quarter: `${targets.year}-Q${q}`,
                  }}
                  aria-label={`Buka Close Won Q${q} ${targets.year} di Funnel`}
                  className="control-focus absolute top-full mt-1 inline-flex h-8 w-full items-center justify-center gap-1 rounded-md text-xs font-medium text-link hover:bg-control-hover data-[current=true]:font-bold"
                  data-current={q === targets.quarter}
                >
                  Q{q}
                  <ArrowRight aria-hidden className="size-3" />
                </Link>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function BrandChart({ targets, currency }: Props) {
  const [all, setAll] = useState(false);
  const rows = targets.products
    .map((p) => ({
      name: p.name,
      won: pickMoney(p.won, currency),
      commit: p.commit ? pickMoney(p.commit, currency) : 0,
      target: pickMoney(p.target, currency),
    }))
    .filter((r) => r.won || r.commit || r.target)
    .sort((a, b) => b.won - a.won || b.target - a.target);
  const money = (v: number) => formatCompactMoney(v, currency);
  return (
    <Card className="min-w-0 gap-4 px-4 sm:px-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{SALES_LABELS.brand}</h2>
        {rows.length > 0 && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            className="control-focus inline-flex items-center gap-2 text-sm font-semibold text-primary"
          >
            {all ? "Ringkas" : "Lihat rincian"}
            <ArrowRight className="size-4" />
          </button>
        )}
      </div>
      <Legend commit={targets.products.some((p) => p.commit)} />
      {!rows.length && (
        <p className="text-sm text-muted-foreground">
          Belum ada target atau penjualan brand pada kuartal ini.
        </p>
      )}
      <ul className="grid flex-1 gap-5 py-1">
        {rows
          .slice(0, all ? undefined : 4)
          .map(({ name, won, commit, target }) => {
            const max = Math.max(target, won + commit) * 1.06;
            return (
              <li
                key={name}
                className="relative flex min-h-11 min-w-0 flex-col justify-center gap-2"
              >
                <Popover>
                  <PopoverTrigger
                    aria-label={`Lihat rincian pencapaian ${name}`}
                    className="control-focus absolute inset-0 z-10 cursor-pointer rounded-md hover:bg-primary/5 data-[state=open]:bg-primary/5"
                  />
                  <DataPopover aria-label={name} className="grid gap-2 text-sm">
                    <strong>{name}</strong>
                    {[
                      [SALES_LABELS.actual, money(won)],
                      [FUNNEL_STATUS_LABELS.commit, money(commit)],
                      [SALES_LABELS.forecast, money(won + commit)],
                      ["Target", target ? money(target) : "Belum ditetapkan"],
                    ].map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-3">
                        <span>{label}</span>
                        <span className="font-semibold tabular-nums">
                          {value}
                        </span>
                      </div>
                    ))}
                    {target > 0 && (
                      <p className="text-muted-foreground">
                        Realisasi mencapai{" "}
                        {(won / target).toLocaleString("id-ID", {
                          style: "percent",
                          maximumFractionDigits: 1,
                        })}{" "}
                        dari target.
                      </p>
                    )}
                    <Link
                      className="radar-action-row flex items-center justify-between gap-2 px-2 font-semibold text-link"
                      to="/hoshin"
                      search={{
                        brand: name,
                        year: targets.year,
                        currency,
                        source: "won",
                        plan: "product",
                      }}
                    >
                      Buka Hoshin Plan
                      <ArrowRight aria-hidden className="size-4" />
                    </Link>
                  </DataPopover>
                </Popover>
                <div className="flex flex-wrap justify-between gap-x-3 text-sm">
                  <span className="font-semibold [overflow-wrap:anywhere]">
                    {name}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {money(won)}
                    {target ? ` dari ${money(target)}` : " tanpa target"}
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className="relative h-2.5 rounded-full bg-muted"
                >
                  <div
                    className="data-bar absolute h-full rounded-full bg-[var(--viz-commit)]"
                    style={{ width: `${((won + commit) / max) * 100}%` }}
                  />
                  <div
                    className="data-bar absolute h-full rounded-full bg-[var(--viz-won)]"
                    style={{ width: `${(won / max) * 100}%` }}
                  />
                  {target > 0 && (
                    <div
                      className="data-marker absolute -top-1.5 h-[22px] w-[3px] rounded-full bg-foreground"
                      style={{ left: `${(target / max) * 100}%` }}
                    />
                  )}
                </div>
                {targets.products.some((p) => p.commit) && (
                  <span
                    className={
                      all ? "text-xs text-muted-foreground" : "sr-only"
                    }
                  >
                    <span className="flex flex-wrap gap-x-4">
                      <span>
                        {FUNNEL_STATUS_LABELS.commit} {money(commit)}
                      </span>
                      <span>
                        {SALES_LABELS.forecast} {money(won + commit)}
                      </span>
                    </span>
                  </span>
                )}
              </li>
            );
          })}
      </ul>
    </Card>
  );
}
