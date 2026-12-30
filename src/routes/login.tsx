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
import { LoginScene } from "@/components/login/login-scene";
import { TrialLogin } from "@/components/login/trial-login";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { usePageTitle } from "@/hooks/use-page-title";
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

  usePageTitle("Login");

  return (
    <div className="login-page grid min-h-svh grid-rows-[auto_1fr] bg-background text-foreground lg:grid-cols-[11fr_13fr] lg:grid-rows-1">
      <div className="login-access flex min-w-0 flex-col px-4 py-5 sm:px-10 sm:py-9 xl:px-14 xl:py-12">
        <header className="origin-left scale-90">
          <BrandMark />
        </header>
        <main className="flex flex-1 items-center py-6 sm:py-12">
          <div className="glass-panel mx-auto w-full max-w-[480px] rounded-3xl bg-card px-5 py-7 text-deck-muted sm:p-10">
            <h1 className="mb-4 font-[650] text-[clamp(1.625rem,8vw,2rem)] text-deck-foreground leading-tight tracking-tight lg:text-[clamp(2rem,2.8vw,2.5rem)]">
              Masuk ke {APP_NAME}
            </h1>
            {import.meta.env.VITE_RADAR_TRIAL === "true" ? (
              <TrialLogin returnTo={returnTo} />
            ) : (
              <>
                <p className="text-pretty text-sm leading-6 sm:text-base">
                  Gunakan akun Google Workspace
                  <br className="hidden sm:block" /> @berca.co.id yang terdaftar
                  dan aktif.
                </p>
                {error ? (
                  <Alert variant="destructive" className="mt-5 rounded-lg">
                    <TriangleAlert />
                    <AlertDescription>
                      {getLoginErrorMessage(error)}
                    </AlertDescription>
                  </Alert>
                ) : null}
                <Button
                  variant="outline"
                  size="lg"
                  className="mt-7 h-[54px] w-full gap-2 rounded-xl border-primary/40 bg-raised text-deck-foreground shadow-sm hover:border-primary has-[>svg]:px-2 sm:gap-3 sm:text-base"
                  onClick={handleSignIn}
                  disabled={pending}
                  aria-busy={pending}
                >
                  {pending ? (
                    <Loader2 className="size-5 motion-safe:animate-spin" />
                  ) : (
                    <GoogleMark className="size-6" />
                  )}
                  {pending
                    ? "Mengalihkan ke Google..."
                    : "Lanjutkan dengan Google"}
                </Button>
                <p className="mt-6 text-xs">
                  Belum punya akses? Hubungi admin {APP_NAME}.
                </p>
              </>
            )}
          </div>
        </main>
        <footer className="flex flex-wrap justify-between gap-2 text-deck-muted text-xs">
          <span>© {new Date().getFullYear()} Berca</span>
          <span className="tabular-nums">
            {APP_NAME} v{APP_VERSION}
          </span>
        </footer>
      </div>
      <LoginScene />
    </div>
  );
}
