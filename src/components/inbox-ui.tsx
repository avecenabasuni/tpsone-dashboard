import { RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";

export function InboxPanel({ children }: { children: ReactNode }) {
  return (
    <Card className="min-w-0 gap-0 py-0 text-sm [overflow-wrap:anywhere]">
      {children}
    </Card>
  );
}
export function InboxAvatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="grid size-10 shrink-0 place-items-center rounded-2xl bg-primary/10 font-bold text-primary text-sm dark:text-blue-200"
    >
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part.charAt(0))
        .join("")
        .toUpperCase()}
    </span>
  );
}
export function InboxStatus({
  tone,
  children,
}: {
  tone: "positive" | "neutral" | "warning" | "danger";
  children: ReactNode;
}) {
  const colors = {
    positive:
      "bg-emerald-100/80 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
    warning:
      "bg-amber-100/80 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
    danger: "bg-destructive/10 text-destructive",
    neutral: "bg-muted text-muted-foreground",
  };
  return (
    <Badge variant="secondary" className={colors[tone]}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {children}
    </Badge>
  );
}
export function InboxToolbar({
  title,
  count,
  description,
  busy,
  onRefresh,
  children,
}: {
  title: string;
  count: ReactNode;
  description?: string;
  busy: boolean;
  onRefresh: () => void;
  children?: ReactNode;
}) {
  return (
    <div
      className={
        children
          ? "flex flex-wrap items-center justify-between gap-3"
          : "flex items-center justify-between gap-3"
      }
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h2
          className="flex items-center gap-2 font-semibold text-lg"
          aria-live="polite"
        >
          {title}
          <Badge variant="outline" className="tabular-nums">
            {count}
          </Badge>
        </h2>
        {description && (
          <p className="text-muted-foreground text-sm">{description}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="icon"
          variant="outline"
          title="Muat ulang"
          aria-label="Muat ulang"
          disabled={busy}
          onClick={onRefresh}
        >
          <RefreshCw className={busy ? "motion-safe:animate-spin" : ""} />
        </Button>
        {children}
      </div>
    </div>
  );
}
