// Link "Buka deal" dari kartu/receipt AI. Funnel membuka drawer lewat search
// param `?project=<id>` (lihat routes/_authed/funnel.tsx).
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { createContext, useContext } from "react";

const NavigateContext = createContext<() => void>(() => undefined);

/** Dipanggil setelah link diklik, mis. menutup panel layar penuh di mobile. */
export const ChatNavigateProvider = NavigateContext.Provider;

export function DealLink({ projectId }: { projectId: string }) {
  const onNavigate = useContext(NavigateContext);
  return (
    <Link
      to="/funnel"
      search={{ project: projectId }}
      onClick={onNavigate}
      className="inline-flex items-center gap-0.5 rounded-sm font-medium text-brand text-xs outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      Buka deal
      <ArrowUpRight className="size-3" />
    </Link>
  );
}
