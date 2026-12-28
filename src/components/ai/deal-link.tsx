// Link "Buka deal" dari kartu/receipt AI. Funnel membuka drawer lewat search
// param `?project=<id>` (lihat routes/_authed/funnel.tsx).
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { createContext, useContext } from "react";

export const ChatNavigateContext = createContext<() => void>(() => undefined);

/** Dipanggil setelah link diklik, mis. menutup panel layar penuh di mobile. */
export const ChatNavigateProvider = ChatNavigateContext.Provider;

export function DealLink({ projectId }: { projectId: string }) {
  const onNavigate = useContext(ChatNavigateContext);
  return (
    <Link
      to="/funnel"
      search={{ project: projectId }}
      onClick={onNavigate}
      className="inline-flex items-center gap-0.5 rounded-sm font-medium text-intelligence text-xs outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      Buka deal
      <ArrowUpRight className="size-3" />
    </Link>
  );
}
