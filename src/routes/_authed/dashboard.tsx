import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-header";

export const Route = createFileRoute("/_authed/dashboard")({
  component: () => (
    <PagePlaceholder
      title="Dashboard"
      description="Management View dibangun di Task 8."
    />
  ),
});
