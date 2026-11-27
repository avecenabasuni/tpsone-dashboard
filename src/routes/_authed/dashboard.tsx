import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ReportView } from "@/components/report-view";
import { currentMonth } from "@/lib/report-month";

const searchSchema = z.object({
  month: z.string().optional(),
});

export const Route = createFileRoute("/_authed/dashboard")({
  validateSearch: searchSchema,
  component: ManagementPage,
});

/** Management View: angka seluruh TPS untuk bulan yang dipilih di URL. */
function ManagementPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <ReportView
      title="Management View"
      description="Ringkasan funnel, aktivitas, dan sertifikasi seluruh TPS."
      month={search.month ?? currentMonth()}
      onMonthChange={(month) =>
        navigate({
          search: (prev) => ({
            ...prev,
            month: month === currentMonth() ? undefined : month,
          }),
        })
      }
    />
  );
}
