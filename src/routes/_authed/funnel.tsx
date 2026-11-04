import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-header";

export const Route = createFileRoute("/_authed/funnel")({
  component: () => (
    <PagePlaceholder
      title="Funnel"
      description="Daftar project dibangun di Task 4."
    />
  ),
});
