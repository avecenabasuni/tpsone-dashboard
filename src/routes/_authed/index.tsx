import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/page-header";
import { roleLabel } from "@/components/topbar";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const Route = createFileRoute("/_authed/")({
  component: HomePage,
});

// Halaman sambutan sesudah login. Landing per role (`/dashboard`, `/me`)
// menggantikannya di Task 8.4.
function HomePage() {
  const { me } = Route.useRouteContext();
  const { actor } = me;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Halo, ${actor.shortName}`}
        description="Pilih menu di sidebar atau tekan Ctrl+K untuk berpindah halaman."
      />
      <Card className="max-w-md">
        <CardHeader>
          <CardTitle>{actor.fullName}</CardTitle>
          <CardDescription>{actor.email}</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <span className="font-medium text-sm">
            {roleLabel(actor.role, actor.isAdmin)}
          </span>
          <Button variant="outline" size="sm" asChild>
            <Link to="/funnel">Buka Funnel</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
