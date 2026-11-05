import { zodResolver } from "@hookform/resolvers/zod";
import { divisionCreateSchema } from "@shared/schemas/division";
import type { DivisionView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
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
      toast.success(division ? "Divisi diperbarui." : "Divisi ditambahkan.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.divisions.all,
      });
      onOpenChange(false);
    },
    onError: (error) =>
      applyServerError(error, setError, ["code", "name"] as const),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {division ? "Edit divisi" : "Tambah divisi"}
          </DialogTitle>
          <DialogDescription>
            Divisi sales dipakai untuk sales dan project.
          </DialogDescription>
        </DialogHeader>
        <form
          id="division-form"
          className="flex flex-col gap-4"
          onSubmit={handleSubmit((values) => mutation.mutate(values))}
        >
          <FormField
            id="division-code"
            label="Kode"
            error={errors.code?.message}
          >
            <Input
              id="division-code"
              placeholder="Contoh: ERI"
              autoFocus
              {...register("code")}
            />
          </FormField>
          <FormField
            id="division-name"
            label="Nama"
            error={errors.name?.message}
          >
            <Input id="division-name" {...register("name")} />
          </FormField>
        </form>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button
            type="submit"
            form="division-form"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Menyimpan..." : "Simpan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
      <div className="flex items-center justify-between gap-4">
        <p className="text-muted-foreground text-sm">
          Divisi nonaktif tidak muncul sebagai pilihan sales baru.
        </p>
        <Button
          size="sm"
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
        >
          <Plus />
          Tambah divisi
        </Button>
      </div>
      {isPending ? (
        <Skeleton className="h-40" />
      ) : isError ? (
        <QueryError error={error} onRetry={() => void refetch()} />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Kode</TableHead>
                <TableHead>Nama</TableHead>
                <TableHead>Aktif</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((division) => (
                <TableRow key={division.id}>
                  <TableCell>
                    <Badge variant="outline" className="font-mono">
                      {division.code}
                    </Badge>
                  </TableCell>
                  <TableCell>{division.name}</TableCell>
                  <TableCell>
                    <Switch
                      checked={division.active}
                      disabled={toggleMutation.isPending}
                      onCheckedChange={() => toggleMutation.mutate(division)}
                      aria-label={`Status aktif ${division.code}`}
                    />
                  </TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditing(division);
                        setDialogOpen(true);
                      }}
                    >
                      Edit
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <DivisionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        division={editing}
      />
    </div>
  );
}
