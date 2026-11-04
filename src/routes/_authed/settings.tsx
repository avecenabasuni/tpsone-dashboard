import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-header";

export const Route = createFileRoute("/_authed/settings")({
  component: () => (
    <PagePlaceholder
      title="Settings"
      description="Master Data dibangun di Task 3.6."
    />
  ),
});
