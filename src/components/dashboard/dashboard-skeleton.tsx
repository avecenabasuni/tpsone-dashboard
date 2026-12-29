import { Skeleton } from "@/components/ui/skeleton";

/** Kerangka seukuran dashboard: ringkasan dan grafik, lalu rincian. */
export function DashboardSkeleton() {
  return (
    <div
      className="flex flex-col gap-4 @min-[900px]/dashboard:gap-6"
      role="status"
    >
      <span className="sr-only">Memuat dashboard…</span>
      <SummarySkeleton />
      <div className="grid gap-4 @min-[900px]/dashboard:gap-6 @min-[900px]/dashboard:grid-cols-2">
        <Skeleton className="h-80 rounded-xl" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
      <Skeleton className="h-28 rounded-xl" />
    </div>
  );
}

export function SummarySkeleton() {
  return (
    <>
      <Skeleton className="h-72 rounded-xl @min-[900px]/dashboard:h-96" />
      <Skeleton className="h-80 rounded-xl @min-[900px]/dashboard:hidden" />
    </>
  );
}
