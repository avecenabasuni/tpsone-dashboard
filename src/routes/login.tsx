import { APP_FULL_NAME, APP_NAME } from "@shared/brand";
import { getLoginErrorMessage } from "@shared/login-errors";
import { APP_VERSION } from "@shared/version";
import { createFileRoute, redirect } from "@tanstack/react-router";
import {
  Activity,
  Award,
  Filter,
  Loader2,
  type LucideIcon,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { BrandMark } from "@/components/brand-mark";
import { GoogleMark } from "@/components/login/google-mark";
import { HeroWaves } from "@/components/login/hero-waves";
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

// Modul utama yang dirangkum di panel kanan (layar lebar).
const FEATURES: { icon: LucideIcon; title: string; description: string }[] = [
  {
    icon: Filter,
    title: "Funnel",
    description: "Pipeline project per stage, dipakai bersama TPS dan PS.",
  },
  {
    icon: Activity,
    title: "Aktivitas",
    description: "Catatan kerja harian, termasuk extra miles.",
  },
  {
    icon: Award,
    title: "Training dan sertifikasi",
    description: "Rekap kompetensi tim beserta masa berlakunya.",
  },
  {
    icon: Sparkles,
    title: "Asisten AI",
    description: "Tanya data dan catat aktivitas lewat percakapan.",
  },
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
    <div className="grid min-h-svh bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="flex min-h-svh flex-col px-6 py-6 sm:px-10 lg:px-14">
        <header className="flex items-center gap-3">
          <BrandMark className="size-9" />
          <span className="font-semibold tracking-tight">{APP_NAME}</span>
          <span aria-hidden="true" className="h-4 w-px bg-border" />
          <span className="text-muted-foreground text-sm">Berca</span>
        </header>

        <main className="flex flex-1 items-center py-12">
          <div className="mx-auto flex w-full max-w-[400px] flex-col gap-8">
            <div className="flex flex-col gap-3">
              <p className="font-medium text-muted-foreground text-xs uppercase tracking-[0.18em]">
                {APP_FULL_NAME}
              </p>
              <h1 className="font-medium text-[32px] leading-[1.1] tracking-tight">
                Masuk ke {APP_NAME}
              </h1>
              <p className="text-muted-foreground text-sm leading-relaxed">
                Pipeline, aktivitas harian, dan laporan tim dalam satu tempat.
              </p>
            </div>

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
                  <Loader2 className="size-5 animate-spin" />
                ) : (
                  <GoogleMark className="size-5" />
                )}
                {pending
                  ? "Mengalihkan ke Google..."
                  : "Lanjutkan dengan Google"}
              </Button>
              <div className="flex gap-3 rounded-xl bg-raised p-4 text-sm">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <p className="text-muted-foreground leading-relaxed">
                  Khusus personnel Berca yang terdaftar, dengan akun Google
                  Workspace{" "}
                  <span className="font-medium text-foreground">
                    @berca.co.id
                  </span>
                  . Belum punya akses? Hubungi admin {APP_NAME} di tim Anda.
                </p>
              </div>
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
        <div className="surface-hero relative isolate flex h-full flex-col overflow-hidden rounded-[28px] p-12 xl:p-14">
          <div className="spectrum pointer-events-none absolute inset-x-[10%] bottom-[-40px] h-24 rounded-full opacity-[var(--glow-opacity)] blur-[48px]" />
          <div className="relative z-10 flex max-w-xl flex-col gap-8 xl:gap-10">
            <div className="flex flex-col gap-4">
              <span className="w-fit rounded-full bg-hero-foreground/8 px-3 py-1 font-medium text-xs tracking-wide">
                {APP_NAME} · Berca
              </span>
              <p className="font-medium text-[34px] leading-[1.08] tracking-tight xl:text-[44px]">
                Satu tampilan untuk pipeline, aktivitas, dan laporan tim.
              </p>
            </div>
            <ul className="flex flex-col">
              {FEATURES.map(({ icon: Icon, title, description }) => (
                <li
                  key={title}
                  className="flex items-start gap-4 border-hero-foreground/12 border-t py-3 last:border-b xl:py-4"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-hero-foreground/8">
                    <Icon className="size-4" />
                  </span>
                  <span className="flex flex-col gap-0.5">
                    <span className="font-medium">{title}</span>
                    <span className="text-hero-foreground/70 text-sm">
                      {description}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <HeroWaves />
        </div>
      </div>
    </div>
  );
}
