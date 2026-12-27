import { TENANT_DIVISION_LABELS } from "@shared/tenant";
import type { ProjectDetailView, ProjectDivisionView } from "@shared/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";

/**
 * Divisi yang ikut deal (TPS dan/atau PS) dengan owner masing-masing. Divisi
 * yang bergabung bisa melepas deal: deal tetap milik divisi asal, divisi itu
 * mendapat salinan deal sendiri. Hanya tampil untuk deal bersama.
 */
export function ProjectDivisions({
  project,
  onLeft,
}: {
  project: ProjectDetailView;
  /** Dipanggil dengan ID salinan setelah divisi melepas deal. */
  onLeft?: (copyId: string) => void;
}) {
  const queryClient = useQueryClient();
  const [leaving, setLeaving] = useState<ProjectDivisionView | null>(null);
  const mutation = useMutation({
    mutationFn: (division: ProjectDivisionView) =>
      unwrap(
        api.api.projects[":id"].leave.$post({
          param: { id: project.id },
          json: { tenant_id: division.tenant.id },
        }),
      ),
    onSuccess: async (copy, division) => {
      toast.success(
        `${division.tenant.name} melepas deal ini. Salinan deal dibuat untuk ${division.owner.short_name}.`,
      );
      setLeaving(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
      onLeft?.(copy.id);
    },
    onError: (error) => {
      setLeaving(null);
      toastApiError(error);
    },
  });

  if (project.divisions.length < 2) return null;

  return (
    <section
      aria-labelledby={`deal-divisions-${project.id}`}
      className="flex flex-col gap-3 text-sm"
    >
      <div className="flex flex-col gap-0.5">
        <h3 id={`deal-divisions-${project.id}`} className="font-medium">
          Deal bersama
        </h3>
        <p className="text-muted-foreground text-xs">
          Satu deal dipakai bersama. Status, nilai, produk, dan catatan yang
          diubah satu divisi langsung terlihat di divisi lain.
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {project.divisions.map((division) => (
          <li
            key={division.tenant.id}
            className="flex items-center justify-between gap-3 rounded-xl bg-raised px-4 py-3"
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate font-medium">
                {TENANT_DIVISION_LABELS[division.division]} ·{" "}
                {division.tenant.name}
              </span>
              <span className="truncate text-muted-foreground text-xs">
                Owner {division.owner.full_name}
                {division.is_origin ? " · divisi asal" : ""}
              </span>
            </div>
            {division.can_leave ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0 border-border"
                onClick={() => setLeaving(division)}
              >
                Lepas dari deal
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={leaving !== null}
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) setLeaving(null);
        }}
        title={`Lepas ${leaving?.tenant.name ?? ""} dari deal ini?`}
        description={
          <span className="flex flex-col gap-2 text-left wrap-anywhere">
            <span>
              <strong>Deal asli</strong> tetap milik divisi asal dan hilang dari
              daftar {leaving?.tenant.name}.
            </span>
            <span>
              <strong>Salinan untuk {leaving?.tenant.name}</strong> menjadi
              milik {leaving?.owner.short_name}. Status, nilai, BANT, POC,
              catatan, dan produk tetap sama.
            </span>
            <span>
              <strong>Riwayat stage</strong> hanya tersimpan di deal asli.
            </span>
          </span>
        }
        confirmLabel="Lepas dan buat salinan"
        pending={mutation.isPending}
        onConfirm={() => {
          if (leaving) mutation.mutate(leaving);
        }}
      />
    </section>
  );
}
