import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { ReportView } from "@/components/report-view";
import { currentMonth } from "@/lib/report-month";

const searchSchema = z.object({
  month: z.string().optional(),
});

export const Route = createFileRoute("/_authed/me")({
  validateSearch: searchSchema,
  component: MyDashboardPage,
});

/** Dashboard Saya: metrik yang sama, difilter ke actor yang login. */
function MyDashboardPage() {
  const { me } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <ReportView
      title="Dashboard Saya"
      description={`Angka ${me.actor.shortName} untuk bulan yang dipilih.`}
      month={search.month ?? currentMonth()}
      tps={me.actor.personnelId}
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
