import { createFileRoute } from "@tanstack/react-router";
import { PagePlaceholder } from "@/components/page-header";

export const Route = createFileRoute("/_authed/certifications")({
  component: () => (
    <PagePlaceholder
      title="Training & Sertifikasi"
      description="Pencatatan training dan sertifikasi dibangun di Task 7."
    />
  ),
});
