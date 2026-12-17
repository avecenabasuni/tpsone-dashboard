import { daysBetween, todayJakarta } from "@shared/dates";
import { EXPIRY_WARN_DAYS } from "@shared/expiry";
import { formatTanggal } from "@shared/format";
import type {
  ReportAttentionCert,
  ReportAttentionProject,
} from "@shared/types";
import { Link } from "@tanstack/react-router";
import { type CSSProperties, type ReactNode, useState } from "react";
import { ReportCardHeader } from "@/components/report-card-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

const MAX_ITEMS = 8;
// Kartu ini memakai permukaan hero: bar dan teks memakai token hero-foreground.
const BAR_FILL = "color-mix(in oklch, var(--hero-foreground) 88%, transparent)";

type Attention = {
  stale: ReportAttentionProject[];
  poc_too_long: ReportAttentionProject[];
  expiring_certs: ReportAttentionCert[];
};

/** Lebar bar relatif terhadap item terlama, minimal 4%. */
function relativeWidth(days: number, maxDays: number): number {
  if (maxDays <= 0) return 4;
  return Math.max(4, (days / maxDays) * 100);
}

/** Satu baris: nama (+ TPS), bar tipis, dan nilai di kanan. Di bawah sm bar pindah ke baris kedua. */
function AttentionRow({
  name,
  owner,
  barWidth,
  barStyle,
  value,
}: {
  name: string;
  owner?: string;
  barWidth: number;
  barStyle: CSSProperties;
  value: ReactNode;
}) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-lg bg-hero-foreground/6 px-3.5 py-2.5 text-sm transition-colors duration-150 ease-enterprise hover:bg-hero-foreground/10 sm:grid-cols-[minmax(0,1fr)_90px_92px]">
      <span className="col-start-1 row-start-1 flex min-w-0 items-baseline gap-1.5">
        <span className="truncate font-medium">{name}</span>
        {owner ? (
          <span className="shrink-0 rounded-full bg-hero-foreground/10 px-2 py-px text-hero-foreground/80 text-xs">
            {owner}
          </span>
        ) : null}
      </span>
      <span className="col-span-2 row-start-2 h-1.5 overflow-hidden rounded-full bg-hero-foreground/15 sm:col-span-1 sm:col-start-2 sm:row-start-1">
        <span
          className="motion-grow-x block h-full rounded-full"
          style={{
            ...barStyle,
            width: `${Math.min(100, Math.max(0, barWidth))}%`,
          }}
        />
      </span>
      <span className="col-start-2 row-start-1 text-right tabular-nums sm:col-start-3">
        {value}
      </span>
    </li>
  );
}

function Footer({ left, right }: { left: string; right: ReactNode }) {
  return (
    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2 text-hero-foreground/75 text-xs">
      <span>{left}</span>
      {right}
    </div>
  );
}

const linkClass =
  "font-medium text-hero-foreground underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-hero-foreground";
// Di lg kartu bertinggi tetap; daftar bisa di-scroll jika tidak muat.
const listClass = "flex min-h-0 flex-col gap-2 overflow-y-auto";

function Empty() {
  return <p className="text-hero-foreground/75 text-sm">Tidak ada.</p>;
}

function StaleTab({
  items,
  tps,
}: {
  items: ReportAttentionProject[];
  tps?: string;
}) {
  const scoped = tps !== undefined;
  const [owner, setOwner] = useState<string | null>(null);

  const owners = new Map<string, { name: string; count: number }>();
  for (const item of items) {
    const found = owners.get(item.owner_id);
    if (found) found.count += 1;
    else owners.set(item.owner_id, { name: item.owner_short_name, count: 1 });
  }
  const ownerChips = [...owners.entries()].sort(
    (a, b) => b[1].count - a[1].count || a[1].name.localeCompare(b[1].name),
  );
  const activeOwner = owner !== null && owners.has(owner) ? owner : null;
  const filtered =
    activeOwner === null
      ? items
      : items.filter((item) => item.owner_id === activeOwner);
  const shown = filtered.slice(0, MAX_ITEMS);
  const maxDays = items[0]?.days ?? 0;
  const ownerName = activeOwner ? (owners.get(activeOwner)?.name ?? "") : "";

  if (items.length === 0) return <Empty />;

  let link: ReactNode;
  if (scoped) {
    link = (
      <Link
        to="/funnel"
        search={{ status: "needs_update", tps }}
        className={linkClass}
      >
        Buka project saya di Funnel →
      </Link>
    );
  } else if (activeOwner) {
    link = (
      <Link
        to="/funnel"
        search={{ status: "needs_update", tps: activeOwner }}
        className={linkClass}
      >
        Buka di Funnel (TPS {ownerName}) →
      </Link>
    );
  } else {
    link = (
      <Link
        to="/funnel"
        search={{ status: "needs_update" }}
        className={linkClass}
      >
        Buka semua di Funnel →
      </Link>
    );
  }

  return (
    <>
      {scoped ? null : (
        <div className="-mx-1 flex shrink-0 gap-1.5 overflow-x-auto px-1 py-0.5">
          <Chip
            active={activeOwner === null}
            onClick={() => setOwner(null)}
            label="Semua"
            count={items.length}
          />
          {ownerChips.map(([id, info]) => (
            <Chip
              key={id}
              active={activeOwner === id}
              onClick={() => setOwner(id)}
              label={info.name}
              count={info.count}
            />
          ))}
        </div>
      )}
      <ul className={listClass}>
        {shown.map((item) => (
          <AttentionRow
            key={item.id}
            name={item.customer_name}
            owner={scoped ? undefined : item.owner_short_name}
            barWidth={relativeWidth(item.days, maxDays)}
            barStyle={{ background: BAR_FILL }}
            value={`${item.days} hari`}
          />
        ))}
      </ul>
      <Footer
        left={`Menampilkan ${shown.length} terlama dari ${filtered.length}${
          activeOwner ? ` milik ${ownerName}` : ""
        }`}
        right={link}
      />
    </>
  );
}

function Chip({
  active,
  onClick,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs transition-colors duration-150 ease-enterprise focus-visible:outline-2 focus-visible:outline-hero-foreground",
        active
          ? "border-hero-foreground bg-hero-foreground text-hero-ink"
          : "border-hero-foreground/30 text-hero-foreground hover:bg-hero-foreground/8",
      )}
    >
      {label}
      <span className="tabular-nums opacity-70">{count}</span>
    </button>
  );
}

function PocTab({
  items,
  tps,
}: {
  items: ReportAttentionProject[];
  tps?: string;
}) {
  const scoped = tps !== undefined;
  if (items.length === 0) return <Empty />;
  const shown = items.slice(0, MAX_ITEMS);
  const maxDays = items[0]?.days ?? 0;
  return (
    <>
      <ul className={listClass}>
        {shown.map((item) => (
          <AttentionRow
            key={item.id}
            name={item.customer_name}
            owner={scoped ? undefined : item.owner_short_name}
            barWidth={relativeWidth(item.days, maxDays)}
            barStyle={{ background: BAR_FILL }}
            value={`${item.days} hari`}
          />
        ))}
      </ul>
      <Footer
        left={
          items.length <= MAX_ITEMS
            ? `Semua ${items.length} ditampilkan`
            : `Menampilkan ${MAX_ITEMS} terlama dari ${items.length}`
        }
        right={
          <Link
            to="/funnel"
            search={scoped ? { stage: "poc", tps } : { stage: "poc" }}
            className={linkClass}
          >
            Buka di Funnel →
          </Link>
        }
      />
    </>
  );
}

function CertTab({
  items,
  scoped,
}: {
  items: ReportAttentionCert[];
  scoped: boolean;
}) {
  if (items.length === 0) return <Empty />;
  const today = todayJakarta();
  return (
    <>
      <ul className={listClass}>
        {items.map((item) => {
          const left = daysBetween(today, item.expiry);
          return (
            <AttentionRow
              key={item.id}
              name={item.name}
              owner={scoped ? undefined : item.personnel_short_name}
              barWidth={(1 - left / EXPIRY_WARN_DAYS) * 100}
              barStyle={{ background: BAR_FILL }}
              value={
                <span className="flex flex-col leading-tight">
                  <span>{formatTanggal(item.expiry)}</span>
                  <span className="text-hero-foreground/70 text-xs">
                    {left} hari lagi
                  </span>
                </span>
              }
            />
          );
        })}
      </ul>
      <Footer
        left="Bar makin penuh makin dekat expired"
        right={
          <Link to="/certifications" className={linkClass}>
            Buka Sertifikasi →
          </Link>
        }
      />
    </>
  );
}

function TabLabel({ label, count }: { label: string; count: number }) {
  return (
    <>
      {label}
      <Badge className="bg-current/15 px-1.5 text-current tabular-nums">
        {count}
      </Badge>
    </>
  );
}

/** Kartu "Perlu perhatian": tiga tab, masing-masing maksimal 8 item terlama. */
export function AttentionCard({
  attention,
  tps,
}: {
  attention: Attention;
  tps?: string;
}) {
  const scoped = tps !== undefined;
  const tabContent = "flex min-h-0 flex-col gap-3";
  // Tab di permukaan hero: aktif = pill hero-foreground, sisanya teks hero-foreground.
  const triggerClass =
    "flex-none text-hero-foreground/80 hover:text-hero-foreground focus-visible:ring-hero-foreground/50 group-data-[variant=default]/tabs-list:data-[state=active]:bg-hero-foreground group-data-[variant=default]/tabs-list:data-[state=active]:text-hero-ink dark:text-hero-foreground/80";
  return (
    <Card className="surface-hero motion-enter min-w-0 lg:h-[460px] [--enter-delay:80ms] [&_[data-slot=card-header]_p]:text-hero-foreground/70">
      <ReportCardHeader
        title="Perlu perhatian"
        subtitle="Diurutkan dari yang paling lama"
      />
      <CardContent className="flex min-h-0 flex-1 flex-col">
        <Tabs defaultValue="stale" className="min-h-0 flex-1 gap-3">
          <TabsList className="h-auto max-w-full justify-start overflow-x-auto rounded-full bg-hero-foreground/6 text-hero-foreground">
            <TabsTrigger value="stale" className={triggerClass}>
              <TabLabel label="Perlu diupdate" count={attention.stale.length} />
            </TabsTrigger>
            <TabsTrigger value="poc" className={triggerClass}>
              <TabLabel
                label="POC terlalu lama"
                count={attention.poc_too_long.length}
              />
            </TabsTrigger>
            <TabsTrigger value="certs" className={triggerClass}>
              <TabLabel
                label={`Sertifikasi expired ≤${EXPIRY_WARN_DAYS} hari`}
                count={attention.expiring_certs.length}
              />
            </TabsTrigger>
          </TabsList>
          <TabsContent value="stale" className={tabContent}>
            <StaleTab items={attention.stale} tps={tps} />
          </TabsContent>
          <TabsContent value="poc" className={tabContent}>
            <PocTab items={attention.poc_too_long} tps={tps} />
          </TabsContent>
          <TabsContent value="certs" className={tabContent}>
            <CertTab items={attention.expiring_certs} scoped={scoped} />
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
