import { APP_NAME } from "@shared/brand";
import { getLoginErrorMessage } from "@shared/login-errors";
import { APP_VERSION } from "@shared/version";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { Loader2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { BrandMark } from "@/components/brand-mark";
import { GoogleMark } from "@/components/login/google-mark";
import { HeroWaves } from "@/components/login/hero-waves";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { loginCallbacks, loginDestination } from "@/lib/login-destination";
import { meQueryOptions } from "@/lib/me";

const searchSchema = z.object({
  // Kode error dari redirect Better Auth (`/login?error=<code>`).
  error: z.string().optional().catch(undefined),
  returnTo: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/login")({
  validateSearch: searchSchema,
  // Pengguna yang sudah login tidak perlu melihat halaman ini.
  beforeLoad: async ({ context, search }) => {
    const signedIn = await context.queryClient
      .fetchQuery(meQueryOptions)
      .then(() => true)
      .catch(() => false);
    if (signedIn) {
      throw redirect({
        href: loginDestination(search.returnTo),
        replace: true,
      });
    }
  },
  component: LoginPage,
});

function LoginPage() {
  const { error, returnTo } = Route.useSearch();
  const [pending, setPending] = useState(false);

  async function handleSignIn() {
    setPending(true);
    // Sukses: client Better Auth mengalihkan browser ke Google (halaman
    // dimuat ulang), jadi `pending` sengaja tidak dikembalikan ke false.
    const result = await authClient.signIn.social({
      provider: "google",
      ...loginCallbacks(returnTo),
    });
    if (result.error) {
      setPending(false);
      toast.error("Gagal memulai login Google. Silakan coba lagi.");
    }
  }

  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="flex min-h-svh flex-col px-6 py-6 sm:px-10 lg:px-14">
        <header className="flex items-center gap-3">
          <BrandMark />
        </header>

        <main className="flex flex-1 items-center py-12">
          <div className="mx-auto flex w-full max-w-[400px] flex-col gap-8">
            <h1 className="font-medium text-[32px] leading-[1.1] tracking-tight">
              Masuk ke {APP_NAME}
            </h1>

            {error ? (
              <Alert variant="destructive" className="rounded-lg">
                <TriangleAlert />
                <AlertDescription>
                  {getLoginErrorMessage(error)}
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="flex flex-col gap-4">
              <Button
                variant="outline"
                size="lg"
                className="motion-press h-12 w-full gap-3 bg-card text-[15px]"
                onClick={handleSignIn}
                disabled={pending}
              >
                {pending ? (
                  <Loader2 className="size-5 motion-safe:animate-spin" />
                ) : (
                  <GoogleMark className="size-5" />
                )}
                {pending
                  ? "Mengalihkan ke Google..."
                  : "Lanjutkan dengan Google"}
              </Button>
              <p className="text-muted-foreground text-sm leading-relaxed">
                Gunakan akun Google Workspace{" "}
                <span className="font-medium text-foreground">
                  @berca.co.id
                </span>{" "}
                yang terdaftar dan aktif. Belum punya akses? Hubungi admin{" "}
                {APP_NAME} di tim Anda.
              </p>
            </div>
          </div>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 text-muted-foreground text-xs">
          <span>© {new Date().getFullYear()} Berca</span>
          <span className="tabular-nums">
            {APP_NAME} v{APP_VERSION}
          </span>
        </footer>
      </div>

      <div aria-hidden="true" className="hidden p-3 lg:block">
        <div className="surface-hero relative isolate flex h-full flex-col overflow-hidden rounded-3xl p-12 xl:p-14">
          <p className="relative z-10 max-w-xl font-medium text-[34px] leading-[1.08] tracking-tight xl:text-[44px]">
            Pipeline, aktivitas harian, dan laporan tim
          </p>
          <HeroWaves />
        </div>
      </div>
    </div>
  );
}
