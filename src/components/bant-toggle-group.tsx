import {
  BANT_KEYS,
  BANT_LEGEND,
  type BantKey,
  type BantScores,
  bantPocDecision,
  bantPriority,
  bantTooltip,
  bantTotal,
} from "@shared/bant";
import { POC_DECISION_LABELS, PRIORITY_LABELS } from "@shared/schemas/project";
import { Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Empat toggle BANT (0 atau 25) dengan tooltip Legend dan Total Score.
 */
export function BantToggleGroup({
  value,
  onChange,
}: {
  value: BantScores;
  onChange: (key: BantKey, score: 0 | 25) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {BANT_KEYS.map((key) => {
          const legend = BANT_LEGEND[key];
          const score = value[key] === 25 ? "25" : "0";
          return (
            <div key={key} className="flex items-center justify-between gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="flex cursor-help items-center gap-1 text-sm">
                    {legend.label}
                    <Info className="size-3.5 text-muted-foreground" />
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-64">
                  {bantTooltip(key)}
                </TooltipContent>
              </Tooltip>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={score}
                onValueChange={(next) => {
                  // Klik ulang item aktif mengirim "", jadi diabaikan.
                  if (next === "0" || next === "25") {
                    onChange(key, next === "25" ? 25 : 0);
                  }
                }}
                aria-label={legend.label}
              >
                <ToggleGroupItem value="0" title={legend.zero}>
                  0
                </ToggleGroupItem>
                <ToggleGroupItem value="25" title={legend.full}>
                  25
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground">Total Score</span>
          <Badge variant="secondary" className="tabular-nums">
            {bantTotal(value)}
          </Badge>
        </div>
        {/* Priority dan POC Decision dihitung dari total, hanya untuk dibaca. */}
        <span className="text-muted-foreground">
          Priority:{" "}
          <span className="font-medium text-foreground">
            {PRIORITY_LABELS[bantPriority(bantTotal(value))]}
          </span>
        </span>
        <span className="text-muted-foreground">
          POC Decision:{" "}
          <span className="font-medium text-foreground">
            {POC_DECISION_LABELS[bantPocDecision(bantTotal(value))]}
          </span>
        </span>
      </div>
    </div>
  );
}
