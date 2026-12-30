import { Copy } from "lucide-react";
import { toast } from "sonner";

export function CopyContact({
  kind,
  value,
  compact = false,
}: {
  kind: "email" | "phone";
  value: string;
  compact?: boolean;
}) {
  const label = kind === "email" ? "Email" : "Nomor HP";
  const action = kind === "email" ? "Salin email" : "Salin nomor HP";

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(kind === "email" ? "Email disalin." : "Nomor HP disalin.");
    } catch {
      toast.error("Kontak gagal disalin. Periksa izin clipboard di browser.");
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      title={action}
      aria-label={`${action} ${value}`}
      className={
        compact
          ? "control-focus group/copy inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-sm py-1 text-left text-xs text-muted-foreground hover:text-link"
          : "radar-action-row -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 px-2 py-1.5 text-left"
      }
    >
      <span className="min-w-0 flex-1 font-medium tabular-nums [overflow-wrap:anywhere]">
        {value}
      </span>
      <span className="inline-flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
        {!compact && label}
        <Copy aria-hidden className={compact ? "size-3.5" : "size-4"} />
      </span>
    </button>
  );
}
