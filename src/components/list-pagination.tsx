import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconAction } from "@/components/icon-action";
import { Button } from "@/components/ui/button";
import { pageWindow } from "@/lib/page-window";

export function ListPagination({
  page,
  pageCount,
  total,
  noun,
  onPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  noun: string;
  onPage: (page: number) => void;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground tabular-nums">
        {total} {noun}
      </span>
      {pageCount > 1 ? (
        <nav
          aria-label={`Halaman ${noun}`}
          className="flex w-full items-center justify-between gap-0.5 sm:w-auto sm:gap-1.5"
        >
          <IconAction
            variant="outline"
            className="size-8"
            label="Halaman sebelumnya"
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft />
          </IconAction>
          {pageWindow(page, pageCount).map((item, index) =>
            item === "ellipsis" ? (
              <span
                key={index === 1 ? "before" : "after"}
                className="text-muted-foreground"
                aria-hidden
              >
                …
              </span>
            ) : (
              <Button
                key={item}
                size="sm"
                className="min-w-8 px-2 tabular-nums"
                variant={item === page ? "default" : "outline"}
                aria-label={`Halaman ${item}`}
                aria-current={item === page ? "page" : undefined}
                onClick={() => onPage(item)}
              >
                {item}
              </Button>
            ),
          )}
          <IconAction
            variant="outline"
            className="size-8"
            label="Halaman berikutnya"
            disabled={page >= pageCount}
            onClick={() => onPage(page + 1)}
          >
            <ChevronRight />
          </IconAction>
        </nav>
      ) : null}
    </div>
  );
}
