import { ListChecks } from "lucide-react";
import { useState } from "react";
import { IconAction } from "@/components/icon-action";
import {
  GenerateButton,
  NextStepsBody,
  useNextSteps,
} from "@/components/next-steps";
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
  scope,
  onOpenDeal,
}: {
  filters: FunnelFilters;
  scope: string;
  onOpenDeal: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <IconAction
          label="Saran Tindak Lanjut"
          variant="outline"
          className="border-border"
        >
          <ListChecks className="size-[18px]" />
        </IconAction>
      </SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Saran Tindak Lanjut</SheetTitle>
          <SheetDescription className="wrap-anywhere">
            Saran RADAR AI mengikuti filter {scope}.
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
        <GenerateButton state={state} compact />
      </div>
      <NextStepsBody state={state} onOpenDeal={onOpenDeal} />
    </div>
  );
}
