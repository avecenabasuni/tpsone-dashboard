import { Link } from "@tanstack/react-router";
import { Clock } from "lucide-react";
import type { CSSProperties } from "react";
import { ReportCardHeader } from "@/components/report-card-header";
import { Card, CardContent } from "@/components/ui/card";
import type { MemberHealth } from "@/lib/dashboard-insights";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/** Garis kecil aktivitas per minggu; dekoratif, angkanya tertulis di sebelahnya. */
function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const points = values
    .map((v, i) => `${(i / (values.length - 1)) * 100},${28 - (v / max) * 24}`)
    .join(" ");
  return (
    <svg
      viewBox="0 0 100 30"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="h-7 w-20 text-muted-foreground"
    >
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Kesehatan anggota tim: tiap baris punya bar project (sehat vs perlu
 * perhatian) dengan keterangan teks, jumlah aktivitas, dan tren mingguan.
 * Klik baris membuka Funnel terfilter ke anggota itu.
 */
export function MemberHealthList({
  members,
  title = "Kesehatan tim",
  subtitle,
}: {
  members: MemberHealth[];
  title?: string;
  subtitle?: string;
}) {
  const attention = members.filter((m) => m.stale + m.pocLong > 0).length;
  const maxProjects = Math.max(0, ...members.map((m) => m.projects));
  return (
    <Card className="motion-enter min-w-0 [--enter-delay:80ms]">
      <ReportCardHeader
        title={title}
        subtitle={
          subtitle ??
          (members.length === 0
            ? "Belum ada anggota dengan data di periode ini."
            : `${members.length} anggota · ${attention} perlu perhatian`)
        }
      />
      <CardContent>
        <ul className="flex flex-col">
          {members.map((member, index) => (
            <li
              key={member.id}
              className="motion-enter"
              style={
                { "--enter-delay": `${140 + index * 50}ms` } as CSSProperties
              }
            >
              <MemberRow member={member} maxProjects={maxProjects} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function MemberRow({
  member,
  maxProjects,
}: {
  member: MemberHealth;
  maxProjects: number;
}) {
  // Dua ukuran berbeda, ditampilkan terpisah: bar = project yang ditangani
  // bulan ini (dibanding anggota lain); label = project open yang tertahan
  // (tanpa update atau POC terlalu lama), tidak terbatas bulan.
  const flagged = member.stale + member.pocLong;
  const handled =
    member.projects > 0
      ? `${member.projects} project bulan ini`
      : "Belum ada project bulan ini";
  const ratio = maxProjects > 0 ? member.projects / maxProjects : 0;
  return (
    <Link
      to="/funnel"
      search={{ tps: member.id }}
      aria-label={`${member.fullName}: ${handled}${flagged > 0 ? `, ${flagged} perlu update` : ""}, ${member.activities} aktivitas`}
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl px-2 py-2.5 transition-colors duration-150 ease-enterprise hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[auto_minmax(0,9rem)_minmax(0,1fr)_auto_auto]"
    >
      <span className="row-span-2 flex size-9 items-center justify-center rounded-full bg-raised font-semibold text-xs sm:row-span-1">
        {initials(member.fullName)}
      </span>
      <span className="truncate font-medium text-sm">{member.shortName}</span>
      <span className="text-right text-sm tabular-nums sm:order-last">
        {member.activities}
        <span className="text-muted-foreground text-xs"> aktivitas</span>
      </span>
      <span className="col-span-2 flex min-w-0 flex-col gap-1.5 sm:col-span-1">
        <span className="h-2 overflow-hidden rounded-full bg-muted">
          <span
            className="motion-grow-x block h-full rounded-full bg-foreground/70 transition-[width] duration-700 ease-enterprise"
            style={{ width: `${ratio * 100}%` }}
          />
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
          {handled}
          {flagged > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 font-medium text-foreground">
              <Clock className="size-3 text-warning" aria-hidden="true" />
              {flagged} perlu update
            </span>
          ) : null}
        </span>
      </span>
      <span className="hidden sm:block">
        <Sparkline values={member.weekly} />
      </span>
    </Link>
  );
}
