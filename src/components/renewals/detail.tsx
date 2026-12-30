import { formatDealValue, formatTanggal } from "@shared/format";
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormDialog } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { ProfileName } from "@/components/member-profile";
import { PanelActivity } from "@/components/panel-activity";
import {
  PanelField,
  PanelPeople,
  PanelPerson,
  PanelTabs,
  panelFieldGrid,
  panelTabViewport,
} from "@/components/panel-patterns";
import { ProductLogo } from "@/components/product-logo";
import { QueryError } from "@/components/query-error";
import { SaveLabel } from "@/components/save-label";
import { TargetClose } from "@/components/target-close";
import { Button } from "@/components/ui/button";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Disclosure } from "@/components/ui/disclosure";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { activitiesQueryOptions } from "@/lib/activities";
import { ApiError, apiErrorToastMessage, unwrap } from "@/lib/api-error";
import {
  PIC_LABELS,
  PROJECT_LABELS,
  SALES_PIC_LABEL,
} from "@/lib/project-labels";
import { queryKeys } from "@/lib/query-keys";
import {
  type ContractDetail,
  type Decision,
  expiry,
  refreshRenewals,
  renewals,
  serviceLabels,
  shortDate,
} from "@/lib/renewals";
import { PanelChange } from "../panel-change";
import { SalesProfile } from "../sales-profile";
import { Choice } from "./fields";
import { DealDialog } from "./forms";
import { Status } from "./register";

const actions: Record<string, string> = {
  created: "Kontrak dicatat",
  link: "Deal renewal ditautkan",
  unlink: "Tautan deal dilepas",
  renewed: "Periode baru disimpan",
  corrected: "Periode dikoreksi",
  edit: "Kontrak diperbarui",
  assign_marketing: "Penugasan Marketing diperbarui",
  resume: "Pemantauan dilanjutkan",
  stop: "Pemantauan dihentikan",
  quotation: "Tanggal kirim quotation diperbarui",
  closed_without_renewal: "Deal ditutup tanpa perpanjangan",
};
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
function ContractHeadline({ item }: { item: ContractDetail }) {
  const due = expiry(item.ends_on);
  const tracking = item.status !== "renewed" && item.status !== "stopped";
  if (!item.currency && !tracking) return null;
  return (
    <div className="mt-3 space-y-1">
      {item.currency && (
        <>
          <p className="text-xs text-muted-foreground">Nilai Kontrak</p>
          <p className="text-2xl font-semibold leading-tight tracking-tight tabular-nums sm:text-3xl">
            {item.amount == null
              ? "Belum diisi"
              : formatDealValue(item.amount, item.currency)}
          </p>
        </>
      )}
      {tracking && (
        <p className="text-xs font-medium tabular-nums">
          <time
            dateTime={item.ends_on}
            className={
              due.overdue
                ? "text-destructive"
                : due.urgent
                  ? "text-warning"
                  : "text-muted-foreground"
            }
          >
            Berakhir {due.label.toLowerCase()}
          </time>
        </p>
      )}
    </div>
  );
}
function ContractSummary({ item }: { item: ContractDetail }) {
  return (
    <>
      <dl className={panelFieldGrid}>
        <PanelField label="Tanggal Berakhir">
          <Link
            to="/renewals"
            search={{ month: item.ends_on.slice(0, 7) }}
            className="panel-data-link"
            title="Filter Renewals berdasarkan bulan berakhir"
          >
            <time dateTime={item.ends_on}>{formatTanggal(item.ends_on)}</time>
          </Link>
        </PanelField>
        <PanelField label="Status Renewal">
          <Status item={item} linked />
        </PanelField>
        <PanelField label="Jenis Renewal">
          <Link
            to="/renewals"
            search={{ kind: item.kind }}
            className="panel-data-link"
            title="Filter Renewals berdasarkan jenis renewal"
          >
            {serviceLabels[item.kind]}
          </Link>
        </PanelField>
        {item.source_id && item.project_name && (
          <PanelField label="Project Asal">
            <Link
              to="/funnel"
              search={{ project: item.source_id }}
              className="panel-data-link"
            >
              {item.project_name}
            </Link>
          </PanelField>
        )}
        {item.contract_number && (
          <PanelField label="Nomor Kontrak">{item.contract_number}</PanelField>
        )}
        {item.starts_on && (
          <PanelField label="Tanggal Mulai">
            {shortDate(item.starts_on)}
          </PanelField>
        )}
        {item.next_reminder && (
          <PanelField label="Pengingat Berikutnya">
            <time dateTime={item.next_reminder}>
              {formatTanggal(item.next_reminder)}
            </time>
          </PanelField>
        )}
        {item.successor_id && item.currency && (
          <PanelField label="Quotation">
            {item.quotation_sent_on
              ? `Dikirim ${shortDate(item.quotation_sent_on)}`
              : "Pengiriman belum tercatat"}
          </PanelField>
        )}
      </dl>
      {item.notes && (
        <div className="text-sm">
          <h3 className="text-base font-semibold leading-snug">
            Catatan Kontrak
          </h3>
          <p className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {item.notes}
          </p>
        </div>
      )}
      <PanelPeople>
        <PanelPerson
          roleLabel={PIC_LABELS.ps}
          name={item.owner}
          nameContent={
            <ProfileName
              person={{ id: item.owner_id, full_name: item.owner }}
            />
          }
        />
        {item.technical_owner && (
          <PanelPerson
            roleLabel={PIC_LABELS.tps}
            name={item.technical_owner}
            nameContent={
              item.technical_owner_id ? (
                <ProfileName
                  person={{
                    id: item.technical_owner_id,
                    full_name: item.technical_owner,
                  }}
                />
              ) : undefined
            }
          />
        )}
        {item.marketing_owner && (
          <PanelPerson
            roleLabel="PIC Marketing"
            name={item.marketing_owner}
            nameContent={
              item.marketing_owner_id ? (
                <ProfileName
                  person={{
                    id: item.marketing_owner_id,
                    full_name: item.marketing_owner,
                  }}
                />
              ) : undefined
            }
          />
        )}
        {item.sales_person && (
          <PanelPerson
            roleLabel={SALES_PIC_LABEL}
            name={item.sales_person}
            nameContent={
              item.sales_person_id ? (
                <SalesProfile
                  id={item.sales_person_id}
                  name={item.sales_person}
                />
              ) : undefined
            }
          />
        )}
      </PanelPeople>
    </>
  );
}

function ProjectActivities({ id, renewal }: { id: string; renewal: boolean }) {
  const result = useQuery(
    activitiesQueryOptions({ project_id: id, limit: "3" }),
  );
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h3 className="text-base font-semibold">
          {renewal ? "Aktivitas Renewal" : "Aktivitas Project Asal"}
        </h3>
        {!renewal && (
          <Link
            to="/funnel"
            search={{ project: id }}
            className="control-focus inline-flex min-h-11 items-center font-medium text-link hover:underline"
          >
            Buka project<span className="sr-only"> asal</span>
          </Link>
        )}
      </div>
      {result.isPending ? (
        <LoadingBlock label="Memuat aktivitas…">
          <Skeleton className="h-12" />
        </LoadingBlock>
      ) : result.isError ? (
        <QueryError
          error={result.error}
          onRetry={() => void result.refetch()}
        />
      ) : result.data.items.length ? (
        <ul className="space-y-1">
          {result.data.items.map((a) => (
            <PanelActivity key={a.id} activity={a} compact />
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground">
          Belum ada aktivitas yang bisa ditampilkan.
        </p>
      )}
      <Link
        to="/activities"
        search={{ project_id: id }}
        className="inline-flex min-h-11 items-center font-medium text-link control-focus hover:underline"
      >
        Semua aktivitas
        <span className="sr-only">
          {renewal ? " renewal" : " project asal"}
        </span>
      </Link>
    </section>
  );
}

function NextPeriod({ item }: { item: ContractDetail }) {
  if (!item.next_end) return null;
  return (
    <div className="space-y-3">
      <h3 className="font-semibold text-base">Periode Berikutnya</h3>
      <p>
        {item.next_start ? `${shortDate(item.next_start)} sampai ` : null}
        {shortDate(item.next_end)}
      </p>
      {item.next_currency ? (
        <p>
          {item.next_amount == null
            ? "Nilai belum diisi"
            : formatDealValue(item.next_amount, item.next_currency)}
        </p>
      ) : null}
    </div>
  );
}
function History({ item }: { item: ContractDetail }) {
  return (
    <>
      {item.periods && item.periods.length > 1 ? (
        <Disclosure label="Semua Periode" className="open:pb-2">
          {item.periods.map((p) => (
            <div
              key={p.seq}
              className={
                p.source_id
                  ? "radar-action-row relative -mx-2 my-1 p-2"
                  : "py-2"
              }
            >
              {p.source_id && (
                <Link
                  to="/activities"
                  search={{ project_id: p.source_id }}
                  className="absolute inset-0 rounded-xl control-focus"
                  aria-label={`Lihat aktivitas periode ${p.seq}, berakhir ${shortDate(p.ends_on)}`}
                />
              )}{" "}
              <p>
                {p.starts_on
                  ? `${shortDate(p.starts_on)} sampai `
                  : "Berakhir "}
                {shortDate(p.ends_on)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                {p.amount == null
                  ? "Nilai belum diisi"
                  : formatDealValue(p.amount, p.currency)}
              </p>
            </div>
          ))}
        </Disclosure>
      ) : null}
      {item.reminders?.length ? (
        <Disclosure label="Riwayat Pengingat" className="open:pb-2">
          <ol className="grid gap-2">
            {item.reminders.map((entry) => (
              <li key={entry.id} className="grid gap-1">
                <p>
                  {entry.escalation ? "Eskalasi" : "Pengingat"} H-{entry.days}{" "}
                  untuk {entry.recipient}
                </p>
                <p className="text-sm text-muted-foreground">
                  Masuk ke Notifikasi pada{" "}
                  {new Date(entry.at).toLocaleString("id-ID", {
                    timeZone: "Asia/Jakarta",
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  WIB. Periode berakhir {shortDate(entry.ends_on)}.
                </p>
              </li>
            ))}
          </ol>
        </Disclosure>
      ) : null}
      {item.history?.length ? (
        <ol className="grid gap-1" aria-label="Riwayat Perubahan">
          {item.history.map((e) => (
            <PanelChange
              key={e.revision}
              title={actions[e.action] ?? "Kontrak diperbarui"}
              actor={e.actor}
              actorId={e.actor_id}
              metadata={
                <time dateTime={new Date(e.at).toISOString()}>
                  {new Date(e.at).toLocaleString("id-ID", {
                    timeZone: "Asia/Jakarta",
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}{" "}
                  WIB
                </time>
              }
            >
              {e.detail.reason ||
              e.action === "quotation" ||
              e.detail.ends_on ? (
                <>
                  {e.detail.reason ? (
                    <p className="text-muted-foreground">{e.detail.reason}</p>
                  ) : null}
                  {e.action === "quotation" ? (
                    <p>
                      {e.detail.sent_on
                        ? formatTanggal(e.detail.sent_on)
                        : "Tanggal dihapus."}
                    </p>
                  ) : null}
                  {e.detail.ends_on ? (
                    <p className="text-muted-foreground">
                      Berakhir {formatTanggal(e.detail.ends_on)}
                    </p>
                  ) : null}
                </>
              ) : null}
            </PanelChange>
          ))}
        </ol>
      ) : null}
    </>
  );
}

const tabBody = `${panelTabViewport} space-y-4`;

function Body({ item, create }: { item: ContractDetail; create: () => void }) {
  const client = useQueryClient();
  const [decision, setDecision] = useState<{
    input: Decision;
    title: string;
    message: string;
    confirm: string;
    revision: number;
  }>();
  const [reason, setReason] = useState("");
  const [stopping, setStopping] = useState<number>();
  const save = useMutation({
    mutationFn: (value: Decision & { revision: number }) =>
      unwrap(renewals.change({ param: { id: item.id }, json: value })),
    onSuccess: async (data, request) => {
      client.setQueryData([...queryKeys.renewals.all, "detail", item.id], data);
      setDecision(undefined);
      setStopping(undefined);
      setReason("");
      await refreshRenewals(client);
      toast.success(
        {
          assign_marketing: "Penugasan Marketing diperbarui.",
          link: "Deal renewal berhasil ditautkan.",
          unlink: "Tautan deal dilepas. Pemantauan tetap berjalan.",
          stop: "Pemantauan layanan dihentikan.",
          resume: "Pemantauan layanan dilanjutkan.",
        }[request.action],
      );
    },
    onError: () => {
      setDecision(undefined);
      void refreshRenewals(client);
    },
  });
  const marketing = item.marketing_options ?? [];
  const assigned = marketing.findIndex(
    (p) =>
      p.owner_id === item.marketing_owner_id &&
      p.team_id === item.marketing_team_id,
  );
  const canCreate = item.can_edit && item.status === "pending";
  const candidates = canCreate ? (item.candidates ?? []) : [];
  const project = item.successor_id;
  const hasActivity = !!(project || item.source_id);
  const hasHistory = !!item.history?.length || (item.periods?.length ?? 0) > 1;
  const identity = [
    item.customer,
    item.product,
    serviceLabels[item.kind],
    item.contract_number,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <Tabs
        defaultValue="detail"
        key={`${hasActivity}-${hasHistory}`}
        className="min-h-0 flex-1 gap-0 px-4 sm:px-6"
      >
        {(hasActivity || hasHistory) && (
          <PanelTabs aria-label="Informasi Kontrak">
            <TabsTrigger value="detail">Detail</TabsTrigger>
            {hasActivity && (
              <TabsTrigger value="activity">Aktivitas</TabsTrigger>
            )}
            {hasHistory && <TabsTrigger value="history">Riwayat</TabsTrigger>}
          </PanelTabs>
        )}
        <TabsContent value="detail" className={tabBody}>
          <ContractSummary item={item} />
          {item.can_edit &&
            (marketing.length > 0 || item.marketing_owner_id) && (
              <Disclosure label="Akses Marketing">
                <Choice
                  id="renewal-marketing"
                  label="PIC Marketing"
                  disabled={save.isPending}
                  value={
                    assigned >= 0
                      ? String(assigned)
                      : item.marketing_owner_id
                        ? "inactive"
                        : "none"
                  }
                  options={{
                    none: "Tanpa PIC Marketing",
                    ...(assigned < 0 && item.marketing_owner_id
                      ? { inactive: "Penugasan sudah tidak aktif" }
                      : {}),
                    ...Object.fromEntries(
                      marketing.map((p, i) => [
                        String(i),
                        `${p.name} (${p.team})`,
                      ]),
                    ),
                  }}
                  onChange={(value) => {
                    if (value === "inactive") return;
                    const person = marketing[Number(value)];
                    if (!person && value !== "none") return;
                    setDecision({
                      revision: item.revision ?? 0,
                      title: person
                        ? "Tugaskan PIC Marketing?"
                        : "Cabut akses Marketing?",
                      confirm: person ? "Simpan penugasan" : "Cabut akses",
                      message: person
                        ? `${person.name} dari ${person.team} dapat memantau ${identity} dan menerima pengingat sesuai jadwal mulai H-60. Data komersial tetap terbatas.`
                        : `Penugasan Marketing untuk ${identity} akan dihapus. Pengingat untuk PIC Marketing juga berhenti.`,
                      input: {
                        action: "assign_marketing",
                        marketing_owner_id: person?.owner_id ?? null,
                        marketing_team_id: person?.team_id ?? null,
                      },
                    });
                  }}
                />
              </Disclosure>
            )}
          <NextPeriod item={item} />
          {save.isError && stopping === undefined ? (
            <p
              role="alert"
              className="text-destructive"
              ref={(node) => {
                node?.scrollIntoView({ block: "nearest" });
              }}
            >
              {apiErrorToastMessage(save.error)}
            </p>
          ) : null}
          {candidates.length ? (
            <div className="space-y-2">
              <h3 className="text-base font-semibold">Kandidat Renewal</h3>

              {candidates.map((c) => {
                const name = c.project_name || `Renewal ${item.product}`;
                const identify =
                  !c.project_name ||
                  candidates.some(
                    (other) =>
                      other.id !== c.id &&
                      other.project_name === c.project_name,
                  );
                const projectLabel = identify
                  ? `${name} (#${c.id.slice(0, 8)})`
                  : name;
                return (
                  <div key={c.id} className="space-y-1 pb-2 last:pb-0">
                    <Link
                      className="radar-action-row -mx-2 block space-y-1 p-2"
                      to="/funnel"
                      search={{ project: c.id }}
                    >
                      <span className="font-semibold text-link">
                        {projectLabel}
                      </span>
                      <dl className="space-y-1 tabular-nums">
                        <Row label={PROJECT_LABELS.funnel_status}>
                          {FUNNEL_STATUS_LABELS[c.funnel_status]}
                        </Row>
                        <Row label={PROJECT_LABELS.deal_value}>
                          {formatDealValue(c.deal_value, c.deal_currency)}
                        </Row>
                        <Row label={PROJECT_LABELS.target_close_month}>
                          {c.target_close_month ? (
                            <TargetClose value={c.target_close_month} />
                          ) : (
                            "Belum diisi"
                          )}
                        </Row>
                      </dl>
                    </Link>
                    <Button
                      variant="outline"
                      className="mt-2"
                      aria-label={`Tautkan deal ${projectLabel}`}
                      onClick={() =>
                        setDecision({
                          title: "Tautkan deal?",
                          message: `Gunakan ${projectLabel} senilai ${formatDealValue(c.deal_value, c.deal_currency)} untuk memperpanjang layanan ${identity}? RADAR tidak akan membuat project baru.`,
                          input: { action: "link", project_id: c.id },
                          confirm: "Tautkan deal",
                          revision: item.revision ?? 0,
                        })
                      }
                    >
                      Tautkan deal
                    </Button>
                  </div>
                );
              })}
            </div>
          ) : null}
          {item.can_edit && (canCreate || (project && !item.next_end)) ? (
            <div className="flex flex-wrap justify-start gap-2">
              {project && !item.next_end ? (
                <Button
                  variant="ghost"
                  onClick={() =>
                    setDecision({
                      title: "Lepas tautan deal?",
                      message: `Layanan ${identity} akan kembali dipantau tanpa deal penerus. Project dan aktivitasnya tetap ada di RADAR.`,
                      input: { action: "unlink" },
                      confirm: "Lepas tautan",
                      revision: item.revision ?? 0,
                    })
                  }
                >
                  Lepas tautan deal
                </Button>
              ) : null}
              {canCreate ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    save.reset();
                    setStopping(item.revision);
                  }}
                >
                  Hentikan pemantauan
                </Button>
              ) : null}
              {stopping !== undefined ? (
                <FormDialog
                  open
                  pending={save.isPending}
                  dirty={() => !!reason.trim()}
                  onOpenChange={(next) => {
                    if (!next) {
                      setStopping(undefined);
                      setReason("");
                      save.reset();
                    }
                  }}
                >
                  <DialogHeader>
                    <DialogTitle>Hentikan pemantauan</DialogTitle>
                    <DialogDescription>
                      {identity}. Layanan ini akan keluar dari hitungan kontrak
                      aktif. Riwayat tetap tersedia.
                    </DialogDescription>
                  </DialogHeader>
                  <form
                    className="grid gap-4"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (
                        reason.trim() &&
                        !save.isPending &&
                        stopping === item.revision &&
                        canCreate
                      )
                        save.mutate({
                          action: "stop",
                          reason: reason.trim(),
                          revision: stopping,
                        });
                    }}
                  >
                    <FormField
                      id="stop-reason"
                      label="Alasan Penghentian"
                      required
                    >
                      <Input
                        id="stop-reason"
                        name="reason"
                        autoComplete="off"
                        required
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </FormField>
                    {stopping !== item.revision || !canCreate ? (
                      <p className="text-sm text-destructive" role="alert">
                        Data kontrak berubah. Tutup formulir dan periksa kembali
                        layanan ini.
                      </p>
                    ) : save.isError ? (
                      <p className="text-sm text-destructive" role="alert">
                        {apiErrorToastMessage(save.error)}
                      </p>
                    ) : null}
                    <DialogFooter className="max-sm:[&>button]:min-h-11">
                      <DialogClose asChild>
                        <Button
                          type="button"
                          disabled={save.isPending}
                          variant="outline"
                        >
                          Batal
                        </Button>
                      </DialogClose>
                      <Button
                        disabled={
                          !reason.trim() ||
                          save.isPending ||
                          !canCreate ||
                          stopping !== item.revision
                        }
                        aria-busy={save.isPending}
                        variant="destructive"
                        type="submit"
                      >
                        <SaveLabel
                          label="Hentikan pemantauan"
                          pending={save.isPending}
                          saved={false}
                        />
                      </Button>
                    </DialogFooter>
                  </form>
                </FormDialog>
              ) : null}
            </div>
          ) : null}
        </TabsContent>
        {hasActivity && (
          <TabsContent value="activity" className={tabBody}>
            {project && <ProjectActivities id={project} renewal />}
            {item.source_id && (
              <ProjectActivities id={item.source_id} renewal={false} />
            )}
          </TabsContent>
        )}
        {hasHistory && (
          <TabsContent value="history" className={tabBody}>
            <History item={item} />
          </TabsContent>
        )}
      </Tabs>
      {(canCreate ||
        project ||
        (item.can_edit && item.status === "stopped")) && (
        <SheetFooter className="flex-row flex-wrap items-center justify-end bg-raised/40 sm:px-6 max-sm:[&>*]:min-h-11 max-sm:[&>*]:px-3">
          {canCreate ? (
            <Button
              onClick={create}
              variant={candidates.length ? "outline" : "default"}
            >
              {candidates.length ? "Buat deal terpisah" : "Buat renewal"}
            </Button>
          ) : null}
          {project ? (
            <Button asChild>
              <Link to="/funnel" search={{ project }}>
                {item.status === "awaiting_date" && item.can_edit
                  ? "Lengkapi di Funnel"
                  : "Buka project renewal"}
              </Link>
            </Button>
          ) : null}
          {item.can_edit && item.status === "stopped" ? (
            <Button
              disabled={save.isPending}
              aria-busy={save.isPending}
              onClick={() =>
                setDecision({
                  title: "Lanjutkan pemantauan?",
                  message: `Layanan ${identity} akan dipantau kembali sesuai masa berlakunya.`,
                  input: { action: "resume" },
                  confirm: "Lanjutkan pemantauan",
                  revision: item.revision ?? 0,
                })
              }
            >
              Lanjutkan pemantauan
            </Button>
          ) : null}
        </SheetFooter>
      )}
      {decision ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setDecision(undefined);
          }}
          pending={save.isPending}
          title={decision.title}
          description={decision.message}
          confirmLabel={decision.confirm}
          onConfirm={() =>
            save.mutate({ ...decision.input, revision: decision.revision })
          }
        />
      ) : null}
    </>
  );
}

export function ContractPanel({
  id,
  close,
}: {
  id: string;
  close: () => void;
}) {
  const detail = useQuery({
    queryKey: [...queryKeys.renewals.all, "detail", id],
    queryFn: () => unwrap(renewals.detail({ param: { id } })),
    staleTime: 0,
    retry: false,
  });
  const [draft, setDraft] = useState<ContractDetail>();
  const unavailable =
    detail.error instanceof ApiError &&
    [401, 403, 404].includes(detail.error.status);
  const item = unavailable ? undefined : detail.data;
  if (draft && item?.can_edit) {
    return <DealDialog item={draft} close={() => setDraft(undefined)} />;
  }
  return (
    <Sheet
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <SheetContent className="sm:max-w-xl gap-0">
        <SheetHeader className="panel-cover max-h-[35dvh] overflow-y-auto overscroll-contain">
          <SheetTitle>
            {item ? (
              <>
                <span className="sr-only">Detail kontrak </span>
                <Link
                  to="/renewals"
                  search={{ q: item.customer }}
                  className="panel-data-link"
                  title="Filter Renewals berdasarkan customer"
                >
                  {item.customer}
                </Link>
              </>
            ) : (
              "Detail Kontrak"
            )}
          </SheetTitle>
          <SheetDescription className={item ? undefined : "sr-only"}>
            {item ? (
              <Link
                to="/renewals"
                search={{ q: item.product }}
                className="panel-data-link"
                title="Cari produk di Renewals"
              >
                <ProductLogo name={item.product} />
                {item.product}
              </Link>
            ) : (
              "Informasi kontrak dan aktivitas project"
            )}
          </SheetDescription>
          {item && <ContractHeadline item={item} />}
        </SheetHeader>
        {detail.isError && !item ? (
          <div className="p-4 sm:p-6">
            <QueryError
              error={detail.error}
              onRetry={() => void detail.refetch()}
            />
          </div>
        ) : item ? (
          <>
            {detail.isError && (
              <div className="px-4 py-2 sm:px-6">
                <QueryError
                  error={detail.error}
                  onRetry={() => void detail.refetch()}
                />
              </div>
            )}
            {detail.isFetching && (
              <span className="sr-only" role="status">
                Memperbarui detail kontrak…
              </span>
            )}
            <Body
              item={item}
              create={() => {
                setDraft(item);
              }}
            />
          </>
        ) : (
          <LoadingBlock className="p-4 sm:p-6" label="Memuat detail kontrak…">
            <Skeleton className="h-24" />
            <Skeleton className="h-60" />
          </LoadingBlock>
        )}
      </SheetContent>
    </Sheet>
  );
}
