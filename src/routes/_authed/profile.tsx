import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-header";

export const Route = createFileRoute("/_authed/profile")({
  component: () => (
    <PagePlaceholder
      title="Profil Saya"
      description="Profil Saya dibangun di Task 3.7."
    />
  ),
});
