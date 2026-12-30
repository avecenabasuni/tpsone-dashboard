import type { DealCurrency } from "@shared/schemas/project";
import type { DashboardDeal } from "@shared/types";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { pickMoney } from "@/components/charts/currency-toggle";
import { FunnelStatusBadge } from "@/components/funnel-status-badge";
import { ProductNames } from "@/components/product-logo";
import { type DashboardScope, dealSearch } from "@/lib/dashboard-views";
import { formatCompactMoney } from "@/lib/insights";

const ROW =
  "flex items-center gap-3 rounded-xl px-2 py-2 outline-none transition-colors hover:bg-raised focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** Baris deal; klik membuka detail deal di Funnel. */
export function DealList({
  deals,
  scope,
  currency,
  meta,
}: {
  deals: readonly DashboardDeal[];
  scope?: DashboardScope;
  currency: DealCurrency;
  /** Keterangan yang relevan untuk daftar ini, misalnya target close. */
  meta: (deal: DashboardDeal) => ReactNode;
}) {
  return (
    <ul className="flex flex-col gap-1">
      {deals.map((deal) => {
        // Tanpa kurs, deal bermata uang lain tetap tampil dengan nilai aslinya.
        const other = currency === "IDR" ? "USD" : "IDR";
        const shown = pickMoney(deal.value, currency) > 0 ? currency : other;
        const value = pickMoney(deal.value, shown);
        const detail = meta(deal);
        return (
          <li key={deal.id}>
            <Link
              to="/funnel"
              search={
                scope
                  ? dealSearch(scope, { project: deal.id })
                  : { project: deal.id }
              }
              className={ROW}
            >
              <span className="min-w-0 flex-1">
                <span className="block break-words font-medium text-sm">
                  {deal.customer}
                </span>
                <span className="block break-words text-muted-foreground text-xs">
                  {deal.owner}
                  {deal.owner && detail ? ", " : null}
                  {detail}
                </span>
                <span className="block break-words text-muted-foreground text-xs">
                  <ProductNames names={deal.products} />
                </span>
              </span>
              <FunnelStatusBadge
                status={deal.funnel_status}
                className="hidden sm:inline-flex"
              />
              <span className="shrink-0 text-right text-sm tabular-nums">
                {value > 0 ? formatCompactMoney(value, shown) : "–"}
              </span>
              <ArrowUpRight
                aria-hidden="true"
                className="size-4 shrink-0 text-primary"
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
