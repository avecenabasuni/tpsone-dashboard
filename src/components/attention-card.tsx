import { daysBetween, todayJakarta } from "@shared/dates";
import { EXPIRY_WARN_DAYS } from "@shared/expiry";
import { formatTanggal } from "@shared/format";
import type { ReportAttentionProject, ReportSummary } from "@shared/types";
import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const LIMIT = 5;
const rowClass =
  "flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring";
const linkClass = "font-medium text-primary underline-offset-4 hover:underline";

function AttentionList<T extends { id: string }>({
  items,
  render,
  action,
  empty,
  group,
}: {
  items: T[];
  render: (item: T, remember: () => void) => ReactNode;
  action: ReactNode;
  empty: string;
  group: string;
}) {
  const entry = useRouterState({
    select: (state) => state.location.state.__TSR_key,
  });
  const returnKey = `attention-return-${entry}-${group}`;
  const [expanded, setExpanded] = useState(
    () => sessionStorage.getItem(returnKey)?.startsWith("all:") ?? false,
  );
  useEffect(() => {
    const saved = sessionStorage.getItem(returnKey);
    if (!saved) return;
    const id = saved.slice(saved.indexOf(":") + 1);
    const row = document.querySelector<HTMLElement>(
      `[data-attention-row="${CSS.escape(id)}"]`,
    );
    if (!row) return;
    const frame = requestAnimationFrame(() => {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "nearest" });
      sessionStorage.removeItem(returnKey);
    });
    return () => cancelAnimationFrame(frame);
  }, [returnKey]);
  if (!items.length)
    return <p className="py-4 text-muted-foreground text-sm">{empty}</p>;
  return (
    <>
      <ul className="max-h-80 min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto">
        {(expanded ? items : items.slice(0, LIMIT)).map((item) => (
          <li key={item.id}>
            {render(item, () =>
              sessionStorage.setItem(
                returnKey,
                (expanded ? "all:" : "top:") + item.id,
              ),
            )}
          </li>
        ))}
      </ul>
      <div className="mt-auto flex shrink-0 flex-wrap items-center justify-between gap-2 text-sm">
        {items.length > LIMIT && (
          <button
            type="button"
            className={`${linkClass} inline-flex min-h-10 items-center`}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded
              ? "Tampilkan lebih sedikit"
              : `Tampilkan semua (${items.length})`}
          </button>
        )}
        {action}
      </div>
    </>
  );
}

function RecordName({ name, owner }: { name: string; owner?: string }) {
  return (
    <span className="min-w-0 basis-full min-[390px]:basis-auto flex-1">
      <span className="block break-words font-medium" title={name}>
        {name}
      </span>
      {owner && (
        <span className="block break-words text-xs text-muted-foreground">
          {owner}
        </span>
      )}
    </span>
  );
}

function Projects({
  items,
  tps,
  division,
  poc = false,
}: {
  items: ReportAttentionProject[];
  tps?: string;
  division?: "ps" | "tps";
  poc?: boolean;
}) {
  const [owner, setOwner] = useState("");
  const owners = new Map<string, { name: string; count: number }>();
  for (const item of items) {
    const found = owners.get(item.owner_id);
    if (found) found.count += 1;
    else owners.set(item.owner_id, { name: item.owner_short_name, count: 1 });
  }
  const active = !tps && owners.has(owner) ? owner : "";
  const filtered = active
    ? items.filter((item) => item.owner_id === active)
    : items;
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5">
        <p className="text-xs text-muted-foreground">
          {poc
            ? "Durasi POC yang melewati batas waktu"
            : "Sejak pembaruan terakhir"}
        </p>
        {!tps && owners.size > 1 && (
          <Select
            value={active || "all"}
            onValueChange={(id) => setOwner(id === "all" ? "" : id)}
          >
            <SelectTrigger
              aria-label="Filter Anggota"
              size="sm"
              className="max-w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                Semua anggota ({items.length} project)
              </SelectItem>
              {[...owners.entries()]
                .sort(
                  (a, b) =>
                    b[1].count - a[1].count ||
                    a[1].name.localeCompare(b[1].name),
                )
                .map(([id, info]) => (
                  <SelectItem key={id} value={id}>
                    {info.name} ({info.count})
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <AttentionList
        key={active}
        group={poc ? "poc" : "stale"}
        items={filtered}
        empty={
          poc
            ? "Tidak ada POC yang melewati batas waktu."
            : "Tidak ada project yang perlu diperbarui."
        }
        render={(item, remember) => (
          <Link
            className={rowClass}
            data-attention-row={item.id}
            onClick={remember}
            to="/funnel"
            search={{ project: item.id, team: division }}
          >
            <RecordName
              name={item.customer_name}
              owner={tps ? undefined : item.owner_short_name}
            />
            <span className="shrink-0 tabular-nums">{item.days} hari</span>
            <ArrowUpRight
              className="size-4 shrink-0 text-primary"
              aria-hidden="true"
            />
          </Link>
        )}
        action={
          <Link
            className={`${linkClass} inline-flex min-h-10 items-center`}
            to="/funnel"
            search={
              poc
                ? {
                    team: division,
                    stage: "poc",
                    status: "open",
                    tps: tps || active || undefined,
                  }
                : {
                    team: division,
                    status: "needs_update",
                    tps: tps || active || undefined,
                  }
            }
          >
            {poc ? "Buka POC aktif di Funnel" : "Buka di Funnel"}
          </Link>
        }
      />
    </>
  );
}

export function AttentionCard({
  attention,
  division,
  compact = false,
  tps,
  queue,
  onQueueChange,
}: {
  attention: ReportSummary["attention"];
  compact?: boolean;
  tps?: string;
  division?: "ps" | "tps";
  queue?: "stale" | "poc" | "certs";
  onQueueChange?: (queue: "stale" | "poc" | "certs" | undefined) => void;
}) {
  const today = todayJakarta();
  const [localQueue, setLocalQueue] = useState<
    "stale" | "poc" | "certs" | undefined
  >();
  const groups = [
    ["stale", "Project Perlu Diperbarui", attention.stale.length],
    ["poc", "POC Lewat Batas", attention.poc_too_long.length],
    ["certs", "Sertifikat Segera Berakhir", attention.expiring_certs.length],
  ] as const;
  const certificates = (
    <AttentionList
      group="certs"
      items={attention.expiring_certs}
      empty={
        "Tidak ada sertifikat yang berakhir dalam " +
        EXPIRY_WARN_DAYS +
        " hari."
      }
      render={(cert, remember) => {
        const days = daysBetween(today, cert.expiry);
        return (
          <Link
            to="/certifications"
            data-attention-row={cert.id}
            onClick={remember}
            search={{ certificate: cert.id }}
            className={rowClass}
          >
            <RecordName
              name={cert.name}
              owner={tps ? undefined : cert.personnel_short_name}
            />
            <span className="shrink-0 tabular-nums min-[390px]:text-right">
              {formatTanggal(cert.expiry)}
              <span className="block text-xs text-muted-foreground">
                {days === 0 ? "Hari ini" : `${days} hari lagi`}
              </span>
            </span>
            <ArrowUpRight
              className="size-4 shrink-0 text-primary"
              aria-hidden="true"
            />
          </Link>
        );
      }}
      action={
        <Link
          to="/certifications"
          search={{ expiry: "expiring", tps }}
          className={`${linkClass} inline-flex min-h-10 items-center`}
        >
          Lihat sertifikat yang berakhir dalam {EXPIRY_WARN_DAYS} hari
        </Link>
      }
    />
  );
  const activeQueue = onQueueChange ? queue : localQueue;
  const selectQueue = (value: typeof queue) => {
    if (!compact || !onQueueChange) setLocalQueue(value);
    onQueueChange?.(value);
  };
  const first = groups.find(([, , count]) => count > 0);
  const content = "flex min-h-0 flex-col gap-2";
  if (compact) {
    return (
      <Card className="min-w-0 gap-3 p-4 @min-[900px]/dashboard:p-6">
        <h2 className="text-lg font-semibold">Tindak Lanjut Hari Ini</h2>
        {first ? (
          <div className="grid divide-y divide-border/60 @min-[900px]/dashboard:grid-cols-3 @min-[900px]/dashboard:divide-x @min-[900px]/dashboard:divide-y-0">
            {groups.map(([id, label, count]) => {
              const expanded = activeQueue === id && count > 0;
              return (
                <Dialog
                  key={id}
                  open={expanded}
                  onOpenChange={(open) => selectQueue(open ? id : undefined)}
                >
                  <DialogTrigger
                    className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg @min-[900px]/dashboard:px-4 text-left text-sm control-focus enabled:hover:bg-raised disabled:text-muted-foreground"
                    disabled={!count}
                  >
                    <span className="min-w-0 flex-1 font-medium">{label}</span>
                    <span className="text-lg font-semibold text-link tabular-nums">
                      {count}
                    </span>
                    <ChevronRight
                      className="size-4 text-muted-foreground"
                      aria-hidden
                    />
                  </DialogTrigger>
                  <DialogContent
                    aria-describedby={undefined}
                    className="sm:max-w-2xl"
                  >
                    <DialogTitle className="pr-8">{label}</DialogTitle>
                    <div className="flex min-w-0 flex-col gap-2">
                      {id === "certs" ? (
                        certificates
                      ) : (
                        <Projects
                          items={
                            id === "poc"
                              ? attention.poc_too_long
                              : attention.stale
                          }
                          tps={tps}
                          division={division}
                          poc={id === "poc"}
                        />
                      )}
                    </div>
                  </DialogContent>
                </Dialog>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Tidak ada project, POC, atau sertifikat yang perlu ditinjau.
          </p>
        )}
      </Card>
    );
  }
  return (
    <Card className="surface-hero min-w-0 gap-4 p-4 @xl/dashboard:p-6 @5xl/dashboard:h-[480px]">
      <h2 className="text-lg font-medium">Tindak Lanjut Hari Ini</h2>
      {!first ? (
        <p className="text-sm text-muted-foreground">
          Tidak ada project, POC, atau sertifikat yang perlu ditinjau.
        </p>
      ) : (
        <Tabs
          key={first[0]}
          value={
            groups.find(
              ([key, , count]) => key === (queue ?? localQueue) && count > 0,
            )?.[0] ?? first[0]
          }
          onValueChange={(value) => {
            const next = value as "stale" | "poc" | "certs";
            selectQueue(next);
          }}
          className="min-h-0 flex-1 gap-3"
        >
          <TabsList
            aria-label="Jenis Tindak Lanjut"
            className="w-full max-w-full group-data-[orientation=horizontal]/tabs:h-auto"
          >
            {groups.map(([id, label, count]) => (
              <TabsTrigger
                key={id}
                value={id}
                disabled={count === 0}
                className="h-auto min-w-0 flex-1 flex-col gap-0.5 whitespace-normal px-1 py-1 text-center text-xs leading-tight @lg/dashboard:flex-row @lg/dashboard:gap-2"
              >
                <span>{label}</span>{" "}
                <span className="tabular-nums">{count}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent className={content} value="stale">
            <Projects division={division} items={attention.stale} tps={tps} />
          </TabsContent>
          <TabsContent className={content} value="poc">
            <Projects
              division={division}
              items={attention.poc_too_long}
              tps={tps}
              poc
            />
          </TabsContent>
          <TabsContent className={content} value="certs">
            {certificates}
          </TabsContent>
        </Tabs>
      )}
    </Card>
  );
}
