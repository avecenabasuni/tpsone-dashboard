import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { connectGoogleWorkspace, googleStatusQueryOptions } from "@/lib/google";

/** Banner global saat koneksi Google perlu dihubungkan ulang. */
export function ReconnectBanner() {
  const { data } = useQuery(googleStatusQueryOptions);
  const [pending, setPending] = useState(false);

  if (data?.status !== "reconnect_required") return null;

  async function handleClick() {
    setPending(true);
    await connectGoogleWorkspace();
    setPending(false);
  }

  return (
    <Alert variant="destructive" className="mb-4">
      <TriangleAlert />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
        <span>Koneksi Google kedaluwarsa, hubungkan ulang</span>
        <Button size="sm" onClick={handleClick} disabled={pending}>
          Hubungkan ulang
        </Button>
      </AlertDescription>
    </Alert>
  );
}
