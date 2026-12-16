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
});

export const Route = createFileRoute("/_authed/dashboard")({
  validateSearch: searchSchema,
  // Kembali dari halaman lain lewat link tanpa `?month`: pulihkan bulan
  // terakhir yang dipilih di halaman ini.
  beforeLoad: ({ search }) => {
    const month = search.month ? undefined : monthToRestore("dashboard");
    if (month)
      throw redirect({ to: "/dashboard", search: { month }, replace: true });
  },
  component: ManagementPage,
});

/** Management View: angka seluruh TPS untuk bulan yang dipilih di URL. */
function ManagementPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const month = search.month ?? currentMonth();
  useEffect(() => rememberMonth("dashboard", month), [month]);

  return (
    <ReportView
      title="Management View"
      description="Ringkasan funnel, aktivitas, dan sertifikasi tim yang dipilih."
      month={month}
      onMonthChange={(month) => {
        // Dicatat sebelum navigasi: `beforeLoad` membaca catatan ini saat URL
        // kembali tanpa `month` (pilih bulan berjalan).
        rememberMonth("dashboard", month);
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
