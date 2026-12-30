import { todayJakarta } from "@shared/dates";
import { DEAL_TYPE_LABELS } from "@shared/deal-fields";
import {
  formatNumber,
  formatRupiah,
  formatTanggal,
  formatUsd,
} from "@shared/format";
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
import { DataPopover } from "@/components/charts/data-popup";
import { DonutChart } from "@/components/charts/donut-chart";
import { QueryError } from "@/components/query-error";
import { TargetClose } from "@/components/target-close";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import {
  commercialQueryOptions,
  targetInsightsQueryOptions,
} from "@/lib/dashboard-data";
import type { DashboardRole } from "@/lib/dashboard-insights";
import { REPORT_LABELS, SALES_LABELS } from "@/lib/dashboard-labels";
import {
  compare,
  type DashboardScope,
  dealSearch,
  isFutureQuarter,
  quarterKey,
  quarterLabel,
} from "@/lib/dashboard-views";
import { formatCompactMoney } from "@/lib/insights";
import { PROJECT_LABELS } from "@/lib/project-labels";
import type { AttentionItem } from "./attention-panel";
import {
  BrandGapCard,
  BrandTargetCard,
  hasTargets,
  quarterAmounts,
  targetKpis,
} from "./brand-targets";
import { DashboardCard, dashboardPair } from "./dashboard-card";
import { DashboardSkeleton } from "./dashboard-skeleton";
import { DealList } from "./deal-list";
import { type Kpi, KpiStrip } from "./kpi-strip";
import { NextStepsCard } from "./next-steps-card";
import { PipelineChanges } from "./pipeline-changes";
import { QuarterForecast } from "./quarter-forecast";
import { TargetScale } from "./target-scale";

export type DivisionDashboardProps = {
  role: Exclude<DashboardRole, "executive">;
  scope: DashboardScope;
};

const RENEWAL_LABELS: Record<
  CommercialReport["renewals"][number]["bucket"],
  string
> = {
  past: "90 Hari Terakhir",
  "30": "30 Hari ke Depan",
  "60": "31–60 Hari",
  "90": "61–90 Hari",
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
    ? `Kurs ${scope.year} belum diatur. Nilai dalam Rp dan US$ dihitung terpisah.`
    : `Kurs Rp${formatNumber(rate)} per US$1 atau kurs khusus brand`;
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
      detail: "Deal aktif yang melewati target close",
      icon: CalendarClock,
      link: { to: "/funnel", search: dealSearch(scope, { focus: "overdue" }) },
    },
    {
      label: "Tinjau perpanjangan lisensi",
      urgency: past?.count ? "overdue" : undefined,
      count: renewals,
      detail: past?.count
        ? past.count === renewals
          ? "Semua lisensi ini sudah berakhir."
          : `${past.count} lisensi sudah berakhir. ${renewals - past.count} lainnya berakhir dalam 90 hari.`
        : "Berakhir dalam 90 hari ke depan",
      icon: KeyRound,
      link: { to: "/funnel", search: dealSearch(scope, { focus: "license" }) },
    },
    {
      label: "Lengkapi nomor registrasi deal",
      count: data.kpi.unregistered.count,
      detail: "Deal In Funnel dan Commit",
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
      target close <TargetClose value={target_close_month} />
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
  if (
    !query.data ||
    query.isPlaceholderData ||
    (role === "manager" && (!targets.data || targets.isPlaceholderData))
  ) {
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
  const manager = role === "manager" ? targets.data : undefined;
  const current = manager && quarterAmounts(manager, scope, currency);
  const gap = current?.target ? current.target - current.won : null;
  return (
    <>
      {toolbar(<CurrencyToggle value={currency} onChange={setChosen} />)}
      <div
        className="dashboard-groups flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
        aria-busy={
          query.isFetching || (role === "manager" && targets.isFetching)
        }
      >
        <KpiStrip
          scope={scope}
          label="Angka Utama PS"
          caption={
            gap !== null ? (
              <span className="flex flex-wrap gap-x-2">
                <span>
                  {gap < 0
                    ? "Surplus"
                    : gap === 0
                      ? "Target tercapai."
                      : "Sisa Target"}
                </span>
                {gap !== 0 && (
                  <span className="tabular-nums">
                    {formatCompactMoney(Math.abs(gap), currency)}
                  </span>
                )}
              </span>
            ) : (
              periodCaption(scope, data.usd_idr_rate)
            )
          }
          items={manager ? managerKpis(view, manager) : pipelineKpis(view)}
          scale={
            current?.target ? (
              <TargetScale
                progress={current.won / current.target}
                target={formatCompactMoney(current.target, currency)}
                zero={formatCompactMoney(0, currency)}
              />
            ) : null
          }
        >
          {manager ? (
            <QuarterForecast
              insights={manager}
              currency={currency}
              rateLabel={periodCaption(scope, data.usd_idr_rate)}
            />
          ) : role === "staff" ? (
            <StatusDonut {...view} />
          ) : (
            <MixDonut {...view} summary />
          )}
        </KpiStrip>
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
    label: REPORT_LABELS.close_won,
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
    label: REPORT_LABELS.pipeline_count,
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
    item(FUNNEL_STATUS_LABELS.commit, kpi.commit, { funnel_status: "commit" }),
    item(
      `${PROJECT_LABELS.target_close_month} ${quarterLabel(scope)}`,
      kpi.closing,
      {
        status: "open",
        target_quarter: quarterKey(scope),
      },
    ),
    wonKpi(view),
    item(SALES_LABELS.renewal, kpi.renewal, {
      status: "open",
      deal_type: "renewal",
    }),
  ];
}

function managerKpis(view: View, targets: InsightsResponse): Kpi[] {
  const { data, currency, scope } = view;
  const won = wonKpi(view);
  return [
    ...targetKpis(targets, scope, currency),
    // Tanpa target, sisa target tidak ada; pipeline mengisi tempatnya.
    ...(hasTargets(targets) ? [] : [pipelineKpi(view)]),
    won,
    {
      label: SALES_LABELS.renewal,
      ...moneyKpi(data.kpi.renewal, currency, data.usd_idr_rate),
      link: {
        to: "/funnel",
        search: dealSearch(scope, { status: "open", deal_type: "renewal" }),
      },
    },
  ];
}

function MixDonut({
  data,
  currency,
  scope,
  summary,
}: View & { summary?: boolean }) {
  const navigate = useNavigate();
  const colors = {
    new: "var(--chart-1)",
    renewal: "var(--chart-2)",
    unset: "var(--muted-foreground)",
  };
  const chart =
    data.kpi.open.count === 0 ? null : (
      <DonutChart
        summary={summary}
        label="Deal Aktif per Jenis"
        unit="deal aktif"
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
    );
  return summary ? (
    <>
      <h2 className="text-lg font-semibold">Deal Aktif per Jenis</h2>
      <div className="my-auto">{chart ?? "Belum ada deal aktif."}</div>
    </>
  ) : (
    <DashboardCard
      title="Deal Aktif per Jenis"
      info="Jumlah deal baru dan renewal yang masih aktif"
      empty={!chart && "Belum ada deal aktif."}
    >
      {chart}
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
    <>
      <h2 className="text-lg font-semibold">Deal Aktif per Status</h2>
      <div className="my-auto">
        {data.kpi.open.count === 0 ? (
          "Belum ada deal aktif."
        ) : (
          <DonutChart
            summary
            label="Deal Aktif per Status"
            unit="deal aktif"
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
        )}
      </div>
    </>
  );
}

function valueBreakdown(title: string, row: CountValue) {
  return (content: ReactNode, className: string) => (
    <Popover>
      <PopoverTrigger className={className}>{content}</PopoverTrigger>
      <DataPopover aria-label={title}>
        <strong>{title}</strong>
        <span>{deals(row)}</span>
        <dl className="space-y-1">
          <div className="flex justify-between gap-2">
            <dt>IDR</dt>
            <dd className="font-semibold">{formatRupiah(row.value.idr)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>USD</dt>
            <dd className="font-semibold">{formatUsd(row.value.usd)}</dd>
          </div>
        </dl>
      </DataPopover>
    </Popover>
  );
}

function RenewalBars({ data, currency }: View) {
  return (
    <DashboardCard
      title={PROJECT_LABELS.license_end}
      info="Nilai deal berdasarkan tanggal berakhirnya lisensi"
      empty={
        data.renewals.every(({ count }) => count === 0) &&
        "Tidak ada lisensi yang tercatat berakhir dalam 90 hari terakhir atau 90 hari ke depan."
      }
    >
      <BarList
        label="Nilai Deal per Periode Berakhirnya Lisensi"
        items={data.renewals.map((bucket) => ({
          key: bucket.bucket,
          renderRow: valueBreakdown(RENEWAL_LABELS[bucket.bucket], bucket),
          label: RENEWAL_LABELS[bucket.bucket],
          note: deals(bucket),
          value: pickMoney(bucket.value, currency),
          text: money(bucket, currency, data.usd_idr_rate),
        }))}
      />
    </DashboardCard>
  );
}

function RenewalDeals({ data, currency, scope }: View) {
  return (
    <DashboardCard
      title="Renewal Terdekat"
      subtitle="90 hari terakhir dan 90 hari ke depan"
      empty={
        data.renewal_deals.length === 0 &&
        "Tidak ada lisensi yang berakhir dalam rentang ini."
      }
    >
      <DealList
        scope={scope}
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
      <RenewalBars {...view} />
      <NextStepsCard scope={scope} items={commercialAttention(data, scope)} />
      <div
        className={dashboardPair(
          data.closing_deals.length,
          data.unregistered_deals.length,
        )}
      >
        <DashboardCard
          title={`${PROJECT_LABELS.target_close_month} ${quarterLabel(scope)}`}
          info="Hanya deal aktif dengan target close pada kuartal ini yang ditampilkan."
          empty={
            data.closing_deals.length === 0 &&
            "Tidak ada deal aktif dengan target close pada kuartal ini."
          }
        >
          <DealList
            scope={scope}
            deals={data.closing_deals}
            currency={currency}
            meta={closeMonth}
          />
        </DashboardCard>
        <DashboardCard
          title={SALES_LABELS.unregistered}
          info="Deal In Funnel dan Commit, diurutkan dari nilai tertinggi"
          empty={
            data.unregistered_deals.length === 0 &&
            "Tidak ada deal In Funnel atau Commit yang belum memiliki nomor registrasi."
          }
        >
          <DealList
            scope={scope}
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
      <DashboardCard
        title="Pipeline per Orang"
        info="Bagian pekat menunjukkan Commit. Bagian pudar menunjukkan deal aktif lainnya."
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
      <NextStepsCard scope={scope} items={commercialAttention(data, scope)} />
      <div
        className={dashboardPair(
          data.overdue_deals.length,
          data.distributors.length,
        )}
      >
        <DashboardCard
          title={SALES_LABELS.overdue}
          info="Diurutkan dari target close yang paling lama terlewat"
          empty={
            data.overdue_deals.length === 0 &&
            "Tidak ada deal aktif yang melewati target close."
          }
        >
          <DealList
            scope={scope}
            deals={data.overdue_deals}
            currency={currency}
            meta={closeMonth}
          />
        </DashboardCard>
        <DashboardCard
          title="Distributor"
          info="Nilai deal aktif per distributor"
          empty={
            data.distributors.length === 0 &&
            "Belum ada distributor yang tercatat untuk deal aktif."
          }
        >
          <BarList
            label="Nilai Deal Aktif per Distributor"
            items={data.distributors.map((distributor) => ({
              key: distributor.name,
              renderRow: valueBreakdown(distributor.name, distributor),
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
      <div
        className={
          view.data.movements && !isFutureQuarter(view.scope, todayJakarta())
            ? "grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]"
            : "grid"
        }
      >
        <BrandTargetCard
          targets={targets}
          scope={view.scope}
          currency={view.currency}
        />
        <PipelineChanges report={view.data} expanded />
      </div>
      <NextStepsCard
        scope={view.scope}
        items={commercialAttention(view.data, view.scope)}
      />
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
