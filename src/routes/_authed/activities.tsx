import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-header";

export const Route = createFileRoute("/_authed/activities")({
  component: () => (
    <PagePlaceholder
      title="Aktivitas"
      description="Pencatatan aktivitas dibangun di Task 6."
    />
  ),
});
