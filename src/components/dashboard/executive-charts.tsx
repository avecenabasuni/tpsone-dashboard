import type { DealCurrency } from "@shared/schemas/project";
import type { InsightsResponse } from "@shared/types";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { pickMoney } from "@/components/charts/currency-toggle";
import { Card } from "@/components/ui/card";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { formatCompactMoney } from "@/lib/insights";

type Props = { targets: InsightsResponse; currency: DealCurrency };
function Legend({ commit = true }: { commit?: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
      <span className="flex items-center gap-2">
        <i className="size-2.5 rounded-[3px] bg-[var(--viz-won)]" />
        Realisasi
      </span>
      {commit && (
        <span className="flex items-center gap-2">
          <i className="size-2.5 rounded-[3px] bg-[var(--viz-commit)]" />
          Commit
        </span>
      )}
      <span className="flex items-center gap-2">
        <i className="h-3.5 w-[3px] bg-foreground" />
        Target
      </span>
    </div>
  );
}
export function SalesChart({ targets, currency }: Props) {
  const rows = targets.quarters.map((q) => {
    const won = pickMoney(q.won, currency),
      commit = pickMoney(q.commit, currency);
    return {
      q: q.quarter,
      won,
      commit,
      total: won + commit,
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
      ? "miliar"
      : unit === 1e6
        ? "juta"
        : unit === 1e3
          ? "ribu"
          : "";
  const fmt = (v: number) =>
    (v / unit).toLocaleString("id-ID", { maximumFractionDigits: 1 });
  const money = (v: number) => formatCompactMoney(v, currency);
  return (
    <section
      aria-label="Kinerja Penjualan"
      className="relative flex min-w-0 flex-col gap-3"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">
          Kinerja Penjualan {targets.year}
        </h2>
        <Legend />
      </div>
      <p className="text-xs text-muted-foreground min-[375px]:max-sm:absolute min-[375px]:max-sm:right-0 min-[375px]:max-sm:top-1 min-[375px]:max-sm:text-[12px]">
        {[denom, currency === "IDR" ? "rupiah" : "dolar AS"]
          .filter(Boolean)
          .join(" ")
          .replace(/^./, (c) => c.toUpperCase())}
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
          {rows.map(({ q, won, commit, total, target }) => {
            const detail = `Q${q} · Realisasi ${money(won)}, Commit ${money(commit)}, Forecast ${money(total)}, ${target ? `Target ${money(target)}` : "target belum diatur"}`;
            return (
              <Popover key={q}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label={detail}
                    aria-current={q === targets.quarter ? "true" : undefined}
                    className="group relative flex flex-1 justify-center rounded-md control-focus hover:bg-primary/5"
                  >
                    <span
                      className="absolute bottom-0 flex w-1/2 max-w-[74px] flex-col justify-end overflow-hidden rounded-t-md bg-[var(--viz-commit)]"
                      style={{ height: `${(total / max) * 100}%` }}
                    >
                      <span
                        className="w-full bg-[var(--viz-won)]"
                        style={{
                          height: total ? `${(won / total) * 100}%` : "0%",
                        }}
                      />
                    </span>
                    {target > 0 && (
                      <span
                        className="absolute h-[3px] w-3/5 max-w-[84px] translate-y-1/2 rounded-full bg-foreground"
                        style={{ bottom: `${(target / max) * 100}%` }}
                      />
                    )}
                    <span
                      className="absolute mb-1.5 text-xs font-semibold sm:text-sm"
                      style={{
                        bottom: `${((target > total && (target - total) / max < 0.19 ? target : total) / max) * 100}%`,
                      }}
                    >
                      {fmt(total)}
                    </span>
                    <span className="absolute top-full mt-3 text-xs font-medium text-muted-foreground group-aria-current:font-bold group-aria-current:text-primary">
                      Q{q}
                    </span>
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  aria-label={"Kinerja Q" + q}
                  className="max-w-64 space-y-2 text-sm"
                >
                  <strong>
                    Kinerja Q{q} {targets.year}
                  </strong>
                  {[
                    ["Realisasi", money(won)],
                    ["Commit", money(commit)],
                    ["Forecast", money(total)],
                    ["Target", target ? money(target) : "Belum diatur"],
                  ].map(([label, amount]) => (
                    <div key={label} className="flex justify-between gap-4">
                      <span>{label}</span>
                      <span className="font-semibold">{amount}</span>
                    </div>
                  ))}
                </PopoverContent>
              </Popover>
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
        <h2 className="text-lg font-semibold">Pencapaian per Brand</h2>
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
                className="flex min-w-0 flex-col justify-center gap-2"
              >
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
                    className="absolute h-full rounded-full bg-[var(--viz-commit)]"
                    style={{ width: `${((won + commit) / max) * 100}%` }}
                  />
                  <div
                    className="absolute h-full rounded-full bg-[var(--viz-won)]"
                    style={{ width: `${(won / max) * 100}%` }}
                  />
                  {target > 0 && (
                    <div
                      className="absolute -top-1.5 h-[22px] w-[3px] rounded-full bg-foreground"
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
                    Commit {money(commit)} · Forecast {money(won + commit)}
                  </span>
                )}
              </li>
            );
          })}
      </ul>
    </Card>
  );
}
