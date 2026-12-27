import { daysBetween, todayJakarta } from "@shared/dates";
import { EXPIRY_WARN_DAYS } from "@shared/expiry";
import { formatTanggal } from "@shared/format";
import type { ReportAttentionProject, ReportSummary } from "@shared/types";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Card } from "@/components/ui/card";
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
  "flex min-h-11 items-center gap-3 rounded-lg px-2 py-2 text-sm transition-colors hover:bg-raised focus-visible:ring-2 focus-visible:ring-ring";
const linkClass = "font-medium text-primary underline-offset-4 hover:underline";

function AttentionList<T extends { id: string }>({
  items,
  render,
  action,
  empty,
}: {
  items: T[];
  render: (item: T) => ReactNode;
  action: ReactNode;
  empty: string;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length)
    return <p className="py-4 text-muted-foreground text-sm">{empty}</p>;
  return (
    <>
      <ul className="max-h-80 min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto">
        {(expanded ? items : items.slice(0, LIMIT)).map((item) => (
          <li key={item.id}>{render(item)}</li>
        ))}
      </ul>
      <div className="mt-auto flex shrink-0 flex-wrap items-center justify-between gap-2 text-sm">
        {items.length > LIMIT && (
          <button
            type="button"
            className={linkClass}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded
              ? "Tampilkan lebih sedikit"
              : "Tampilkan semua (" + items.length + ")"}
          </button>
        )}
        {action}
      </div>
    </>
  );
}

function RecordName({ name, owner }: { name: string; owner?: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate font-medium" title={name}>
        {name}
      </span>
      {owner && (
        <span className="block truncate text-xs text-muted-foreground">
          {owner}
        </span>
      )}
    </span>
  );
}

function Projects({
  items,
  tps,
  poc = false,
}: {
  items: ReportAttentionProject[];
  tps?: string;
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
          {poc ? "Durasi POC di atas batas waktu" : "Sejak pembaruan terakhir"}
        </p>
        {!tps && owners.size > 1 && (
          <Select
            value={active || "all"}
            onValueChange={(id) => setOwner(id === "all" ? "" : id)}
          >
            <SelectTrigger
              aria-label="Filter anggota"
              size="sm"
              className="max-w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                Semua anggota ({items.length})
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
        items={filtered}
        empty={
          poc
            ? "Tidak ada POC yang melewati batas waktu."
            : "Semua project sudah diperbarui."
        }
        render={(item) => (
          <Link className={rowClass} to="/funnel" search={{ project: item.id }}>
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
            className={linkClass}
            to="/funnel"
            search={
              poc
                ? {
                    stage: "poc",
                    status: "open",
                    tps: tps || active || undefined,
                  }
                : { status: "needs_update", tps: tps || active || undefined }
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
  tps,
}: {
  attention: ReportSummary["attention"];
  tps?: string;
}) {
  const today = todayJakarta();
  const groups = [
    ["stale", "Project", attention.stale.length],
    ["poc", "POC lama", attention.poc_too_long.length],
    ["certs", "Sertifikat", attention.expiring_certs.length],
  ] as const;
  const first = groups.find(([, , count]) => count > 0);
  const content = "flex min-h-0 flex-col gap-2";
  return (
    <Card className="surface-hero motion-enter min-w-0 gap-4 p-4 @xl/dashboard:p-6 @5xl/dashboard:h-[480px]">
      <h2 className="text-lg font-medium">Tindak lanjut hari ini</h2>
      {!first ? (
        <p className="text-sm text-muted-foreground">
          Tidak ada project, POC, atau sertifikat yang perlu ditinjau.
        </p>
      ) : (
        <Tabs
          key={first[0]}
          defaultValue={first[0]}
          className="min-h-0 flex-1 gap-3"
        >
          <TabsList
            aria-label="Jenis tindak lanjut"
            className="w-full max-w-full group-data-[orientation=horizontal]/tabs:h-auto"
          >
            {groups.map(([id, label, count]) => (
              <TabsTrigger
                key={id}
                value={id}
                className="flex-col gap-0.5 px-1 text-xs @lg/dashboard:flex-row @lg/dashboard:gap-2"
              >
                {label} <span className="tabular-nums">{count}</span>
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent className={content} value="stale">
            <Projects items={attention.stale} tps={tps} />
          </TabsContent>
          <TabsContent className={content} value="poc">
            <Projects items={attention.poc_too_long} tps={tps} poc />
          </TabsContent>
          <TabsContent className={content} value="certs">
            <AttentionList
              items={attention.expiring_certs}
              empty={
                "Tidak ada sertifikat yang berakhir dalam " +
                EXPIRY_WARN_DAYS +
                " hari."
              }
              render={(cert) => {
                const days = daysBetween(today, cert.expiry);
                return (
                  <Link
                    to="/certifications"
                    search={{ certificate: cert.id }}
                    className={rowClass}
                  >
                    <RecordName
                      name={cert.name}
                      owner={tps ? undefined : cert.personnel_short_name}
                    />
                    <span className="shrink-0 text-right tabular-nums">
                      {formatTanggal(cert.expiry)}
                      <span className="block text-xs text-muted-foreground">
                        {days === 0 ? "Hari ini" : days + " hari lagi"}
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
                  className={linkClass}
                >
                  Lihat sertifikat yang berakhir dalam {EXPIRY_WARN_DAYS} hari
                </Link>
              }
            />
          </TabsContent>
        </Tabs>
      )}
    </Card>
  );
}
