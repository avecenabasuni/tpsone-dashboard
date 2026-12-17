// Insight dashboard: target vs pencapaian, forecast per kuartal, komposisi
// deal, distributor, dan leaderboard. Membaca project yang terlihat oleh
// actor (Pilihan_Tenant + jangkauan) lewat `projectVisible`, satu baris per
// project (deal bersama tidak dihitung dua kali). Agregasi di memori: jumlah
// project per tahun kecil (ratusan sampai beberapa ribu).
import { and, eq, isNull, sql } from "drizzle-orm";
import type { InsightsQuery } from "../../shared/schemas/targets";
import type {
  InsightQuarter,
  InsightsResponse,
  MoneyPair,
} from "../../shared/types";
import { schema } from "../db/client";
import type { ServiceCtx } from "./context";
import { productKeyOf } from "./targets";
import { projectVisible } from "./tenant-scope";

const { projects, personnel, projectProducts, products, productTargets } =
  schema;

type Row = {
  id: string;
  ownerId: string;
  ownerFullName: string;
  ownerShortName: string;
  dealValue: number;
  currency: "IDR" | "USD";
  funnelStatus: string;
  isClosed: boolean;
  targetCloseMonth: string | null;
  dealType: "new" | "renewal" | null;
  distributor: string | null;
  wonOn: string | null;
  lostOn: string | null;
};

const zero = (): MoneyPair => ({ idr: 0, usd: 0 });

function add(pair: MoneyPair, currency: "IDR" | "USD", value: number): void {
  if (currency === "IDR") pair.idr += value;
  else pair.usd += value;
}

/** Kuartal (1-4) sebuah tanggal/bulan bila tahunnya cocok, selain itu null. */
export function quarterIn(value: string | null, year: number): number | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})/.exec(value);
  if (!match || Number(match[1]) !== year) return null;
  return Math.floor((Number(match[2]) - 1) / 3) + 1;
}

function quarterKey(q: number): "q1" | "q2" | "q3" | "q4" {
  return `q${q}` as "q1" | "q2" | "q3" | "q4";
}

export async function getInsights(
  ctx: ServiceCtx,
  query: InsightsQuery,
): Promise<InsightsResponse> {
  const { year, quarter } = query;
  const visible = and(
    isNull(projects.deletedAt),
    projectVisible(ctx, projects.id),
  );
  const [rows, productRows, targets] = await Promise.all([
    ctx.db
      .select({
        id: projects.id,
        ownerId: projects.ownerId,
        ownerFullName: personnel.fullName,
        ownerShortName: personnel.shortName,
        dealValue: projects.dealValue,
        currency: projects.dealCurrency,
        funnelStatus: projects.funnelStatus,
        isClosed: projects.isClosed,
        targetCloseMonth: projects.targetCloseMonth,
        dealType: projects.dealType,
        distributor: projects.distributor,
        wonOn: sql<
          string | null
        >`(SELECT MIN(ps.date) FROM project_stages ps WHERE ps.project_id = ${projects.id} AND ps.stage = 'close_won')`,
        lostOn: sql<
          string | null
        >`(SELECT MIN(ps.date) FROM project_stages ps WHERE ps.project_id = ${projects.id} AND ps.stage = 'close_lost')`,
      })
      .from(projects)
      .innerJoin(personnel, eq(personnel.id, projects.ownerId))
      .where(visible) as Promise<Row[]>,
    ctx.db
      .select({ projectId: projectProducts.projectId, name: products.name })
      .from(projectProducts)
      .innerJoin(products, eq(products.id, projectProducts.productId))
      .innerJoin(projects, eq(projects.id, projectProducts.projectId))
      .where(visible),
    ctx.db.select().from(productTargets).where(eq(productTargets.year, year)),
  ]);

  const productsOf = new Map<string, string[]>();
  for (const { projectId, name } of productRows) {
    const list = productsOf.get(projectId) ?? [];
    if (!list.includes(name)) list.push(name);
    productsOf.set(projectId, list);
  }

  const quarters: InsightQuarter[] = [1, 2, 3, 4].map((q) => ({
    quarter: q,
    won: zero(),
    commit: zero(),
    in_funnel: zero(),
    above_funnel: zero(),
    target: zero(),
  }));
  for (const target of targets) {
    for (const q of quarters) {
      add(q.target, target.currency, target[quarterKey(q.quarter)]);
    }
  }

  // Per produk (kuartal terpilih), dikunci nama ter-normalisasi.
  const byProduct = new Map<
    string,
    { name: string; target: MoneyPair; won: MoneyPair; forecast: MoneyPair }
  >();
  const productEntry = (name: string) => {
    const key = productKeyOf(name);
    let entry = byProduct.get(key);
    if (!entry) {
      entry = { name, target: zero(), won: zero(), forecast: zero() };
      byProduct.set(key, entry);
    }
    return entry;
  };
  for (const target of targets) {
    add(
      productEntry(target.productName).target,
      target.currency,
      target[quarterKey(quarter)],
    );
  }

  const funnel = new Map<string, { count: number; value: MoneyPair }>([
    ["above_funnel", { count: 0, value: zero() }],
    ["in_funnel", { count: 0, value: zero() }],
    ["commit", { count: 0, value: zero() }],
  ]);
  const mix = new Map<string, number>([
    ["new", 0],
    ["renewal", 0],
    ["unset", 0],
  ]);
  const distributors = new Map<
    string,
    { name: string; count: number; value: MoneyPair }
  >();
  const leaders = new Map<string, InsightsResponse["leaderboard"][number]>();

  for (const row of rows) {
    const names = productsOf.get(row.id) ?? [];
    // Deal multi-produk dibagi rata supaya total per produk = nilai deal.
    const share = names.length > 0 ? row.dealValue / names.length : 0;
    const wonQ = quarterIn(row.wonOn, year);
    const lostQ = quarterIn(row.lostOn, year);
    const targetQ = quarterIn(row.targetCloseMonth, year);

    if (wonQ !== null) {
      const q = quarters[wonQ - 1];
      if (q) add(q.won, row.currency, row.dealValue);
      if (wonQ === quarter) {
        for (const name of names)
          add(productEntry(name).won, row.currency, share);
      }
    }

    if (!row.isClosed) {
      const status = funnel.get(row.funnelStatus);
      if (status) {
        status.count += 1;
        add(status.value, row.currency, row.dealValue);
      }
      mix.set(
        row.dealType ?? "unset",
        (mix.get(row.dealType ?? "unset") ?? 0) + 1,
      );
      if (row.distributor) {
        const key = productKeyOf(row.distributor);
        const entry = distributors.get(key) ?? {
          name: row.distributor,
          count: 0,
          value: zero(),
        };
        entry.count += 1;
        add(entry.value, row.currency, row.dealValue);
        distributors.set(key, entry);
      }
      if (targetQ !== null) {
        const q = quarters[targetQ - 1];
        const bucket =
          row.funnelStatus === "commit"
            ? q?.commit
            : row.funnelStatus === "in_funnel"
              ? q?.in_funnel
              : q?.above_funnel;
        if (bucket) add(bucket, row.currency, row.dealValue);
        if (targetQ === quarter && row.funnelStatus !== "above_funnel") {
          for (const name of names) {
            add(productEntry(name).forecast, row.currency, share);
          }
        }
      }
    }

    if (wonQ === quarter || lostQ === quarter) {
      const leader = leaders.get(row.ownerId) ?? {
        personnel: {
          id: row.ownerId,
          full_name: row.ownerFullName,
          short_name: row.ownerShortName,
        },
        won_count: 0,
        won: zero(),
        lost_count: 0,
        win_rate: null,
      };
      if (wonQ === quarter) {
        leader.won_count += 1;
        add(leader.won, row.currency, row.dealValue);
      } else {
        leader.lost_count += 1;
      }
      leaders.set(row.ownerId, leader);
    }
  }

  const leaderboard = [...leaders.values()]
    .map((leader) => {
      const decided = leader.won_count + leader.lost_count;
      return {
        ...leader,
        win_rate: decided > 0 ? leader.won_count / decided : null,
      };
    })
    .sort(
      (a, b) =>
        b.won.idr - a.won.idr ||
        b.won.usd - a.won.usd ||
        b.won_count - a.won_count,
    )
    .slice(0, 10);

  const productList = [...byProduct.values()]
    .map((p) => ({
      ...p,
      won: { idr: Math.round(p.won.idr), usd: Math.round(p.won.usd) },
      forecast: {
        idr: Math.round(p.forecast.idr),
        usd: Math.round(p.forecast.usd),
      },
    }))
    .filter(
      (p) =>
        p.target.idr +
          p.target.usd +
          p.won.idr +
          p.won.usd +
          p.forecast.idr +
          p.forecast.usd >
        0,
    )
    .sort(
      (a, b) =>
        b.target.idr +
        b.won.idr +
        b.forecast.idr -
        (a.target.idr + a.won.idr + a.forecast.idr),
    );

  return {
    year,
    quarter,
    quarters,
    funnel: (["above_funnel", "in_funnel", "commit"] as const).map(
      (status) => ({
        status,
        count: funnel.get(status)?.count ?? 0,
        value: funnel.get(status)?.value ?? zero(),
      }),
    ),
    products: productList,
    deal_mix: (["new", "renewal", "unset"] as const).map((type) => ({
      type,
      count: mix.get(type) ?? 0,
    })),
    distributors: [...distributors.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 6),
    leaderboard,
  };
}
