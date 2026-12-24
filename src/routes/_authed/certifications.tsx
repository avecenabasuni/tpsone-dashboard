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
import {
  DateEditor,
  EditableCell,
  SelectEditor,
  TextEditor,
} from "@/components/inline-edit";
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
  tps: z.string().optional(),
  issuer: z.string().optional(),
  kind: z.enum(CERTIFICATION_KINDS).optional(),
  status: z.enum(CERTIFICATION_STATUSES).optional(),
  expiry: z.enum(EXPIRY_STATUSES).optional(),
});

const ALL = "all";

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
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CertificationView | null>(null);
  const [deleting, setDeleting] = useState<CertificationView | null>(null);

  const list = useQuery(certificationsQueryOptions(search));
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
        [key]: value === ALL || value === "" ? undefined : value,
      }),
    });
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Kompetensi"
        title="Training dan sertifikasi"
        description="Training dan sertifikasi tim beserta masa berlakunya."
        actions={
          <Button onClick={openCreate}>
            <Plus />
            Tambah
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <FilterSelect
          label="Orang"
          value={search.tps}
          onChange={(value) => setFilter("tps", value)}
          allLabel="Semua orang"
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
          label="Status expiry"
          value={search.expiry}
          onChange={(value) => setFilter("expiry", value)}
          allLabel="Semua expiry"
          options={EXPIRY_STATUSES.map((status) => ({
            value: status,
            label: EXPIRY_LABELS[status],
          }))}
        />
      </div>

      {list.isPending ? <Skeleton className="h-64 rounded-xl" /> : null}
      {list.isError ? (
        <QueryError error={list.error} onRetry={() => void list.refetch()} />
      ) : null}

      {list.data && !wide ? (
        <ul className="motion-enter flex flex-col gap-2 lg:hidden">
          {list.data.items.map((cert) => (
            <li key={cert.id} className="rounded-2xl bg-card p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium">{cert.name}</p>
                  <p className="text-muted-foreground text-xs">
                    {cert.personnel.short_name} · {cert.issuer} ·{" "}
                    {KIND_LABELS[cert.kind]}
                    {multiTenant && cert.tenants.length > 0
                      ? ` · ${cert.tenants.map((tenant) => tenant.name).join(", ")}`
                      : ""}
                  </p>
                </div>
                {cert.can_edit ? (
                  <div className="-mt-1 -mr-2 flex shrink-0 gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Ubah ${cert.name}`}
                      onClick={() => {
                        setEditing(cert);
                        setFormOpen(true);
                      }}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Hapus ${cert.name}`}
                      onClick={() => setDeleting(cert)}
                    >
                      <Trash2 />
                    </Button>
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
                <div>
                  <dt className="text-muted-foreground text-xs">Produk</dt>
                  <dd>{cert.product?.name ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground text-xs">Expiry</dt>
                  <dd className="flex flex-wrap items-center gap-1.5">
                    {cert.expiry ? (
                      <span className="tabular-nums">
                        {formatTanggal(cert.expiry)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                    <ExpiryBadge status={cert.expiry_status} />
                  </dd>
                </div>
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
                <TableHead>Nama</TableHead>
                <TableHead>Penerbit</TableHead>
                <TableHead>Nama</TableHead>
                <TableHead>Tipe</TableHead>
                <TableHead>Produk</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Tanggal</TableHead>
                <TableHead>Expiry</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.data.items.map((cert) => (
                <TableRow key={cert.id}>
                  {multiTenant ? (
                    <TableCell>
                      {cert.tenants.map((tenant) => tenant.name).join(", ") ||
                        "—"}
                    </TableCell>
                  ) : null}
                  <TableCell>{cert.personnel.short_name}</TableCell>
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
                      className="min-w-28"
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
                      className="min-w-28"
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
                    <div className="flex items-center gap-2">
                      <EditableCell<string | null>
                        label="Expiry"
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
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Ubah ${cert.name}`}
                          onClick={() => {
                            setEditing(cert);
                            setFormOpen(true);
                          }}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Hapus ${cert.name}`}
                          onClick={() => setDeleting(cert)}
                        >
                          <Trash2 />
                        </Button>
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

      {list.data && list.data.items.length >= CERTIFICATION_LIST_LIMIT ? (
        <p className="text-muted-foreground text-sm">
          Menampilkan {CERTIFICATION_LIST_LIMIT} data terbaru. Persempit filter
          untuk melihat data yang lebih lama.
        </p>
      ) : null}

      {list.data && list.data.items.length === 0 ? (
        <EmptyState
          title="Belum ada training atau sertifikasi dengan filter ini."
          description="Hapus filter atau tambahkan training dan sertifikasi baru."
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
        description="Data training atau sertifikasi ini dihapus permanen."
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
    <div className="flex flex-col gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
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
    </div>
  );
}
