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
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { CertFormDialog } from "@/components/cert-form";
import { CertQuickAddRow } from "@/components/cert-quick-add-row";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { ExpiryBadge } from "@/components/expiry-badge";
import { IconAction } from "@/components/icon-action";
import {
  DateEditor,
  EditableCell,
  SelectEditor,
  TextEditor,
} from "@/components/inline-edit";
import { ListPagination, PagedResults } from "@/components/list-pagination";
import { MemberProfile } from "@/components/member-profile";
import { PageHeader } from "@/components/page-header";
import { QueryError } from "@/components/query-error";
import { RecordSearch } from "@/components/record-search";
import { SearchDetailSheet } from "@/components/search-detail";
import { Button } from "@/components/ui/button";
import { ListSkeleton, Skeleton } from "@/components/ui/skeleton";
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
  certificate: z.string().min(1).max(128).optional().catch(undefined),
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
  const { page: requestedPage = 1, certificate, ...search } = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CertificationView | null>(null);
  const [deleting, setDeleting] = useState<CertificationView | null>(null);

  const key = JSON.stringify(search);
  const [progress, setProgress] = useState<{ key: string; count: number }>();
  const list = useQuery(
    certificationsQueryOptions(search, (count) => setProgress({ key, count })),
  );
  const items = list.data?.items ?? [];
  const filtered = Object.values(search).some(Boolean);
  const target = certificate
    ? items.find((c) => c.id === certificate)
    : undefined;
  const closeTarget = () =>
    void navigate({
      search: (prev) => ({ ...prev, certificate: undefined }),
      replace: true,
    });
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
      replace: key === "q",
      resetScroll: false,
      search: (prev) => ({
        ...prev,
        page: undefined,
        [key]:
          (key !== "q" && value === ALL) || value === "" ? undefined : value,
      }),
    });
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  return (
    <div className="page-stack">
      <PageHeader
        title="Sertifikasi"
        actions={
          <Button
            aria-label="Tambah pelatihan atau sertifikasi"
            className="max-sm:size-10 max-sm:p-0"
            onClick={openCreate}
          >
            <Plus className="size-5" />
            <span className="hidden sm:inline">Tambah data</span>
          </Button>
        }
      />
      <RecordSearch
        failed={list.isError}
        total={list.data?.items.length}
        value={search.q}
        label="Cari sertifikasi atau pelatihan"
        placeholder={wide ? undefined : "Cari sertifikasi"}
        apply={(next) => setFilter("q", next)}
        reset={() => void navigate({ search: {} })}
        fields={[
          {
            label: "Anggota Tim",
            value: search.tps,
            onChange: (next) => setFilter("tps", next),
            allLabel: "Semua anggota",
            options: (personnel.data ?? [])
              .filter((person) => canSeeDataOf(me, person.id))
              .map((person) => ({
                value: person.id,
                label: person.short_name,
              })),
          },
          {
            label: "Penerbit",
            value: search.issuer,
            onChange: (next) => setFilter("issuer", next),
            allLabel: "Semua penerbit",
            options: (issuers.data ?? []).map((issuer) => ({
              value: issuer,
              label: issuer,
            })),
          },
          {
            label: "Tipe",
            value: search.kind,
            onChange: (next) => setFilter("kind", next),
            allLabel: "Semua tipe",
            options: KIND_OPTIONS,
          },
          {
            label: "Status",
            value: search.status,
            onChange: (next) => setFilter("status", next),
            allLabel: "Semua status",
            options: CERTIFICATION_STATUSES.map((status) => ({
              value: status,
              label: STATUS_LABELS[status],
            })),
          },
          {
            label: "Masa Berlaku",
            value: search.expiry,
            onChange: (next) => setFilter("expiry", next),
            allLabel: "Semua masa berlaku",
            options: EXPIRY_STATUSES.map((status) => ({
              value: status,
              label: EXPIRY_LABELS[status],
            })),
          },
        ]}
      />
      {list.isPending && !search.status && (
        <div aria-hidden="true" className="flex flex-wrap gap-2">
          {CERTIFICATION_STATUSES.map((status) => (
            <Skeleton key={status} className="h-11 px-3 text-sm sm:h-8">
              <span className="invisible">{STATUS_LABELS[status]} 00</span>
            </Skeleton>
          ))}
        </div>
      )}
      {items.length > 0 && !search.status && (
        <fieldset
          aria-label="Ringkasan Status"
          className="flex flex-wrap gap-2"
        >
          {CERTIFICATION_STATUSES.map((status) => {
            const count = items.filter((item) => item.status === status).length;
            if (!count) return null;
            return (
              <Button
                key={status}
                variant="outline"
                className="max-sm:min-h-11"
                size="sm"
                onClick={() => setFilter("status", status)}
              >
                {STATUS_LABELS[status]}{" "}
                <span className="font-semibold tabular-nums">{count}</span>
              </Button>
            );
          })}
        </fieldset>
      )}
      {target && (
        <SearchDetailSheet
          detail={{ kind: "certificate", item: target }}
          onClose={closeTarget}
        />
      )}
      {certificate && !target && list.isSuccess && (
        <p role="status" className="text-muted-foreground text-sm">
          Sertifikat tidak tersedia dalam lingkup ini.{" "}
          <Button variant="link" onClick={closeTarget}>
            Tutup
          </Button>
        </p>
      )}
      {list.isFetching && !list.isPending && (
        <p className="text-muted-foreground text-sm" role="status">
          {progress?.key === key && progress.count > 0
            ? `Memuat daftar berikutnya. ${progress.count} data sudah diterima.`
            : "Memperbarui daftar…"}
        </p>
      )}
      {list.isPending ? <ListSkeleton kind="sertifikasi" /> : null}
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : null}
      {items.length > 0 && (
        <PagedResults
          page={page}
          size={PAGE_SIZE}
          total={items.length}
          noun="sertifikasi"
        >
          {list.data && !wide ? (
            <ul className="flex flex-col gap-2 lg:hidden">
              {visible.map((cert) => (
                <li
                  key={cert.id}
                  className="record-card [overflow-wrap:anywhere]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium">{cert.name}</p>
                      <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground text-xs">
                        <span className="w-full [&_button]:min-h-11 [&_button]:w-full [&_button]:text-left">
                          <MemberProfile person={cert.personnel} />
                        </span>
                        <span>{cert.issuer}</span>
                        <span>{KIND_LABELS[cert.kind]}</span>
                        {multiTenant && cert.tenants.length > 0 ? (
                          <span>
                            {cert.tenants
                              .map((tenant) => tenant.name)
                              .join(", ")}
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
                      <dd className="tabular-nums">
                        {formatTanggal(cert.date)}
                      </dd>
                    </div>
                    {cert.product ? (
                      <div>
                        <dt className="text-muted-foreground text-xs">
                          Produk
                        </dt>
                        <dd>{cert.product.name}</dd>
                      </div>
                    ) : null}
                    {cert.expiry ? (
                      <div>
                        <dt className="text-muted-foreground text-xs">
                          Berlaku Hingga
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
            <div className="hidden rounded-xl table-surface px-2 pb-2 lg:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    {multiTenant ? <TableHead>Tim</TableHead> : null}
                    <TableHead>Anggota Tim</TableHead>
                    <TableHead>Penerbit</TableHead>
                    <TableHead>Nama</TableHead>
                    <TableHead>Tipe</TableHead>
                    <TableHead>Produk</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Berlaku Hingga</TableHead>
                    <TableHead className="w-24" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((cert) => (
                    <TableRow key={cert.id}>
                      {multiTenant ? (
                        <TableCell>
                          {cert.tenants
                            .map((tenant) => tenant.name)
                            .join(", ") || "—"}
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
                              : Promise.reject(
                                  new Error("Penerbit wajib diisi."),
                                )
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
                          renderDisplay={(v) =>
                            KIND_LABELS[v as CertificationKind]
                          }
                          renderEditor={(props) => (
                            <SelectEditor {...props} options={KIND_OPTIONS} />
                          )}
                          onSave={async (v) => {
                            const kind = v as CertificationKind;
                            const status = statusAfterKindChange(
                              kind,
                              cert.status,
                            );
                            await saveInline(
                              cert,
                              status === cert.status
                                ? { kind }
                                : { kind, status },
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
                            v
                              ? saveInline(cert, { date: v })
                              : Promise.resolve()
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <EditableCell<string | null>
                            label="Berlaku Hingga"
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
        </PagedResults>
      )}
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
              resetScroll: false,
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
      {list.isSuccess && items.length === 0 ? (
        <EmptyState
          title={
            filtered
              ? "Tidak ada pelatihan atau sertifikasi yang cocok"
              : "Belum ada pelatihan atau sertifikasi"
          }
          description={
            filtered
              ? "Coba kata kunci lain atau reset filter."
              : "Tambahkan pelatihan atau sertifikasi untuk memantau status dan masa berlakunya."
          }
          action={
            filtered ? (
              <Button
                variant="outline"
                onClick={() => void navigate({ search: {} })}
              >
                Reset filter
              </Button>
            ) : undefined
          }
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
