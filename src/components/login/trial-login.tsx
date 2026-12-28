import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loginDestination } from "@/lib/login-destination";

export function TrialLogin({ returnTo }: { returnTo?: string }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={async (event) => {
        event.preventDefault();
        if (pending) return;
        setPending(true);
        setMessage("");
        const data = new FormData(event.currentTarget);
        try {
          const response = await fetch("/api/auth/sign-in/trial", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: data.get("email"),
              password: data.get("password"),
            }),
          });
          if (response.ok && (await response.json()).ok === true) {
            window.location.replace(loginDestination(returnTo));
            return;
          }
          setMessage(
            response.status === 401
              ? "Email atau kata sandi salah."
              : response.status === 429
                ? "Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi."
                : "Gagal masuk. Periksa alamat uji coba dan coba lagi.",
          );
        } catch {
          setMessage("Tidak dapat terhubung ke RADAR. Coba lagi.");
        }
        setPending(false);
      }}
    >
      <p className="text-muted-foreground text-sm">
        Gunakan akun uji coba dari admin VM. Hindari memasukkan data asli.
      </p>
      <div className="grid gap-2">
        <Label htmlFor="trial-email">Email</Label>
        <Input
          id="trial-email"
          type="email"
          name="email"
          autoComplete="username"
          defaultValue="admin@trial.invalid"
          required
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="trial-password">Kata Sandi</Label>
        <Input
          id="trial-password"
          type="password"
          name="password"
          autoComplete="current-password"
          required
        />
      </div>
      {message && (
        <p role="alert" className="text-destructive text-sm">
          {message}
        </p>
      )}
      <Button
        size="lg"
        className="h-12 w-full"
        disabled={pending}
        type="submit"
      >
        {pending ? "Sedang masuk..." : "Masuk"}
      </Button>
    </form>
  );
}
