import { useNavigate } from "@tanstack/react-router";
import {
  GenerateButton,
  NextStepsBody,
  useNextSteps,
} from "@/components/next-steps";
import type { DashboardScope } from "@/lib/dashboard-views";
import { type AttentionItem, AttentionPanel } from "./attention-panel";

/** Saran AI untuk deal yang dihitung dashboard ini. */
export function NextStepsCard({
  scope,
  items,
  current,
}: {
  current?: boolean;
  scope: DashboardScope;
  items?: readonly AttentionItem[];
}) {
  const navigate = useNavigate();
  const state = useNextSteps({
    filters: { tps: scope.owner, team: scope.division },
  });
  return (
    <AttentionPanel
      current={current}
      items={items}
      actions={<GenerateButton state={state} size="default" />}
    >
      <NextStepsBody
        wide
        state={state}
        onOpenDeal={(project) =>
          void navigate({ to: "/funnel", search: { project } })
        }
      />
    </AttentionPanel>
  );
}
