import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import { SALES_PIC_LABEL } from "@/lib/project-labels";
import { queryKeys } from "@/lib/query-keys";
import { CopyContact } from "./copy-contact";
import { PanelAvatar, panelBody } from "./panel-patterns";
import { QueryError } from "./query-error";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./ui/sheet";
import { LoadingBlock, Skeleton } from "./ui/skeleton";

export function SalesProfile({
  id,
  name,
  divisionId,
}: {
  id: string;
  name: string;
  divisionId?: string;
}) {
  const [open, setOpen] = useState(false);
  const result = useQuery({
    queryKey: [...queryKeys.salesPeople.all, "profile", id, name, divisionId],
    enabled: open,
    queryFn: async () =>
      (
        await unwrap(
          api.api["sales-people"].$get({
            query: { q: name, division_id: divisionId },
          }),
        )
      ).find((p) => p.id === id) ?? null,
  });
  const person = result.data;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          className="panel-data-link control-focus cursor-pointer text-left"
          aria-label={`Lihat profil Sales ${name}`}
        >
          {name}
        </button>
      </SheetTrigger>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        <SheetHeader className="panel-cover">
          <div className="flex items-center gap-3">
            <PanelAvatar
              name={person?.name ?? name}
              className="size-12 text-base"
            />
            <div className="min-w-0">
              <SheetTitle>{person?.name ?? name}</SheetTitle>
              <SheetDescription>{SALES_PIC_LABEL}</SheetDescription>
            </div>
          </div>
        </SheetHeader>
        <div className={panelBody}>
          {result.isPending ? (
            <LoadingBlock label="Memuat profil Sales…">
              <Skeleton className="h-16" />
            </LoadingBlock>
          ) : result.isError ? (
            <QueryError
              error={result.error}
              onRetry={() => void result.refetch()}
            />
          ) : person ? (
            <div className="space-y-1">
              <SheetClose asChild>
                <Link
                  className="radar-action-row -mx-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 py-2"
                  to="/funnel"
                  search={{ division: person.division.id }}
                  title="Lihat Funnel divisi ini"
                >
                  <span className="font-medium">
                    {person.division.name}
                    {person.division.code &&
                    person.division.code !== person.division.name
                      ? ` (${person.division.code})`
                      : ""}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Divisi Sales
                  </span>
                </Link>
              </SheetClose>
              {person.email && (
                <CopyContact kind="email" value={person.email} />
              )}
            </div>
          ) : (
            <p>Data Sales belum tersedia untuk tim ini.</p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
