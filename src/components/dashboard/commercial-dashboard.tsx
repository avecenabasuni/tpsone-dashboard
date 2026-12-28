// Dashboard PS: lisensi dan finansial. Susunannya sama untuk semua role (KPI,
// perlu perhatian, dua grafik, dua daftar); isinya mengikuti role.

import { DEAL_TYPE_LABELS } from "@shared/deal-fields";
import { formatNumber, formatTanggal } from "@shared/format";
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import type { DealCurrency } from "@shared/schemas/project";
import type {
  CommercialReport,
  CountValue,
  DashboardDeal,
  InsightsResponse,
} from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CalendarClock, FileWarning, KeyRound } from "lucide-react";
import { type ReactNode, useState } from "react";
import { BarList } from "@/components/charts/bar-list";
import {
  CurrencyToggle,
  defaultCurrency,
  pickMoney,
  splitMoney,
} from "@/components/charts/currency-toggle";
import { DonutChart } from "@/components/charts/donut-chart";
import { QueryError } from "@/components/query-error";
import { TargetClose } from "@/components/target-close";
import {
  commercialQueryOptions,
  targetInsightsQueryOptions,
} from "@/lib/dashboard-data";
import type { DashboardRole } from "@/lib/dashboard-insights";
import {
  compare,
  type DashboardScope,
  dealSearch,
  quarterKey,
  quarterLabel,
} from "@/lib/dashboard-views";
import { formatCompactMoney } from "@/lib/insights";
import type { AttentionItem } from "./attention-panel";
import {
  BrandGapCard,
  BrandTargetCard,
  hasTargets,
  targetKpis,
} from "./brand-targets";
import { DashboardCard } from "./dashboard-card";
import { DashboardSkeleton } from "./dashboard-skeleton";
import { DealList } from "./deal-list";
import { type Kpi, KpiStrip } from "./kpi-strip";
import { NextStepsCard } from "./next-steps-card";
import { PipelineChanges } from "./pipeline-changes";
import { QuarterForecast } from "./quarter-forecast";

export type DivisionDashboardProps = {
  role: Exclude<DashboardRole, "executive">;
  scope: DashboardScope;
};

const RENEWAL_LABELS: Record<
  CommercialReport["renewals"][number]["bucket"],
  string
> = {
  past: "Sudah lewat",
  "30": "30 hari ke depan",
  "60": "31–60 hari",
  "90": "61–90 hari",
};

export function money(
  { value }: CountValue,
  currency: DealCurrency,
  rate: number | null,
): string {
  const { main, rest } = splitMoney(value, currency, rate);
  return rest ? `${main} ${rest}` : main;
}

/** Nilai besar satu mata uang; bagian mata uang lain dan jumlah deal di bawahnya. */
export function moneyKpi(
  value: CountValue,
  currency: DealCurrency,
  rate: number | null,
): Pick<Kpi, "value" | "detail"> {
  const { main, rest } = splitMoney(value.value, currency, rate);
  return {
    value: main,
    detail: [rest, deals(value)].filter(Boolean).join(", "),
  };
}

export function deals({ count }: CountValue): string {
  return `${formatNumber(count)} deal`;
}

export function periodCaption(
  scope: DashboardScope,
  rate: number | null,
): string {
  return rate === null
    ? `Kurs ${scope.year} belum diatur, jadi Rp dan US$ dihitung terpisah`
    : `Kurs Rp${formatNumber(rate)} atau kurs khusus brand`;
}

/** Hal komersial yang perlu ditindaklanjuti; tautannya membuka daftar deal yang sama. */
export function commercialAttention(
  data: CommercialReport,
  scope: DashboardScope,
): AttentionItem[] {
  const renewals = data.renewals.reduce((sum, { count }) => sum + count, 0);
  const past = data.renewals.find(({ bucket }) => bucket === "past");
  return [
    {
      label: "Tinjau target close",
      urgency: "overdue",
      count: data.kpi.overdue.count,
      detail: "Deal yang melewati bulan target",
      icon: CalendarClock,
      link: { to: "/funnel", search: dealSearch(scope, { focus: "overdue" }) },
    },
    {
      label: "Tinjau perpanjangan lisensi",
      urgency: past?.count ? "overdue" : undefined,
      count: renewals,
      detail: past?.count
        ? `${past.count} sudah lewat, sisanya dalam 90 hari`
        : "Dalam 90 hari ke depan",
      icon: KeyRound,
      link: { to: "/funnel", search: dealSearch(scope, { focus: "license" }) },
    },
    {
      label: "Lengkapi registrasi deal",
      count: data.kpi.unregistered.count,
      detail: "In Funnel dan Commit",
      icon: FileWarning,
      link: {
        to: "/funnel",
        search: dealSearch(scope, { focus: "no_deal_reg" }),
      },
    },
  ];
}

export function closeMonth({ target_close_month }: DashboardDeal) {
  return target_close_month ? (
    <>
      target <TargetClose value={target_close_month} />
    </>
  ) : null;
}

function licenseEnd({ license_end }: DashboardDeal): string {
  return license_end ? `berakhir ${formatTanggal(license_end)}` : "";
}

export function CommercialDashboard({
  role,
  scope,
  toolbar,
}: DivisionDashboardProps & { toolbar: (currency: ReactNode) => ReactNode }) {
  const query = useQuery(commercialQueryOptions(scope));
  const targets = useQuery({
    ...targetInsightsQueryOptions(scope),
    enabled: role === "manager",
  });
  const [chosen, setChosen] = useState<DealCurrency | null>(null);
  const failed = [query, targets].find((q) => q.isError);
  if (failed) {
    return (
      <>
        {toolbar(null)}
        <QueryError
          error={failed.error}
          onRetry={() => void failed.refetch()}
        />
      </>
    );
  }
  if (!query.data || (role === "manager" && !targets.data)) {
    return (
      <>
        {toolbar(null)}
        <DashboardSkeleton />
      </>
    );
  }
  const data = query.data;
  const currency =
    chosen ??
    defaultCurrency([
      data.kpi.open.value,
      data.kpi.won.value,
      ...(targets.data?.products.map((product) => product.target) ?? []),
    ]);
  const view = { data, currency, scope };
  return (
    <>
      {toolbar(<CurrencyToggle value={currency} onChange={setChosen} />)}
      <div
        className="flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
        aria-busy={query.isPlaceholderData}
      >
        <KpiStrip
          scope={scope}
          label="Angka Utama PS"
          caption={periodCaption(scope, data.usd_idr_rate)}
          items={
            role === "manager" && targets.data
              ? managerKpis(view, targets.data)
              : pipelineKpis(view)
          }
        />
        <NextStepsCard scope={scope} items={commercialAttention(data, scope)} />
        {role === "staff" ? <StaffCards {...view} /> : null}
        {role === "spv" ? <SpvCards {...view} /> : null}
        {role === "manager" && targets.data ? (
          <ManagerCards {...view} targets={targets.data} />
        ) : null}
      </div>
    </>
  );
}

type View = {
  data: CommercialReport;
  currency: DealCurrency;
  scope: DashboardScope;
};

function wonKpi({ data, currency, scope }: View): Kpi {
  const { won, won_previous } = data.kpi;
  return {
    label: "Close Won",
    ...moneyKpi(won, currency, data.usd_idr_rate),
    comparison: compare(
      pickMoney(won.value, currency),
      pickMoney(won_previous.value, currency),
      (value) => formatCompactMoney(value, currency),
    ),
    link: {
      to: "/funnel",
      search: dealSearch(scope, {
        funnel_status: "won",
        closed_quarter: quarterKey(scope),
      }),
    },
  };
}

export function pipelineKpi({ data, currency, scope }: View): Kpi {
  return {
    label: "Pipeline Open",
    ...moneyKpi(data.kpi.open, currency, data.usd_idr_rate),
    link: { to: "/funnel", search: dealSearch(scope, { status: "open" }) },
  };
}

function pipelineKpis(view: View): Kpi[] {
  const { data, currency, scope } = view;
  const { kpi, usd_idr_rate: rate } = data;
  const item = (
    label: string,
    value: CountValue,
    search: Record<string, string>,
  ): Kpi => ({
    label,
    ...moneyKpi(value, currency, rate),
    link: { to: "/funnel", search: dealSearch(scope, search) },
  });
  return [
    pipelineKpi(view),
    item("Commit", kpi.commit, { funnel_status: "commit" }),
    item(`Target Close ${quarterLabel(scope)}`, kpi.closing, {
      status: "open",
      target_quarter: quarterKey(scope),
    }),
    wonKpi(view),
    item("Renewal Open", kpi.renewal, { status: "open", deal_type: "renewal" }),
  ];
}

function managerKpis(view: View, targets: InsightsResponse): Kpi[] {
  const { data, currency, scope } = view;
  return [
    ...targetKpis(targets, scope, currency),
    // Tanpa target, sisa target tidak ada; pipeline mengisi tempatnya.
    ...(hasTargets(targets) ? [] : [pipelineKpi(view)]),
    wonKpi(view),
    {
      label: "Renewal Open",
      ...moneyKpi(data.kpi.renewal, currency, data.usd_idr_rate),
      link: {
        to: "/funnel",
        search: dealSearch(scope, { status: "open", deal_type: "renewal" }),
      },
    },
  ];
}

function MixDonut({ data, currency, scope }: View) {
  const navigate = useNavigate();
  const colors = {
    new: "var(--chart-1)",
    renewal: "var(--chart-2)",
    unset: "var(--muted-foreground)",
  };
  return (
    <DashboardCard
      title="Baru dan Renewal"
      subtitle="Deal open menurut jenisnya"
      empty={data.kpi.open.count === 0 && "Belum ada deal open."}
    >
      <DonutChart
        label="Deal Open per Jenis"
        unit="deal open"
        onSelect={(type) =>
          void navigate({
            to: "/funnel",
            search: dealSearch(
              scope,
              type === "unset"
                ? { focus: "no_deal_type" }
                : { status: "open", deal_type: type },
            ),
          })
        }
        items={data.mix.map(({ type, count, value }) => ({
          key: type,
          label: type === "unset" ? "Belum diisi" : DEAL_TYPE_LABELS[type],
          count,
          color: colors[type],
          detail: money({ count, value }, currency, data.usd_idr_rate),
        }))}
      />
    </DashboardCard>
  );
}

export function StatusDonut({ data, currency, scope }: View) {
  const navigate = useNavigate();
  const colors = {
    above_funnel: "var(--viz-above)",
    in_funnel: "var(--viz-in)",
    commit: "var(--viz-commit)",
  };
  return (
    <DashboardCard
      title="Pipeline per Status"
      subtitle={scope.owner ? "Deal open yang Anda pegang" : "Deal Open"}
      empty={data.kpi.open.count === 0 && "Belum ada deal open."}
    >
      <DonutChart
        label="Deal Open per Status"
        unit="deal open"
        onSelect={(status) =>
          void navigate({
            to: "/funnel",
            search: dealSearch(scope, { funnel_status: status }),
          })
        }
        items={data.status.map(({ status, count, value }) => ({
          key: status,
          label: FUNNEL_STATUS_LABELS[status],
          count,
          color: colors[status],
          detail: money({ count, value }, currency, data.usd_idr_rate),
        }))}
      />
    </DashboardCard>
  );
}

function RenewalBars({ data, currency }: View) {
  return (
    <DashboardCard
      title="Lisensi Berakhir"
      subtitle="Menurut tanggal lisensi berakhir di deal"
      empty={
        data.renewals.every(({ count }) => count === 0) &&
        "Belum ada lisensi yang berakhir dalam 90 hari. Isi tanggalnya di deal supaya muncul di sini."
      }
    >
      <BarList
        label="Nilai deal per periode lisensi berakhir"
        items={data.renewals.map((bucket) => ({
          key: bucket.bucket,
          label: RENEWAL_LABELS[bucket.bucket],
          note: deals(bucket),
          value: pickMoney(bucket.value, currency),
          text: money(bucket, currency, data.usd_idr_rate),
        }))}
      />
    </DashboardCard>
  );
}

function RenewalDeals({ data, currency }: View) {
  return (
    <DashboardCard
      title="Renewal Terdekat"
      subtitle="Lisensi yang lewat atau berakhir dalam 90 hari"
      empty={data.renewal_deals.length === 0 && "Belum ada lisensi berakhir."}
    >
      <DealList
        deals={data.renewal_deals}
        currency={currency}
        meta={licenseEnd}
      />
    </DashboardCard>
  );
}

function StaffCards(view: View) {
  const { data, currency, scope } = view;
  return (
    <>
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        <StatusDonut {...view} />
        <RenewalBars {...view} />
      </div>
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        <DashboardCard
          title={`Ditutup di ${quarterLabel(scope)}`}
          subtitle="Deal open dengan target close di kuartal ini"
          empty={
            data.closing_deals.length === 0 &&
            "Tidak ada deal dengan target close di kuartal ini."
          }
        >
          <DealList
            deals={data.closing_deals}
            currency={currency}
            meta={closeMonth}
          />
        </DashboardCard>
        <DashboardCard
          title="Belum Ada Deal Reg"
          subtitle="In Funnel dan Commit, nilai terbesar dulu"
          empty={
            data.unregistered_deals.length === 0 &&
            "Semua deal sudah punya deal reg."
          }
        >
          <DealList
            deals={data.unregistered_deals}
            currency={currency}
            meta={closeMonth}
          />
        </DashboardCard>
      </div>
    </>
  );
}

function SpvCards(view: View) {
  const { data, currency, scope } = view;
  const navigate = useNavigate();
  return (
    <>
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <DashboardCard
          title="Pipeline per Orang"
          subtitle="Batang penuh = Commit, batang pudar = deal open lainnya"
          empty={data.people.length === 0 && "Belum ada deal di tim ini."}
        >
          <BarList
            label="Pipeline per Orang"
            onSelect={(id) =>
              void navigate({
                to: "/funnel",
                search: dealSearch(scope, { status: "open", tps: id }),
              })
            }
            items={[...data.people]
              .sort(
                (a, b) =>
                  pickMoney(b.open.value, currency) -
                  pickMoney(a.open.value, currency),
              )
              .slice(0, 8)
              .map(({ personnel, open, commit, overdue }) => {
                const committed = pickMoney(commit.value, currency);
                return {
                  key: personnel.id,
                  label: personnel.full_name,
                  note: overdue
                    ? `${deals(open)}, ${overdue} lewat target close`
                    : deals(open),
                  value: committed,
                  forecast: pickMoney(open.value, currency) - committed,
                  text: money(open, currency, data.usd_idr_rate),
                };
              })}
          />
        </DashboardCard>
        <MixDonut {...view} />
      </div>
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        <DashboardCard
          title="Lewat Target Close"
          subtitle="Paling lama dulu"
          empty={
            data.overdue_deals.length === 0 &&
            "Tidak ada deal yang lewat target close."
          }
        >
          <DealList
            deals={data.overdue_deals}
            currency={currency}
            meta={closeMonth}
          />
        </DashboardCard>
        <DashboardCard
          title="Distributor"
          subtitle="Nilai deal open per distributor"
          empty={
            data.distributors.length === 0 &&
            "Belum ada distributor yang diisi di deal open."
          }
        >
          <BarList
            label="Nilai deal open per distributor"
            items={data.distributors.map((distributor) => ({
              key: distributor.name,
              label: distributor.name,
              note: deals(distributor),
              value: pickMoney(distributor.value, currency),
              text: money(distributor, currency, data.usd_idr_rate),
            }))}
          />
        </DashboardCard>
      </div>
    </>
  );
}

function ManagerCards({
  targets,
  ...view
}: View & { targets: InsightsResponse }) {
  return (
    <>
      <PipelineChanges report={view.data} />
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        <BrandTargetCard
          targets={targets}
          scope={view.scope}
          currency={view.currency}
        />
        <DashboardCard
          title={`Realisasi dan Potensi ${view.scope.year}`}
          subtitle="Close Won sesuai tanggal realisasi, Commit dan In Funnel sesuai target close"
        >
          <QuarterForecast insights={targets} currency={view.currency} />
        </DashboardCard>
      </div>
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        {hasTargets(targets) ? (
          <BrandGapCard
            targets={targets}
            scope={view.scope}
            currency={view.currency}
          />
        ) : (
          <MixDonut {...view} />
        )}
        <RenewalDeals {...view} />
      </div>
    </>
  );
}
