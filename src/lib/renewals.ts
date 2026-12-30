import { daysBetween, todayJakarta } from "@shared/dates";
import type { FunnelStatus } from "@shared/funnel-status";
import { serviceLabels } from "@shared/renewal-labels";
import type { QueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { endpoint } from "./api-request";
import { queryKeys } from "./query-keys";

export { serviceLabels };
export const statusLabels = {
  pending: "Belum Diproses",
  in_progress: "Dalam Proses",
  awaiting_date: "Menunggu Tanggal",
  renewed: "Diperpanjang",
  stopped: "Pemantauan Dihentikan",
};
export const filters = {
  active: "Kontrak Aktif",
  upcoming: "Berakhir dalam 90 Hari",
  expired: "Sudah Berakhir",
  ...statusLabels,
};
export type Currency = "IDR" | "USD";
export type Kind = keyof typeof serviceLabels;
export type Contract = {
  id: string;
  customer: string;
  project_name?: string | null;
  team?: string;
  sales_division?: string | null;
  distributor?: string | null;
  target_close_month?: string | null;
  updated_at?: number;
  product_color?: string;
  product_active?: boolean;
  product: string;
  kind: Kind;
  ends_on: string;
  next_reminder?: string | null;
  starts_on: string | null;
  owner: string;
  owner_id: string;
  status: keyof typeof statusLabels;
  can_edit: boolean;
  source_id?: string;
  technical_team_id?: string | null;
  technical_owner_id?: string | null;
  technical_owner?: string | null;
  successor_id?: string;
  funnel_status?: FunnelStatus;
  amount?: number | null;
  currency?: Currency;
  contract_number?: string | null;
  tenant_id?: string;
  product_id?: string;
  sales_person_id?: string | null;
  sales_person?: string | null;
  revision?: number;
  quotation_sent_on?: string | null;
  has_candidates?: boolean;
  next_start: string | null;
  next_end: string | null;
  next_currency?: Currency | null;
  next_amount?: number | null;
};
export type ContractDetail = Contract & {
  marketing_owner_id?: string | null;
  marketing_team_id?: string | null;
  marketing_owner?: string | null;
  marketing_options?:
    | { owner_id: string; team_id: string; name: string; team: string }[]
    | null;
  notes?: string | null;

  reminders?: {
    id: string;
    at: number;
    recipient: string;
    escalation: boolean;
    days: number;
    ends_on: string;
  }[];
  periods?: {
    seq: number;
    starts_on: string | null;
    ends_on: string;
    amount: number | null;
    currency: Currency;
    source_id: string | null;
  }[];
  history?: {
    action: string;
    actor: string;
    actor_id?: string;
    revision: number;
    at: number;
    detail: {
      reason?: string;
      sent_on?: string | null;
      ends_on?: string;
      status?: string;
    };
  }[];
  candidates?: {
    id: string;
    project_name: string | null;
    target_close_month: string | null;
    funnel_status: FunnelStatus;
    deal_value: number;
    deal_currency: Currency;
  }[];
};
export type Register = {
  read_only?: boolean;
  items: Contract[];
  total: number;
  page: number;
  limit: number;
  owners: { id: string; name: string }[];
  summary: {
    active: number;
    upcoming: number;
    in_progress: number;
    renewed: number;
    amounts: {
      kind: Kind;
      amount: number | null;
      currency: Currency;
      unknown: number;
    }[];
  };
};
type Schema<T> = z.ZodType<T, T>;
export type RegisterFilter = {
  sort?: "latest";
  customer_id?: string;
  status?: string;
  kind?: string;
  month?: string;
  owner_id?: string;
};
type NewContract = {
  technical_team_id?: string;
  technical_owner_id?: string;
  starts_on?: string;
  notes?: string;
  tenant_id: string;
  customer_id: string;
  owner_id: string;
  product_id: string;
  kind: Kind;
  ends_on: string;
  amount: number | null;
  currency: Currency;
  sales_person_id?: string;
  contract_number?: string;
};
export type Decision =
  | {
      action: "assign_marketing";
      marketing_team_id: string | null;
      marketing_owner_id: string | null;
    }
  | { action: "link"; project_id: string }
  | { action: "unlink" | "resume" }
  | { action: "stop"; reason: string };
type NewDeal = {
  revision: number;
  deal_value: number;
  target_close_month: string;
  partner: { tenant_id: string; owner_id: string };
  sales_person_id: string;
  separate_deal: boolean;
};
export type ReportPeriod = Pick<
  Contract,
  | "id"
  | "customer"
  | "product"
  | "kind"
  | "owner"
  | "owner_id"
  | "ends_on"
  | "status"
  | "currency"
  | "amount"
  | "contract_number"
  | "quotation_sent_on"
> & { seq?: number };

/** Status menyaring rincian dan ekspor. Rasio mencakup seluruh periode terpilih. */
export function renewalReportSelection(
  periods: ReportPeriod[],
  status: string,
) {
  return {
    rows:
      status === "all" ? periods : periods.filter((p) => p.status === status),
    renewed: periods.filter((p) => p.status === "renewed").length,
    total: periods.length,
  };
}

export const renewals = {
  report: endpoint("GET", "/renewals/report")<
    { year: number; items: ReportPeriod[] },
    Schema<{ year: string }>
  >(),
  list: endpoint("GET", "/renewals")<
    Register,
    Schema<RegisterFilter & { page: string; limit: string; q?: string }>
  >(),
  detail: endpoint("GET", "/renewals/:id")<ContractDetail>(),
  create: endpoint("POST", "/renewals")<ContractDetail, Schema<NewContract>>(),
  change: endpoint("PATCH", "/renewals/:id")<
    ContractDetail,
    Schema<Decision & { revision: number }>
  >(),
  deal: endpoint("POST", "/renewals/:id/deal")<
    { id: string },
    Schema<NewDeal>
  >(),
};
export async function refreshRenewals(
  client: QueryClient,
  createdDeal = false,
) {
  const keys = createdDeal
    ? [
        queryKeys.projects.all,
        queryKeys.reports.all,
        queryKeys.notifications.all,
      ]
    : [queryKeys.projects.all, queryKeys.notifications.all];
  await Promise.all(
    keys.map((queryKey) => client.invalidateQueries({ queryKey })),
  );
}

export function activeAmounts(rows: Register["summary"]["amounts"]) {
  return (["IDR", "USD"] as const).flatMap((currency) => {
    const values = rows.filter((row) => row.currency === currency);
    if (!values.length) return [];
    return [
      {
        currency,
        unknown: values.reduce((sum, item) => sum + item.unknown, 0),
        amount: values.every((v) => v.amount === null)
          ? null
          : values.reduce((sum, item) => sum + (item.amount ?? 0), 0),
      },
    ];
  });
}
export function expiry(day: string, today = todayJakarta()) {
  const days = daysBetween(today, day);
  return {
    label:
      days === 0
        ? "Hari ini"
        : days < 0
          ? `${Math.abs(days)} hari lalu`
          : `${days} hari lagi`,
    urgent: days <= 30,
    overdue: days < 0,
  };
}
export const shortDate = (date: string) =>
  new Date(`${date}T00:00:00+07:00`).toLocaleDateString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
