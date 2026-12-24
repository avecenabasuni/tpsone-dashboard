import { Sparkles } from "lucide-react";
import { useState } from "react";
import {
  GenerateButton,
  NextStepsBody,
  useNextSteps,
} from "@/components/next-steps";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import type { FunnelFilters } from "@/lib/projects";

/** Next step untuk deal yang sedang difilter di Funnel. */
export function FunnelNextSteps({
  filters: { sort: _sort, page: _page, page_size: _size, ...filters },
  onOpenDeal,
}: {
  filters: FunnelFilters;
  onOpenDeal: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" className="border-border">
          <Sparkles />
          Next step
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Next step</SheetTitle>
          <SheetDescription>
            Saran AI untuk deal yang cocok dengan filter Funnel saat ini.
          </SheetDescription>
        </SheetHeader>
        <Steps
          filters={filters}
          onOpenDeal={(id) => {
            setOpen(false);
            onOpenDeal(id);
          }}
        />
      </SheetContent>
    </Sheet>
  );
}

function Steps({
  filters,
  onOpenDeal,
}: {
  filters: FunnelFilters;
  onOpenDeal: (id: string) => void;
}) {
  const state = useNextSteps({ filters });
  return (
    <div className="flex flex-col gap-4 px-4 pb-6">
      <div>
        <GenerateButton state={state} />
      </div>
      <NextStepsBody state={state} onOpenDeal={onOpenDeal} />
    </div>
  );
}
