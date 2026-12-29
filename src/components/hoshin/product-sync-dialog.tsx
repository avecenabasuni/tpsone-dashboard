import type { ProductSyncItem } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/empty-state";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Disclosure } from "@/components/ui/disclosure";
import { Label } from "@/components/ui/label";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";

type Team = {
  id: string;
  name: string;
  missing: string[];
  existing: ProductSyncItem[];
  inactive: ProductSyncItem[];
};

function byTeam(items: readonly ProductSyncItem[]): Team[] {
  const teams = new Map<string, Team>();
  for (const item of items) {
    const team = teams.get(item.tenant.id) ?? {
      ...item.tenant,
      missing: [],
      existing: [],
      inactive: [],
    };
    teams.set(team.id, team);
    if (item.status === "new") team.missing.push(item.brand);
    else if (item.status === "exists") team.existing.push(item);
    else team.inactive.push(item);
  }
  return [...teams.values()];
}

/** "Brand", ditambah nama produknya bila tim menulisnya berbeda. */
function describe({ brand, product_name }: ProductSyncItem): string {
  return product_name && product_name !== brand
    ? `${brand} (di tim ini: ${product_name})`
    : brand;
}

/** Membuat brand target yang belum ada sebagai produk di tim terpilih. */
export function ProductSyncDialog({
  year,
  onClose,
}: {
  year: number;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const preview = useQuery({
    queryKey: [...queryKeys.targets(year), "products"],
    queryFn: () =>
      unwrap(api.api.targets.products.$get({ query: { year: String(year) } })),
  });
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const teams = byTeam(preview.data?.items ?? []);
  const chosen = teams.filter(
    (team) => team.missing.length > 0 && !excluded.has(team.id),
  );
  const total = chosen.reduce((sum, team) => sum + team.missing.length, 0);

  const create = useMutation({
    mutationFn: () =>
      unwrap(
        api.api.targets.products.$post({
          json: { year, tenant_ids: chosen.map((team) => team.id) },
        }),
      ),
    onSuccess: async (result) => {
      toast.success(`${result.created} produk berhasil dibuat.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.products.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.personnel.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.targets(year) }),
      ]);
      onClose();
    },
    onError: toastApiError,
  });

  const toggle = (id: string, checked: boolean) => {
    const next = new Set(excluded);
    if (checked) next.delete(id);
    else next.add(id);
    setExcluded(next);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !create.isPending && onClose()}
    >
      <DialogContent
        showCloseButton={!create.isPending}
        className="max-h-[90svh] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>Samakan produk {year}</DialogTitle>
          <DialogDescription>
            Pilih tim untuk menambahkan brand yang belum ada di katalog. Produk
            yang sudah terdaftar, termasuk yang nonaktif, tetap sama.
          </DialogDescription>
        </DialogHeader>
        {preview.isPending ? (
          <LoadingBlock label="Memuat produk per tim…">
            <Skeleton className="h-48 rounded-xl" />
          </LoadingBlock>
        ) : preview.isError ? (
          <QueryError
            error={preview.error}
            onRetry={() => void preview.refetch()}
          />
        ) : teams.length === 0 ? (
          <EmptyState
            title="Belum ada produk yang bisa ditambahkan"
            description={`Tidak ada target ${year} atau tim aktif.`}
          />
        ) : (
          <>
            {teams.every((team) => team.missing.length === 0) ? (
              <p className="font-medium text-sm">Semua produk sudah ada.</p>
            ) : null}
            <ul className="flex flex-col gap-3" inert={create.isPending}>
              {teams.map((team) => (
                <TeamRow
                  key={team.id}
                  team={team}
                  checked={chosen.includes(team)}
                  onToggle={(checked) => toggle(team.id, checked)}
                />
              ))}
            </ul>
          </>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={create.isPending}>
              Batal
            </Button>
          </DialogClose>
          <Button
            aria-busy={create.isPending}
            disabled={total === 0 || create.isPending}
            onClick={() => create.mutate()}
          >
            {create.isPending ? "Membuat produk…" : `Buat ${total} produk`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TeamRow({
  team,
  checked,
  onToggle,
}: {
  team: Team;
  checked: boolean;
  onToggle: (checked: boolean) => void;
}) {
  const id = `sync-team-${team.id}`;
  const known = [...team.existing, ...team.inactive];
  return (
    <li className="flex flex-col gap-2 rounded-lg bg-raised p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Checkbox
          id={id}
          checked={checked}
          disabled={team.missing.length === 0}
          onCheckedChange={(next) => onToggle(next === true)}
        />
        <Label htmlFor={id}>{team.name}</Label>
        <span className="ml-auto text-muted-foreground text-xs tabular-nums">
          {team.missing.length} produk baru, {team.existing.length} sudah ada,
          dan {team.inactive.length} nonaktif
        </span>
      </div>
      {team.missing.length > 0 ? (
        <div className="grid gap-1">
          <p className="font-semibold">Produk Baru</p>
          <p className="[overflow-wrap:anywhere]">{team.missing.join(", ")}</p>
        </div>
      ) : null}
      {known.length > 0 ? (
        <Disclosure
          label="Produk di Katalog Tim"
          className="text-muted-foreground"
        >
          <ul className="mt-1 flex flex-col gap-0.5">
            {known.map((item) => (
              <li key={item.brand}>
                {describe(item)}
                {item.status === "inactive" ? " (nonaktif)" : ""}
              </li>
            ))}
          </ul>
        </Disclosure>
      ) : null}
    </li>
  );
}
