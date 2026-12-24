// Langkah agen: pemanggilan tool berurutan dalam satu pesan, ditampilkan
// sebagai timeline vertikal. Detail (parameter + hasil) bisa dibuka per langkah.
import type { ToolUIPart } from "ai";
import { ChevronDownIcon } from "lucide-react";
import { toolMeta, toolNameOf } from "@/components/ai/tool-meta";
import { ToolStep, ToolTimeline } from "@/components/ai-elements/tool";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

/** Lebih dari ini diringkas menjadi satu baris setelah semuanya selesai. */
const MAX_SHOWN = 2;

export function AgentSteps({
  parts,
  label,
  active,
}: {
  parts: { key: string; part: ToolUIPart }[];
  label: string;
  /** AI masih menjawab, jadi langkahnya tetap terlihat. */
  active: boolean;
}) {
  const timeline = (
    <ToolTimeline aria-label={label}>
      {parts.map(({ key, part }) => {
        const meta = toolMeta(toolNameOf(part));
        const Icon = meta.icon;
        return (
          <ToolStep
            key={key}
            icon={<Icon />}
            runningLabel={meta.running}
            doneLabel={meta.done}
            state={part.state}
            input={part.input}
            output={part.output}
            errorText={part.errorText}
          />
        );
      })}
    </ToolTimeline>
  );
  if (active || parts.length <= MAX_SHOWN) return timeline;
  const failed = parts.filter(
    ({ part }) => part.state === "output-error",
  ).length;
  return (
    <Collapsible className="group/steps">
      <CollapsibleTrigger className="flex min-h-7 items-center gap-1.5 rounded-md py-1 text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
        AI membaca data dalam {parts.length} langkah
        {failed > 0 ? `, ${failed} gagal` : ""}
        <ChevronDownIcon className="size-3 shrink-0 transition-transform group-data-[state=open]/steps:rotate-180 motion-reduce:transition-none" />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-1">{timeline}</CollapsibleContent>
    </Collapsible>
  );
}
