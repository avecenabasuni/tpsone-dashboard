// Hal yang perlu ditindaklanjuti, dihitung dari pengecualian saja. Baris tanpa
// isi tidak ditampilkan.
import { Link } from "@tanstack/react-router";
import { CircleCheck, type LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { DashboardLink } from "./kpi-strip";

export type AttentionItem = {
  label: string;
  count: number;
  detail?: string;
  icon: LucideIcon;
  link: DashboardLink;
};

export function AttentionPanel({ items }: { items: readonly AttentionItem[] }) {
  const open = items.filter((item) => item.count > 0);
  return (
    <Card className="motion-enter gap-3 p-4">
      <h2 className="px-2 font-medium text-lg">Perlu perhatian</h2>
      {open.length === 0 ? (
        <p className="flex items-center gap-2 px-2 pb-1 text-muted-foreground text-sm">
          <CircleCheck className="size-4 text-positive" aria-hidden="true" />
          Tidak ada yang perlu ditindaklanjuti sekarang.
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {open.map(({ label, count, detail, icon: Icon, link }) => (
            <li key={label}>
              <Link
                to={link.to}
                search={link.search ?? {}}
                className="flex h-full items-center gap-3 rounded-md bg-raised p-3 outline-none transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <Icon
                  className="size-5 shrink-0 text-warning"
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">{label}</span>
                  {detail ? (
                    <span className="block text-muted-foreground text-xs [overflow-wrap:anywhere]">
                      {detail}
                    </span>
                  ) : null}
                </span>
                <span className="font-medium text-xl tabular-nums">
                  {count}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
