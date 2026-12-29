import { STAFF_PRODUCT_MESSAGE } from "@shared/schemas/personnel";
import { holdsDeals } from "@shared/tenant";
import type { MeResponse, PersonnelView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { InfoHint } from "@/components/info-hint";
import { QueryError } from "@/components/query-error";
import { SaveLabel } from "@/components/save-label";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { ApiError, toastApiError, unwrap } from "@/lib/api-error";
import { productsQueryOptions } from "@/lib/master-data";
import { queryKeys } from "@/lib/query-keys";
import { FormField } from "./form-field";
import { ProductChecklist } from "./product-checklist";

const suggestionsQueryOptions = {
  queryKey: ["product-suggestions"] as const,
  queryFn: () => unwrap(api.api.products.suggestions.$get()),
  staleTime: 5 * 60_000,
};

/**
 * Produk yang dipegang actor sendiri, per tim tempat ia Anggota aktif. Actor
 * bisa mencentang produk dan menambah produk baru ke katalog timnya; nama yang
 * sudah dipakai tim lain disarankan supaya ejaannya sama di TPS dan PS.
 */
export function MyProductsCard({
  me,
  profile,
}: {
  me: MeResponse;
  profile: PersonnelView;
}) {
  const teams = me.tenants.access.filter(
    (t) =>
      t.role !== "none" &&
      holdsDeals(t.division) &&
      me.tenants.selected.includes(t.id),
  );
  const [chosenTeam, setChosenTeam] = useState<string | null>(null);
  const teamId = teams.some((t) => t.id === chosenTeam)
    ? chosenTeam
    : (teams[0]?.id ?? null);
  const team = teams.find((t) => t.id === teamId);

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <div className="flex min-w-0 items-center gap-1">
          <CardTitle>Produk yang Saya Pegang</CardTitle>
          <InfoHint label="Tentang Produk yang Saya Pegang">
            Centang produk yang Anda tangani. Anda juga bisa menambahkan produk
            yang belum terdaftar.
          </InfoHint>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {teams.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            Anda belum menjadi anggota tim yang sedang dipilih.
          </p>
        ) : (
          <>
            {teams.length > 1 ? (
              <FormField id="my-products-team" label="Tim">
                <Select
                  value={teamId ?? undefined}
                  onValueChange={(next) => setChosenTeam(next)}
                >
                  <SelectTrigger id="my-products-team" className="w-full">
                    <SelectValue placeholder="Pilih tim" />
                  </SelectTrigger>
                  <SelectContent>
                    {teams.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            ) : null}
            {teamId && team ? (
              <TeamProducts
                key={teamId}
                teamId={teamId}
                canAdd={team.add_products}
                profile={profile}
              />
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function TeamProducts({
  teamId,
  canAdd,
  profile,
}: {
  teamId: string;
  canAdd: boolean;
  profile: PersonnelView;
}) {
  const queryClient = useQueryClient();
  const productsQuery = useQuery(productsQueryOptions(false, teamId));
  const products = productsQuery.data ?? [];
  const heldHere = profile.product_ids.filter((id) =>
    products.some((p) => p.id === id),
  );
  const heldKey = heldHere.join(",");
  const [selected, setSelected] = useState<string[]>([]);
  useEffect(() => {
    setSelected(heldKey ? heldKey.split(",") : []);
  }, [heldKey]);

  const save = useMutation({
    mutationFn: (productIds: string[]) =>
      unwrap(
        api.api.personnel[":id"].products.$put({
          param: { id: profile.id },
          json: { tenant_id: teamId, product_ids: productIds },
        }),
      ),
    onSuccess: async () => {
      toast.success("Produk Anda diperbarui.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.personnel.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.me }),
      ]);
    },
    onError: toastApiError,
  });

  if (productsQuery.isPending) {
    return (
      <LoadingBlock label="Memuat produk Anda…">
        <Skeleton className="h-32" />
      </LoadingBlock>
    );
  }
  if (productsQuery.isError) {
    return (
      <QueryError
        error={productsQuery.error}
        onRetry={() => void productsQuery.refetch()}
      />
    );
  }

  const activeIds = new Set(products.filter((p) => p.active).map((p) => p.id));
  const activeSelected = selected.filter((id) => activeIds.has(id)).length;
  const staffWithoutProduct = profile.role === "staff" && activeSelected === 0;
  const initial = new Set(heldHere);
  const dirty =
    selected.length !== initial.size || selected.some((id) => !initial.has(id));

  return (
    <div className="flex flex-col gap-4">
      <ProductChecklist
        idPrefix="my-product"
        products={products}
        value={selected}
        onChange={setSelected}
        disabled={save.isPending}
      />
      {canAdd ? (
        <AddProductForm
          teamId={teamId}
          existing={products}
          onAdded={(id) =>
            setSelected((prev) => (prev.includes(id) ? prev : [...prev, id]))
          }
        />
      ) : null}
      {staffWithoutProduct ? (
        <p className="text-destructive text-xs" role="alert">
          {STAFF_PRODUCT_MESSAGE}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button
          variant="ghost"
          disabled={!dirty || save.isPending}
          onClick={() => setSelected(heldHere)}
        >
          Batal
        </Button>
        <Button
          aria-busy={save.isPending}
          disabled={!dirty || staffWithoutProduct || save.isPending}
          onClick={() => save.mutate(selected)}
        >
          <SaveLabel
            pending={save.isPending}
            saved={save.isSuccess && !dirty}
            label="Simpan produk"
          />
        </Button>
      </div>
    </div>
  );
}

/** Tambah produk baru ke katalog tim, lalu langsung dicentang. */
function AddProductForm({
  teamId,
  existing,
  onAdded,
}: {
  teamId: string;
  existing: { id: string; name: string; active: boolean }[];
  onAdded: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const listId = useId();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | undefined>();
  const suggestions = useQuery(suggestionsQueryOptions);
  const existingNames = new Set(existing.map((p) => p.name.toLowerCase()));
  const options = (suggestions.data ?? []).filter(
    (s) => !existingNames.has(s.name.toLowerCase()),
  );

  const create = useMutation({
    mutationFn: (input: { name: string; color?: string }) =>
      unwrap(
        api.api.products.$post({
          json: { tenant_id: teamId, ...input },
        }),
      ),
    onSuccess: async (product) => {
      toast.success(`Produk ${product.name} ditambahkan dan dicentang.`);
      setName("");
      onAdded(product.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.products.all }),
        queryClient.invalidateQueries({
          queryKey: suggestionsQueryOptions.queryKey,
        }),
      ]);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.fields?.name) {
        setError(err.fields.name);
        return;
      }
      toastApiError(err);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Nama produk wajib diisi.");
      return;
    }
    const same = existing.find(
      (p) => p.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (same) {
      if (!same.active) {
        setError("Produk ini nonaktif. Minta manager mengaktifkannya.");
        return;
      }
      onAdded(same.id);
      setName("");
      toast.info(`${same.name} sudah ada di tim ini dan sudah dicentang.`);
      return;
    }
    const suggestion = suggestions.data?.find(
      (s) => s.name.toLowerCase() === trimmed.toLowerCase(),
    );
    create.mutate(
      suggestion
        ? { name: suggestion.name, color: suggestion.color }
        : { name: trimmed },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2" noValidate>
      <FormField
        id="my-products-new"
        label="Tambah produk"
        error={error}
        hint="Pilih dari saran supaya ejaannya sama dengan tim lain."
      >
        <div className="flex gap-2">
          <Input
            id="my-products-new"
            list={listId}
            value={name}
            maxLength={80}
            autoComplete="off"
            placeholder="Contoh: Fortinet"
            aria-invalid={error ? true : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setError(undefined);
            }}
          />
          <Button
            type="submit"
            variant="outline"
            aria-busy={create.isPending}
            disabled={create.isPending}
            className="shrink-0"
          >
            <Plus aria-hidden="true" />
            {create.isPending ? "Menambahkan…" : "Tambah"}
          </Button>
        </div>
      </FormField>
      <datalist id={listId}>
        {options.map((s) => (
          <option key={s.name.toLowerCase()} value={s.name} />
        ))}
      </datalist>
    </form>
  );
}
