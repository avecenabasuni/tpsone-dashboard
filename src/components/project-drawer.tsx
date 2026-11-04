import { zodResolver } from "@hookform/resolvers/zod";
import { todayJakarta } from "@shared/dates";
import { formatRupiah, formatTanggal } from "@shared/format";
import {
  type StageCreateInput,
  stageCreateSchema,
} from "@shared/schemas/stage";
import { STAGES, stageOf } from "@shared/stages";
import type { ProjectDetailView, ProjectStageView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { AgingCell } from "@/components/aging-cell";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { BundleBadge, ProductBadge } from "@/components/product-badge";
import { StageChip } from "@/components/stage-chip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { errorMessage, toastError, unwrap } from "@/lib/api-error";
import { projectDetailQueryOptions } from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";

/**
 * Detail project dalam panel samping. Dibuka lewat `?project=<id>`. Aksi stage
 * hanya tampil jika server menandai `can_edit`. Pesan error server (misalnya
 * 409) ditampilkan apa adanya.
 */
export function ProjectDrawer({
  projectId,
  onClose,
}: {
  projectId: string | null;
  onClose: () => void;
}) {
  return (
    <Sheet
      open={projectId !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {projectId ? (
          <ProjectDrawerBody projectId={projectId} />
        ) : (
          <SheetHeader>
            <SheetTitle>Detail project</SheetTitle>
            <SheetDescription>Memuat data project.</SheetDescription>
          </SheetHeader>
        )}
      </SheetContent>
    </Sheet>
  );
}

function ProjectDrawerBody({ projectId }: { projectId: string }) {
  const query = useQuery(projectDetailQueryOptions(projectId));

  if (query.isPending) {
    return (
      <>
        <SheetHeader>
          <SheetTitle>Detail project</SheetTitle>
          <SheetDescription>Memuat data project.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-2 px-4">
          <Skeleton className="h-8" />
          <Skeleton className="h-24" />
          <Skeleton className="h-40" />
        </div>
      </>
    );
  }

  if (query.isError) {
    return (
      <>
        <SheetHeader>
          <SheetTitle>Detail project</SheetTitle>
          <SheetDescription>Data tidak dapat dimuat.</SheetDescription>
        </SheetHeader>
        <p className="px-4 text-destructive text-sm">
          {errorMessage(query.error)}
        </p>
      </>
    );
  }

  const project = query.data;
  return (
    <>
      <SheetHeader>
        <SheetTitle>{project.customer.name}</SheetTitle>
        <SheetDescription>
          TPS {project.owner.short_name} · {project.owner.full_name}
        </SheetDescription>
      </SheetHeader>
      <div className="flex flex-col gap-6 px-4 pb-6">
        <ProjectSummary project={project} />
        <StageTimeline project={project} />
      </div>
    </>
  );
}

function ProjectSummary({ project }: { project: ProjectDetailView }) {
  return (
    <section className="flex flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <StageChip stage={project.current_stage} />
        {project.is_closed ? (
          <Badge variant="outline">Closed</Badge>
        ) : (
          <Badge variant="secondary">Open</Badge>
        )}
        {project.is_bundle ? <BundleBadge /> : null}
      </div>
      <div className="flex flex-wrap gap-1">
        {project.products.map((product) => (
          <ProductBadge
            key={product.id}
            name={product.name}
            color={product.color}
            active={product.active}
          />
        ))}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Field label="Deal value">{formatRupiah(project.deal_value_idr)}</Field>
        <Field label="BANT">{project.bant_total}</Field>
        <Field label="Sales">
          {project.sales_person
            ? `${project.sales_person.name}${project.sales_division ? ` · ${project.sales_division.code}` : ""}`
            : "—"}
        </Field>
        <Field label="Last Update">{formatTanggal(project.last_update)}</Field>
        <Field label="Days Since Update">
          <AgingCell
            value={project.days_since_update}
            flag={project.is_stale}
          />
        </Field>
        <Field label="Aging Card">
          <AgingCell value={project.aging_card} flag={false} />
        </Field>
        <Field label="POC">
          {project.poc_start
            ? `${formatTanggal(project.poc_start)} – ${project.poc_end ? formatTanggal(project.poc_end) : "berjalan"}`
            : "—"}
        </Field>
        <Field label="Aging POC">
          <AgingCell value={project.aging_poc} flag={project.is_poc_too_long} />
        </Field>
      </dl>
      {project.notes ? (
        <p className="whitespace-pre-wrap rounded-md border bg-muted/40 p-3">
          {project.notes}
        </p>
      ) : null}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

/** Mutasi stage. Setiap keberhasilan memuat ulang detail dan daftar project. */
function useStageMutations(projectId: string) {
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });

  const add = useMutation({
    mutationFn: (values: StageCreateInput) =>
      unwrap(
        api.api.projects[":id"].stages.$post({
          param: { id: projectId },
          json: values,
        }),
      ),
    onSuccess: async () => {
      toast.success("Stage ditambahkan.");
      await refresh();
    },
    onError: toastError,
  });

  const updateDate = useMutation({
    mutationFn: ({ stageId, date }: { stageId: string; date: string }) =>
      unwrap(
        api.api.projects[":id"].stages[":stageId"].$patch({
          param: { id: projectId, stageId },
          json: { date },
        }),
      ),
    onSuccess: async () => {
      toast.success("Tanggal stage diperbarui.");
      await refresh();
    },
    onError: toastError,
  });

  const remove = useMutation({
    mutationFn: (stageId: string) =>
      unwrap(
        api.api.projects[":id"].stages[":stageId"].$delete({
          param: { id: projectId, stageId },
        }),
      ),
    onSuccess: async () => {
      toast.success("Stage dihapus.");
      await refresh();
    },
    onError: toastError,
  });

  return { add, updateDate, remove };
}

function StageTimeline({ project }: { project: ProjectDetailView }) {
  const [adding, setAdding] = useState(false);
  const { add, updateDate, remove } = useStageMutations(project.id);

  // Form tambah stage ditutup begitu project closed, supaya tidak muncul
  // lagi dalam keadaan terbuka setelah stage penutup dihapus.
  if (project.is_closed && adding) {
    setAdding(false);
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium">Timeline stage</h3>
        {project.can_edit && !project.is_closed && !adding ? (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <Plus />
            Tambah stage
          </Button>
        ) : null}
      </div>

      {project.can_edit && project.is_closed ? (
        <p className="text-muted-foreground text-xs">
          Project sudah ditutup. Hapus stage Close Won atau Close Lost untuk
          mencatat stage lain.
        </p>
      ) : null}

      {project.can_edit && !project.is_closed && adding ? (
        <AddStageForm
          recorded={project.stages}
          pending={add.isPending}
          onSubmit={(values) =>
            add.mutate(values, { onSuccess: () => setAdding(false) })
          }
          onCancel={() => setAdding(false)}
        />
      ) : null}

      {project.stages.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Belum ada stage. Tambahkan stage pertama untuk memulai timeline.
        </p>
      ) : (
        <ol className="flex flex-col gap-2">
          {project.stages.map((stage) => (
            <StageRow
              key={stage.id}
              stage={stage}
              canEdit={project.can_edit}
              savingDate={updateDate.isPending}
              deleting={remove.isPending}
              onSaveDate={(date) =>
                updateDate.mutate({ stageId: stage.id, date })
              }
              onDelete={() => remove.mutate(stage.id)}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

function AddStageForm({
  recorded,
  pending,
  onSubmit,
  onCancel,
}: {
  recorded: ProjectStageView[];
  pending: boolean;
  onSubmit: (values: StageCreateInput) => void;
  onCancel: () => void;
}) {
  const today = todayJakarta();
  const recordedKeys = new Set(recorded.map((row) => row.stage));
  const options = STAGES.filter((stage) => !recordedKeys.has(stage.key));
  const form = useForm<StageCreateInput>({
    resolver: zodResolver(stageCreateSchema),
    defaultValues: { date: today },
  });
  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = form;

  return (
    <form
      className="flex flex-col gap-3 rounded-md border p-3"
      onSubmit={handleSubmit(onSubmit)}
    >
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <label className="text-muted-foreground text-xs" htmlFor="stage-key">
            Stage
          </label>
          <Controller
            control={control}
            name="stage"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="stage-key" className="w-full">
                  <SelectValue placeholder="Pilih stage" />
                </SelectTrigger>
                <SelectContent>
                  {options.map((stage) => (
                    <SelectItem key={stage.key} value={stage.key}>
                      {stage.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          {errors.stage ? (
            <p className="text-destructive text-xs">{errors.stage.message}</p>
          ) : null}
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-muted-foreground text-xs" htmlFor="stage-date">
            Tanggal
          </label>
          <Input
            id="stage-date"
            type="date"
            max={today}
            {...register("date")}
          />
          {errors.date ? (
            <p className="text-destructive text-xs">{errors.date.message}</p>
          ) : null}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Batal
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          Simpan stage
        </Button>
      </div>
    </form>
  );
}

function StageRow({
  stage,
  canEdit,
  savingDate,
  deleting,
  onSaveDate,
  onDelete,
}: {
  stage: ProjectStageView;
  canEdit: boolean;
  savingDate: boolean;
  deleting: boolean;
  onSaveDate: (date: string) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(stage.date);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const today = todayJakarta();
  const label = stageOf(stage.stage).label;
  const dateValid = date !== "" && date <= today;

  return (
    <li className="flex flex-col gap-2 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col gap-1">
          <StageChip stage={stage.stage} />
          <span className="text-muted-foreground text-xs tabular-nums">
            {formatTanggal(stage.date)}
          </span>
        </div>
        {canEdit && !editing ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Ubah tanggal ${label}`}
              onClick={() => {
                setDate(stage.date);
                setEditing(true);
              }}
            >
              <Pencil />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Hapus ${label}`}
              onClick={() => setConfirmOpen(true)}
            >
              <Trash2 />
            </Button>
          </div>
        ) : null}
      </div>
      {canEdit && editing ? (
        <div className="flex items-center justify-end gap-2">
          <Input
            type="date"
            aria-label={`Tanggal baru ${label}`}
            max={today}
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className="w-44"
          />
          <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
            Batal
          </Button>
          <Button
            size="sm"
            disabled={!dateValid || savingDate}
            onClick={() => {
              onSaveDate(date);
              setEditing(false);
            }}
          >
            Simpan
          </Button>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Hapus stage ${label}?`}
        description="Riwayat stage ini dihapus. Jika ini Close Won atau Close Lost, project kembali terbuka."
        confirmLabel="Hapus"
        destructive
        pending={deleting}
        onConfirm={() => {
          onDelete();
          setConfirmOpen(false);
        }}
      />
    </li>
  );
}
