import { zodResolver } from "@hookform/resolvers/zod";
import { divisionCreateSchema } from "@shared/schemas/division";
import type { DivisionView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { FormDialog } from "@/components/form-dialog";
import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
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
import { Input } from "@/components/ui/input";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { divisionsQueryOptions } from "@/lib/master-data";
import { queryKeys } from "@/lib/query-keys";
import { applyServerError, FormField } from "./form-field";

type DivisionFormValues = { code: string; name: string };

function DivisionDialog({
  open,
  onOpenChange,
  division,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  division: DivisionView | null;
}) {
  const queryClient = useQueryClient();
  const form = useForm({
    resolver: zodResolver(divisionCreateSchema),
    defaultValues: { code: "", name: "" },
  });
  const { register, handleSubmit, reset, setError } = form;
  const errors = form.formState.errors;

  useEffect(() => {
    if (open) {
      reset({ code: division?.code ?? "", name: division?.name ?? "" });
    }
  }, [open, division, reset]);

  const mutation = useMutation({
    mutationFn: (values: DivisionFormValues) =>
      division
        ? unwrap(
            api.api.divisions[":id"].$patch({
              param: { id: division.id },
              json: values,
            }),
          )
        : unwrap(api.api.divisions.$post({ json: values })),
    onSuccess: async () => {
      toast.success(
        division ? "Divisi sales diperbarui." : "Divisi sales ditambahkan.",
      );
      await queryClient.invalidateQueries({
        queryKey: queryKeys.divisions.all,
      });
      onOpenChange(false);
    },
    onError: (error) =>
      applyServerError(error, setError, ["code", "name"] as const),
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      dirty={form.formState.isDirty}
      pending={mutation.isPending}
    >
      <DialogHeader>
        <DialogTitle>
          {division ? "Edit divisi sales" : "Tambah divisi sales"}
        </DialogTitle>
        <DialogDescription>
          Divisi ini mengelompokkan sales dan project yang mereka tangani.
        </DialogDescription>
      </DialogHeader>
      <form
        id="division-form"
        className="flex flex-col gap-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        <FormField id="division-code" label="Kode" error={errors.code?.message}>
          <Input
            id="division-code"
            placeholder="Contoh: ERI"
            autoFocus
            {...register("code")}
          />
        </FormField>
        <FormField id="division-name" label="Nama" error={errors.name?.message}>
          <Input id="division-name" {...register("name")} />
        </FormField>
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
          form="division-form"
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

/** Settings > Master Data > Divisi. Hanya admin. */
export function DivisionMaster() {
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, refetch } = useQuery(
    divisionsQueryOptions,
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<DivisionView | null>(null);

  const toggleMutation = useMutation({
    mutationFn: (division: DivisionView) =>
      unwrap(
        api.api.divisions[":id"].$patch({
          param: { id: division.id },
          json: { active: !division.active },
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.divisions.all,
      });
    },
    onError: toastApiError,
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 @lg:flex-row @lg:items-center @lg:justify-between">
        <p className="text-muted-foreground text-xs">
          Hanya divisi aktif yang bisa dipilih saat menambahkan sales.
        </p>
        <Button
          className="@lg:w-52"
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          <Plus aria-hidden /> Tambah divisi
        </Button>
      </div>
      {isPending ? (
        <LoadingBlock label="Memuat divisi sales…">
          <Skeleton className="h-40" />
        </LoadingBlock>
      ) : isError ? (
        <QueryError error={error} onRetry={() => void refetch()} />
      ) : data.length === 0 ? (
        <EmptyState
          title="Belum ada divisi sales"
          description="Tambahkan divisi sebelum mendaftarkan sales."
        />
      ) : (
        <SettingsTable rows={data} noun="divisi">
          {(visibleRows) => (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kode</TableHead>
                  <TableHead>Nama</TableHead>
                  <TableHead>Aktif</TableHead>
                  <TableHead className="w-20">
                    <span className="sr-only">Tindakan</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((division) => (
                  <TableRow key={division.id}>
                    <TableCell>
                      <Badge variant="outline" className="font-mono">
                        {division.code}
                      </Badge>
                    </TableCell>
                    <TableCell>{division.name}</TableCell>
                    <TableCell>
                      <label
                        htmlFor={`division-active-${division.id}`}
                        className="flex min-h-11 min-w-11 items-center"
                      >
                        <Switch
                          id={`division-active-${division.id}`}
                          checked={division.active}
                          disabled={toggleMutation.isPending}
                          onCheckedChange={() =>
                            toggleMutation.mutate(division)
                          }
                          aria-label={`Status aktif ${division.code}`}
                        />
                      </label>
                    </TableCell>
                    <TableCell>
                      <IconAction
                        variant="ghost"
                        label="Edit divisi sales"
                        onClick={() => {
                          setEditing(division);
                          setDialogOpen(true);
                        }}
                      >
                        <Pencil />
                      </IconAction>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </SettingsTable>
      )}
      <DivisionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        division={editing}
      />
    </div>
  );
}
