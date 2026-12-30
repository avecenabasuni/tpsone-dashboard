import { PanelChange } from "./panel-change";
// Riwayat perubahan deal (dari audit log): siapa mengubah apa dan kapan.

import { DEAL_TYPE_LABELS } from "@shared/deal-fields";
import { formatDealValue, formatTanggal } from "@shared/format";
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import { updateSources } from "@shared/schemas/intelligence";
import { type DealCurrency, POC_RESULT_LABELS } from "@shared/schemas/project";
import type { HistoryValue, ProjectHistoryEntry } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { Bot } from "lucide-react";
import { useState } from "react";
import { QueryError } from "@/components/query-error";
import { TargetClose } from "@/components/target-close";
import { Button } from "@/components/ui/button";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import {
  activityDateFormat,
  projectHistoryQueryOptions,
} from "@/lib/project-activity";
import { PROJECT_LABELS, SALES_PIC_LABEL } from "@/lib/project-labels";

const FIELD_SUBJECTS: Record<string, string> = {
  customer_id: "Customer",
  project_name: "Nama project",
  owner_id: "Pemilik",
  sales_person_id: SALES_PIC_LABEL,
  sales_division_id: "Divisi Sales",
  quotation_sent_on: "Tanggal kirim quotation",
  closed_on: "Tanggal penutupan",
  deal_value: "Nilai deal",
  deal_currency: "Mata uang",
  bant_budget: "BANT Budget",
  bant_authority: "BANT Authority",
  bant_need: "BANT Need",
  bant_timeline: "BANT Timeline",
  poc_start: "POC mulai",
  poc_end: "POC selesai",
  poc_result: "Status POC",
  notes: "Catatan",
  deal_type: "Jenis deal",
  target_close_month: "Target close",
  distributor: "Distributor",
  deal_reg: "Deal reg",
  license_end: "Lisensi berakhir",
  funnel_status: "Status funnel",
  products: "Produk",
  date: "Tanggal",
};

// "Nilai deal diubah" adalah kalimat. Pada rincian, "Nilai Deal" berdiri sendiri.
const FIELD_LABELS: Record<string, string> = {
  ...FIELD_SUBJECTS,
  ...PROJECT_LABELS,
  closed_on: "Tanggal Penutupan",
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function lookup<T extends string>(
  labels: Record<T, string>,
  value: string,
): string {
  return (labels as Record<string, string>)[value] ?? value;
}

function formatValue(
  field: string,
  value: HistoryValue,
  currency: DealCurrency,
) {
  if (value === null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  if (field === "deal_value" && typeof value === "number") {
    return formatDealValue(value, currency);
  }
  const text = String(value);
  if (field === "funnel_status") return lookup(FUNNEL_STATUS_LABELS, text);
  if (field === "deal_type") return lookup(DEAL_TYPE_LABELS, text);
  if (field === "poc_result") return lookup(POC_RESULT_LABELS, text);
  if (field === "target_close_month") return <TargetClose value={text} />;
  if (
    [
      "date",
      "poc_start",
      "poc_end",
      "license_end",
      "quotation_sent_on",
      "closed_on",
    ].includes(field) &&
    ISO_DATE.test(text)
  )
    return formatTanggal(text);
  return text;
}

// Entri diurutkan dari yang terbaru. Telusuri perubahan mata uang ke belakang
// agar nilai deal lama tidak mengikuti mata uang project saat ini.
function withCurrencies(entries: ProjectHistoryEntry[], current: DealCurrency) {
  let currency = current;
  return entries.map((entry) => {
    const change = entry.changes.find((item) => item.field === "deal_currency");
    const after =
      change?.after === "USD" || change?.after === "IDR"
        ? change.after
        : currency;
    const before =
      change?.before === "USD" || change?.before === "IDR"
        ? change.before
        : after;
    currency = before;
    return { entry, before, after };
  });
}

function title(entry: ProjectHistoryEntry): string {
  switch (entry.kind) {
    case "created":
      return entry.detail ?? "Deal dibuat";
    case "deleted":
      return "Deal dihapus";
    case "updated":
      return entry.changes.length === 1
        ? `${FIELD_SUBJECTS[entry.changes[0]?.field ?? ""] ?? "Data"} diubah`
        : `${entry.changes.length} perubahan pada project`;
    case "stage_added":
      return `Stage ${entry.detail ?? ""} dicatat`;
    case "stage_changed":
      return `Tanggal stage ${entry.detail ?? ""} diubah`;
    case "stage_removed":
      return `Stage ${entry.detail ?? ""} dihapus`;
    case "division_joined":
      return `${entry.detail ?? "Tim lain"} bergabung ke deal`;
    case "division_left":
      return `${entry.detail ?? "Tim lain"} keluar dari deal`;
  }
}

export function ProjectHistory({
  projectId,
  currency,
}: {
  projectId: string;
  currency: DealCurrency;
}) {
  const query = useQuery(projectHistoryQueryOptions(projectId));
  const [visible, setVisible] = useState(10);
  if (query.isPending) {
    return (
      <LoadingBlock label="Memuat riwayat perubahan…">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </LoadingBlock>
    );
  }
  if (query.isError) {
    return (
      <QueryError error={query.error} onRetry={() => void query.refetch()} />
    );
  }
  const items = query.data.items;
  if (items.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Belum ada perubahan yang tercatat untuk deal ini.
      </p>
    );
  }
  return (
    <>
      <ol className="flex flex-col gap-1" aria-label="Riwayat Perubahan">
        {withCurrencies(items.slice(0, visible), currency).map(
          ({ entry, before, after }) => (
            <PanelChange
              key={entry.id}
              title={title(entry)}
              actor={entry.actor?.short_name ?? "Sistem"}
              actorId={entry.actor?.id}
              metadata={
                <>
                  {entry.source === "ai" ? (
                    <Bot className="size-3.5" aria-label="Lewat Asisten AI" />
                  ) : entry.source !== "manual" ? (
                    updateSources[entry.source]
                  ) : null}
                  <time dateTime={new Date(entry.at).toISOString()}>
                    {activityDateFormat.format(entry.at)}
                  </time>
                </>
              }
            >
              {entry.changes.length > 0 ? (
                <dl className="flex flex-col gap-3 text-xs">
                  {entry.changes.map((change) => (
                    <div key={change.field} className="grid gap-1">
                      <dt
                        className={
                          entry.changes.length === 1
                            ? "sr-only"
                            : "font-semibold"
                        }
                      >
                        {FIELD_LABELS[change.field] ?? "Atribut Project"}
                      </dt>
                      <dd className="min-w-0 text-sm tabular-nums">
                        {entry.kind === "updated" ||
                        entry.kind === "stage_changed" ? (
                          <div className="grid gap-2 sm:grid-cols-2 sm:gap-4 [&>div]:min-w-0 [overflow-wrap:anywhere]">
                            <div>
                              <span className="mb-1 block text-xs text-muted-foreground">
                                Sebelum
                              </span>
                              <span className="whitespace-pre-wrap">
                                {formatValue(
                                  change.field,
                                  change.before,
                                  before,
                                )}
                              </span>
                            </div>
                            <div>
                              <span className="mb-1 block text-xs text-muted-foreground">
                                Sesudah
                              </span>
                              <span className="whitespace-pre-wrap font-semibold">
                                {formatValue(change.field, change.after, after)}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <span>
                            {formatValue(
                              change.field,
                              entry.kind === "stage_removed"
                                ? change.before
                                : change.after,
                              currency,
                            )}
                          </span>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </PanelChange>
          ),
        )}
      </ol>
      {visible < items.length && (
        <Button
          className="mt-3 w-full"
          variant="outline"
          onClick={() => setVisible((count) => count + 10)}
        >
          Lihat perubahan sebelumnya
        </Button>
      )}
    </>
  );
}
