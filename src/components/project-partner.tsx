import type { ProjectPartnerOption } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { FormField } from "@/components/form-field";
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
  preferred?: { ownerId?: string | null; teamId?: string | null },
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
      : choice.scope === scope
        ? options.find((p) => optionKey(p) === choice.id)
        : options.find(
            (p) =>
              p.owner_id === preferred?.ownerId &&
              p.tenant_id === preferred?.teamId,
          );
  const partner = selected && {
    tenant_id: selected.tenant_id,
    owner_id: selected.owner_id,
  };
  const message = !ready
    ? !productIds.length
      ? "Pilih produk dulu"
      : "Pilih PIC terlebih dahulu"
    : result.isPending
      ? "Mencari PIC…"
      : result.isError
        ? "Gagal memuat PIC."
        : !options.length
          ? "Belum ada PIC aktif untuk produk ini. Lengkapi penugasan produk di pengaturan tim."
          : null;
  return {
    options,
    changed: choice.scope === scope && !!choice.id,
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
  id,
  error,
  allowUnassigned = false,
}: {
  state: ReturnType<typeof useProjectPartner>;
  label: string;
  id?: string;
  error?: string;
  allowUnassigned?: boolean;
}) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const unassigned =
    allowUnassigned &&
    state.ready &&
    !state.failed &&
    !state.loading &&
    state.options.length === 0;
  return (
    <FormField id={fieldId} label={label} error={error} required={!unassigned}>
      {state.message && state.ready && !state.options.length ? (
        <span className="text-muted-foreground text-xs" role="status">
          {unassigned
            ? "Belum ada TPS yang menangani produk ini. Kontrak bisa disimpan tanpa PIC Technical."
            : state.message}
          {state.failed && (
            <button
              type="button"
              className="ml-2 min-h-8 underline control-focus hover:text-primary"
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
            id={fieldId}
            aria-label={label}
            aria-required="true"
            className="w-full min-w-0 data-[size=default]:h-auto min-h-10 whitespace-normal text-left [overflow-wrap:anywhere]"
          >
            <SelectValue placeholder={state.message ?? "Pilih PIC"} />
          </SelectTrigger>
          <SelectContent>
            {state.options.map((p) => (
              <SelectItem key={optionKey(p)} value={optionKey(p)}>
                {p.full_name}
                {state.options.some(
                  (other) =>
                    other.full_name === p.full_name &&
                    other.tenant_id !== p.tenant_id,
                )
                  ? ` (${p.tenant_name})`
                  : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FormField>
  );
}
