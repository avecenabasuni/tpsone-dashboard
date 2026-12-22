import type { ProjectOption } from "@shared/schemas/intelligence";
import { useQuery } from "@tanstack/react-query";
import { useRouteContext } from "@tanstack/react-router";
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
  projects,
  value,
  onChange,
  label,
  empty,
  disabled = false,
  fallback,
}: {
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
      <SelectTrigger aria-label={label} className="w-full min-w-0">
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

export function ActivityProjectField({
  value,
  tenantId,
  onChange,
  fallback,
}: {
  value: string;
  tenantId: string | null;
  onChange: (id: string) => void;
  fallback?: string | null;
}) {
  const { me } = useRouteContext({ from: "/_authed" });
  const enabled = me.permissions.projectIntelligence === true;
  const data = useQuery({
    enabled,
    queryKey: [...queryKeys.projects.all, "activity-options"],
    queryFn: () =>
      unwrap(api.api.intelligence.$get({ query: { projects_only: "1" } })),
  });
  if (!enabled) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1 sm:col-span-2">
      <span className="text-muted-foreground text-xs">Project (opsional)</span>
      <ProjectSelect
        label="Project aktivitas"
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
          className="self-start text-xs text-destructive underline"
          type="button"
          onClick={() => void data.refetch()}
        >
          Gagal memuat project. Coba lagi
        </button>
      )}
    </div>
  );
}
