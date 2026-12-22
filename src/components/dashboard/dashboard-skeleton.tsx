import { Skeleton } from "@/components/ui/skeleton";

/** Kerangka seukuran dashboard: baris KPI, perhatian, lalu dua kartu. */
export function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <span className="sr-only">Memuat dashboard…</span>
      <Skeleton className="h-52 rounded-[28px]" />
      <Skeleton className="h-28 rounded-xl" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  );
}
