// Dashboard eksekutif gabungan: pencapaian perusahaan, perbandingan PS dan TPS,
// deal terbesar, dan risiko. Admin juga melihat kelengkapan data.
import { formatNumber } from "@shared/format";
import type { DealCurrency, ProjectFocus } from "@shared/schemas/project";
import type { CommercialReport } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { BarList } from "@/components/charts/bar-list";
import {
  CurrencyToggle,
  defaultCurrency,
  pickMoney,
} from "@/components/charts/currency-toggle";
import { QueryError } from "@/components/query-error";
import {
  commercialQueryOptions,
  targetInsightsQueryOptions,
  technicalQueryOptions,
} from "@/lib/dashboard-data";
import {
  DASHBOARD_DIVISION_LABELS,
  type DashboardScope,
  dealSearch,
  quarterLabel,
} from "@/lib/dashboard-views";
import { AttentionPanel } from "./attention-panel";
import { BrandTargetCard, hasTargets, targetKpis } from "./brand-targets";
import {
  closeMonth,
  commercialAttention,
  deals,
  money,
  periodCaption,
  pipelineKpi,
  StatusDonut,
} from "./commercial-dashboard";
import { DashboardCard } from "./dashboard-card";
import { DashboardSkeleton } from "./dashboard-skeleton";
import { DealList } from "./deal-list";
import { KpiStrip } from "./kpi-strip";
import { NextStepsCard } from "./next-steps-card";
import { QuarterForecast } from "./quarter-forecast";
import {
  pocSuccessKpi,
  technicalAttention,
  winRateKpi,
} from "./technical-dashboard";

export function ExecutiveDashboard({
  scope,
  admin,
}: {
  scope: DashboardScope;
  admin: boolean;
}) {
  const commercial = useQuery(commercialQueryOptions(scope));
  const technical = useQuery(technicalQueryOptions(scope));
  const targets = useQuery(targetInsightsQueryOptions(scope));
  const [chosen, setChosen] = useState<DealCurrency | null>(null);
  const failed = [commercial, technical, targets].find((q) => q.isError);
  if (failed) {
    return (
      <QueryError error={failed.error} onRetry={() => void failed.refetch()} />
    );
  }
  if (!commercial.data || !technical.data || !targets.data) {
    return <DashboardSkeleton />;
  }
  const data = commercial.data;
  const currency =
    chosen ??
    defaultCurrency([
      data.kpi.open.value,
      data.kpi.won.value,
      ...targets.data.products.map((product) => product.target),
    ]);
  const view = { data, currency, scope };
  const risk = { data: technical.data, scope };
  return (
    <div
      className="flex flex-col gap-6"
      aria-busy={commercial.isPlaceholderData}
    >
      <KpiStrip
        scope={scope}
        label="Angka utama perusahaan"
        caption={periodCaption(scope, data.usd_idr_rate)}
        actions={<CurrencyToggle value={currency} onChange={setChosen} />}
        items={[
          ...targetKpis(targets.data, scope, currency),
          ...(hasTargets(targets.data) ? [] : [pipelineKpi(view)]),
          winRateKpi(risk),
          pocSuccessKpi(technical.data),
        ]}
      />
      <AttentionPanel
        items={[
          ...commercialAttention(data, scope),
          ...technicalAttention(technical.data, scope),
        ]}
      />
      <NextStepsCard scope={scope} />
      <div className="grid gap-6 lg:grid-cols-2">
        <DashboardCard
          title={`Forecast ${scope.year}`}
          subtitle="Close Won ditambah deal open menurut target close"
        >
          <QuarterForecast insights={targets.data} currency={currency} />
        </DashboardCard>
        <BrandTargetCard
          targets={targets.data}
          scope={scope}
          currency={currency}
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {data.divisions.length > 1 ? (
          <DivisionCard {...view} />
        ) : (
          <StatusDonut {...view} />
        )}
        <DashboardCard
          title="Deal open terbesar"
          subtitle="Klik untuk membuka detail deal"
          empty={data.top_deals.length === 0 && "Belum ada deal open."}
        >
          <DealList
            deals={data.top_deals.slice(0, 6)}
            currency={currency}
            meta={(deal) => closeMonth(deal) || "target close belum diisi"}
          />
        </DashboardCard>
      </div>
      {admin ? <DataQualityCard data={data} scope={scope} /> : null}
    </div>
  );
}

function DivisionCard({
  data,
  currency,
  scope,
}: {
  data: CommercialReport;
  currency: DealCurrency;
  scope: DashboardScope;
}) {
  const rate = data.usd_idr_rate;
  const metrics = [
    ["won", `Close Won ${quarterLabel(scope)}`],
    ["commit", "Commit"],
    ["open", "Pipeline open"],
  ] as const;
  return (
    <DashboardCard
      title="PS dan TPS"
      subtitle="Nilai deal yang diikuti tiap divisi"
      footer={
        <span className="text-muted-foreground">
          Deal bersama dihitung di kedua divisi.
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        {metrics.map(([key, label]) => (
          <section key={key} aria-label={label}>
            <h3 className="px-2 pb-1 text-muted-foreground text-xs">{label}</h3>
            <BarList
              label={`${label} per divisi`}
              items={[...data.divisions].reverse().map((row) => ({
                key: row.division,
                label: DASHBOARD_DIVISION_LABELS[row.division],
                note: deals(row[key]),
                value: pickMoney(row[key].value, currency),
                text: money(row[key], currency, rate),
              }))}
            />
          </section>
        ))}
      </div>
    </DashboardCard>
  );
}

function DataQualityCard({
  data: { quality },
  scope,
}: {
  data: CommercialReport;
  scope: DashboardScope;
}) {
  const navigate = useNavigate();
  const rows: { focus: ProjectFocus; label: string; missing: number }[] = [
    { focus: "no_value", label: "Nilai deal", missing: quality.no_value },
    {
      focus: "no_target_close",
      label: "Target close",
      missing: quality.no_target_close,
    },
    {
      focus: "no_deal_type",
      label: "Jenis deal",
      missing: quality.no_deal_type,
    },
    {
      focus: "no_distributor",
      label: "Distributor",
      missing: quality.no_distributor,
    },
  ];
  return (
    <DashboardCard
      title="Kelengkapan data"
      subtitle={`Kolom yang belum diisi di ${formatNumber(quality.open)} deal open`}
      empty={
        rows.every(({ missing }) => missing === 0) &&
        "Semua deal open sudah lengkap."
      }
    >
      <BarList
        label="Deal open dengan kolom kosong"
        onSelect={(focus) =>
          void navigate({ to: "/funnel", search: dealSearch(scope, { focus }) })
        }
        items={rows
          .filter(({ missing }) => missing > 0)
          .sort((a, b) => b.missing - a.missing)
          .map(({ focus, label, missing }) => ({
            key: focus,
            label,
            value: missing,
            text: `${missing} deal kosong`,
          }))}
      />
    </DashboardCard>
  );
}
