import { formatNumber } from "@shared/format";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { QueryError } from "@/components/query-error";
import { Skeleton } from "@/components/ui/skeleton";
import { unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { filters, renewals } from "@/lib/renewals";
import { CARD_LINK, DashboardCard } from "./dashboard-card";

const statuses = [
  "upcoming",
  "expired",
  "in_progress",
  "renewed",
  "active",
] as const;

export function ExecutiveRenewals() {
  // The register summary covers all visible contracts. Only total follows the status filter.
  const query = { status: "expired", page: "1", limit: "1" };
  const result = useQuery({
    queryKey: [...queryKeys.renewals.all, "dashboard", query],
    queryFn: async () => {
      const { summary, total } = await unwrap(renewals.list({ query }));
      return { ...summary, expired: total };
    },
  });
  const counts = result.data;
  return (
    <DashboardCard
      title="Renewals"
      subtitle="Per hari ini untuk tim yang dipilih"
      info="Satu kontrak dihitung per layanan dan bisa masuk ke beberapa kategori. Pilihan kuartal tidak mengubah angka ini."
      actions={
        <Link className={CARD_LINK} to="/renewals">
          Buka Renewals
        </Link>
      }
    >
      {result.isError ? (
        <QueryError
          error={result.error}
          onRetry={() => void result.refetch()}
        />
      ) : (
        <div
          aria-busy={result.isFetching}
          className="grid gap-1 @min-[800px]/dashboard:grid-cols-5 @min-[800px]/dashboard:gap-2"
        >
          {statuses.map((status) => (
            <Link
              key={status}
              to="/renewals"
              search={{ status }}
              className="radar-action-row flex min-w-0 items-center justify-between gap-2 p-2 @min-[800px]/dashboard:flex-col @min-[800px]/dashboard:items-start"
            >
              <span className="flex items-start gap-1 text-sm font-medium text-muted-foreground">
                {filters[status]}
                <ArrowUpRight
                  aria-hidden
                  className="mt-0.5 size-4 shrink-0 text-link"
                />
              </span>
              {counts ? (
                <span className="metric-value text-lg font-semibold leading-tight tabular-nums @min-[800px]/dashboard:text-2xl">
                  {formatNumber(counts[status])}
                </span>
              ) : (
                <Skeleton className="h-7 w-12" />
              )}
            </Link>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}
