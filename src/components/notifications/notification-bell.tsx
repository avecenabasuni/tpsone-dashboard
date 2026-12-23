import type { MeResponse } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { badgeLabel, bellLabel } from "@/lib/notification-text";
import { unreadCountQueryOptions } from "@/lib/notifications";
import { NotificationPanel } from "./notification-panel";

/** Lonceng di topbar: jumlah belum dibaca, dan panel notifikasi saat diklik. */
export function NotificationBell({ me }: { me: MeResponse }) {
  const [open, setOpen] = useState(false);
  const unread = useQuery(unreadCountQueryOptions).data?.unread ?? 0;

  return (
    <>
      <Button
        variant="outline"
        size="icon"
        className="relative"
        aria-label={bellLabel(unread)}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Bell />
        {unread > 0 ? (
          <span
            aria-hidden="true"
            className="-top-1 -right-1 absolute flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-brand px-1 font-semibold text-[10px] text-brand-foreground tabular-nums leading-none"
          >
            {badgeLabel(unread)}
          </span>
        ) : null}
      </Button>
      <NotificationPanel me={me} open={open} onOpenChange={setOpen} />
    </>
  );
}
