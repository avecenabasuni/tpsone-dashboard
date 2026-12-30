import { type ReactNode, useState } from "react";
import { ListPagination, PagedResults } from "@/components/list-pagination";

const PAGE_SIZE = 10;

export function SettingsTable<T>({
  rows,
  noun,
  page,
  onPage,
  children,
}: {
  rows: readonly T[];
  noun: string;
  page?: number;
  onPage?: (page: number) => void;
  children: (rows: readonly T[]) => ReactNode;
}) {
  const [localPage, setLocalPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.max(1, Math.min(page ?? localPage, pageCount));
  const start = (current - 1) * PAGE_SIZE;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PagedResults
        page={current}
        size={PAGE_SIZE}
        total={rows.length}
        noun={noun}
      >
        {children(rows.slice(start, start + PAGE_SIZE))}
      </PagedResults>
      {pageCount > 1 && (
        <ListPagination
          page={current}
          pageCount={pageCount}
          total={rows.length}
          noun={noun}
          onPage={onPage ?? setLocalPage}
        />
      )}
    </div>
  );
}
