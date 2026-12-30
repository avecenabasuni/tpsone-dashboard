import type { ProjectOption } from "@shared/schemas/intelligence";
import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { FormField } from "@/components/form-field";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

export function ProjectSelect({
  id,
  projects,
  value,
  onChange,
  label,
  empty,
  disabled = false,
  fallback,
}: {
  id?: string;
  projects: ProjectOption[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  empty?: string;
  disabled?: boolean;
  fallback?: string | null;
}) {
  return (
    <Select
      value={value || "__empty"}
      onValueChange={(id) => onChange(id === "__empty" ? "" : id)}
      disabled={disabled}
    >
      <SelectTrigger
        id={id}
        aria-label={id ? undefined : label}
        className="w-full min-w-0 data-[size=default]:h-auto min-h-10 whitespace-normal text-left [overflow-wrap:anywhere]"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__empty" disabled={!empty}>
          {empty ?? "Pilih project"}
        </SelectItem>
        {value && !projects.some((p) => p.id === value) && (
          <SelectItem disabled value={value}>
            {fallback ?? "Project tidak tersedia"}
          </SelectItem>
        )}
        {projects.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export const activityProjectOptions = () => ({
  staleTime: 30_000,
  queryKey: [...queryKeys.projects.all, "activity-options"],
  queryFn: () =>
    unwrap(api.api.intelligence.$get({ query: { projects_only: "1" } })),
});

export function ActivityProjectField({
  value,
  tenantId,
  onChange,
  fallback,
  hint,
}: {
  hint?: string;
  value: string;
  tenantId: string | null;
  onChange: (id: string) => void;
  fallback?: string | null;
}) {
  const data = useQuery(activityProjectOptions());
  const id = useId();
  return (
    <FormField
      id={id}
      label="Project Aktivitas (opsional)"
      className="sm:col-span-2"
      hint={data.isPending ? "Memuat project…" : hint}
    >
      <ProjectSelect
        id={id}
        label="Project Aktivitas"
        empty="Tanpa project"
        value={value}
        fallback={fallback}
        onChange={onChange}
        disabled={!data.data || !tenantId}
        projects={
          data.data?.projects.filter((p) => p.tenant_id === tenantId) ?? []
        }
      />
      {data.isError && (
        <button
          className="control-focus min-h-9 self-start text-xs text-destructive underline hover:no-underline"
          type="button"
          onClick={() => void data.refetch()}
        >
          Gagal memuat project. Coba lagi
        </button>
      )}
    </FormField>
  );
}
