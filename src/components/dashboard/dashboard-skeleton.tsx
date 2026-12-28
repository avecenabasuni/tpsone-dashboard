import { Skeleton } from "@/components/ui/skeleton";

/** Kerangka seukuran dashboard: baris KPI, perhatian, lalu dua kartu. */
export function DashboardSkeleton({
  executive = false,
}: {
  executive?: boolean;
}) {
  return (
    <div
      className="flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
      aria-busy="true"
    >
      <span className="sr-only">Memuat dashboard…</span>
      <Skeleton className="h-80 rounded-xl @5xl/dashboard:h-52" />
      {!executive && <Skeleton className="h-28 rounded-xl" />}
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
      {executive && <Skeleton className="h-28 rounded-xl" />}
    </div>
  );
}
