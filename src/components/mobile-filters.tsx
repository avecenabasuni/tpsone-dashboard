import { SlidersHorizontal } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

export function MobileFilters({
  children,
  count,
  reset,
  summary,
}: {
  children: ReactNode;
  count: number;
  reset: () => void;
  summary?: RefObject<HTMLElement | null>;
}) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" className="px-3">
          <SlidersHorizontal />
          Filter{count ? " (" + count + ")" : ""}
        </Button>
      </SheetTrigger>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[95dvh] max-w-xl gap-0 rounded-t-xl"
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          if (summary?.current) {
            event.preventDefault();
            summary.current.focus();
          }
        }}
      >
        <SheetHeader className="shrink-0">
          <SheetTitle>Filter</SheetTitle>
        </SheetHeader>
        <div className="grid min-h-0 gap-4 overflow-y-auto overscroll-contain px-4 py-2 scroll-py-10 sm:grid-cols-2 sm:px-6">
          {children}
        </div>
        <SheetFooter className="shrink-0 flex-row justify-between sm:px-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Button variant="ghost" className="min-h-11" onClick={reset}>
            Reset
          </Button>
          <SheetClose asChild>
            <Button className="min-h-11">Selesai</Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
