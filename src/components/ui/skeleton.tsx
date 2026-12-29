import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("bg-foreground/[0.08] rounded-md", className)}
      {...props}
    />
  );
}

/** Announce one loading message for a whole section, never one per shape. */
export function LoadingBlock({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div role="status" className={cn("flex min-w-0 flex-col gap-2", className)}>
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

/** Reserve the first screen of cards or the table header and rows. */
export function ListSkeleton({
  kind,
}: {
  kind: "aktivitas" | "sertifikasi" | "project" | "usulan";
}) {
  const inbox = kind === "usulan";
  const label = inbox ? "Update Inbox" : kind;
  const row = {
    aktivitas: "h-44 lg:h-17",
    sertifikasi: "h-64 lg:h-18",
    project: "h-60 lg:h-14",
    usulan: "h-44 lg:h-20",
  }[kind];
  return (
    <div
      role="status"
      data-loading-list={kind}
      className="flex min-h-0 flex-col gap-2 overflow-hidden lg:gap-0"
    >
      <span className="sr-only">Memuat {label}…</span>
      {!inbox && <Skeleton className="hidden h-11 shrink-0 lg:block" />}
      {["first", "second", "third", "fourth", "fifth"].map((key) => (
        <div
          key={key}
          data-loading-row=""
          className={cn(
            "flex shrink-0 flex-col gap-3 rounded-xl bg-card p-4 lg:flex-row lg:items-center lg:gap-8 lg:rounded-none",
            row,
          )}
        >
          <Skeleton className="h-4 w-1/4" />
          <Skeleton className="h-4 w-1/2 lg:w-1/3" />
          <Skeleton className="h-4 w-1/3 lg:w-1/6" />
        </div>
      ))}
    </div>
  );
}

export { Skeleton };
