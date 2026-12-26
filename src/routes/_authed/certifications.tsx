import { EXPIRY_LABELS, EXPIRY_STATUSES } from "@shared/expiry";
import { formatTanggal } from "@shared/format";
import {
  CERTIFICATION_KINDS,
  CERTIFICATION_LIST_LIMIT,
  CERTIFICATION_ONLY_STATUSES,
  CERTIFICATION_STATUSES,
  type CertificationKind,
  type CertificationStatus,
  ISSUER_MAX,
  KIND_LABELS,
  NAME_MAX,
  STATUS_LABELS,
  TRAINING_STATUSES,
} from "@shared/schemas/certification";
import type { CertificationView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Pencil, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CertFormDialog } from "@/components/cert-form";
import { CertQuickAddRow } from "@/components/cert-quick-add-row";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { ExpiryBadge } from "@/components/expiry-badge";
import { FilterField } from "@/components/filter-field";
import { IconAction } from "@/components/icon-action";
import {
  DateEditor,
  EditableCell,
  SelectEditor,
  TextEditor,
} from "@/components/inline-edit";
import { ListPagination } from "@/components/list-pagination";
import { MemberProfile } from "@/components/member-profile";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMultiTenant } from "@/hooks/use-multi-tenant";
import { useWideScreen } from "@/hooks/use-wide-screen";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import {
  certificationIssuersQueryOptions,
  certificationsQueryOptions,
  useCertificationInlineSave,
} from "@/lib/certifications";
import { personnelQueryOptions, productsQueryOptions } from "@/lib/master-data";
import { canSeeDataOf } from "@/lib/me";
import { queryKeys } from "@/lib/query-keys";

/** Filter di URL. Nilai kosong atau `all` berarti tanpa filter. */
const searchSchema = z.object({
  q: z.string().trim().min(1).max(200).optional().catch(undefined),
  tps: z.string().optional(),
  issuer: z.string().optional(),
  kind: z.enum(CERTIFICATION_KINDS).optional(),
  status: z.enum(CERTIFICATION_STATUSES).optional(),
  expiry: z.enum(EXPIRY_STATUSES).optional(),
  page: z.number().int().min(1).optional().catch(undefined),
});

const ALL = "all";
const PAGE_SIZE = 20;

const NO_PRODUCT = "__none__";
const KIND_OPTIONS = CERTIFICATION_KINDS.map((kind) => ({
  value: kind,
  label: KIND_LABELS[kind],
}));

/**
 * Status yang tetap valid setelah tipe diganti: training tidak punya
 * Pass/Failed, sertifikasi tidak punya Done. Padanan terdekat dipakai.
 */
function statusAfterKindChange(
  kind: CertificationKind,
  status: CertificationStatus,
): CertificationStatus {
  const allowed: readonly CertificationStatus[] =
    kind === "training" ? TRAINING_STATUSES : CERTIFICATION_ONLY_STATUSES;
  if (allowed.includes(status)) return status;
  return kind === "training" ? "done" : "pass";
}

/** Status yang berlaku untuk satu tipe (server tetap memvalidasi kombinasinya). */
function statusOptionsFor(kind: CertificationKind) {
  const statuses: readonly CertificationStatus[] =
    kind === "training" ? TRAINING_STATUSES : CERTIFICATION_ONLY_STATUSES;
  return statuses.map((status) => ({
    value: status,
    label: STATUS_LABELS[status],
  }));
}

export const Route = createFileRoute("/_authed/certifications")({
  validateSearch: searchSchema,
  component: CertificationsPage,
});

function CertificationsPage() {
  const { me } = Route.useRouteContext();
  const multiTenant = useMultiTenant();
  const wide = useWideScreen();
  const { page: requestedPage = 1, ...search } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const [extraFilters, setExtraFilters] = useState(false);
  const activeExtras = [search.kind, search.status, search.expiry].filter(
    Boolean,
  ).length;
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CertificationView | null>(null);
  const [deleting, setDeleting] = useState<CertificationView | null>(null);

  const list = useQuery(certificationsQueryOptions(search));
  const items = list.data?.items ?? [];
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const visible = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const personnel = useQuery(personnelQueryOptions(false));
  const issuers = useQuery(certificationIssuersQueryOptions);
  const products = useQuery(productsQueryOptions(true));
  const saveInline = useCertificationInlineSave();

  const remove = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.api.certifications[":id"].$delete({ param: { id } })),
    onSuccess: async () => {
      toast.success("Data dihapus.");
      setDeleting(null);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.certifications.all,
      });
    },
    onError: toastApiError,
  });

  const setFilter = (key: keyof typeof search, value: string) => {
    navigate({
      search: (prev) => ({
        ...prev,
        page: undefined,
        [key]: value === ALL || value === "" ? undefined : value,
      }),
    });
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Sertifikasi"
        actions={
          <>
            {!wide && (
              <IconAction
                className="relative"
                variant="outline"
                label={`${extraFilters ? "Tutup filter" : "Filter lainnya"}${activeExtras ? ` (${activeExtras})` : ""}`}
                aria-expanded={extraFilters}
                onClick={() => setExtraFilters(!extraFilters)}
              >
                <SlidersHorizontal />
                {activeExtras > 0 ? (
                  <span
                    aria-hidden
                    className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground text-xs"
                  >
                    {activeExtras}
                  </span>
                ) : null}
              </IconAction>
            )}
            <IconAction
              label="Tambah pelatihan atau sertifikasi"
              onClick={openCreate}
            >
              <Plus className="size-5" />
            </IconAction>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 max-lg:[&>*:nth-child(5)]:col-span-2">
        <FilterSelect
          label="Anggota tim"
          value={search.tps}
          onChange={(value) => setFilter("tps", value)}
          allLabel="Semua anggota"
          options={(personnel.data ?? [])
            .filter((person) => canSeeDataOf(me, person.id))
            .map((person) => ({
              value: person.id,
              label: person.short_name,
            }))}
        />
        <FilterSelect
          label="Penerbit"
          value={search.issuer}
          onChange={(value) => setFilter("issuer", value)}
          allLabel="Semua penerbit"
          options={(issuers.data ?? []).map((issuer) => ({
            value: issuer,
            label: issuer,
          }))}
        />
        {(wide || extraFilters) && (
          <>
            <FilterSelect
              label="Tipe"
              value={search.kind}
              onChange={(value) => setFilter("kind", value)}
              allLabel="Semua tipe"
              options={CERTIFICATION_KINDS.map((kind) => ({
                value: kind,
                label: KIND_LABELS[kind],
              }))}
            />
            <FilterSelect
              label="Status"
              value={search.status}
              onChange={(value) => setFilter("status", value)}
              allLabel="Semua status"
              options={CERTIFICATION_STATUSES.map((status) => ({
                value: status,
                label: STATUS_LABELS[status],
              }))}
            />
            <FilterSelect
              label="Masa berlaku"
              value={search.expiry}
              onChange={(value) => setFilter("expiry", value)}
              allLabel="Semua masa berlaku"
              options={EXPIRY_STATUSES.map((status) => ({
                value: status,
                label: EXPIRY_LABELS[status],
              }))}
            />
          </>
        )}
      </div>

      {search.q && (
        <Button
          variant="outline"
          className="max-w-full self-start"
          onClick={() => setFilter("q", "")}
        >
          <span className="truncate">Hapus pencarian “{search.q}”</span>
        </Button>
      )}
      {list.isPending ? <Skeleton className="h-64 rounded-xl" /> : null}
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : null}

      {list.data && !wide ? (
        <ul className="motion-enter flex flex-col gap-2 lg:hidden">
          {visible.map((cert) => (
            <li
              key={cert.id}
              className="rounded-2xl bg-card p-4 [overflow-wrap:anywhere]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{cert.name}</p>
                  <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground text-xs">
                    <MemberProfile person={cert.personnel} />
                    <span>{cert.issuer}</span>
                    <span>{KIND_LABELS[cert.kind]}</span>
                    {multiTenant && cert.tenants.length > 0 ? (
                      <span>
                        {cert.tenants.map((tenant) => tenant.name).join(", ")}
                      </span>
                    ) : null}
                  </p>
                </div>
                {cert.can_edit ? (
                  <div className="-mt-1 -mr-2 flex shrink-0 gap-1">
                    <IconAction
                      variant="ghost"
                      label={`Ubah ${cert.name}`}
                      onClick={() => {
                        setEditing(cert);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil />
                    </IconAction>
                    <IconAction
                      variant="ghost"
                      label={`Hapus ${cert.name}`}
                      onClick={() => setDeleting(cert)}
                    >
                      <Trash2 />
                    </IconAction>
                  </div>
                ) : null}
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <div>
                  <dt className="text-muted-foreground text-xs">Status</dt>
                  <dd>{STATUS_LABELS[cert.status]}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-xs">Tanggal</dt>
                  <dd className="tabular-nums">{formatTanggal(cert.date)}</dd>
                </div>
                {cert.product ? (
                  <div>
                    <dt className="text-muted-foreground text-xs">Produk</dt>
                    <dd>{cert.product.name}</dd>
                  </div>
                ) : null}
                {cert.expiry ? (
                  <div>
                    <dt className="text-muted-foreground text-xs">
                      Berlaku hingga
                    </dt>
                    <dd className="flex flex-wrap items-center gap-1.5">
                      <span className="tabular-nums">
                        {formatTanggal(cert.expiry)}
                      </span>
                      <ExpiryBadge status={cert.expiry_status} />
                    </dd>
                  </div>
                ) : null}
              </dl>
            </li>
          ))}
        </ul>
      ) : null}

      {list.data && wide ? (
        <div className="motion-enter hidden rounded-xl bg-card px-2 pb-2 lg:block">
          <Table>
            <TableHeader>
              <TableRow>
                {multiTenant ? <TableHead>Tim</TableHead> : null}
                <TableHead>Anggota tim</TableHead>
                <TableHead>Penerbit</TableHead>
                <TableHead>Nama</TableHead>
                <TableHead>Tipe</TableHead>
                <TableHead>Produk</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Tanggal</TableHead>
                <TableHead>Berlaku hingga</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((cert) => (
                <TableRow key={cert.id}>
                  {multiTenant ? (
                    <TableCell>
                      {cert.tenants.map((tenant) => tenant.name).join(", ") ||
                        "—"}
                    </TableCell>
                  ) : null}
                  <TableCell>
                    <MemberProfile person={cert.personnel} />
                  </TableCell>
                  <TableCell>
                    <EditableCell<string | null>
                      label="Penerbit"
                      disabled={!cert.can_edit}
                      className="min-w-28"
                      value={cert.issuer}
                      renderDisplay={(v) => v || "—"}
                      renderEditor={(props) => (
                        <TextEditor {...props} maxLength={ISSUER_MAX} />
                      )}
                      onSave={(v) =>
                        v?.trim()
                          ? saveInline(cert, { issuer: v })
                          : Promise.reject(new Error("Penerbit wajib diisi."))
                      }
                    />
                  </TableCell>
                  <TableCell className="max-w-xs whitespace-normal">
                    <EditableCell<string | null>
                      label="Nama"
                      disabled={!cert.can_edit}
                      className="min-w-40"
                      value={cert.name}
                      renderDisplay={(v) => v || "—"}
                      renderEditor={(props) => (
                        <TextEditor {...props} maxLength={NAME_MAX} />
                      )}
                      onSave={(v) =>
                        v?.trim()
                          ? saveInline(cert, { name: v })
                          : Promise.reject(new Error("Nama wajib diisi."))
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <EditableCell<string>
                      label="Tipe"
                      disabled={!cert.can_edit}
                      className="min-w-20"
                      value={cert.kind}
                      renderDisplay={(v) => KIND_LABELS[v as CertificationKind]}
                      renderEditor={(props) => (
                        <SelectEditor {...props} options={KIND_OPTIONS} />
                      )}
                      onSave={async (v) => {
                        const kind = v as CertificationKind;
                        const status = statusAfterKindChange(kind, cert.status);
                        await saveInline(
                          cert,
                          status === cert.status ? { kind } : { kind, status },
                        );
                        if (status !== cert.status) {
                          toast.info(
                            `Status ikut diubah ke ${STATUS_LABELS[status]} karena ${KIND_LABELS[kind]} tidak memakai status ${STATUS_LABELS[cert.status]}.`,
                          );
                        }
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <EditableCell<string>
                      label="Produk"
                      disabled={!cert.can_edit || !products.data}
                      className="min-w-28"
                      value={cert.product?.id ?? NO_PRODUCT}
                      renderDisplay={(v) =>
                        v === NO_PRODUCT
                          ? "—"
                          : (products.data?.find((p) => p.id === v)?.name ??
                            cert.product?.name ??
                            "—")
                      }
                      renderEditor={(props) => (
                        <SelectEditor
                          {...props}
                          options={[
                            { value: NO_PRODUCT, label: "Tanpa produk" },
                            ...(products.data ?? []).map((p) => ({
                              value: p.id,
                              label: p.name,
                            })),
                          ]}
                        />
                      )}
                      onSave={(v) =>
                        saveInline(cert, {
                          product_id: v === NO_PRODUCT ? null : v,
                        })
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <EditableCell<string>
                      label="Status"
                      disabled={!cert.can_edit}
                      className="min-w-20"
                      value={cert.status}
                      renderDisplay={(v) =>
                        STATUS_LABELS[v as CertificationStatus]
                      }
                      renderEditor={(props) => (
                        <SelectEditor
                          {...props}
                          options={statusOptionsFor(cert.kind)}
                        />
                      )}
                      onSave={(v) =>
                        saveInline(cert, {
                          status: v as CertificationStatus,
                        })
                      }
                    />
                  </TableCell>
                  <TableCell className="tabular-nums">
                    <EditableCell<string | null>
                      label="Tanggal"
                      disabled={!cert.can_edit}
                      className="min-w-32"
                      value={cert.date}
                      renderDisplay={(v) => (v ? formatTanggal(v) : "—")}
                      renderEditor={(props) => <DateEditor {...props} />}
                      onSave={(v) =>
                        v ? saveInline(cert, { date: v }) : Promise.resolve()
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      <EditableCell<string | null>
                        label="Berlaku hingga"
                        disabled={!cert.can_edit}
                        className="w-auto min-w-28 shrink-0"
                        value={cert.expiry}
                        renderDisplay={(v) => (
                          <span className="tabular-nums">
                            {v ? formatTanggal(v) : "—"}
                          </span>
                        )}
                        renderEditor={(props) => (
                          <DateEditor {...props} nullable />
                        )}
                        onSave={(v) => saveInline(cert, { expiry: v })}
                      />
                      <ExpiryBadge status={cert.expiry_status} />
                    </div>
                  </TableCell>
                  <TableCell>
                    {cert.can_edit ? (
                      <div className="flex justify-end gap-1">
                        <IconAction
                          variant="ghost"
                          label={`Ubah ${cert.name}`}
                          onClick={() => {
                            setEditing(cert);
                            setFormOpen(true);
                          }}
                        >
                          <Pencil />
                        </IconAction>
                        <IconAction
                          variant="ghost"
                          label={`Hapus ${cert.name}`}
                          onClick={() => setDeleting(cert)}
                        >
                          <Trash2 />
                        </IconAction>
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <CertQuickAddRow me={me} />
        </div>
      ) : null}

      {pageCount > 1 ? (
        <ListPagination
          page={page}
          pageCount={pageCount}
          total={items.length}
          noun="pelatihan dan sertifikasi"
          onPage={(next) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                page: next === 1 ? undefined : next,
              }),
              resetScroll: true,
            })
          }
        />
      ) : null}
      {page === pageCount &&
      list.data?.has_more === undefined &&
      items.length >= CERTIFICATION_LIST_LIMIT ? (
        <p className="text-muted-foreground text-sm">
          Menampilkan {CERTIFICATION_LIST_LIMIT} data terbaru. Persempit filter
          untuk melihat data yang lebih lama.
        </p>
      ) : null}

      {list.data && list.data.items.length === 0 ? (
        <EmptyState
          title="Tidak ada pelatihan atau sertifikasi yang cocok"
          description="Ubah filter atau tambahkan data baru."
        />
      ) : null}

      {formOpen ? (
        <CertFormDialog
          open={formOpen}
          onOpenChange={setFormOpen}
          certification={editing}
          me={me}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`Hapus ${deleting?.name ?? "data"}?`}
        description="Data pelatihan atau sertifikasi ini akan dihapus permanen."
        confirmLabel="Hapus"
        destructive
        pending={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting.id);
        }}
      />
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  allLabel,
  options,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  allLabel: string;
  options: { value: string; label: string }[];
}) {
  return (
    <FilterField label={label}>
      <Select value={value ?? ALL} onValueChange={onChange}>
        <SelectTrigger aria-label={`Filter ${label}`} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>{allLabel}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FilterField>
  );
}
