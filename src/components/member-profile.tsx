import { formatTanggal } from "@shared/format";
import {
  CERTIFICATION_LIST_LIMIT,
  STATUS_LABELS,
} from "@shared/schemas/certification";
import type { CertificationView, PersonnelView } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, UserRound } from "lucide-react";
import { ExpiryBadge } from "@/components/expiry-badge";
import { IconAction } from "@/components/icon-action";
import { positionLabel } from "@/components/org-chart";
import { QueryError } from "@/components/query-error";
import { Disclosure } from "@/components/ui/disclosure";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { certificationsQueryOptions } from "@/lib/certifications";
import { memberCertifications } from "@/lib/member-certifications";

export function MemberProfile({
  person,
  icon = false,
}: {
  person: CertificationView["personnel"] | PersonnelView;
  icon?: boolean;
}) {
  const label = `Lihat profil ${person.full_name}`;
  return (
    <Sheet>
      <SheetTrigger asChild>
        {icon ? (
          <IconAction label={label} variant="ghost">
            <UserRound />
          </IconAction>
        ) : (
          <button
            type="button"
            aria-label={label}
            className="cursor-pointer rounded-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {person.short_name}
          </button>
        )}
      </SheetTrigger>
      <MemberProfileContent person={person} />
    </Sheet>
  );
}

export function MemberProfileContent({
  person,
  beforeTitle,
}: {
  beforeTitle?: React.ReactNode;
  person: CertificationView["personnel"] | PersonnelView;
}) {
  return (
    <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
      <SheetHeader className="pr-12 [overflow-wrap:anywhere]">
        {beforeTitle}
        <SheetTitle className="text-xl">{person.full_name}</SheetTitle>
        <SheetDescription>
          {"role" in person ? positionLabel(person) : "Profil anggota tim"}
        </SheetDescription>
      </SheetHeader>
      <section className="border-t px-4 py-5">
        <h2 className="mb-3 font-semibold text-lg">Sertifikasi</h2>
        <MemberCertifications personnelId={person.id} inSheet />
      </section>
    </SheetContent>
  );
}

export function MemberCertifications({
  personnelId,
  compact = false,
  inSheet = false,
}: {
  personnelId: string;
  compact?: boolean;
  inSheet?: boolean;
}) {
  const filters = { tps: personnelId, kind: "certification" } as const;
  const list = useQuery(certificationsQueryOptions(filters));
  if (list.isPending) return <Skeleton className="h-40" />;
  if (list.isError)
    return (
      <QueryError error={list.error} onRetry={() => void list.refetch()} />
    );

  const { active, ongoing, planned, history } = memberCertifications(
    list.data.items,
    personnelId,
  );
  const groups = (
    <div className="w-full divide-y">
      <CertificationGroup title="Aktif" items={active} />
      <CertificationGroup title="Sedang berlangsung" items={ongoing} />
      <CertificationGroup title="Rencana" items={planned} />
      {history.length > 0 ? (
        <Disclosure label={`Riwayat (${history.length})`}>
          <CertificationRows items={history} />
        </Disclosure>
      ) : null}
    </div>
  );
  const link = (
    <Link
      to="/certifications"
      search={filters}
      className="inline-flex min-h-10 items-center gap-1 rounded-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      Buka daftar sertifikasi
      <ArrowUpRight className="size-4" aria-hidden />
    </Link>
  );
  return (
    <div className="flex flex-col items-start gap-3 text-sm">
      {list.data.has_more === undefined &&
      list.data.items.length >= CERTIFICATION_LIST_LIMIT ? (
        <p className="text-muted-foreground">
          Ringkasan mencakup {CERTIFICATION_LIST_LIMIT} sertifikasi terbaru.
        </p>
      ) : null}
      {compact ? (
        <Disclosure
          label={`${active.length} aktif, ${active.filter((item) => item.expiry_status === "expiring").length} segera berakhir. Lihat rincian`}
        >
          {groups}
        </Disclosure>
      ) : (
        groups
      )}
      {inSheet ? <SheetClose asChild>{link}</SheetClose> : link}
    </div>
  );
}

function CertificationGroup({
  title,
  items,
}: {
  title: string;
  items: CertificationView[];
}) {
  return (
    <section className="py-3 first:pt-0">
      <h3 className="flex items-center justify-between gap-2 font-semibold">
        {title}
        <span className="text-muted-foreground tabular-nums">
          {items.length}
        </span>
      </h3>
      {items.length ? (
        <CertificationRows items={items} />
      ) : (
        <p className="mt-1 text-muted-foreground">Belum ada.</p>
      )}
    </section>
  );
}

function CertificationRows({ items }: { items: CertificationView[] }) {
  return (
    <ul className="space-y-3 pt-2 pb-1 [overflow-wrap:anywhere]">
      {items.map((item) => (
        <li key={item.id} className="space-y-0.5">
          <p className="font-medium">{item.name}</p>
          <div className="flex flex-wrap justify-between gap-x-3 text-muted-foreground text-xs">
            {item.issuer && <span>{item.issuer}</span>}
            <span>
              {STATUS_LABELS[item.status]} {formatTanggal(item.date)}
            </span>
          </div>
          {item.status === "pass" && item.expiry ? (
            <p className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
              Berlaku hingga {formatTanggal(item.expiry)}
              <ExpiryBadge status={item.expiry_status} />
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
