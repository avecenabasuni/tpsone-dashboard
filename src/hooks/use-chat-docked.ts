import { useSidebar } from "@/components/ui/sidebar";
import { useWideScreen } from "./use-wide-screen";

/** Sisakan 48rem untuk konten, 4rem untuk padding dan 24rem untuk RADAR AI.
 * Lebar navigasi mengikuti SidebarProvider (16rem atau 4,5rem). */
export function useChatDocked() {
  const { open } = useSidebar();
  return useWideScreen(open ? "(min-width: 92rem)" : "(min-width: 80.5rem)");
}
