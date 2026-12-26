import { formatDealValue, formatTanggal } from "@shared/format";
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
  type LucideIcon,
  Package,
  User,
} from "lucide-react";
import { useEffect, useState } from "react";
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
import { activitiesQueryOptions } from "@/lib/activities";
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

export function CommandPalette({
  me,
  open,
  onOpenChange,
}: {
  me: MeResponse;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [detail, setDetail] = useState<SearchDetail | null>(null);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        if (event.repeat) return;
        setDetail(null);
        onOpenChange(!open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  return (
    <>
      <CommandDialog
        open={open}
        onOpenChange={onOpenChange}
        title="Pencarian global"
        description="Cari halaman, customer, project, produk, anggota tim, sertifikasi, atau aktivitas."
        shouldFilter={false}
      >
        <SearchResults
          me={me}
          close={() => onOpenChange(false)}
          show={setDetail}
        />
      </CommandDialog>
      {detail && (
        <SearchDetailSheet detail={detail} onClose={() => setDetail(null)} />
      )}
    </>
  );
}

function SearchResults({
  me,
  close,
  show,
}: {
  me: MeResponse;
  close: () => void;
  show: (detail: SearchDetail) => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const text = query.trim();
  const term = useDebouncedValue(text, 250);
  const searching = text.length >= 2;
  const enabled = searching && term === text && me.tenants.access.length > 0;
  const matches = (value: string) =>
    value.toLowerCase().includes(text.toLowerCase());
  const nav = visibleNavItems(me);
  const deals = nav.some((item) => item.to === "/funnel");
  const pages = nav.filter((item) => matches(item.label));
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
  // Tampilkan grup bersamaan agar Enter memilih hasil teratas, terlepas
  // dari urutan respons API.
  const ready = enabled && !pending;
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
        placeholder="Cari di RADAR…"
        aria-label="Cari di RADAR"
        maxLength={200}
        value={query}
        onValueChange={setQuery}
      />
      <CommandList className="max-h-[min(60dvh,28rem)] overscroll-contain">
        {(pages.length > 0 || profile) && (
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
          <CommandGroup heading="Customer dan project">
            {dealsFound.map((p) => (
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
            {(projects.data?.total ?? 0) > PREVIEW && (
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
          <CommandGroup heading="Produk dan brand">
            {brands.map((p) => (
              <Result
                key={p.value}
                id={"brand-" + p.value}
                icon={Package}
                title={p.label}
                description={p.team ? "Funnel · " + p.team : "Funnel"}
                onSelect={select(
                  () =>
                    void navigate({
                      to: "/funnel",
                      search: { product: p.value },
                    }),
                )}
              />
            ))}
          </CommandGroup>
        )}
        {members.length > 0 && (
          <CommandGroup heading="Anggota tim">
            {members.map((p) => (
              <Result
                key={p.id}
                id={"person-" + p.id}
                icon={User}
                title={p.full_name}
                description={positionLabel(p)}
                onSelect={select(() => show({ kind: "person", item: p }))}
              />
            ))}
          </CommandGroup>
        )}
        {certificates.length > 0 && (
          <CommandGroup heading="Sertifikasi dan pelatihan">
            {certificates.slice(0, PREVIEW).map((c) => (
              <Result
                key={c.id}
                id={"cert-" + c.id}
                icon={Award}
                title={c.name}
                description={[
                  c.personnel.full_name,
                  STATUS_LABELS[c.status],
                  formatTanggal(c.date),
                ].join(" · ")}
                onSelect={select(() => show({ kind: "certificate", item: c }))}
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
                title={a.summary || a.type.name}
                description={[
                  a.personnel.short_name,
                  a.type.name,
                  formatTanggal(a.date),
                  a.project_name,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onSelect={select(() => show({ kind: "activity", item: a }))}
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
            ? "Mencari…"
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
    p.project_name
      ? p.customer.name
      : formatDealValue(p.deal_value, p.deal_currency),
    p.products.map((product) => product.name).join(", "),
    p.owner.short_name,
    p.current_stage && stageOf(p.current_stage).label,
  ]
    .filter(Boolean)
    .join(" · ");
}

function Result({
  id,
  icon: Icon,
  title,
  description,
  onSelect,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  description?: string;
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
        <span className="block truncate font-medium">{title}</span>
        {description && (
          <span className="mt-0.5 line-clamp-2 text-muted-foreground text-xs [overflow-wrap:anywhere]">
            {description}
          </span>
        )}
      </span>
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
