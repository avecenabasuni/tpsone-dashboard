// Langkah agen: pemanggilan tool berurutan dalam satu pesan, ditampilkan
// sebagai timeline vertikal. Detail (parameter + hasil) bisa dibuka per langkah.
import type { ToolUIPart } from "ai";
import { toolMeta, toolNameOf } from "@/components/ai/tool-meta";
import { ToolStep, ToolTimeline } from "@/components/ai-elements/tool";

export function AgentSteps({
  parts,
  label,
}: {
  parts: { key: string; part: ToolUIPart }[];
  label: string;
}) {
  return (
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
}
