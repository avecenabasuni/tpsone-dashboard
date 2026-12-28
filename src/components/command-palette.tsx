import { formatDealValue, formatTanggal } from "@shared/format";
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import { STATUS_LABELS } from "@shared/schemas/certification";
import { stageOf } from "@shared/stages";
import type { MeResponse, ProjectView } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  Activity,
  ArrowRight,
  Award,
  Folder,
  Info,
  type LucideIcon,
  Package,
  User,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { visibleNavItems } from "@/components/app-nav";
import { positionLabel } from "@/components/org-chart";
import {
  type SearchDetail,
  SearchDetailSheet,
} from "@/components/search-detail";
import {
  CommandDialog,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { OverlayReturnTarget } from "@/hooks/use-overlay-focus";
import { activitiesQueryOptions } from "@/lib/activities";
import { activityLabel } from "@/lib/activity-label";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import {
  brandOptions,
  personnelQueryOptions,
  productsQueryOptions,
} from "@/lib/master-data";
import { canSeeDataOf } from "@/lib/me";
import { projectsQueryOptions } from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";

const PREVIEW = 5;
type SearchPosition = {
  query: string;
  brands: boolean;
  members: boolean;
  selected: string;
};
const initial: SearchPosition = {
  query: "",
  brands: false,
  members: false,
  selected: "",
};

export function CommandPalette({
  pathname,
  me,
  open,
  onOpenChange,
}: {
  me: MeResponse;
  pathname: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // Only keep page paths, in memory, for this account and team selection.
  const [visits, setVisits] = useState<string[]>([]);
  const page = pathname.startsWith("/settings/") ? "/settings" : pathname;
  useEffect(() => {
    setVisits((previous) =>
      [page, ...previous.filter((p) => p !== page)].slice(0, 3),
    );
  }, [page]);
  const [position, setPosition] = useState(initial);
  const [selection, setSelection] = useState("");
  const [detail, setDetail] = useState<SearchDetail | null>(null);
  const returnTarget = useRef(null);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) {
        if (event.defaultPrevented || event.shiftKey || event.altKey) return;
        // Jangan membuka palet di atas formulir atau panel modal.
        if (
          !open &&
          document.querySelector(
            '[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"]), [aria-modal="true"]:not([data-state="closed"])',
          )
        )
          return;
        event.preventDefault();
        if (event.repeat) return;
        setPosition(initial);
        setSelection("");
        setDetail(null);
        onOpenChange(!open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  return (
    <OverlayReturnTarget value={returnTarget}>
      {/* Replace the palette immediately so the sheet owns Escape and focus. */}
      {!detail && (
        <CommandDialog
          open={open}
          selection={selection}
          onSelectionChange={setSelection}
          onOpenChange={(next) => {
            if (!next) {
              setPosition(initial);
              setSelection("");
            }
            onOpenChange(next);
          }}
          title="Pencarian Global"
          description="Cari halaman, customer, project, produk, anggota tim, sertifikasi, atau aktivitas."
          shouldFilter={false}
        >
          <SearchResults
            open={open}
            me={me}
            recentPages={visits.filter((p) => p !== page)}
            position={position}
            restore={setSelection}
            close={() => {
              setPosition(initial);
              setSelection("");
              onOpenChange(false);
            }}
            show={(next, saved) => {
              setPosition(saved);
              setDetail(next);
              onOpenChange(false);
            }}
          />
        </CommandDialog>
      )}
      {detail && (
        <SearchDetailSheet
          detail={detail}
          onClose={() => {
            setDetail(null);
            setSelection("");
            setPosition(initial);
          }}
          onBack={() => {
            setDetail(null);
            onOpenChange(true);
          }}
        />
      )}
    </OverlayReturnTarget>
  );
}

function SearchResults({
  open,
  recentPages,
  me,
  close,
  show,
  position,
  restore,
}: {
  open: boolean;
  recentPages: string[];
  restore: (value: string) => void;
  me: MeResponse;
  close: () => void;
  position: SearchPosition;
  show: (detail: SearchDetail, position: SearchPosition) => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState(position.query);
  const [allBrands, setAllBrands] = useState(position.brands);
  const [allMembers, setAllMembers] = useState(position.members);
  // A shortcut during the exit animation reuses the existing input. Reset it
  // on re-entry only, leaving the outgoing results intact until then.
  const wasOpen = useRef(open);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (open && !wasOpen.current) {
      setQuery(position.query);
      setAllBrands(position.brands);
      setAllMembers(position.members);
      input.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open;
  }, [open, position]);
  function inspect(detail: SearchDetail, selected: string) {
    show(detail, { query, brands: allBrands, members: allMembers, selected });
  }
  // cmdk selects the first match after syncing the initial search text.
  useEffect(() => {
    if (!position.selected || query !== position.query) return;
    const frame = requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(
        `[cmdk-item][data-value="${CSS.escape(position.selected)}"]`,
      );
      if (row) {
        restore(position.selected);
        row.scrollIntoView({ block: "nearest" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [position, query, restore]);
  const text = query.trim();
  const term = useDebouncedValue(text, 250);
  const searching = text.length >= 2;
  const enabled = searching && term === text && me.tenants.access.length > 0;
  const matches = (value: string) =>
    value.toLowerCase().includes(text.toLowerCase());
  const nav = visibleNavItems(me);
  const deals = nav.some((item) => item.to === "/funnel");
  const recent = text
    ? []
    : recentPages.flatMap((path) => nav.filter((item) => item.to === path));
  const pages = nav
    .filter((item) => !recent.includes(item))
    .filter(
      (item) =>
        matches(item.label) ||
        (item.to === "/me" && matches("Dashboard Saya")) ||
        (item.to === "/team" && matches("Tim")) ||
        (item.to === "/changelog" && matches("Changelog")),
    );
  const about = matches("Tentang RADAR") || matches("About Kontributor");
  const profile = matches("Profil Saya");
  const options = { enabled, retry: false, staleTime: 30_000 };
  // Hasil dari server sudah difilter. Jangan saring ulang judul tampilan atau
  // gunakan data pencarian sebelumnya saat pengguna masih mengetik.
  const projects = useQuery({
    ...projectsQueryOptions({ q: term, page_size: PREVIEW }),
    ...options,
    enabled: enabled && deals,
    placeholderData: undefined,
  });
  const products = useQuery({
    ...productsQueryOptions(false),
    ...options,
    enabled: enabled && deals,
  });
  const people = useQuery({ ...personnelQueryOptions(false), ...options });
  const filters = { q: term, limit: String(PREVIEW + 1) };
  const activities = useQuery({
    ...activitiesQueryOptions(filters),
    ...options,
  });
  const certs = useQuery({
    queryKey: queryKeys.certifications.list(filters),
    queryFn: () => unwrap(api.api.certifications.$get({ query: filters })),
    ...options,
  });

  // The API applies personnel and tenant scope before sorting by business date.
  const personal = useQuery({
    ...activitiesQueryOptions({ tps: me.actor.personnelId, limit: "6" }),
    ...options,
    enabled: !text && me.tenants.access.length > 0,
  });
  const suggestions =
    !text && personal.isSuccess
      ? personal.data.items
          .filter(
            (item) =>
              item.personnel.id === me.actor.personnelId &&
              me.tenants.selected.includes(item.tenant.id),
          )
          .filter(
            (item, index, items) =>
              !item.project_id ||
              items.findIndex(
                (other) => other.project_id === item.project_id,
              ) === index,
          )
          .slice(0, 3)
      : [];

  const sources = [
    { label: "Anggota", query: people },
    { label: "Sertifikasi", query: certs },
    { label: "Aktivitas", query: activities },
    ...(deals
      ? [
          { label: "Project", query: projects },
          { label: "Produk", query: products },
        ]
      : []),
  ];
  const pending =
    searching &&
    (term !== text || (enabled && sources.some((s) => s.query.isLoading)));
  // Hasil yang sudah tersedia tetap dapat dipilih selama sumber lain memuat.
  const ready = enabled;
  const members = ready
    ? (people.data ?? []).filter(
        (p) =>
          p.active &&
          canSeeDataOf(me, p.id) &&
          (matches(p.full_name) || matches(p.short_name)),
      )
    : [];
  const brands =
    ready && deals
      ? brandOptions(
          (products.data ?? []).filter(
            (p) => matches(p.name) || (p.brand_key && matches(p.brand_key)),
          ),
        )
      : [];
  const dealsFound = ready && deals ? (projects.data?.items ?? []) : [];
  const records = ready ? (activities.data?.items ?? []) : [];
  const certificates = ready ? (certs.data?.items ?? []) : [];
  const failed = ready ? sources.filter((s) => s.query.isError) : [];
  const empty =
    !about &&
    !profile &&
    ![pages, brands, members, dealsFound, records, certificates].some(
      (items) => items.length,
    );
  function select(action: () => void) {
    return () => {
      close();
      action();
    };
  }

  return (
    <>
      <CommandInput
        ref={input}
        placeholder="Cari di RADAR…"
        aria-label="Cari di RADAR"
        maxLength={200}
        value={query}
        onValueChange={(next) => {
          setQuery(next);
          setAllBrands(false);
          setAllMembers(false);
        }}
      />
      <CommandList className="min-h-11 max-h-[min(60dvh,28rem)] overscroll-contain">
        {recent.length > 0 && (
          <CommandGroup heading="Baru Dibuka">
            {recent.map((item) => (
              <Result
                key={item.to}
                id={item.to}
                icon={item.icon}
                title={item.label}
                onSelect={select(() => void navigate({ to: item.to }))}
              />
            ))}
          </CommandGroup>
        )}
        {suggestions.length > 0 && (
          <CommandGroup heading="Dari Aktivitas Anda">
            {suggestions.map((item) => {
              const projectId = deals && item.project_name && item.project_id;
              const id = "recent-" + item.id;
              return (
                <Result
                  key={item.id}
                  id={id}
                  icon={projectId ? Folder : Activity}
                  title={
                    (projectId && item.project_name) ||
                    item.summary ||
                    activityLabel(item.type.name)
                  }
                  description={[
                    projectId ? "Funnel" : "Aktivitas",
                    activityLabel(item.type.name),
                    item.tenant.name,
                  ].join(", ")}
                  date={formatTanggal(item.date)}
                  onSelect={
                    projectId
                      ? select(
                          () =>
                            void navigate({
                              to: "/funnel",
                              search: { project: projectId },
                            }),
                        )
                      : () => inspect({ kind: "activity", item }, id)
                  }
                />
              );
            })}
          </CommandGroup>
        )}
        {(pages.length > 0 || profile || about) && (
          <CommandGroup heading="Halaman">
            {pages.map((item) => (
              <Result
                key={item.to}
                id={item.to}
                icon={item.icon}
                title={item.label}
                onSelect={select(() => void navigate({ to: item.to }))}
              />
            ))}
            {about && (
              <Result
                id="about"
                icon={Info}
                title="Tentang RADAR"
                onSelect={select(
                  () =>
                    void navigate({
                      to: "/settings",
                      search: { tab: "about" },
                    }),
                )}
              />
            )}
            {profile && (
              <Result
                id="profile"
                icon={User}
                title="Profil Saya"
                onSelect={select(
                  () =>
                    void navigate({
                      to: "/settings",
                      search: { tab: "profile" },
                    }),
                )}
              />
            )}
          </CommandGroup>
        )}
        {dealsFound.length > 0 && (
          <CommandGroup heading="Customer dan Project">
            {dealsFound.slice(0, PREVIEW).map((p) => (
              <Result
                key={p.id}
                id={"project-" + p.id}
                icon={Folder}
                title={p.project_name || p.customer.name}
                description={projectDescription(p)}
                onSelect={select(
                  () =>
                    void navigate({ to: "/funnel", search: { project: p.id } }),
                )}
              />
            ))}
            {Math.max(dealsFound.length, projects.data?.total ?? 0) >
              PREVIEW && (
              <More
                label="Lihat semua di Funnel"
                onSelect={select(
                  () => void navigate({ to: "/funnel", search: { q: term } }),
                )}
              />
            )}
          </CommandGroup>
        )}
        {brands.length > 0 && (
          <CommandGroup heading="Produk dan Brand">
            {brands.slice(0, allBrands ? undefined : PREVIEW).map((p) => (
              <Result
                key={p.value}
                id={"brand-" + p.value}
                icon={Package}
                title={p.label}
                description={p.team ?? "Funnel"}
                onSelect={select(
                  () =>
                    void navigate({
                      to: "/funnel",
                      search: { product: p.value },
                    }),
                )}
              />
            ))}
            {brands.length > PREVIEW && !allBrands && (
              <More
                label={`Lihat semua produk (${brands.length})`}
                onSelect={() => setAllBrands(true)}
              />
            )}
          </CommandGroup>
        )}
        {members.length > 0 && (
          <CommandGroup heading="Anggota Tim">
            {members.slice(0, allMembers ? undefined : PREVIEW).map((p) => (
              <Result
                key={p.id}
                id={"person-" + p.id}
                icon={User}
                title={p.full_name}
                description={positionLabel(p)}
                onSelect={() =>
                  inspect({ kind: "person", item: p }, "person-" + p.id)
                }
              />
            ))}
            {members.length > PREVIEW && !allMembers && (
              <More
                label={`Lihat semua anggota (${members.length})`}
                onSelect={() => setAllMembers(true)}
              />
            )}
          </CommandGroup>
        )}
        {certificates.length > 0 && (
          <CommandGroup heading="Sertifikasi dan Pelatihan">
            {certificates.slice(0, PREVIEW).map((c) => (
              <Result
                key={c.id}
                id={"cert-" + c.id}
                icon={Award}
                title={c.name}
                description={[
                  c.personnel.full_name,
                  STATUS_LABELS[c.status],
                ].join(", ")}
                date={formatTanggal(c.date)}
                onSelect={() =>
                  inspect({ kind: "certificate", item: c }, "cert-" + c.id)
                }
              />
            ))}
            {(certs.data?.has_more || certificates.length > PREVIEW) && (
              <More
                label="Lihat semua sertifikasi dan pelatihan"
                onSelect={select(
                  () =>
                    void navigate({
                      to: "/certifications",
                      search: { q: term },
                    }),
                )}
              />
            )}
          </CommandGroup>
        )}
        {records.length > 0 && (
          <CommandGroup heading="Aktivitas">
            {records.slice(0, PREVIEW).map((a) => (
              <Result
                key={a.id}
                id={"activity-" + a.id}
                icon={Activity}
                title={a.summary || activityLabel(a.type.name)}
                description={[
                  a.personnel.short_name,
                  a.summary ? activityLabel(a.type.name) : undefined,
                  a.project_name,
                ]
                  .filter(Boolean)
                  .join(", ")}
                date={formatTanggal(a.date)}
                onSelect={() =>
                  inspect({ kind: "activity", item: a }, "activity-" + a.id)
                }
              />
            ))}
            {records.length > PREVIEW && (
              <More
                label="Lihat di Aktivitas"
                onSelect={select(
                  () =>
                    void navigate({ to: "/activities", search: { q: term } }),
                )}
              />
            )}
          </CommandGroup>
        )}
        {failed.length > 0 && (
          <CommandItem
            value="retry"
            onSelect={() => {
              for (const s of failed) void s.query.refetch();
            }}
          >
            Gagal memuat {failed.map((s) => s.label).join(", ")}. Coba lagi
          </CommandItem>
        )}
        <div
          role="status"
          className="px-4 py-3 text-sm text-muted-foreground empty:hidden"
        >
          {pending
            ? enabled
              ? "Mencari di " +
                sources
                  .filter((s) => s.query.isLoading)
                  .map((s) => s.label)
                  .join(", ") +
                "…"
              : "Mencari…"
            : text.length === 1
              ? "Ketik minimal 2 karakter untuk mencari data."
              : empty && !failed.length
                ? "Tidak ada hasil. Coba kata lain."
                : null}
        </div>
      </CommandList>
    </>
  );
}

function projectDescription(p: ProjectView) {
  return [
    p.project_name ? p.customer.name : undefined,
    p.tenant.name,
    FUNNEL_STATUS_LABELS[p.funnel_status],
    p.owner.short_name,
    formatDealValue(p.deal_value, p.deal_currency),
    p.products.map((product) => product.name).join(", "),
    p.current_stage && stageOf(p.current_stage).label,
  ]
    .filter(Boolean)
    .join(", ");
}

function Result({
  id,
  icon: Icon,
  title,
  description,
  date,
  onSelect,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  description?: string;
  date?: string;
  onSelect: () => void;
}) {
  return (
    <CommandItem
      value={id}
      onSelect={onSelect}
      className="cursor-pointer gap-3"
    >
      <Icon aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block line-clamp-2 font-medium [overflow-wrap:anywhere]">
          {title}
        </span>
        {description && (
          <span className="mt-0.5 line-clamp-2 text-muted-foreground text-xs [overflow-wrap:anywhere]">
            {description}
          </span>
        )}
      </span>
      {date && (
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {date}
        </span>
      )}
    </CommandItem>
  );
}

function More({ label, onSelect }: { label: string; onSelect: () => void }) {
  return (
    <CommandItem
      value={label}
      className="cursor-pointer font-medium text-primary"
      onSelect={onSelect}
    >
      <ArrowRight aria-hidden />
      {label}
    </CommandItem>
  );
}
