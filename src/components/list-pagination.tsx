import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { IconAction } from "@/components/icon-action";
import { Button } from "@/components/ui/button";
import { pageWindow } from "@/lib/page-window";

/** Focus the start of the new results only on an explicit page change. */
export function PagedResults({
  page,
  size,
  total,
  noun,
  children,
}: {
  children: ReactNode;
  page: number;
  size: number;
  total: number;
  noun: string;
}) {
  const heading = useRef<HTMLElement>(null);
  const previous = useRef(page);
  useLayoutEffect(() => {
    if (previous.current !== page) {
      previous.current = page;
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        heading.current?.animate([{ opacity: 0.65 }, { opacity: 1 }], {
          duration: 180,
          easing: "ease-out",
        });
      }
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "start" });
    }
  }, [page]);
  const start = (page - 1) * size;
  return (
    <section
      ref={heading}
      tabIndex={-1}
      aria-label={
        "Halaman " +
        page +
        ", " +
        noun +
        " " +
        (start + 1) +
        " sampai " +
        Math.min(start + size, total) +
        " dari " +
        total
      }
      className="min-w-0 scroll-mt-24 rounded-xl focus-visible:outline-2 focus-visible:outline-ring"
    >
      {children}
    </section>
  );
}

export function ListPagination({
  page,
  pageCount,
  total,
  noun,
  onPage,
  onNextBatch,
  showTotal = true,
}: {
  page: number;
  pageCount: number;
  total: number;
  onNextBatch?: () => void;
  showTotal?: boolean;
  noun: string;
  onPage: (page: number) => void;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 text-sm">
      {showTotal && (
        <span className="text-muted-foreground tabular-nums">
          {total} {noun}
        </span>
      )}
      {pageCount > 1 || onNextBatch ? (
        <nav
          aria-label={`Halaman ${noun}`}
          className="ml-auto flex w-full items-center justify-between gap-0.5 sm:w-auto sm:gap-1.5"
        >
          <IconAction
            variant="outline"
            size="icon-sm"
            className="max-sm:size-10"
            label="Halaman sebelumnya"
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          >
            <ChevronLeft />
          </IconAction>
          <PageSelect
            page={page}
            pageCount={pageCount}
            noun={noun}
            onPage={onPage}
            compact
          />
          {pageWindow(page, pageCount).map((item, index) =>
            item === "ellipsis" ? (
              <span
                key={index === 1 ? "before" : "after"}
                className="max-[430px]:hidden text-muted-foreground"
                aria-hidden
              >
                …
              </span>
            ) : (
              <Button
                key={item}
                size="sm"
                className="max-[430px]:hidden min-w-8 px-2 tabular-nums max-sm:min-h-10 max-sm:min-w-10"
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
            size="icon-sm"
            className="max-sm:size-10"
            label="Halaman berikutnya"
            disabled={page >= pageCount && !onNextBatch}
            onClick={() =>
              page < pageCount ? onPage(page + 1) : onNextBatch?.()
            }
          >
            <ChevronRight />
          </IconAction>
        </nav>
      ) : null}
    </div>
  );
}

type PageSelectProps = {
  noun: string;
  page: number;
  pageCount: number;
  disabled?: boolean;
  onPage: (page: number) => void;
};

function PageSelect({
  noun,
  page,
  pageCount,
  disabled,
  onPage,
  compact,
}: PageSelectProps & { compact?: boolean }) {
  return (
    <select
      className="h-10 rounded-lg border border-input bg-raised px-2 text-foreground tabular-nums data-[compact=true]:min-[430px]:hidden"
      data-compact={compact}
      aria-label={(compact ? "Pindah halaman " : "Halaman ") + noun}
      value={page}
      disabled={disabled}
      onChange={(event) => onPage(Number(event.target.value))}
    >
      {Array.from({ length: pageCount }, (_, i) => i + 1).map((number) => (
        <option key={number} value={number}>
          {number} dari {pageCount}
        </option>
      ))}
    </select>
  );
}

/** Jump straight to a batch without scrolling through a page of cards. */
export function PageJump({
  total,
  ...props
}: PageSelectProps & { total: number }) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      {total} {props.noun}
      <PageSelect {...props} />
    </div>
  );
}
