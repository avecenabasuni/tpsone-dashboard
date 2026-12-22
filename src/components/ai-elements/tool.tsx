// AI Elements (elements.ai-sdk.dev/api/registry/tool.json), disesuaikan untuk project ini.
// Tool card diganti timeline langkah agen: setiap pemanggilan tool jadi satu
// baris ringkas di rel vertikal, detail (parameter + hasil) bisa dibuka.
// CodeBlock (shiki) diganti <pre> JSON polos supaya chunk chat tetap kecil.

import type { DynamicToolUIPart, ToolUIPart } from "ai";
import { Ban, ChevronDownIcon, Loader2, XIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { isValidElement } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

export type ToolPart = ToolUIPart | DynamicToolUIPart;

/** Rel vertikal yang menampung `ToolStep`. */
export const ToolTimeline = ({ className, ...props }: ComponentProps<"ol">) => (
  <ol
    className={cn(
      "not-prose relative m-0 flex list-none flex-col gap-0.5 p-0",
      "before:absolute before:top-3 before:bottom-3 before:left-[9.5px] before:w-px before:bg-border",
      className,
    )}
    {...props}
  />
);

export type ToolStepProps = {
  /** Ikon langkah saat selesai. */
  icon: ReactNode;
  /** Kalimat saat berjalan ("Mencari project…"). */
  runningLabel: string;
  /** Kalimat saat selesai ("Project dicari"). */
  doneLabel: string;
  state: ToolPart["state"];
  input: ToolPart["input"];
  output: ToolPart["output"];
  errorText: ToolPart["errorText"];
};

const RUNNING_STATES: ReadonlySet<ToolPart["state"]> = new Set([
  "input-streaming",
  "input-available",
]);

export const ToolStep = ({
  icon,
  runningLabel,
  doneLabel,
  state,
  input,
  output,
  errorText,
}: ToolStepProps) => {
  const running = RUNNING_STATES.has(state);
  const failed = state === "output-error";
  const denied = state === "output-denied";
  const hasDetail = input !== undefined || output !== undefined || !!errorText;

  const marker = running ? (
    <Loader2 className="size-3 text-brand motion-safe:animate-spin" />
  ) : failed ? (
    <XIcon className="size-3 text-destructive" />
  ) : denied ? (
    <Ban className="size-3" />
  ) : (
    icon
  );
  const label = running
    ? runningLabel
    : failed
      ? `${doneLabel} (gagal)`
      : doneLabel;

  return (
    <li className="relative pl-7">
      <span
        aria-hidden="true"
        className="absolute top-1 left-0 grid size-5 place-items-center rounded-full bg-raised text-muted-foreground ring-1 ring-border [&_svg]:size-3"
      >
        {marker}
      </span>
      <Collapsible className="group/step">
        <CollapsibleTrigger
          disabled={!hasDetail}
          className={cn(
            "flex min-h-7 w-full items-center gap-1.5 rounded-md py-1 text-left text-xs outline-none",
            "focus-visible:ring-[3px] focus-visible:ring-ring/50 enabled:hover:text-foreground",
            running ? "text-foreground" : "text-muted-foreground",
            failed && "text-destructive",
          )}
        >
          <span
            className={cn(
              "min-w-0 truncate",
              running && "motion-safe:animate-pulse",
            )}
          >
            {label}
          </span>
          {hasDetail ? (
            <ChevronDownIcon className="size-3 shrink-0 transition-transform group-data-[state=open]/step:rotate-180 motion-reduce:transition-none" />
          ) : null}
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-3 pb-2 text-popover-foreground outline-none">
          <ToolInput input={input} />
          <ToolOutput output={output} errorText={errorText} />
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
};

export type ToolInputProps = ComponentProps<"div"> & {
  input: ToolPart["input"];
};

export const ToolInput = ({ className, input, ...props }: ToolInputProps) => {
  if (input === undefined) return null;
  return (
    <div className={cn("space-y-1.5 overflow-hidden", className)} {...props}>
      <h4 className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        Parameter
      </h4>
      <div className="rounded-md bg-raised">
        <JsonBlock code={JSON.stringify(input, null, 2)} />
      </div>
    </div>
  );
};

export type ToolOutputProps = ComponentProps<"div"> & {
  output: ToolPart["output"];
  errorText: ToolPart["errorText"];
};

export const ToolOutput = ({
  className,
  output,
  errorText,
  ...props
}: ToolOutputProps) => {
  if (!(output || errorText)) {
    return null;
  }

  let Output = <div>{output as ReactNode}</div>;

  if (typeof output === "object" && !isValidElement(output)) {
    Output = <JsonBlock code={JSON.stringify(output, null, 2)} />;
  } else if (typeof output === "string") {
    Output = <JsonBlock code={output} />;
  }

  return (
    <div className={cn("space-y-1.5", className)} {...props}>
      <h4 className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        {errorText ? "Gagal" : "Hasil"}
      </h4>
      <div
        className={cn(
          "overflow-x-auto rounded-md text-xs [&_table]:w-full",
          errorText
            ? "bg-destructive/10 text-destructive"
            : "bg-raised text-foreground",
        )}
      >
        {errorText && <div className="px-3 pt-2">{errorText}</div>}
        {Output}
      </div>
    </div>
  );
};

function JsonBlock({ code }: { code: string }) {
  return (
    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all p-3 font-mono text-xs">
      {code}
    </pre>
  );
}
