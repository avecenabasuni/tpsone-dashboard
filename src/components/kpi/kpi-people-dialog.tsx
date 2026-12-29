// Hubungkan nama PIC di rencana ke akun, supaya PIC bisa mengisi KPI miliknya.
import type { KpisResponse } from "@shared/types";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { SaveLabel } from "@/components/save-label";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { useRefreshKpis } from "@/lib/kpi";
import { PicMapping } from "./pic-select";

const key = (tenant: string, name: string) => `${tenant}\n${name}`;

export function KpiPeopleDialog({
  year,
  data,
  onClose,
}: {
  year: number;
  data: KpisResponse;
  onClose: () => void;
}) {
  const refresh = useRefreshKpis();
  const [changes, setChanges] = useState<ReadonlyMap<string, string | null>>(
    new Map(),
  );
  const teams = data.teams
    .map((team) => {
      const names = new Map<string, { count: number; id: string | null }>();
      for (const item of data.items) {
        if (item.tenant_id !== team.id) continue;
        const known = names.get(item.pic.name);
        names.set(item.pic.name, {
          count: (known?.count ?? 0) + 1,
          id: known?.id ?? item.pic.id,
        });
      }
      return { ...team, names: [...names] };
    })
    .filter((team) => team.names.length > 0);

  const save = useMutation({
    mutationFn: async () => {
      for (const team of teams) {
        const people = team.names.flatMap(([name]) => {
          const id = changes.get(key(team.id, name));
          return id === undefined ? [] : [{ name, personnel_id: id }];
        });
        if (people.length === 0) continue;
        await unwrap(
          api.api.kpis.people.$put({
            json: { tenant_id: team.id, year, people },
          }),
        );
      }
    },
    onSuccess: async () => {
      toast.success("Pengaturan akun PIC berhasil disimpan.");
      onClose();
      await refresh();
    },
    onError: toastApiError,
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Hubungkan PIC</DialogTitle>
          <DialogDescription>
            Pilih akun anggota Marketing untuk setiap PIC agar mereka dapat
            mengisi capaian KPI masing-masing.
          </DialogDescription>
        </DialogHeader>
        {teams.map((team) => (
          <section key={team.id} className="flex flex-col gap-3">
            {teams.length > 1 ? (
              <h3 className="font-medium text-sm">{team.name}</h3>
            ) : null}
            <PicMapping
              names={team.names.map(([name, { count }]) => ({ name, count }))}
              links={
                new Map(
                  team.names.map(([name, { id }]) => {
                    const chosen = changes.get(key(team.id, name));
                    return [name, chosen === undefined ? id : chosen];
                  }),
                )
              }
              people={team.people}
              onChange={(name, id) =>
                setChanges(new Map(changes).set(key(team.id, name), id))
              }
            />
          </section>
        ))}
        <DialogFooter>
          <Button
            aria-busy={save.isPending}
            disabled={save.isPending || changes.size === 0}
            onClick={() => save.mutate()}
          >
            <SaveLabel
              pending={save.isPending}
              saved={false}
              label="Simpan perubahan"
            />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
