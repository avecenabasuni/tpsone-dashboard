// Synthetic dashboard reports for the UI preview, derived from the mock deals.
import { splitEvenly, sum } from "../shared/hoshin";
import { STAGES } from "../shared/stages";
import type {
  CommercialReport,
  CountValue,
  DashboardDeal,
  FunnelSummary,
  InsightsResponse,
  MoneyPair,
  ProjectView,
  TargetView,
  TechnicalReport,
} from "../shared/types";

const RATE = 16_000;

function money(p: ProjectView): MoneyPair {
  return p.deal_currency === "IDR"
    ? { idr: p.deal_value, usd: Math.round(p.deal_value / RATE) }
    : { idr: p.deal_value * RATE, usd: p.deal_value };
}

function total(deals: readonly ProjectView[]): CountValue {
  const values = deals.map(money);
  return {
    count: deals.length,
    value: {
      idr: sum(values.map(({ idr }) => idr)),
      usd: sum(values.map(({ usd }) => usd)),
    },
  };
}

function card(p: ProjectView): DashboardDeal {
  return {
    id: p.id,
    customer: p.customer.name,
    owner: p.owner.short_name,
    pics: p.divisions.map(({ division, owner }) => ({
      division,
      name: owner.short_name,
    })),
    products: p.products.map(({ name }) => name),
    funnel_status: p.funnel_status,
    target_close_month: p.target_close_month,
    license_end: null,
    deal_reg: p.deal_reg,
    value: money(p),
  };
}

function groupBy<T>(items: readonly T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  }
  return [...groups];
}

const period = (q: URLSearchParams) => ({
  year: Number(q.get("year")),
  quarter: Number(q.get("quarter")),
});

export function dealQuarter(date: string | null) {
  return (
    date && `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`
  );
}

function closedInPeriod(q: URLSearchParams, deals: readonly ProjectView[]) {
  const { year, quarter } = period(q);
  return deals.filter(
    (p) => dealQuarter(p.closed_on) === `${year}-Q${quarter}`,
  );
}

export function commercial(
  q: URLSearchParams,
  deals: readonly ProjectView[],
): CommercialReport {
  const open = deals.filter((p) => !p.is_closed);
  const won = closedInPeriod(q, deals).filter((p) => p.funnel_status === "won");
  const unregistered = open.filter(
    (p) => !p.deal_reg && p.funnel_status !== "above_funnel",
  );
  const byValue = [...open].sort((a, b) => money(b).idr - money(a).idr);
  const none = total([]);
  return {
    ...period(q),
    usd_idr_rate: RATE,
    movements: {
      created: [3, 2],
      increased: [2, 1],
      decreased: [1, 2],
      shifted: [1, 0],
    },
    kpi: {
      open: total(open),
      commit: total(open.filter((p) => p.funnel_status === "commit")),
      closing: none,
      overdue: none,
      won: total(won),
      won_previous: none,
      renewal: total(open.filter((p) => p.deal_type === "renewal")),
      unregistered: total(unregistered),
    },
    status: (["above_funnel", "in_funnel", "commit"] as const).map(
      (status) => ({
        status,
        ...total(open.filter((p) => p.funnel_status === status)),
      }),
    ),
    mix: (["new", "renewal", "unset"] as const).map((type) => ({
      type,
      ...total(open.filter((p) => (p.deal_type ?? "unset") === type)),
    })),
    distributors: [],
    renewals: (["past", "30", "60", "90"] as const).map((bucket) => ({
      bucket,
      ...none,
    })),
    closing_deals: [],
    overdue_deals: [],
    renewal_deals: [],
    unregistered_deals: unregistered.slice(0, 8).map(card),
    top_deals: byValue.slice(0, 8).map(card),
    people: groupBy(deals, (p) => p.owner.id).map(([id, own]) => ({
      personnel: {
        id,
        full_name: own[0]?.owner.full_name ?? "",
        short_name: own[0]?.owner.short_name ?? "",
      },
      open: total(own.filter((p) => !p.is_closed)),
      commit: total(own.filter((p) => p.funnel_status === "commit")),
      won: total(won.filter((p) => p.owner.id === id)),
      overdue: 0,
    })),
    divisions: (["tps", "ps"] as const).flatMap((division) => {
      const own = deals.filter((p) =>
        p.divisions.some((d) => d.division === division),
      );
      if (q.get("division") && q.get("division") !== division) return [];
      return {
        division,
        open: total(own.filter((p) => !p.is_closed)),
        commit: total(own.filter((p) => p.funnel_status === "commit")),
        won: total(
          won.filter((p) => p.divisions.some((d) => d.division === division)),
        ),
      };
    }),
    quality: {
      open: open.length,
      no_value: open.filter((p) => p.deal_value === 0).length,
      no_target_close: open.filter((p) => !p.target_close_month).length,
      no_deal_type: open.filter((p) => !p.deal_type).length,
      no_distributor: open.filter((p) => !p.distributor).length,
      no_deal_reg: open.filter((p) => !p.deal_reg).length,
    },
  };
}

export function technical(
  q: URLSearchParams,
  deals: readonly ProjectView[],
): TechnicalReport {
  const open = deals.filter((p) => !p.is_closed);
  const pocs = open.filter((p) => p.current_stage === "poc");
  const closed = closedInPeriod(q, deals);
  const count = (status: string) =>
    closed.filter((p) => p.funnel_status === status).length;
  return {
    ...period(q),
    kpi: {
      open: open.length,
      needs_update: open.filter((p) => p.is_stale).length,
      poc_running: pocs.length,
      poc_attention: pocs.filter((p) => p.is_poc_too_long).length,
      poc_success: 3,
      poc_failed: 1,
      poc_success_previous: 2,
      poc_failed_previous: 1,
      poc_days: 18,
      poc_days_previous: 21,
      won: count("won"),
      lost: count("lost"),
      won_previous: 1,
      lost_previous: 1,
      activities: 0,
      activities_previous: 0,
      certs_expiring: 0,
    },
    pocs: pocs.slice(0, 8).map((p) => ({
      id: p.id,
      customer: p.customer.name,
      owner: p.owner.short_name,
      products: p.products.map(({ name }) => name),
      start: p.poc_start ?? p.last_update,
      end: p.poc_end,
      days: p.aging_poc ?? 0,
      state: p.is_poc_too_long ? "long" : "running",
    })),
    stages: STAGES.filter(({ key }) => !key.startsWith("close")).map(
      ({ key }, i) => ({
        stage: key,
        count: open.filter((p) => p.current_stage === key).length,
        avg_days: 6 + i * 2,
      }),
    ),
    activity_types: [],
    people: groupBy(open, (p) => p.owner.id).map(([id, own]) => ({
      personnel: {
        id,
        full_name: own[0]?.owner.full_name ?? "",
        short_name: own[0]?.owner.short_name ?? "",
      },
      open: own.length,
      poc_running: own.filter((p) => p.current_stage === "poc").length,
      needs_update: own.filter((p) => p.is_stale).length,
      activities: 0,
      certs_expiring: 0,
    })),
    certifications: {
      valid: 0,
      expiring: 0,
      expired: 0,
      expiring_items: [],
      brands: [],
    },
  };
}

export function insights(
  q: URLSearchParams,
  deals: readonly ProjectView[],
  targets: readonly TargetView[],
): InsightsResponse {
  const { year, quarter } = period(q);
  const pair = (usd: number): MoneyPair => ({ idr: usd * RATE, usd });
  const open = deals.filter((p) => !p.is_closed);
  const products = targets.map((t) => ({
    name: t.product_name,
    target: pair(sum(t.months.slice(quarter * 3 - 3, quarter * 3))),
    won: pair(0),
    commit: pair(0),
    forecast: pair(0),
  }));
  const quarters = [1, 2, 3, 4].map((n) => ({
    quarter: n,
    won: pair(0),
    commit: pair(0),
    in_funnel: pair(0),
    above_funnel: pair(0),
    target: pair(sum(targets.flatMap((t) => t.months.slice(n * 3 - 3, n * 3)))),
  }));
  // The fictional catalogue uses separate product and target names.
  const brands: Record<string, string> = {
    Observability: "Example Cloud",
    "Cloud Platform": "Example Cloud",
    "Network Security": "Example Network",
    "Data Protection": "Example Storage",
  };
  for (const deal of deals) {
    const status = deal.funnel_status;
    if (
      status !== "won" &&
      status !== "commit" &&
      status !== "in_funnel" &&
      status !== "above_funnel"
    )
      continue;
    const key = dealQuarter(
      status === "won" ? deal.closed_on : deal.target_close_month,
    );
    const row = quarters.find((item) => key === `${year}-Q${item.quarter}`);
    if (!row) continue;
    const value = money(deal);
    const targetsForDeal = deal.products.map((product) =>
      products.find((p) => p.name === brands[product.name]),
    );
    for (const currency of ["idr", "usd"] as const) {
      row[status][currency] += value[currency];
      if (row.quarter !== quarter || status === "above_funnel") continue;
      const shares = splitEvenly(value[currency], targetsForDeal.length);
      targetsForDeal.forEach((product, i) => {
        if (product && status === "commit")
          product.commit[currency] += shares[i] ?? 0;
        if (product)
          product[status === "won" ? "won" : "forecast"][currency] +=
            shares[i] ?? 0;
      });
    }
  }
  return {
    year,
    quarter,
    usd_idr_rate: RATE,
    quarters,
    funnel: (["above_funnel", "in_funnel", "commit"] as const).map(
      (status) => ({
        status,
        ...total(open.filter((p) => p.funnel_status === status)),
      }),
    ),
    products,
    deal_mix: (["new", "renewal", "unset"] as const).map((type) => ({
      type,
      count: open.filter((p) => (p.deal_type ?? "unset") === type).length,
    })),
    distributors: [],
    leaderboard: [],
  };
}

export function funnelSummary(deals: readonly ProjectView[]): FunnelSummary {
  return {
    total: deals.length,
    usd_idr_rate: RATE,
    statuses: groupBy(deals, (p) => p.funnel_status).map(([, own]) => ({
      status: own[0]?.funnel_status ?? "above_funnel",
      ...total(own),
    })),
    products: groupBy(
      deals.flatMap((p) => p.products.map((product) => ({ p, product }))),
      ({ product }) => product.name,
    ).map(([name, rows]) => ({
      product_id: rows[0]?.product.id ?? name,
      name,
      ...total(rows.map(({ p }) => p)),
    })),
  };
}
