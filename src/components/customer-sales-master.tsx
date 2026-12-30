import { zodResolver } from "@hookform/resolvers/zod";
import {
  type SalesPersonCreateInput,
  type SalesPersonRenameInput,
  salesPersonCreateSchema,
  salesPersonRenameSchema,
} from "@shared/schemas/sales-person";
import type { CustomerView, SalesPersonView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Merge, MoreHorizontal, Pencil, Plus, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { CopyContact } from "@/components/copy-contact";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
import { SalesProfile } from "@/components/sales-profile";
import { SaveLabel } from "@/components/save-label";
import { SettingsTable } from "@/components/settings-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { divisionsQueryOptions } from "@/lib/master-data";
import { queryKeys } from "@/lib/query-keys";
import type { EntityOption } from "./entity-combobox";
import { applyServerError, FormField } from "./form-field";
import { CustomerCombobox, SalesCombobox } from "./master-comboboxes";

type Kind = "customer" | "sales";

/** Baris tabel yang sama untuk customer dan sales. */
type MasterRow = {
  id: string;
  name: string;
  divisionId?: string;
  divisionCode?: string;
  email?: string;
};

const LABELS: Record<Kind, { noun: string; plural: string }> = {
  customer: { noun: "customer", plural: "Customer" },
  sales: { noun: "sales", plural: "Sales" },
};

function toRow(item: CustomerView | SalesPersonView): MasterRow {
  return "division" in item
    ? {
        id: item.id,
        name: item.name,
        divisionId: item.division.id,
        divisionCode: item.division.code,
        email: item.email,
      }
    : { id: item.id, name: item.name };
}

function RenameDialog({
  kind,
  row,
  onOpenChange,
}: {
  kind: Kind;
  row: MasterRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm({
    resolver: zodResolver(salesPersonRenameSchema),
    defaultValues: { name: "", email: "" },
  });
  const { register, handleSubmit, reset, setError } = form;
  const { errors } = form.formState;

  useEffect(() => {
    if (row) reset({ name: row.name, email: row.email ?? "" });
  }, [row, reset]);

  const mutation = useMutation({
    mutationFn: async ({ name, email }: SalesPersonRenameInput) => {
      if (!row) throw new Error("Data tidak dipilih.");
      if (kind === "customer") {
        await unwrap(
          api.api.customers[":id"].$patch({
            param: { id: row.id },
            json: { name },
          }),
        );
      } else {
        await unwrap(
          api.api["sales-people"][":id"].$patch({
            param: { id: row.id },
            json: { name, email },
          }),
        );
      }
    },
    onSuccess: async () => {
      toast.success(`Data ${LABELS[kind].noun} diperbarui.`);
      await queryClient.invalidateQueries({
        queryKey:
          kind === "customer"
            ? queryKeys.customers.all
            : queryKeys.salesPeople.all,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      onOpenChange(false);
    },
    // 409 (bentrok) membawa `fields.name` berisi saran merge.
    onError: (err) =>
      applyServerError(err, setError, ["name", "email"] as const),
  });

  return (
    <FormDialog
      open={row !== null}
      onOpenChange={onOpenChange}
      dirty={form.formState.isDirty}
      pending={mutation.isPending}
    >
      <DialogHeader>
        <DialogTitle>Ubah {LABELS[kind].noun}</DialogTitle>
        <DialogDescription>
          Nama baru juga dipakai untuk mencegah duplikat. Jika bentrok dengan
          entri lain, gunakan Gabungkan.
        </DialogDescription>
      </DialogHeader>
      <form
        id="rename-form"
        className="flex flex-col gap-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        <FormField id="rename-name" label="Nama" error={errors.name?.message}>
          <Input id="rename-name" autoFocus {...register("name")} />
        </FormField>
        {kind === "sales" ? (
          <FormField
            id="rename-email"
            label="Email (opsional)"
            error={errors.email?.message}
          >
            <Input
              id="rename-email"
              type="email"
              autoComplete="off"
              {...register("email")}
            />
          </FormField>
        ) : null}
      </form>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          aria-busy={mutation.isPending}
          type="submit"
          form="rename-form"
          disabled={mutation.isPending}
        >
          <SaveLabel
            pending={mutation.isPending}
            saved={false}
            label="Simpan"
          />
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}

function MergeDialog({
  kind,
  row,
  onOpenChange,
}: {
  kind: Kind;
  row: MasterRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<EntityOption | null>(null);

  useEffect(() => {
    if (row) setTarget(null);
  }, [row]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!row || !target) throw new Error("Pilih tujuan merge.");
      const json = { into_id: target.id };
      if (kind === "customer") {
        await unwrap(
          api.api.customers[":id"].merge.$post({ param: { id: row.id }, json }),
        );
      } else {
        await unwrap(
          api.api["sales-people"][":id"].merge.$post({
            param: { id: row.id },
            json,
          }),
        );
      }
    },
    onSuccess: async () => {
      toast.success(
        row && target
          ? `${row.name} digabungkan ke ${target.label}.`
          : "Data digabungkan.",
      );
      await queryClient.invalidateQueries({
        queryKey:
          kind === "customer"
            ? queryKeys.customers.all
            : queryKeys.salesPeople.all,
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      onOpenChange(false);
    },
    onError: toastApiError,
  });

  return (
    <FormDialog
      open={row !== null}
      onOpenChange={onOpenChange}
      dirty={target !== null}
      pending={mutation.isPending}
    >
      <DialogHeader>
        <DialogTitle>Gabungkan {row?.name}</DialogTitle>
        <DialogDescription>
          Semua project milik "{row?.name}" dipindahkan ke tujuan, lalu "
          {row?.name}" dihapus. Tindakan ini tidak dapat dibatalkan.
          {kind === "sales"
            ? " Sales hanya bisa digabungkan dalam divisi yang sama."
            : ""}
        </DialogDescription>
      </DialogHeader>
      <FormField id="merge-target" label="Gabungkan ke">
        {kind === "customer" ? (
          <CustomerCombobox
            id="merge-target"
            value={target}
            onChange={setTarget}
            excludeId={row?.id}
            allowCreate={false}
          />
        ) : (
          <SalesCombobox
            id="merge-target"
            value={target}
            onChange={setTarget}
            excludeId={row?.id}
            divisionId={row?.divisionId}
            allowCreate={false}
          />
        )}
      </FormField>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          variant="destructive"
          aria-busy={mutation.isPending}
          disabled={!target || mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          {mutation.isPending ? "Menggabungkan…" : "Gabungkan"}
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}

function AddSalesDialog({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: (name: string) => void;
}) {
  const divisions = useQuery(divisionsQueryOptions);
  const choices = divisions.data?.filter((division) => division.active) ?? [];
  const client = useQueryClient();
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm({
    resolver: zodResolver(salesPersonCreateSchema),
    defaultValues: { name: "", division_id: "" },
  });
  const save = useMutation({
    mutationFn: (json: SalesPersonCreateInput) =>
      unwrap(api.api["sales-people"].$post({ json })),
    onError: (error) =>
      applyServerError(error, setError, ["name", "division_id"] as const),
    onSuccess: async ({ item, created }) => {
      await client.invalidateQueries({ queryKey: queryKeys.salesPeople.all });
      if (created) toast.success("Sales ditambahkan.");
      else
        toast.info("Sales dengan nama ini sudah terdaftar di divisi tersebut.");
      onSaved(item.name);
    },
  });
  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      dirty={isDirty}
      pending={save.isPending}
    >
      <DialogHeader>
        <DialogTitle>Tambah sales</DialogTitle>
        <DialogDescription>
          Masukkan nama sales dan pilih divisi yang aktif.
        </DialogDescription>
      </DialogHeader>
      <form
        id="add-sales"
        className="flex flex-col gap-4"
        onSubmit={handleSubmit((values) => save.mutate(values))}
      >
        <FormField
          id="sales-name"
          label="Nama Sales"
          error={errors.name?.message}
        >
          <Input id="sales-name" autoFocus {...register("name")} />
        </FormField>
        {divisions.isError ? (
          <QueryError
            error={divisions.error}
            onRetry={() => void divisions.refetch()}
          />
        ) : divisions.isPending ? (
          <LoadingBlock label="Memuat divisi sales…">
            <Skeleton className="h-10" />
          </LoadingBlock>
        ) : !choices.length ? (
          <p>
            Belum ada divisi sales aktif. Hubungi admin untuk mengaktifkan
            divisi.
          </p>
        ) : (
          <FormField
            id="sales-division"
            label="Divisi Sales"
            error={errors.division_id?.message}
          >
            <Controller
              control={control}
              name="division_id"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger
                    id="sales-division"
                    ref={field.ref}
                    className="w-full"
                  >
                    <SelectValue placeholder="Pilih divisi sales" />
                  </SelectTrigger>
                  <SelectContent>
                    {choices.map(({ id, code, name }) => (
                      <SelectItem key={id} value={id}>
                        {code === name ? code : [code, name].join(" — ")}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </FormField>
        )}
      </form>
      <DialogFooter>
        <DialogClose asChild>
          <Button variant="outline">Batal</Button>
        </DialogClose>
        <Button
          type="submit"
          form="add-sales"
          disabled={!choices.length || divisions.isError || save.isPending}
        >
          Simpan
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}

/**
 * Settings > Master Data > Customer atau Sales (admin): cari, ubah, dan
 * merge. Daftar menampilkan maksimal 20 hasil pencarian.
 */
export function CustomerSalesMaster({
  kind,
  searchValue = "",
  page = 1,
  onSearchChange,
  onPageChange,
}: {
  kind: Kind;
  searchValue?: string;
  page?: number;
  onSearchChange?: (value: string) => void;
  onPageChange?: (page: number) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [input, setInput] = useState(searchValue);
  useEffect(() => {
    if (kind === "customer") setInput(searchValue);
  }, [kind, searchValue]);
  const q = useDebouncedValue(input.trim(), 300);
  const [renaming, setRenaming] = useState<MasterRow | null>(null);
  const [merging, setMerging] = useState<MasterRow | null>(null);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey:
      kind === "customer"
        ? queryKeys.customers.search(q)
        : queryKeys.salesPeople.search(q),
    queryFn: async () =>
      kind === "customer"
        ? (await unwrap(api.api.customers.$get({ query: { q } }))).map(toRow)
        : (await unwrap(api.api["sales-people"].$get({ query: { q } }))).map(
            toRow,
          ),
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 @lg:flex-row @lg:items-center @lg:justify-between">
        <div className="relative min-w-0 @lg:flex-1 @lg:max-w-sm">
          <Search className="absolute top-1/2 -translate-y-1/2 left-3 size-4 text-muted-foreground" />
          <Input
            type="search"
            aria-label={`Cari ${LABELS[kind].noun}`}
            className="h-10 pl-9"
            placeholder={`Cari ${LABELS[kind].noun}`}
            value={input}
            onChange={(event) => {
              const value = event.target.value;
              setInput(value);
              if (kind === "customer") onSearchChange?.(value);
            }}
          />
        </div>
        {kind === "sales" && (
          <Button className="@lg:w-52" onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Tambah sales
          </Button>
        )}
      </div>
      {adding && (
        <AddSalesDialog
          onClose={() => setAdding(false)}
          onSaved={(name) => {
            setInput(name);
            setAdding(false);
          }}
        />
      )}
      {isPending ? (
        <LoadingBlock label={`Memuat ${LABELS[kind].noun}…`}>
          <Skeleton className="h-40" />
        </LoadingBlock>
      ) : isError ? (
        <QueryError error={error} onRetry={() => void refetch()} />
      ) : data.length === 0 ? (
        <EmptyState
          title={
            q
              ? `Tidak ada ${LABELS[kind].noun} yang cocok`
              : `Belum ada ${LABELS[kind].noun}`
          }
          description={
            q
              ? "Coba kata kunci lain atau hapus pencarian."
              : kind === "customer"
                ? "Customer akan muncul setelah ditambahkan melalui formulir project."
                : "Tambahkan sales agar bisa dipilih saat membuat project."
          }
          action={
            q ? (
              <Button
                variant="outline"
                onClick={() => {
                  setInput("");
                  if (kind === "customer") onSearchChange?.("");
                }}
              >
                Hapus pencarian
              </Button>
            ) : undefined
          }
        />
      ) : (
        <SettingsTable
          rows={data}
          key={q}
          noun={LABELS[kind].noun}
          page={kind === "customer" ? page : undefined}
          onPage={onPageChange}
        >
          {(visibleRows) => (
            <Table className="max-sm:table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead>Nama</TableHead>
                  {kind === "sales" ? (
                    <>
                      <TableHead className="hidden sm:table-cell">
                        Divisi Sales
                      </TableHead>
                      <TableHead className="hidden sm:table-cell">
                        Email
                      </TableHead>
                    </>
                  ) : null}
                  <TableHead className="w-16 sm:w-40">
                    <span className="sr-only">Aksi</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                      {kind === "sales" ? (
                        <SalesProfile
                          id={row.id}
                          name={row.name}
                          divisionId={row.divisionId}
                        />
                      ) : (
                        row.name
                      )}
                      {kind === "sales" ? (
                        <div className="mt-1 text-xs text-muted-foreground sm:hidden">
                          {row.divisionCode}
                          <br />
                          {row.email ? (
                            <CopyContact
                              compact
                              kind="email"
                              value={row.email}
                            />
                          ) : (
                            "Email belum diisi"
                          )}
                        </div>
                      ) : null}
                    </TableCell>
                    {kind === "sales" ? (
                      <>
                        <TableCell className="hidden sm:table-cell">
                          <Badge variant="outline" className="font-mono">
                            {row.divisionCode}
                          </Badge>
                        </TableCell>
                        <TableCell className="hidden whitespace-normal text-muted-foreground sm:table-cell">
                          {row.email ? (
                            <CopyContact
                              compact
                              kind="email"
                              value={row.email}
                            />
                          ) : (
                            "Belum diisi"
                          )}
                        </TableCell>
                      </>
                    ) : null}
                    <TableCell className="text-right">
                      <div className="sm:hidden">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <IconAction
                              variant="ghost"
                              label={`Aksi untuk ${row.name}`}
                            >
                              <MoreHorizontal />
                            </IconAction>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setRenaming(row)}>
                              Ubah
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setMerging(row)}>
                              Gabungkan
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      <div className="hidden sm:block">
                        <IconAction
                          variant="ghost"
                          label="Ubah"
                          onClick={() => setRenaming(row)}
                        >
                          <Pencil />
                        </IconAction>
                        <IconAction
                          variant="ghost"
                          label="Gabungkan"
                          onClick={() => setMerging(row)}
                        >
                          <Merge />
                        </IconAction>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SettingsTable>
      )}
      <RenameDialog
        kind={kind}
        row={renaming}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
      />
      <MergeDialog
        kind={kind}
        row={merging}
        onOpenChange={(open) => {
          if (!open) setMerging(null);
        }}
      />
    </div>
  );
}
