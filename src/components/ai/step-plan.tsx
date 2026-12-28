// Rencana kerja dari tool `show_steps`: urutan langkah bernomor. AI hanya
// menulis tindakan dan alasannya; data deal diisi server dari database.

import { formatTanggal } from "@shared/format";
import { STAGE_KEYS, STAGES, type StageKey, stageOf } from "@shared/stages";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  CalendarClock,
  CalendarDays,
  Clock3,
  ListChecks,
  type LucideIcon,
  PencilLine,
  Zap,
} from "lucide-react";
import { type ReactNode, useContext, useId, useState } from "react";
import { z } from "zod";
import { ChatNavigateContext } from "@/components/ai/deal-link";
import { TargetClose } from "@/components/target-close";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCompactMoney } from "@/lib/insights";
import { cn } from "@/lib/utils";

const dealSchema = z.object({
  id: z.string(),
  customer: z.string(),
  products: z.array(z.string()),
  owner: z.string().nullish(),
  current_stage: z.enum(STAGE_KEYS).nullish(),
  is_closed: z.boolean().nullish(),
  deal_value: z.number().nullish(),
  deal_currency: z.enum(["IDR", "USD"]).nullish(),
  target_close_month: z.string().nullish(),
  days_since_update: z.number().nullish(),
  poc_end: z.string().nullish(),
  poc_result: z.string().nullish(),
  target_close_overdue: z.boolean().default(false),
  poc_overdue: z.boolean().default(false),
});

const planSchema = z.object({
  title: z.string(),
  steps: z
    .array(
      z.object({
        action: z.string(),
        reason: z.string().nullish(),
        priority: z.enum(["now", "week", "later"]),
        deals: z.array(dealSchema),
        /** Deal lain untuk langkah ini yang tidak dikirim server. */
        more: z.number().default(0),
      }),
    )
    .min(1),
});

export type Plan = z.output<typeof planSchema>;
type Step = Plan["steps"][number];
type Deal = Step["deals"][number];

/** Rencana dari output `show_steps`, atau null bila gagal atau tidak dikenali. */
export function planOf(output: unknown): Plan | null {
  const parsed = z.object({ plan: planSchema }).safeParse(output);
  return parsed.success ? parsed.data.plan : null;
}

const PRIORITIES: Record<
  Step["priority"],
  { label: string; icon: LucideIcon; marker: string }
> = {
  now: {
    label: "Sekarang",
    icon: Zap,
    marker: "bg-brand text-brand-foreground",
  },
  week: {
    label: "Minggu Ini",
    icon: CalendarDays,
    marker: "bg-intelligence/10 text-intelligence ring-1 ring-intelligence/30",
  },
  later: {
    label: "Nanti",
    icon: Clock3,
    marker: "bg-muted text-muted-foreground ring-1 ring-border",
  },
};

const FEW_DEALS = 2;
/** Stage sebelum deal ditutup, untuk bilah kemajuan. */
const OPEN_STAGES = STAGES.filter((stage) => stage.group !== "final");

export function StepPlan({
  plan,
  onDraft,
}: {
  plan: Plan;
  /** Mengisi kolom pesan; pengguna yang mengirim. */
  onDraft: (text: string) => void;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex w-full min-w-0 flex-col gap-4 rounded-2xl border bg-card p-4"
    >
      <div className="flex items-start gap-2">
        <ListChecks
          aria-hidden="true"
          className="mt-0.5 size-4 shrink-0 text-intelligence"
        />
        <h3 id={id} className="min-w-0 flex-1 font-medium">
          {plan.title}
        </h3>
        <span className="shrink-0 text-muted-foreground text-xs leading-5">
          {plan.steps.length} langkah
        </span>
      </div>
      <ol className="flex flex-col">
        {plan.steps.map((step, index) => (
          <StepItem
            // biome-ignore lint/suspicious/noArrayIndexKey: urutannya tetap setelah tampil.
            key={`${index}-${step.action}`}
            step={step}
            number={index + 1}
            onDraft={onDraft}
          />
        ))}
      </ol>
    </section>
  );
}

function StepItem({
  step,
  number,
  onDraft,
}: {
  step: Step;
  number: number;
  onDraft: (text: string) => void;
}) {
  const [all, setAll] = useState(false);
  const { label, icon: Icon, marker } = PRIORITIES[step.priority];
  const deals = all ? step.deals : step.deals.slice(0, FEW_DEALS);
  const hidden = step.deals.length - deals.length;
  return (
    <li className="group/plan relative flex gap-3 pb-5 last:pb-0">
      <span
        aria-hidden="true"
        className="absolute top-8 bottom-1 left-3.5 w-px bg-border group-last/plan:hidden"
      />
      <span
        aria-hidden="true"
        className={cn(
          "grid size-7 shrink-0 place-items-center rounded-sm font-medium text-xs tabular-nums",
          marker,
        )}
      >
        {number}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
        <div className="flex flex-col items-start gap-1.5">
          <p className="font-medium">{step.action}</p>
          <Badge variant="outline">
            <Icon />
            {label}
          </Badge>
          {step.reason ? (
            <p className="text-muted-foreground text-xs leading-5">
              {step.reason}
            </p>
          ) : null}
        </div>
        {deals.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {deals.map((deal) => (
              <li key={deal.id}>
                <DealCard deal={deal} />
              </li>
            ))}
          </ul>
        ) : null}
        {step.more > 0 && hidden === 0 ? (
          <p className="text-muted-foreground text-xs">
            Dan {step.more} deal lain dengan tindakan yang sama.
          </p>
        ) : null}
        <div className="-mx-2 flex flex-wrap">
          {hidden > 0 ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-xs"
              onClick={() => setAll(true)}
            >
              Lihat {hidden} deal lainnya
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-2 text-xs"
            onClick={() => onDraft(draftFor(step))}
          >
            <PencilLine />
            Siapkan draf
          </Button>
        </div>
      </div>
    </li>
  );
}

function draftFor({ action, deals }: Step): string {
  const names = deals.map(nameOf);
  return names.length > 0
    ? `Bantu kerjakan: ${action} (${names.join("; ")})`
    : `Bantu kerjakan: ${action}`;
}

function nameOf(deal: Deal): string {
  return [deal.customer, deal.products.join(" + ")].filter(Boolean).join(" / ");
}

function DealCard({ deal }: { deal: Deal }) {
  const onNavigate = useContext(ChatNavigateContext);
  const target = deal.target_close_month;
  const poc =
    deal.current_stage === "poc" && !deal.poc_result ? deal.poc_end : null;
  const facts = [
    deal.owner ? `PIC ${deal.owner}` : null,
    deal.deal_value && deal.deal_currency
      ? formatCompactMoney(deal.deal_value, deal.deal_currency)
      : null,
    typeof deal.days_since_update === "number" && deal.days_since_update > 0
      ? `${deal.days_since_update} hari tanpa update`
      : null,
  ].filter(Boolean);
  return (
    <Link
      to="/funnel"
      search={{ project: deal.id }}
      onClick={onNavigate}
      className="group/deal flex min-w-0 flex-col gap-2 rounded-xl border bg-raised p-3 text-xs outline-none transition-colors hover:border-intelligence/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-sm">{deal.customer}</span>
          <span className="block text-muted-foreground">
            {deal.products.join(", ")}
          </span>
        </span>
        <ArrowUpRight
          aria-hidden="true"
          className="mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-colors group-hover/deal:text-intelligence"
        />
      </span>
      <StageBar stage={deal.current_stage ?? null} />
      <span className="text-muted-foreground tabular-nums">
        {facts.join(", ")}
      </span>
      {poc ? (
        <Deadline late={deal.poc_overdue}>
          POC selesai {formatTanggal(poc)}
        </Deadline>
      ) : null}
      {target ? (
        <Deadline late={deal.target_close_overdue}>
          Target close <TargetClose value={target} />
        </Deadline>
      ) : null}
    </Link>
  );
}

function Deadline({ late, children }: { late: boolean; children: ReactNode }) {
  return (
    <span
      className={cn(
        "flex items-center gap-1",
        late ? "text-destructive" : "text-muted-foreground",
      )}
    >
      <CalendarClock aria-hidden="true" className="size-3.5 shrink-0" />
      <span>
        {children}
        {late ? ", sudah lewat" : ""}
      </span>
    </span>
  );
}

/** Posisi deal di funnel, dari Presentation sampai Tech Proposal. */
function StageBar({ stage }: { stage: StageKey | null }) {
  if (!stage) {
    return <span className="text-muted-foreground">Belum ada stage</span>;
  }
  const { label, order, group } = stageOf(stage);
  if (group === "final") return <span className="font-medium">{label}</span>;
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className="flex flex-1 gap-0.5">
        {OPEN_STAGES.map((item) => (
          <span
            key={item.key}
            className={cn(
              "h-1.5 flex-1 rounded-sm",
              item.order <= order ? "bg-intelligence" : "bg-muted",
            )}
          />
        ))}
      </span>
      <span className="shrink-0">
        {label}
        <span className="text-muted-foreground tabular-nums">
          {` ${order}/${OPEN_STAGES.length}`}
        </span>
      </span>
    </span>
  );
}
