import { formatTanggal } from "@shared/format";
import {
  CERTIFICATION_LIST_LIMIT,
  STATUS_LABELS,
} from "@shared/schemas/certification";
import type { CertificationView, PersonnelView } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouteContext } from "@tanstack/react-router";
import { ArrowUpRight, ChevronRight, UserRound } from "lucide-react";
import { useState } from "react";
import { ExpiryBadge } from "@/components/expiry-badge";
import { IconAction } from "@/components/icon-action";
import { positionLabel } from "@/components/org-chart";
import {
  PanelAvatar,
  PanelPerson,
  PanelTabs,
  panelTabViewport,
} from "@/components/panel-patterns";
import { ProductLogo } from "@/components/product-logo";
import { QueryError } from "@/components/query-error";
import { SearchDetailSheet } from "@/components/search-detail";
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
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { certificationsQueryOptions } from "@/lib/certifications";
import { personnelQueryOptions } from "@/lib/master-data";
import { canSeeDataOf } from "@/lib/me";
import { memberCertifications } from "@/lib/member-certifications";
import { CopyContact } from "./copy-contact";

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

type ProfileIdentity = Pick<PersonnelView, "id" | "full_name">;

export function ProfileName({
  person,
  children,
}: {
  person: ProfileIdentity;
  children?: React.ReactNode;
}) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label={`Lihat profil ${person.full_name}`}
          className="control-focus cursor-pointer rounded-sm text-left underline-offset-4 hover:text-link hover:underline focus-visible:underline"
        >
          {children ?? person.full_name}
        </button>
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
  person: ProfileIdentity | PersonnelView;
}) {
  return (
    <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
      <MemberDetails
        key={person.id}
        person={person}
        beforeTitle={beforeTitle}
      />
    </SheetContent>
  );
}

function MemberDetails({
  person,
  beforeTitle,
}: {
  person: ProfileIdentity | PersonnelView;
  beforeTitle?: React.ReactNode;
}) {
  const { me } = useRouteContext({ from: "/_authed" });
  const allowed = canSeeDataOf(me, person.id);
  const directory = useQuery({
    ...personnelQueryOptions(me.permissions.manageUsers),
    enabled: allowed,
  });
  const member = allowed
    ? directory.data?.find((entry) => entry.id === person.id)
    : undefined;
  const identity = member ?? ("role" in person ? person : undefined);
  return (
    <>
      <SheetHeader className="panel-cover max-h-[35dvh] shrink-0 overflow-y-auto overscroll-contain">
        {beforeTitle}
        <div className="flex items-center gap-3">
          <PanelAvatar name={person.full_name} className="size-12 text-base" />
          <div className="min-w-0">
            <SheetTitle>{person.full_name}</SheetTitle>
            <SheetDescription>
              {identity ? positionLabel(identity) : "Profil Anggota Tim"}
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>
      {allowed ? (
        <Tabs
          defaultValue="overview"
          className="min-h-0 min-w-0 flex-1 gap-0 px-4 sm:px-6"
        >
          <PanelTabs aria-label="Profil Anggota">
            <TabsTrigger value="overview">Ringkasan</TabsTrigger>
            <TabsTrigger value="certifications">Sertifikasi</TabsTrigger>
          </PanelTabs>
          <TabsContent value="overview" className={panelTabViewport}>
            {member ? (
              <MemberOverview member={member} people={directory.data ?? []} />
            ) : directory.isPending ? (
              <LoadingBlock label="Memuat profil…">
                <Skeleton className="h-40" />
              </LoadingBlock>
            ) : directory.isError ? (
              <QueryError
                error={directory.error}
                onRetry={() => void directory.refetch()}
              />
            ) : (
              <p className="text-muted-foreground">
                Detail anggota tidak tersedia untuk tim yang dipilih.
              </p>
            )}
          </TabsContent>
          <TabsContent value="certifications" className={panelTabViewport}>
            <MemberCertifications personnelId={person.id} inSheet />
          </TabsContent>
        </Tabs>
      ) : (
        <section className="space-y-2 p-4 text-sm sm:p-6">
          <h3 className="text-base font-semibold">Sertifikasi</h3>
          <MemberCertifications personnelId={person.id} inSheet />
        </section>
      )}
    </>
  );
}

function MemberOverview({
  member,
  people,
}: {
  member: PersonnelView;
  people: PersonnelView[];
}) {
  const { me } = useRouteContext({ from: "/_authed" });
  const teams = member.memberships.filter((membership) => membership.active);
  const supervisor = people.find((entry) => entry.id === member.supervisor_id);
  const reports = people.filter(
    (entry) => entry.active && entry.supervisor_id === member.id,
  );
  const products = new Map(
    member.products
      .filter((product) => product.active)
      .map((product) => [product.id, product]),
  );
  const phone = member.whatsapp_number?.trim();
  const contactStyle =
    "radar-action-row -mx-2 flex items-center gap-3 px-2 text-left";
  function personRow(person: PersonnelView, role: string) {
    return (
      <PanelPerson
        name={person.full_name}
        roleLabel={role}
        nameContent={
          canSeeDataOf(me, person.id) ? (
            <ProfileName person={person} />
          ) : undefined
        }
      />
    );
  }
  return (
    <div className="space-y-4">
      {(member.email || phone) && (
        <section>
          <h3 className="mb-2 text-base font-semibold leading-snug">Kontak</h3>
          <div className="space-y-1">
            {member.email && <CopyContact kind="email" value={member.email} />}
            {phone && <CopyContact kind="phone" value={phone} />}
          </div>
        </section>
      )}
      <section>
        <h3 className="mb-2 text-base font-semibold leading-snug">
          Struktur Tim
        </h3>
        <div className="space-y-1">
          {teams.length ? (
            <SheetClose asChild>
              <Link
                to="/team"
                className={contactStyle}
                title="Lihat Struktur Tim"
              >
                <span className="min-w-0 flex-1 font-medium">
                  {teams.map(({ tenant }) => tenant.name).join(", ")}
                </span>
                <ArrowUpRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground"
                />
              </Link>
            </SheetClose>
          ) : (
            <p className="text-muted-foreground">Tidak ada tim aktif.</p>
          )}
          {member.supervisor_id &&
            (supervisor ? (
              personRow(supervisor, "Atasan Langsung")
            ) : (
              <p className="text-muted-foreground">
                Atasan langsung tidak tersedia di tim ini.
              </p>
            ))}
          {reports.length > 0 && (
            <Disclosure label={`Anggota Langsung (${reports.length})`}>
              <ul className="space-y-1">
                {reports.map((report) => (
                  <li key={report.id}>
                    {personRow(report, positionLabel(report))}
                  </li>
                ))}
              </ul>
            </Disclosure>
          )}
        </div>
      </section>
      <section>
        <h3 className="mb-2 text-base font-semibold leading-snug">
          Produk yang Ditangani
        </h3>
        {products.size ? (
          <ul className="space-y-1">
            {Array.from(products.values(), (product) => (
              <li key={product.id}>
                <SheetClose asChild>
                  <Link
                    className={contactStyle}
                    to="/funnel"
                    search={{ product: product.id, tps: member.id }}
                    title="Lihat deal anggota untuk produk ini"
                  >
                    <ProductLogo name={product.name} />
                    <span className="min-w-0 flex-1 font-medium">
                      {product.name}
                    </span>
                    <ArrowUpRight
                      aria-hidden
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                  </Link>
                </SheetClose>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">
            Belum ada produk aktif yang ditangani di tim ini.
          </p>
        )}
      </section>
    </div>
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
  if (list.isPending)
    return (
      <LoadingBlock label="Memuat sertifikasi…">
        <Skeleton className="h-40" />
      </LoadingBlock>
    );
  if (list.isError)
    return (
      <QueryError error={list.error} onRetry={() => void list.refetch()} />
    );

  const { active, ongoing, planned, history } = memberCertifications(
    list.data.items,
    personnelId,
  );
  const groups = (
    <div className="w-full space-y-4 pt-2">
      {active.length > 0 && <CertificationGroup title="Aktif" items={active} />}
      {ongoing.length > 0 && (
        <CertificationGroup title="Sedang Berlangsung" items={ongoing} />
      )}
      {planned.length > 0 && (
        <CertificationGroup title="Rencana" items={planned} />
      )}
      {history.length > 0 ? (
        <Disclosure className="w-full" label={`Riwayat (${history.length})`}>
          <CertificationRows items={history} />
        </Disclosure>
      ) : null}
    </div>
  );
  const link = (
    <Link
      to="/certifications"
      search={filters}
      className="control-focus inline-flex min-h-11 items-center gap-1 rounded-sm font-medium text-link underline-offset-4 hover:underline"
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
      {!active.length &&
      !ongoing.length &&
      !planned.length &&
      !history.length ? (
        <p className="text-muted-foreground">
          Belum ada sertifikasi yang tercatat.
        </p>
      ) : compact ? (
        <Disclosure
          className="w-full"
          label={
            <span className="font-medium text-muted-foreground">
              {active.length} aktif,{" "}
              {
                active.filter((item) => item.expiry_status === "expiring")
                  .length
              }{" "}
              segera berakhir
            </span>
          }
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
    <section>
      <h3 className="flex items-center gap-2 text-base font-semibold leading-snug">
        {title}
        <span className="text-muted-foreground tabular-nums">
          {items.length}
        </span>
      </h3>
      <CertificationRows items={items} />
    </section>
  );
}

function CertificationRows({ items }: { items: CertificationView[] }) {
  const [selected, setSelected] = useState<string>();
  const current = items.find((item) => item.id === selected);
  return (
    <>
      <ul className="grid gap-1 pt-1 [overflow-wrap:anywhere]">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              aria-haspopup="dialog"
              className="radar-action-row -mx-2 flex w-[calc(100%+1rem)] items-start gap-2 p-2 text-left @3xl/certs:items-center @3xl/certs:gap-3 @3xl/certs:py-3"
              onClick={() => setSelected(item.id)}
            >
              <span
                className="mt-0.5 shrink-0 empty:hidden @3xl/certs:empty:block @3xl/certs:mt-0 @3xl/certs:w-5"
                title={item.product?.name}
              >
                {item.product && <ProductLogo name={item.product.name} />}
              </span>
              <span className="grid min-w-0 flex-1 gap-1 text-xs text-muted-foreground @3xl/certs:grid-cols-[minmax(0,1fr)_12rem_15rem] @3xl/certs:items-center @3xl/certs:gap-4">
                <span className="grid min-w-0 gap-0.5">
                  <span className="text-sm font-semibold leading-snug text-foreground">
                    {item.name}
                  </span>
                  {item.issuer && <span>{item.issuer}</span>}
                </span>
                <span className="tabular-nums">
                  {STATUS_LABELS[item.status]} {formatTanggal(item.date)}
                </span>
                {item.status === "pass" && item.expiry && (
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums @3xl/certs:flex-col @3xl/certs:items-start">
                    Berlaku hingga {formatTanggal(item.expiry)}
                    <ExpiryBadge status={item.expiry_status} />
                  </span>
                )}
              </span>
              <ChevronRight
                aria-hidden
                className="size-4 shrink-0 self-center text-muted-foreground"
              />
            </button>
          </li>
        ))}
      </ul>
      {current && (
        <SearchDetailSheet
          detail={{ kind: "certificate", item: current }}
          onClose={() => setSelected(undefined)}
        />
      )}
    </>
  );
}
