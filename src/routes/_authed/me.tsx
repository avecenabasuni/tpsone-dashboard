import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect } from "react";
import { z } from "zod";
import { ReportView } from "@/components/report-view";
import {
  currentMonth,
  monthToRestore,
  rememberMonth,
} from "@/lib/report-month";

const searchSchema = z.object({
  month: z.string().optional(),
  queue: z.enum(["stale", "poc", "certs"]).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/me")({
  validateSearch: searchSchema,
  // Kembali dari halaman lain lewat link tanpa `?month`: pulihkan bulan
  // terakhir yang dipilih di halaman ini.
  beforeLoad: ({ search }) => {
    const month = search.month ? undefined : monthToRestore("me");
    if (month)
      throw redirect({
        to: "/me",
        search: { ...search, month },
        replace: true,
      });
  },
  component: MyDashboardPage,
});

/** Dashboard Saya: metrik yang sama, difilter ke actor yang login. */
function MyDashboardPage() {
  const { me } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const month = search.month ?? currentMonth();
  useEffect(() => rememberMonth("me", month), [month]);

  return (
    <ReportView
      title="Laporan Saya"
      description={me.actor.fullName}
      month={month}
      tps={me.actor.personnelId}
      queue={search.queue}
      onQueueChange={(queue) =>
        navigate({
          search: (prev) => ({ ...prev, queue }),
          replace: true,
          resetScroll: false,
        })
      }
      onMonthChange={(month) => {
        // Dicatat sebelum navigasi: `beforeLoad` membaca catatan ini saat URL
        // kembali tanpa `month` (pilih bulan berjalan).
        rememberMonth("me", month);
        navigate({
          search: (prev) => ({
            ...prev,
            month: month === currentMonth() ? undefined : month,
          }),
        });
      }}
    />
  );
}
