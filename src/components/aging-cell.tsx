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
        "inline-block rounded-full px-2 py-0.5 tabular-nums",
        flag &&
          "bg-red-100 font-medium text-red-700 dark:bg-red-950 dark:text-red-300",
      )}
    >
      {value} hari
    </span>
  );
}
