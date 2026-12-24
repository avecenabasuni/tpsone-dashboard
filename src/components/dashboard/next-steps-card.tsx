import { useNavigate } from "@tanstack/react-router";
import {
  GenerateButton,
  NextStepsBody,
  useNextSteps,
} from "@/components/next-steps";
import type { DashboardScope } from "@/lib/dashboard-views";
import { DashboardCard } from "./dashboard-card";

/** Saran AI untuk deal yang dihitung dashboard ini. */
export function NextStepsCard({ scope }: { scope: DashboardScope }) {
  const navigate = useNavigate();
  const state = useNextSteps({
    filters: { tps: scope.owner, team: scope.division },
  });
  return (
    <DashboardCard
      title="Next step"
      subtitle="Saran AI untuk deal yang paling perlu ditindak"
      actions={<GenerateButton state={state} />}
    >
      <NextStepsBody
        wide
        state={state}
        onOpenDeal={(project) =>
          void navigate({ to: "/funnel", search: { project } })
        }
      />
    </DashboardCard>
  );
}
