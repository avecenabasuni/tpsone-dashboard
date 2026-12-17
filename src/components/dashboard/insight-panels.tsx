// Panel insight dashboard (data dari GET /api/reports/insights): funnel
// bertingkat, leaderboard, target per produk, dan komposisi deal. Bar tumbuh
// saat muncul (motion-grow-x, mati bila "kurangi gerakan"); setiap panel punya
// angka tertulis, jadi tidak bergantung pada warna.
import { DEAL_TYPE_LABELS } from "@shared/deal-fields";
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import type { InsightsResponse, MoneyPair } from "@shared/types";
import { formatCompactMoney } from "@/lib/insights";

type Currency = "IDR" | "USD";

function pick(pair: MoneyPair, currency: Currency): number {
  return currency === "IDR" ? pair.idr : pair.usd;
}

function Meter({
  value,
  max,
  className = "bg-brand-gradient",
  delay = 0,
}: {
  value: number;
  max: number;
  className?: string;
  delay?: number;
}) {
  const width = max > 0 ? Math.max(2, (value / max) * 100) : 0;
  return (
    <span className="block h-2 w-full overflow-hidden rounded-full bg-muted">
      <span
        className={`motion-grow-x block h-full rounded-full ${className}`}
        style={{
          width: `${value > 0 ? width : 0}%`,
          ["--enter-delay" as string]: `${delay}ms`,
        }}
      />
    </span>
  );
}

/** Funnel bertingkat: Above funnel → In funnel → Commit, nilai di atas tiap tingkat. */
export function PipelineLadder({
  funnel,
  currency,
}: {
  funnel: InsightsResponse["funnel"];
  currency: Currency;
}) {
  const max = Math.max(1, ...funnel.map((f) => pick(f.value, currency)));
  return (
    <ol className="flex flex-col gap-4">
      {funnel.map((step, index) => {
        const value = pick(step.value, currency);
        return (
          <li key={step.status} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span>{FUNNEL_STATUS_LABELS[step.status]}</span>
              <span className="tabular-nums">
                {formatCompactMoney(value, currency)}
                <span className="text-muted-foreground">
                  {" "}
                  · {step.count} deal
                </span>
              </span>
            </div>
            <Meter value={value} max={max} delay={index * 120} />
          </li>
        );
      })}
    </ol>
  );
}

/** Leaderboard Close Won kuartal terpilih. */
export function Leaderboard({
  rows,
  currency,
}: {
  rows: InsightsResponse["leaderboard"];
  currency: Currency;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Belum ada deal yang ditutup di kuartal ini.
      </p>
    );
  }
  const max = Math.max(1, ...rows.map((r) => pick(r.won, currency)));
  return (
    <ol className="flex flex-col gap-3.5">
      {rows.slice(0, 6).map((row, index) => (
        <li
          key={row.personnel.id}
          className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1"
        >
          <span className="text-muted-foreground text-sm tabular-nums">
            {index + 1}
          </span>
          <div className="flex min-w-0 items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{row.personnel.full_name}</span>
            <span className="shrink-0 tabular-nums">
              {formatCompactMoney(pick(row.won, currency), currency)}
            </span>
          </div>
          <span />
          <div className="flex flex-col gap-1">
            <Meter
              value={pick(row.won, currency)}
              max={max}
              delay={index * 80}
            />
            <span className="text-muted-foreground text-xs tabular-nums">
              {row.won_count} won · {row.lost_count} lost
              {row.win_rate !== null
                ? ` · Win Rate ${Math.round(row.win_rate * 100)}%`
                : ""}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Target vs Close Won vs forecast per produk, kuartal terpilih. */
export function ProductTargets({
  products,
  currency,
}: {
  products: InsightsResponse["products"];
  currency: Currency;
}) {
  const rows = products.filter(
    (p) =>
      pick(p.target, currency) +
        pick(p.won, currency) +
        pick(p.forecast, currency) >
      0,
  );
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Belum ada target atau deal untuk mata uang ini. Admin bisa mengisi
        target di Settings &gt; Target.
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-4">
      {rows.slice(0, 8).map((product, index) => {
        const target = pick(product.target, currency);
        const won = pick(product.won, currency);
        const forecast = pick(product.forecast, currency);
        const max = Math.max(target, won + forecast, 1);
        const percent = target > 0 ? Math.round((won / target) * 100) : null;
        return (
          <li key={product.name} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate">{product.name}</span>
              <span className="shrink-0 tabular-nums">
                {formatCompactMoney(won, currency)}
                <span className="text-muted-foreground">
                  {" "}
                  /{" "}
                  {target > 0
                    ? formatCompactMoney(target, currency)
                    : "tanpa target"}
                  {percent !== null ? ` · ${percent}%` : ""}
                </span>
              </span>
            </div>
            <span className="relative block h-2 w-full overflow-hidden rounded-full bg-muted">
              <span
                className="motion-grow-x absolute inset-y-0 left-0 rounded-full bg-brand-gradient opacity-30"
                style={{
                  width: `${((won + forecast) / max) * 100}%`,
                  ["--enter-delay" as string]: `${index * 80}ms`,
                }}
              />
              <span
                className="motion-grow-x absolute inset-y-0 left-0 rounded-full bg-brand-gradient"
                style={{
                  width: `${(won / max) * 100}%`,
                  ["--enter-delay" as string]: `${index * 80 + 60}ms`,
                }}
              />
              {target > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-[-2px] w-0.5 rounded-full bg-foreground"
                  style={{ left: `calc(${(target / max) * 100}% - 1px)` }}
                />
              ) : null}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const MIX_COLORS: Record<"new" | "renewal" | "unset", string> = {
  new: "var(--chart-1)",
  renewal: "var(--chart-3)",
  unset: "var(--muted-foreground)",
};

/** Donut New vs Renewal (deal open) dan distributor teratas. */
export function DealMix({
  mix,
  distributors,
  currency,
}: {
  mix: InsightsResponse["deal_mix"];
  distributors: InsightsResponse["distributors"];
  currency: Currency;
}) {
  const total = mix.reduce((sum, m) => sum + m.count, 0);
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;
  const maxDistributor = Math.max(1, ...distributors.map((d) => d.count));
  return (
    <div className="grid gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
      <figure className="flex items-center gap-4">
        <svg
          viewBox="0 0 120 120"
          className="size-32 -rotate-90"
          role="img"
          aria-label={`Deal open: ${mix.map((m) => `${m.type === "unset" ? "belum diisi" : DEAL_TYPE_LABELS[m.type]} ${m.count}`).join(", ")}`}
        >
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="var(--muted)"
            strokeWidth="14"
          />
          {total > 0
            ? mix.map((m) => {
                const length = (m.count / total) * circumference;
                const dash = `${Math.max(0, length - 2)} ${circumference}`;
                const node = (
                  <circle
                    key={m.type}
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke={MIX_COLORS[m.type]}
                    strokeWidth="14"
                    strokeDasharray={dash}
                    strokeDashoffset={-offset}
                    strokeLinecap="butt"
                    className="donut-segment"
                  />
                );
                offset += length;
                return node;
              })
            : null}
        </svg>
        <figcaption className="flex flex-col gap-1.5 text-sm">
          <span className="font-light text-2xl tabular-nums">{total}</span>
          <span className="text-muted-foreground text-xs">deal open</span>
          <ul className="mt-1 flex flex-col gap-1">
            {mix.map((m) => (
              <li key={m.type} className="flex items-center gap-2 text-xs">
                <span
                  aria-hidden="true"
                  className="size-2.5 rounded-sm"
                  style={{ background: MIX_COLORS[m.type] }}
                />
                {m.type === "unset" ? "Belum diisi" : DEAL_TYPE_LABELS[m.type]}
                <span className="text-muted-foreground tabular-nums">
                  {m.count}
                </span>
              </li>
            ))}
          </ul>
        </figcaption>
      </figure>
      <div className="flex min-w-0 flex-col gap-3">
        <span className="text-muted-foreground text-xs">
          Distributor (deal open)
        </span>
        {distributors.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Belum ada distributor yang diisi.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {distributors.map((d, index) => (
              <li key={d.name} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate">{d.name}</span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {d.count} deal ·{" "}
                    {formatCompactMoney(pick(d.value, currency), currency)}
                  </span>
                </div>
                <Meter
                  value={d.count}
                  max={maxDistributor}
                  className="bg-[var(--chart-2)]"
                  delay={index * 80}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
