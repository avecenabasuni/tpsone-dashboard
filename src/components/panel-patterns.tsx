import type { ComponentProps, ReactNode } from "react";
import { TabsList } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

export const panelBody =
  "min-w-0 space-y-4 p-4 text-sm [overflow-wrap:anywhere] sm:px-6 sm:pb-6";

export const panelTabViewport =
  "-mx-4 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 text-sm [overflow-wrap:anywhere] sm:-mx-6 sm:px-6 sm:pb-6";

export const panelFieldGrid =
  "grid grid-cols-2 items-start gap-4 max-[390px]:grid-cols-1";

export function PanelField({
  label,
  children,
  wide,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", wide && "col-span-full")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-medium tabular-nums [overflow-wrap:anywhere]">
        {children}
      </dd>
    </div>
  );
}

export function PanelPeople({ children }: { children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-1 text-sm">
      <h3 className="mb-1 text-base font-semibold leading-snug">
        Penanggung Jawab
      </h3>
      {children}
    </section>
  );
}

export function PanelTabs({
  className,
  ...props
}: ComponentProps<typeof TabsList>) {
  return (
    <TabsList
      {...props}
      variant="default"
      className={cn(
        "mt-4 h-auto! w-full shrink-0 flex-wrap gap-y-1 bg-raised/65 [&>button]:h-auto [&>button]:min-h-8 [&>button]:whitespace-normal [&>button]:flex-auto [&>button]:px-2 max-sm:[&>button]:text-xs",
        className,
      )}
    />
  );
}

export function PanelAvatar({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase();
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-link",
        className,
      )}
    >
      {initials}
    </span>
  );
}

export function PanelPerson({
  name,
  nameContent,
  roleLabel,
  team,
}: {
  name?: string | null;
  nameContent?: ReactNode;
  roleLabel: string;
  team?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-11 min-w-0 items-center gap-3",
        nameContent &&
          "radar-action-row panel-person-action relative -mx-2 px-2 py-1.5",
      )}
    >
      {name && <PanelAvatar name={name} />}
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="min-w-0 font-semibold leading-snug [overflow-wrap:anywhere]">
          {nameContent ?? (name || "Belum ditugaskan")}
          {team && (
            <span className="mt-1 block text-xs font-normal text-muted-foreground">
              {team}
            </span>
          )}
        </div>
        <span className="text-xs text-muted-foreground">{roleLabel}</span>
      </div>
    </div>
  );
}
