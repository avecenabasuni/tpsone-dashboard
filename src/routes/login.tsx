import { getLoginErrorMessage } from "@shared/login-errors";
import { createFileRoute, redirect } from "@tanstack/react-router";
import {
  Activity,
  Award,
  Filter,
  type LucideIcon,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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

// Panel dekoratif di layar lebar: modul utama dashboard.
const FEATURES: { icon: LucideIcon; title: string }[] = [
  { icon: Filter, title: "Funnel" },
  { icon: Activity, title: "Aktivitas" },
  { icon: Award, title: "Training dan sertifikasi" },
  { icon: Sparkles, title: "Asisten AI" },
];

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
    <div className="grid min-h-svh lg:grid-cols-2">
      <main className="flex items-center justify-center px-6 py-12">
        <div className="motion-enter flex w-full max-w-sm flex-col gap-8">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-full bg-primary font-semibold text-[11px] text-primary-foreground tracking-wide">
              TPS
            </span>
            <span className="font-semibold text-lg tracking-tight">
              TPS One
            </span>
          </div>
          <div className="flex flex-col gap-3">
            <h1 className="font-medium text-[40px] leading-[1.05] tracking-tight">
              TPS One Dashboard
            </h1>
            <p className="text-muted-foreground">
              Technical Product Specialist · Berca
            </p>
          </div>
          {error ? (
            <Alert variant="destructive" className="rounded-lg">
              <TriangleAlert />
              <AlertDescription>{getLoginErrorMessage(error)}</AlertDescription>
            </Alert>
          ) : null}
          <Button size="lg" onClick={handleSignIn} disabled={pending}>
            {pending ? "Mengalihkan ke Google..." : "Masuk dengan Google"}
          </Button>
        </div>
      </main>
      <div aria-hidden="true" className="hidden p-4 lg:block">
        <div className="surface-hero motion-fade flex h-full flex-col justify-end gap-8 rounded-2xl p-10">
          <ul className="grid max-w-lg grid-cols-2 gap-4">
            {FEATURES.map(({ icon: Icon, title }) => (
              <li
                key={title}
                className="flex flex-col gap-3 rounded-xl bg-white/12 p-5"
              >
                <Icon className="size-5" />
                <span className="font-medium">{title}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
