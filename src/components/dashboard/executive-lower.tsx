import { formatNumber } from "@shared/format";
import type { DealCurrency } from "@shared/schemas/project";
import { TENANT_DIVISION_LABELS } from "@shared/tenant";
import type {
  CommercialReport,
  DashboardDeal,
  TechnicalReport,
} from "@shared/types";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  CalendarClock,
  ChevronRight,
  FileText,
  TimerReset,
} from "lucide-react";
import { pickMoney } from "@/components/charts/currency-toggle";
import { FunnelStatusBadge } from "@/components/funnel-status-badge";
import {
  GenerateButton,
  NextStepsBody,
  useNextSteps,
} from "@/components/next-steps";
import { ProductNames } from "@/components/product-logo";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { SALES_LABELS } from "@/lib/dashboard-labels";
import {
  type DashboardScope,
  dealSearch,
  percentText,
  quarterLabel,
  ratio,
} from "@/lib/dashboard-views";
import { formatCompactMoney } from "@/lib/insights";
import { PIC_LABELS } from "@/lib/project-labels";
import { cn } from "@/lib/utils";
import type { AttentionItem } from "./attention-panel";
import { commercialAttention } from "./commercial-dashboard";
import { technicalAttention } from "./technical-dashboard";

type Props = {
  scope: DashboardScope;
  data: CommercialReport;
  technical: TechnicalReport;
  currency: DealCurrency;
};

const panel = "min-w-0 gap-2 rounded-[18px] px-4 pt-5 pb-2 @2xl/dashboard:px-6";
const heading =
  "flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground";
const title = "text-lg font-semibold tracking-tight text-foreground";
const row =
  "control-focus -mx-2 rounded-lg px-2 transition-colors hover:bg-raised";

export function ExecutiveLower({ scope, data, technical, currency }: Props) {
  return (
    <>
      <div className="grid gap-4 @min-[900px]/dashboard:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] @min-[900px]/dashboard:gap-6">
        <Attention scope={scope} data={data} technical={technical} />
        <RolePerformance scope={scope} technical={technical} />
      </div>
      <Card className={panel}>
        <div className={heading}>
          <h2 className={title}>Deal Aktif Terbesar</h2>
          <Link
            to="/funnel"
            search={dealSearch(scope, { status: "open" })}
            className="control-focus -my-2 flex min-h-11 items-center gap-2 rounded-md font-semibold text-primary hover:underline"
          >
            Buka Funnel <ArrowRight className="size-5" aria-hidden />
          </Link>
        </div>
        {data.top_deals.length ? (
          <ul className="mt-1 divide-y border-t">
            {data.top_deals.slice(0, 2).map((deal) => (
              <DealRow key={deal.id} deal={deal} currency={currency} />
            ))}
          </ul>
        ) : (
          <p className="py-4 text-sm text-muted-foreground">
            Belum ada deal aktif.
          </p>
        )}
      </Card>
    </>
  );
}

function Attention({ scope, data, technical }: Omit<Props, "currency">) {
  const navigate = useNavigate();
  const state = useNextSteps({
    filters: { tps: scope.owner, team: scope.division },
  });
  const items = [
    {
      label: SALES_LABELS.overdue,
      count: data.kpi.overdue.count,
      detail: "deal masih aktif setelah melewati target close",
      action: "Buka Funnel",
      icon: CalendarClock,
      focus: "overdue",
    },
    {
      label: "POC Perlu Ditinjau",
      count: technical.kpi.poc_attention,
      detail:
        "POC melewati tenggat, berjalan terlalu lama, atau belum memiliki hasil",
      action: "Tinjau POC",
      icon: TimerReset,
      focus: "poc",
    },
    {
      label: SALES_LABELS.unregistered,
      count: data.kpi.unregistered.count,
      detail: "deal In Funnel atau Commit belum memiliki nomor registrasi",
      action: "Lihat deal",
      icon: FileText,
      focus: "no_deal_reg",
    },
  ].filter((item) => item.count > 0);
  const more: AttentionItem[] = [
    ...commercialAttention(data, scope),
    ...technicalAttention(technical, scope),
  ].filter(
    ({ count, link }) =>
      count > 0 &&
      !["overdue", "poc", "no_deal_reg"].includes(String(link.search?.focus)),
  );
  return (
    <Card
      id="tindak-lanjut"
      tabIndex={-1}
      className={cn(panel, "@container/attention scroll-mt-24 gap-0")}
    >
      <div className={heading}>
        <h2 className={title}>Perlu Perhatian</h2>
        <span>Hari ini</span>
      </div>
      <ul className="mt-2 divide-y">
        {items.map(({ label, count, detail, action, icon: Icon, focus }) => (
          <li key={focus}>
            <Link
              to="/funnel"
              search={dealSearch(scope, { focus })}
              className={cn(
                row,
                "flex min-h-[72px] items-center gap-3 py-2 text-primary",
              )}
            >
              <span
                className={cn(
                  "grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10",
                  focus === "overdue" && "bg-destructive/10 text-destructive",
                )}
              >
                <Icon className="size-[22px]" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">
                  {label}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {formatNumber(count)} {detail}.
                </span>
              </span>
              <span
                className={cn(
                  "sr-only text-xs font-semibold @md/attention:not-sr-only",
                  focus === "overdue" && "text-destructive",
                )}
              >
                {action}
              </span>
              <ChevronRight className="size-4 shrink-0" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {!items.length && !more.length && (
        <p className="py-4 text-sm text-muted-foreground">
          Tidak ada tindakan tertunda.
        </p>
      )}
      <Dialog>
        <DialogTrigger className="flex min-h-11 items-center justify-between gap-2 border-t text-left text-sm font-semibold control-focus hover:text-link">
          {more.length
            ? `Tindak lanjut lainnya (${more.length}) dan saran AI`
            : "Saran tindak lanjut AI"}
          <ChevronRight className="size-4 shrink-0" aria-hidden />
        </DialogTrigger>
        <DialogContent
          aria-describedby={undefined}
          className="top-[8dvh] max-h-[84dvh] translate-y-0 grid-rows-[auto_auto_minmax(0,1fr)] overflow-hidden sm:max-w-2xl"
        >
          <DialogTitle className="pr-8">Tindak Lanjut dan Saran AI</DialogTitle>
          <div className="flex">
            <GenerateButton state={state} secondary />
          </div>
          <div className="min-h-0 space-y-2 overflow-y-auto overscroll-contain px-1 [scrollbar-gutter:stable]">
            {more.map(({ label, count, link, icon: Icon }) => (
              <Link
                key={label}
                to={link.to}
                search={link.search ?? {}}
                className={cn(row, "flex min-h-11 items-center gap-3 text-sm")}
              >
                <Icon className="size-5 shrink-0 text-primary" aria-hidden />
                <span className="flex-1">{label}</span>
                {formatNumber(count)}
                <ChevronRight
                  className="size-4 shrink-0 text-primary"
                  aria-hidden
                />
              </Link>
            ))}
            <NextStepsBody
              state={state}
              onOpenDeal={(project) =>
                void navigate({ to: "/funnel", search: { project } })
              }
            />
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function RolePerformance({
  scope,
  technical: { kpi },
}: Pick<Props, "scope" | "technical">) {
  const metrics = [
    {
      label: PIC_LABELS.ps,
      count: kpi.won,
      total: kpi.won + kpi.lost,
      detail: "deal dimenangkan.",
      empty: "Belum ada deal yang ditutup.",
      color: "bg-primary",
    },
    {
      label: PIC_LABELS.tps,
      count: kpi.poc_success,
      total: kpi.poc_success + kpi.poc_failed,
      detail: "POC berhasil.",
      empty: "Belum ada POC yang selesai.",
      color: "bg-activity",
    },
  ];
  return (
    <Card className={cn(panel, "gap-5 pb-6")}>
      <div className={heading}>
        <h2 className={title}>Kinerja per Peran</h2>
        <span>{quarterLabel(scope)}</span>
      </div>
      <div className="flex flex-col gap-5">
        {metrics.map(({ label, count, total, detail, empty, color }) => {
          const progress = ratio(count, total);
          return (
            <div key={label}>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">{label}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {total
                      ? `${formatNumber(count)} dari ${formatNumber(total)} ${detail}`
                      : empty}
                  </p>
                </div>
                <span className="text-2xl font-bold tabular-nums">
                  {percentText(progress)}
                </span>
              </div>
              <div aria-hidden className="mt-3.5 h-[7px] rounded-full bg-muted">
                <div
                  className={cn("data-bar h-full rounded-full", color)}
                  style={{ width: `${(progress ?? 0) * 100}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function DealRow({
  deal,
  currency,
}: {
  deal: DashboardDeal;
  currency: DealCurrency;
}) {
  const shown =
    pickMoney(deal.value, currency) > 0
      ? currency
      : currency === "IDR"
        ? "USD"
        : "IDR";
  const amount = pickMoney(deal.value, shown);
  return (
    <li>
      <Link
        to="/funnel"
        search={{ project: deal.id }}
        className={cn(
          row,
          "grid min-h-[54px] grid-cols-[1fr_auto_auto_auto] max-[374px]:grid-cols-[1fr_auto_auto] items-center gap-x-2 gap-y-0.5 py-3 text-xs text-muted-foreground [overflow-wrap:anywhere] @4xl/dashboard:grid-cols-[1.6fr_1fr_2.5fr_1fr_1fr_auto] @4xl/dashboard:gap-x-4",
        )}
      >
        <span className="font-semibold text-sm text-foreground max-[374px]:col-span-full">
          {deal.customer}
        </span>
        <span className="col-span-full row-start-2 @4xl/dashboard:col-auto @4xl/dashboard:row-auto">
          <ProductNames names={deal.products} />
        </span>
        <span className="col-span-full row-start-3 max-[374px]:row-start-4 flex flex-wrap gap-x-5 @4xl/dashboard:col-auto @4xl/dashboard:row-auto @4xl/dashboard:grid @4xl/dashboard:grid-cols-2">
          {deal.pics?.length ? (
            (["tps", "ps"] as const).map((division) => {
              const names = deal.pics
                ?.filter((pic) => pic.division === division)
                .map((pic) => pic.name)
                .join(", ");
              return names ? (
                <span
                  key={division}
                  className={division === "ps" ? "col-start-2" : undefined}
                >
                  {TENANT_DIVISION_LABELS[division]}&ensp;{names}
                </span>
              ) : null;
            })
          ) : (
            <span className="col-span-full">{deal.owner}</span>
          )}
        </span>
        <FunnelStatusBadge
          status={deal.funnel_status}
          className="justify-self-start"
        />
        <span className="text-right font-semibold text-sm text-foreground tabular-nums">
          {amount > 0 ? formatCompactMoney(amount, shown) : "–"}
        </span>
        <ChevronRight className="size-4" aria-hidden />
      </Link>
    </li>
  );
}
