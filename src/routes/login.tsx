import { getLoginErrorMessage } from "@shared/login-errors";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { authClient } from "@/lib/auth-client";
import { meQueryOptions } from "@/lib/me";

const searchSchema = z.object({
  // Kode error dari redirect Better Auth (`/login?error=<code>`).
  error: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/login")({
  validateSearch: searchSchema,
  // Pengguna yang sudah login tidak perlu melihat halaman ini.
  beforeLoad: async ({ context }) => {
    const signedIn = await context.queryClient
      .fetchQuery(meQueryOptions)
      .then(() => true)
      .catch(() => false);
    if (signedIn) throw redirect({ to: "/", replace: true });
  },
  component: LoginPage,
});

function LoginPage() {
  const { error } = Route.useSearch();
  const [pending, setPending] = useState(false);

  async function handleSignIn() {
    setPending(true);
    // Sukses: client Better Auth mengalihkan browser ke Google (halaman
    // dimuat ulang), jadi `pending` sengaja tidak dikembalikan ke false.
    const result = await authClient.signIn.social({
      provider: "google",
      callbackURL: "/",
      errorCallbackURL: "/login",
    });
    if (result.error) {
      setPending(false);
      toast.error("Gagal memulai login Google. Silakan coba lagi.");
    }
  }

  return (
    <div className="flex min-h-svh items-center justify-center px-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <CardTitle className="text-xl">TPS One Dashboard</CardTitle>
          <CardDescription>
            Technical Product Specialist · Berca
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {error ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertDescription>{getLoginErrorMessage(error)}</AlertDescription>
            </Alert>
          ) : null}
          <Button onClick={handleSignIn} disabled={pending}>
            {pending ? "Mengalihkan ke Google..." : "Masuk dengan Google"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
