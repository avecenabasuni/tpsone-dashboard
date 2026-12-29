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
    <div className="flex min-w-0 flex-col items-center gap-2 rounded-xl border border-foreground/15 border-dashed px-4 py-6 text-center [overflow-wrap:anywhere] sm:p-10">
      <p className="max-w-full text-balance font-medium">{title}</p>
      {description && (
        <p className="max-w-prose text-pretty text-muted-foreground text-sm">
          {description}
        </p>
      )}
      {action ? (
        <div className="mt-2 flex max-w-full flex-wrap justify-center gap-2">
          {action}
        </div>
      ) : null}
    </div>
  );
}
