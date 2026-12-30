import type { MeResponse } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useState } from "react";
import { IconAction } from "@/components/icon-action";
import { badgeLabel, bellLabel } from "@/lib/notification-text";
import {
  unreadCountQueryOptions,
  useNotificationSync,
} from "@/lib/notifications";
import { NotificationPanel } from "./notification-panel";

/** Lonceng di topbar: jumlah belum dibaca, dan panel notifikasi saat diklik. */
export function NotificationBell({ me }: { me: MeResponse }) {
  useNotificationSync();
  const [open, setOpen] = useState(false);
  const unread = useQuery(unreadCountQueryOptions).data?.unread ?? 0;

  return (
    <>
      <IconAction
        variant="outline"
        className="relative max-md:size-[44px] max-md:border-0 max-md:bg-transparent max-md:active:bg-raised max-md:aria-expanded:bg-raised"
        label={bellLabel(unread)}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Bell className="max-md:size-[19px] max-md:stroke-[1.75]" />
        {unread > 0 ? (
          <span
            aria-hidden="true"
            className="absolute top-2 right-2 size-[7px] rounded-full bg-primary ring-2 ring-background md:-top-1 md:-right-1 md:flex md:h-4.5 md:w-auto md:min-w-4.5 md:items-center md:justify-center md:rounded-xs md:bg-brand md:px-1 md:font-semibold md:text-[10px] md:text-brand-foreground md:tabular-nums md:leading-none md:ring-0"
          >
            <span className="hidden md:inline">{badgeLabel(unread)}</span>
          </span>
        ) : null}
      </IconAction>
      <NotificationPanel me={me} open={open} onOpenChange={setOpen} />
    </>
  );
}
