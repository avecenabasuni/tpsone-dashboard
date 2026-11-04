import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-header";

export const Route = createFileRoute("/_authed/team")({
  component: () => (
    <PagePlaceholder
      title="Tim"
      description="Halaman Tim dibangun di Task 3.7."
    />
  ),
});
