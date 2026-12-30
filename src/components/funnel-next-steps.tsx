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
import { panelBody } from "./panel-patterns";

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
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-lg">
        <SheetHeader className="panel-cover">
          <SheetTitle>Saran Tindak Lanjut</SheetTitle>
          <SheetDescription className="wrap-anywhere">{scope}</SheetDescription>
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
    <div className={panelBody}>
      <div>
        <GenerateButton state={state} size="default" />
      </div>
      <NextStepsBody state={state} onOpenDeal={onOpenDeal} />
    </div>
  );
}
