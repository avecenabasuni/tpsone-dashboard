import type { Permissions } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { User } from "lucide-react";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { personnelQueryOptions } from "@/lib/master-data";
import { projectsQueryOptions } from "@/lib/projects";
import { visibleNavItems } from "./app-nav";

/** Minimal karakter sebelum pencarian project dan orang berjalan. */
const MIN_SEARCH_LENGTH = 2;

/**
 * Command palette (Ctrl+K / Cmd+K): lompat ke halaman, membuka project lewat
 * drawer Funnel, dan membuka daftar Tim untuk orang tertentu.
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
  const [query, setQuery] = useState("");
  const term = useDebouncedValue(query.trim(), 250);
  const searching = term.length >= MIN_SEARCH_LENGTH;

  const projects = useQuery({
    ...projectsQueryOptions({ q: term }),
    enabled: open && searching,
  });
  const people = useQuery({
    ...personnelQueryOptions(false),
    enabled: open && searching,
  });
  const matchingPeople = (people.data ?? []).filter((person) =>
    person.full_name.toLowerCase().includes(term.toLowerCase()),
  );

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

  function openProject(id: string) {
    onOpenChange(false);
    void navigate({ to: "/funnel", search: { project: id } });
  }

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Navigasi"
      description="Cari halaman, project, atau orang"
    >
      <CommandInput
        placeholder="Cari halaman, project, atau orang..."
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        <CommandEmpty>Tidak ada hasil.</CommandEmpty>
        <CommandGroup heading="Halaman">
          {visibleNavItems(permissions).map((item) => (
            <CommandItem key={item.to} onSelect={() => go(item.to)}>
              <item.icon />
              {item.label}
            </CommandItem>
          ))}
          <CommandItem
            onSelect={() => {
              onOpenChange(false);
              void navigate({ to: "/settings", search: { tab: "profile" } });
            }}
          >
            <User />
            Profil Saya
          </CommandItem>
        </CommandGroup>
        {searching && (projects.data?.items.length ?? 0) > 0 ? (
          <CommandGroup heading="Project">
            {(projects.data?.items ?? []).map((project) => (
              <CommandItem
                key={project.id}
                value={`project ${project.customer.name} ${project.id}`}
                onSelect={() => openProject(project.id)}
              >
                {project.customer.name}
                <span className="ml-auto text-muted-foreground text-xs">
                  {project.owner.short_name}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        {searching && matchingPeople.length > 0 ? (
          <CommandGroup heading="Orang">
            {matchingPeople.map((person) => (
              <CommandItem
                key={person.id}
                value={`orang ${person.full_name} ${person.id}`}
                onSelect={() => go("/team")}
              >
                <User />
                {person.full_name}
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}
