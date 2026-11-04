import type { Permissions } from "@shared/types";
import { useNavigate } from "@tanstack/react-router";
import { User } from "lucide-react";
import { useEffect } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { visibleNavItems } from "./app-nav";

/**
 * Command palette (Ctrl+K / Cmd+K) untuk lompat ke halaman. Pencarian project
 * dan orang ditambahkan di Task 8.4.
 */
export function CommandPalette({
  permissions,
  open,
  onOpenChange,
}: {
  permissions: Permissions;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        onOpenChange(!open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  function go(to: string) {
    onOpenChange(false);
    void navigate({ to });
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Navigasi"
      description="Cari halaman yang ingin dibuka"
    >
      <CommandInput placeholder="Cari halaman..." />
      <CommandList>
        <CommandEmpty>Tidak ada hasil.</CommandEmpty>
        <CommandGroup heading="Halaman">
          {visibleNavItems(permissions).map((item) => (
            <CommandItem key={item.to} onSelect={() => go(item.to)}>
              <item.icon />
              {item.label}
            </CommandItem>
          ))}
          <CommandItem onSelect={() => go("/profile")}>
            <User />
            Profil Saya
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
