import { cn } from "@/lib/utils";

/**
 * Sel angka aging (hari). Berwarna merah jika `flag` aktif, yaitu project basi
 * atau POC yang melewati ambang di Settings.
 */
export function AgingCell({
  value,
  flag,
}: {
  value: number | null;
  flag: boolean;
}) {
  if (value === null) {
    return <span className="text-muted-foreground">—</span>;
  }
  return (
    <span
      className={cn(
        "inline-block rounded-sm px-2 py-0.5 tabular-nums",
        flag && "bg-destructive/8 font-medium text-destructive",
      )}
    >
      {value} hari
    </span>
  );
}
