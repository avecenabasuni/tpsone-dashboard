import { todayJakarta } from "@shared/dates";
// Dashboard eksekutif gabungan: pencapaian perusahaan, perbandingan PS dan TPS,
// deal terbesar, dan risiko. Admin juga melihat kelengkapan data.

import { formatNumber } from "@shared/format";
import type { DealCurrency, ProjectFocus } from "@shared/schemas/project";
import type { CommercialReport } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { BarList } from "@/components/charts/bar-list";
import {
  CurrencyToggle,
  defaultCurrency,
} from "@/components/charts/currency-toggle";
import { QueryError } from "@/components/query-error";
import {
  commercialQueryOptions,
  targetInsightsQueryOptions,
  technicalQueryOptions,
} from "@/lib/dashboard-data";
import {
  type DashboardScope,
  dealSearch,
  isFutureQuarter,
} from "@/lib/dashboard-views";
import { PROJECT_LABELS } from "@/lib/project-labels";
import { DashboardCard } from "./dashboard-card";
import { DashboardSkeleton } from "./dashboard-skeleton";
import { BrandChart } from "./executive-charts";
import { ExecutiveLower } from "./executive-lower";
import { ExecutiveRenewals } from "./executive-renewals";
import { ExecutiveSummary } from "./executive-summary";
import { PipelineChanges } from "./pipeline-changes";

export function ExecutiveDashboard({
  scope,
  admin,
  toolbar,
}: {
  scope: DashboardScope;
  admin: boolean;
  toolbar: (toggle: ReactNode) => ReactNode;
}) {
  const commercial = useQuery(commercialQueryOptions(scope));
  const technical = useQuery(technicalQueryOptions(scope));
  const targets = useQuery(targetInsightsQueryOptions(scope));
  const [chosen, setChosen] = useState<DealCurrency | null>(null);
  const failed = [commercial, technical, targets].find((q) => q.isError);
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
    !commercial.data ||
    !technical.data ||
    !targets.data ||
    commercial.isPlaceholderData ||
    technical.isPlaceholderData ||
    targets.isPlaceholderData
  ) {
    return (
      <>
        {toolbar(null)}
        <DashboardSkeleton />
      </>
    );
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
  return (
    <>
      {toolbar(<CurrencyToggle value={currency} onChange={setChosen} />)}
      <div
        aria-busy={
          commercial.isFetching || technical.isFetching || targets.isFetching
        }
        className="dashboard-groups flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
      >
        <ExecutiveSummary
          {...view}
          targets={targets.data}
          technical={technical.data}
        />
        <div
          className={
            data.movements && !isFutureQuarter(scope, todayJakarta())
              ? "grid gap-4 @min-[900px]/dashboard:grid-cols-[1.45fr_1fr] @min-[900px]/dashboard:gap-6"
              : "grid"
          }
        >
          <BrandChart targets={targets.data} currency={currency} />
          <PipelineChanges report={data} expanded />
        </div>
        <ExecutiveRenewals />
        <ExecutiveLower {...view} technical={technical.data} />
        {admin ? <DataQualityCard data={data} scope={scope} /> : null}
      </div>
    </>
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
    {
      focus: "no_value",
      label: PROJECT_LABELS.deal_value,
      missing: quality.no_value,
    },
    {
      focus: "no_target_close",
      label: PROJECT_LABELS.target_close_month,
      missing: quality.no_target_close,
    },
    {
      focus: "no_deal_type",
      label: PROJECT_LABELS.deal_type,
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
      title="Kelengkapan Data"
      subtitle={`${formatNumber(quality.open)} deal aktif`}
      info="Setiap kategori menunjukkan jumlah deal aktif yang belum memiliki data tersebut."
      empty={
        rows.every(({ missing }) => missing === 0) &&
        (quality.open
          ? "Data semua deal aktif sudah lengkap."
          : "Belum ada deal aktif.")
      }
    >
      <BarList
        label="Deal Aktif dengan Data Belum Lengkap"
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
            text: `${formatNumber(missing)} deal`,
          }))}
      />
    </DashboardCard>
  );
}
