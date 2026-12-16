// Tampilan data kosong dengan arahan cara memulai. Dipakai di halaman daftar
// dan di tempat yang belum punya data (Req 9.13).
import type { ReactNode } from "react";

type EmptyStateProps = {
  title: string;
  description: string;
  action?: ReactNode;
};

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-2 rounded-xl border border-foreground/15 border-dashed p-10 text-center">
      <p className="font-medium">{title}</p>
      <p className="break-words text-muted-foreground text-sm">{description}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
