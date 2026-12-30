import { todayJakarta } from "@shared/dates";
import type { NotificationTab } from "@shared/schemas/notification";
import type {
  MeResponse,
  NotificationItem,
  NotificationPriority,
  NotificationView,
} from "@shared/types";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { ChevronDown, ListFilter, Settings2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { PanelTabs } from "@/components/panel-patterns";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { apiErrorToastMessage, toastApiError } from "@/lib/api-error";
import { saveTenantSelection } from "@/lib/me";
import { teamsToOpen } from "@/lib/notification-links";
import { priorityLabels } from "@/lib/notification-text";
import {
  notificationsQueryOptions,
  useMarkRead,
  useSnooze,
} from "@/lib/notifications";
import { getSelected } from "@/lib/tenant-selection";
import { NotificationList } from "./notification-list";

type Props = {
  me: MeResponse;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function NotificationPanel({ me, open, onOpenChange }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 sm:max-w-md">
        {/* Isi baru dipasang saat panel dibuka, jadi daftar dimuat saat itu juga. */}
        <PanelBody me={me} onClose={() => onOpenChange(false)} />
      </SheetContent>
    </Sheet>
  );
}

function PanelBody({ me, onClose }: { me: MeResponse; onClose: () => void }) {
  const [tab, setTab] = useState<NotificationTab>("inbox");
  const [priority, setPriority] = useState<NotificationPriority>();
  const [sort, setSort] = useState<"priority" | "newest">("priority");
  const query = useInfiniteQuery(
    notificationsQueryOptions(tab, sort, priority),
  );
  const markRead = useMarkRead();
  const snooze = useSnooze();
  const openItem = useOpenItem(me, onClose);
  const [pending, setPending] = useState(new Set<string>());
  const [outcome, setOutcome] = useState<{ error: boolean; message: string }>();
  const panel = useRef<HTMLDivElement>(null);
  async function submit(
    id: string,
    action: () => Promise<unknown>,
    message: string,
  ) {
    if (pending.has(id) || pending.has("all")) return;
    setPending((ids) => new Set(ids).add(id));
    setOutcome(undefined);
    try {
      await action();
      setOutcome({ error: false, message });
    } catch (error) {
      if (panel.current?.isConnected)
        setOutcome({ error: true, message: apiErrorToastMessage(error) });
      else toastApiError(error);
    } finally {
      setPending((ids) => {
        const next = new Set(ids);
        next.delete(id);
        return next;
      });
    }
  }
  const first = query.data?.pages[0];
  const items = query.data?.pages.flatMap((page) => page.items);

  function markAsRead(view: NotificationView) {
    if (view.read_at === null && view.snoozed_until === null) {
      void submit(
        view.id,
        () => markRead.mutateAsync([view.id]),
        "Notifikasi ditandai dibaca.",
      );
    }
  }

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => setTab(value as NotificationTab)}
      className="min-h-0 flex-1 gap-0"
    >
      <div
        ref={panel}
        className="panel-cover flex max-h-[55dvh] shrink-0 flex-col gap-3 overflow-y-auto overscroll-contain px-4 pt-4 pb-2 sm:px-6 sm:pt-6"
      >
        <Link
          className="control-focus absolute top-2.5 right-[3.375rem] flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-raised sm:top-6 sm:right-12 sm:size-8"
          to="/settings"
          search={{ tab: "notifications" }}
          onClick={onClose}
          title="Atur notifikasi"
          aria-label="Atur notifikasi"
        >
          <Settings2 aria-hidden className="size-4" />
        </Link>
        <SheetTitle className="flex min-h-8 flex-wrap items-center gap-x-2 pr-[5.5rem] sm:pr-20">
          Notifikasi
          {first?.unread ? (
            <span className="font-normal text-muted-foreground text-xs">
              {first.unread} belum dibaca
            </span>
          ) : null}
        </SheetTitle>
        <SheetDescription className="sr-only">
          Pengingat deal, komentar, dan ringkasan mingguan Anda.
        </SheetDescription>
        <PanelTabs
          aria-label="Tampilkan notifikasi"
          className="mt-1 max-sm:[&>button]:px-1"
        >
          <TabsTrigger value="inbox">Masuk</TabsTrigger>
          <TabsTrigger value="unread">Belum Dibaca</TabsTrigger>
          <TabsTrigger value="snoozed">
            {first?.snoozed ? `Ditunda (${first.snoozed})` : "Ditunda"}
          </TabsTrigger>
        </PanelTabs>
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="control-focus inline-flex min-h-11 items-center gap-1.5 rounded-md pr-2 hover:text-primary"
                aria-label={
                  priority ? `Filter: ${priorityLabels[priority]}` : "Filter"
                }
              >
                <ListFilter className="size-4" />
                {priority ? priorityLabels[priority] : "Filter"}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => setPriority(undefined)}>
                Semua prioritas
              </DropdownMenuItem>
              {(["urgent", "attention", "info"] as const).map((key) => (
                <DropdownMenuItem key={key} onSelect={() => setPriority(key)}>
                  {priorityLabels[key]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex min-h-11 items-center gap-1 hover:text-primary"
                aria-label="Urutkan notifikasi"
              >
                {sort === "priority" ? "Prioritas" : "Terbaru"}
                <ChevronDown aria-hidden className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => setSort("priority")}>
                Prioritas
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setSort("newest")}>
                Terbaru
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {tab !== "snoozed" && !priority && (
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto min-h-11 px-0 text-xs text-primary"
              aria-busy={pending.has("all")}
              disabled={!first?.unread || pending.size > 0}
              onClick={() =>
                void submit(
                  "all",
                  () => markRead.mutateAsync(null),
                  "Semua notifikasi ditandai dibaca.",
                )
              }
            >
              Tandai semua dibaca
            </Button>
          )}
        </div>
        {outcome?.error && (
          <p role="alert" className="text-sm text-destructive">
            {outcome.message}
          </p>
        )}
        <span role="status" className="sr-only">
          {pending.size ? "Menyimpan…" : !outcome?.error && outcome?.message}
        </span>
      </div>
      <TabsContent
        key={tab}
        value={tab}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-4 sm:px-6 sm:pb-6"
      >
        <NotificationList
          pending={pending}
          teamNames={
            new Map(me.tenants.access.map((team) => [team.id, team.name]))
          }
          tab={tab}
          items={items}
          grouped={sort === "priority"}
          filtered={!!priority}
          onResetFilter={() => setPriority(undefined)}
          error={query.isError ? query.error : null}
          today={todayJakarta()}
          now={Date.now()}
          hasMore={query.hasNextPage}
          loadingMore={query.isFetchingNextPage}
          onRetry={() => {
            if (query.isFetchNextPageError) void query.fetchNextPage();
            else void query.refetch();
          }}
          onLoadMore={() => void query.fetchNextPage()}
          onOpenItem={(view, item) => {
            if (view.total === 1) markAsRead(view);
            void openItem(item);
          }}
          onFollow={(view) => {
            markAsRead(view);
            onClose();
          }}
          onRead={markAsRead}
          onSnooze={(view, days) =>
            void submit(
              view.id,
              () => snooze.mutateAsync({ id: view.id, days }),
              days ? "Notifikasi ditunda." : "Notifikasi ditampilkan.",
            )
          }
        />
      </TabsContent>
    </Tabs>
  );
}

/** Buka deal atau halaman tempat item itu ditindak; timnya ditambahkan dulu ke lingkup data bila perlu. */
function useOpenItem(me: MeResponse, onClose: () => void) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  return async (item: NotificationItem) => {
    const before = getSelected();
    const teams = teamsToOpen(item, before);
    if (teams) {
      try {
        await saveTenantSelection(queryClient, teams);
        await router.invalidate();
      } catch (error) {
        toastApiError(error);
        return;
      }
      const name = me.tenants.access.find(
        (team) => team.id === (item.contract ?? item.project)?.tenant_id,
      )?.name;
      toast.info(
        `Tim ${name ?? (item.contract ? "kontrak ini" : "deal ini")} ditambahkan ke lingkup data.`,
        {
          duration: 9000,
          action: {
            label: "Kembalikan",
            onClick: async () => {
              const current = getSelected();
              if (
                current.length !== teams.length ||
                current.some((id) => !teams.includes(id))
              ) {
                toast.info("Lingkup tim sudah berubah.");
                return;
              }
              try {
                await saveTenantSelection(queryClient, [...before]);
                await router.invalidate();
              } catch (error) {
                toastApiError(error);
              }
            },
          },
        },
      );
    }
    onClose();
    if (item.contract) {
      await navigate({
        to: "/renewals",
        search: { contract: item.contract.id },
      });
    } else if (item.project) {
      await navigate({ to: "/funnel", search: { project: item.project.id } });
    } else if (item.certification) {
      await navigate({
        to: "/certifications",
        search: { certificate: item.certification.id },
      });
    } else if (item.kind === "backup") {
      await navigate({ to: "/settings", search: { tab: "automation" } });
    } else if (item.kind === "google") {
      await navigate({
        to: "/google-import",
        search: { tab: "google", batch: item.batch_id ?? undefined },
      });
    } else if (item.kind === "dq" && item.due) {
      await navigate({
        to: "/hoshin",
        search: { year: Number(item.due.slice(0, 4)) },
      });
    }
  };
}
