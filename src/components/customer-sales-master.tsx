import { zodResolver } from "@hookform/resolvers/zod";
import {
  type SalesPersonRenameInput,
  salesPersonRenameSchema,
} from "@shared/schemas/sales-person";
import type { CustomerView, SalesPersonView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Merge, Pencil, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { FormDialog } from "@/components/form-dialog";
import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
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
        <Button type="submit" form="rename-form" disabled={mutation.isPending}>
          {mutation.isPending ? "Menyimpan..." : "Simpan"}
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
      toast.success(`${row?.name} digabungkan ke ${target?.label}.`);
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
          disabled={!target || mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          {mutation.isPending ? "Memproses..." : "Gabungkan"}
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}

/**
 * Settings > Master Data > Customer atau Sales (admin): cari, ubah, dan
 * merge. Daftar menampilkan maksimal 20 hasil pencarian.
 */
export function CustomerSalesMaster({ kind }: { kind: Kind }) {
  const [input, setInput] = useState("");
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
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-muted-foreground text-sm">
          Entri baru dibuat lewat form project. Di sini admin bisa mengubah dan
          menggabungkan data ganda.
        </p>
        <div className="relative min-w-0 flex-1 basis-64">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            type="search"
            aria-label={`Cari ${LABELS[kind].noun}`}
            className="pl-8"
            placeholder={`Cari ${LABELS[kind].noun}...`}
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />
        </div>
      </div>
      {isPending ? (
        <Skeleton className="h-40" />
      ) : isError ? (
        <QueryError error={error} onRetry={() => void refetch()} />
      ) : data.length === 0 ? (
        <p className="rounded-xl border border-foreground/15 border-dashed p-8 text-center text-muted-foreground text-sm">
          {q
            ? "Tidak ada entri yang cocok."
            : `Belum ada ${LABELS[kind].noun}.`}
        </p>
      ) : (
        <div className="rounded-xl bg-card px-2 pb-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                {kind === "sales" ? (
                  <>
                    <TableHead>Divisi</TableHead>
                    <TableHead>Email</TableHead>
                  </>
                ) : null}
                <TableHead className="w-40" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>{row.name}</TableCell>
                  {kind === "sales" ? (
                    <>
                      <TableCell>
                        <Badge variant="outline" className="font-mono">
                          {row.divisionCode}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {row.email ?? "Belum diisi"}
                      </TableCell>
                    </>
                  ) : null}
                  <TableCell className="text-right">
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
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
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
