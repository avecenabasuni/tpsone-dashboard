import { todayJakarta } from "@shared/dates";
import type { NotificationTab } from "@shared/schemas/notification";
import type {
  MeResponse,
  NotificationItem,
  NotificationView,
} from "@shared/types";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { CheckCheck, Settings2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SegmentedControl } from "@/components/segmented-control";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { errorMessage } from "@/lib/api-error";
import { saveTenantSelection } from "@/lib/me";
import { teamsToOpen } from "@/lib/notification-links";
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
  const query = useInfiniteQuery(notificationsQueryOptions(tab));
  const markRead = useMarkRead();
  const snooze = useSnooze();
  const openItem = useOpenItem(me, onClose);
  const first = query.data?.pages[0];
  const items = query.data?.pages.flatMap((page) => page.items);

  function markAsRead(view: NotificationView) {
    if (view.read_at === null && view.snoozed_until === null) {
      markRead.mutate([view.id]);
    }
  }

  return (
    <>
      <div className="flex flex-col gap-3 border-b px-4 pt-4 pb-3">
        <SheetTitle className="pr-10 text-lg">Notifikasi</SheetTitle>
        <SheetDescription className="sr-only">
          Pengingat deal, komentar, dan ringkasan mingguan Anda.
        </SheetDescription>
        <SegmentedControl<NotificationTab>
          label="Tampilkan notifikasi"
          value={tab}
          onChange={setTab}
          options={[
            { value: "inbox", label: "Masuk" },
            { value: "unread", label: "Belum dibaca" },
            {
              value: "snoozed",
              label: first?.snoozed ? `Ditunda (${first.snoozed})` : "Ditunda",
            },
          ]}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-3"
            disabled={!first?.unread || markRead.isPending}
            onClick={() => markRead.mutate(null)}
          >
            <CheckCheck />
            Tandai semua dibaca
          </Button>
          <Button asChild variant="ghost" size="sm" className="-mr-3">
            <Link
              to="/settings"
              search={{ tab: "notifications" }}
              onClick={onClose}
            >
              <Settings2 />
              Atur notifikasi
            </Link>
          </Button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <NotificationList
          teamNames={
            new Map(me.tenants.access.map((team) => [team.id, team.name]))
          }
          tab={tab}
          items={items}
          error={query.isError ? query.error : null}
          today={todayJakarta()}
          now={Date.now()}
          hasMore={query.hasNextPage}
          loadingMore={query.isFetchingNextPage}
          onRetry={() => void query.refetch()}
          onLoadMore={() => void query.fetchNextPage()}
          onOpenItem={(view, item) => {
            markAsRead(view);
            void openItem(item);
          }}
          onFollow={(view) => {
            markAsRead(view);
            onClose();
          }}
          onRead={markAsRead}
          onSnooze={(view, days) => snooze.mutate({ id: view.id, days })}
        />
      </div>
    </>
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
        toast.error(errorMessage(error));
        return;
      }
      const name = me.tenants.access.find(
        (team) => team.id === item.project?.tenant_id,
      )?.name;
      toast.info(`Tim ${name ?? "deal ini"} ditambahkan ke lingkup data.`, {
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
              toast.error(errorMessage(error));
            }
          },
        },
      });
    }
    onClose();
    if (item.project) {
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
