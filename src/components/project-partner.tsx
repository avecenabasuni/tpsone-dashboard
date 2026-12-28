import type { ProjectPartnerOption } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";

function optionKey(p: ProjectPartnerOption) {
  return JSON.stringify([p.tenant_id, p.owner_id]);
}

export function useProjectPartner(
  team: string | undefined,
  ownerId: string,
  productIds: readonly string[],
  enabled = true,
) {
  const query = {
    tenant_id: team,
    owner_id: ownerId,
    product_ids: [...productIds].sort().join(","),
  };
  const ready = enabled && !!team && !!ownerId && !!query.product_ids;
  const result = useQuery({
    queryKey: [...queryKeys.projects.all, "partner-options", query],
    queryFn: () => unwrap(api.api.projects["partner-options"].$get({ query })),
    enabled: ready,
  });
  const options = ready && !result.isError ? (result.data ?? []) : [];
  const [choice, choose] = useState({ scope: "", id: "" });
  const scope = JSON.stringify(query);
  useEffect(() => {
    if (!ready) choose({ scope: "", id: "" });
  }, [ready]);
  const selected =
    options.length === 1
      ? options[0]
      : options.find(
          (p) => choice.scope === scope && optionKey(p) === choice.id,
        );
  const partner = selected && {
    tenant_id: selected.tenant_id,
    owner_id: selected.owner_id,
  };
  const message = !ready
    ? !ownerId
      ? "Pilih PIC tim asal dulu"
      : !team
        ? "Pilih tim dulu"
        : "Pilih produk dulu"
    : result.isPending
      ? "Mencari PIC…"
      : result.isError
        ? "Gagal memuat PIC."
        : !options.length
          ? "Belum ada PIC aktif untuk produk ini. Lengkapi penugasan produk di pengaturan tim."
          : null;
  return {
    options,
    partner,
    selected,
    choose: (id: string) => choose({ scope, id }),
    message,
    ready,
    loading: result.isPending,
    failed: result.isError,
    retry: result.refetch,
  };
}

export function PartnerPicker({
  state,
  label,
}: {
  state: ReturnType<typeof useProjectPartner>;
  label: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm">
      <span className="font-semibold leading-snug">
        {label}{" "}
        <span aria-hidden="true" className="text-destructive">
          *
        </span>
      </span>
      {state.message && state.ready && !state.options.length ? (
        <span className="text-muted-foreground text-xs" role="status">
          {state.message}
          {state.failed && (
            <button
              type="button"
              className="ml-2 underline"
              onClick={() => void state.retry()}
            >
              Coba lagi
            </button>
          )}
        </span>
      ) : (
        <Select
          value={state.selected ? optionKey(state.selected) : ""}
          disabled={!state.options.length}
          onValueChange={state.choose}
        >
          <SelectTrigger
            aria-label={label}
            aria-required="true"
            className="w-full min-w-0"
          >
            <SelectValue placeholder={state.message ?? "Pilih PIC"} />
          </SelectTrigger>
          <SelectContent>
            {state.options.map((p) => (
              <SelectItem key={optionKey(p)} value={optionKey(p)}>
                {p.full_name} ({p.tenant_name})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}
