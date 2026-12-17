import { formatDealValue } from "@shared/format";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { QueryError } from "@/components/query-error";
import { ReportCardHeader } from "@/components/report-card-header";
import { StageChip } from "@/components/stage-chip";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { projectsQueryOptions } from "@/lib/projects";

/** Lima project open dengan deal value Rupiah terbesar di lingkup tim terpilih. */
export function TopDeals() {
  const query = useQuery(
    projectsQueryOptions({
      status: "open",
      sort: "deal_value_idr_desc",
      page_size: 5,
    }),
  );
  return (
    <Card className="motion-enter min-w-0 [--enter-delay:80ms]">
      <ReportCardHeader
        title="Deal terbesar"
        subtitle="Project open dengan nilai Rupiah tertinggi"
      />
      <CardContent>
        {query.isPending ? (
          <div className="flex flex-col gap-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-12 rounded-xl" />
            ))}
          </div>
        ) : query.isError ? (
          <QueryError
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : query.data.items.length === 0 ? (
          <p className="rounded-xl bg-raised px-4 py-6 text-center text-muted-foreground text-sm">
            Belum ada project open.
          </p>
        ) : (
          <ol className="flex flex-col gap-1">
            {query.data.items.map((project, index) => (
              <li
                key={project.id}
                className="motion-enter"
                style={
                  {
                    "--enter-delay": `${140 + index * 50}ms`,
                  } as CSSProperties
                }
              >
                <Link
                  to="/funnel"
                  search={{ project: project.id }}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-xl px-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto_auto] transition-colors duration-150 ease-enterprise hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-medium text-sm">
                      {project.customer.name}
                    </span>
                    <span className="truncate text-muted-foreground text-xs">
                      {project.owner.short_name} · {project.tenant.name}
                    </span>
                  </span>
                  <span className="hidden sm:block">
                    <StageChip stage={project.current_stage} />
                  </span>
                  <span className="text-right font-medium text-sm tabular-nums">
                    {formatDealValue(project.deal_value, project.deal_currency)}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
