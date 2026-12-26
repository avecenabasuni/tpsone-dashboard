import { whatsappMessages } from "@shared/schemas/intelligence";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Upload } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { IconAction } from "@/components/icon-action";
import { Disclosure } from "@/components/ui/disclosure";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { updateTime } from "@/lib/intelligence";
import { queryKeys } from "@/lib/query-keys";
import { parseWhatsAppExport } from "@/lib/whatsapp-export";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "./ui/dialog";
import { Textarea } from "./ui/textarea";
import { UpdateSelect } from "./update-editor";

type Destination = {
  tenantId?: string;
  id: string;
  projectId: string;
  label: string;
};
type Messages = ReturnType<typeof whatsappMessages.parse>;
type ImportProps = {
  tenant: string;
  name: string;
  destinations: Destination[];
  live: boolean;
  disabled: boolean;
};

export function ImportMessages(props: ImportProps) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!pending) setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <IconAction label="Impor pesan" disabled={props.disabled}>
          <Upload />
        </IconAction>
      </DialogTrigger>
      <DialogContent
        className="max-h-[95dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto bg-white p-5 text-sm [overflow-wrap:anywhere] max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-full max-sm:content-start max-sm:rounded-none sm:max-w-xl dark:bg-zinc-950"
        showCloseButton={!pending}
      >
        <ImportForm
          {...props}
          setPending={setPending}
          close={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ImportForm({
  tenant,
  name,
  destinations,
  live,
  disabled,
  setPending,
  close,
}: ImportProps & {
  setPending: (pending: boolean) => void;
  close: () => void;
}) {
  const id = useId();
  const [group, setGroup] = useState(
    destinations.length === 1 ? (destinations[0]?.id ?? "") : "",
  );
  const [raw, setRaw] = useState("");
  const [messages, setMessages] = useState<Messages>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [consent, setConsent] = useState<Destination | null>(null);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const client = useQueryClient();
  const target = destinations.find((d) => d.id === group);
  const approved =
    !!target &&
    consent?.id === target.id &&
    consent.projectId === target.projectId &&
    consent.tenantId === target.tenantId &&
    consent.label === target.label;
  const reviewing = messages.length > 0;
  const upload = useMutation({
    mutationFn: () => {
      if (!approved || !selected.size || disabled)
        throw new Error("Periksa izin dan tujuan grup.");
      return unwrap(
        api.api.intelligence.whatsapp.import({
          json: {
            tenant_id: target.tenantId ?? tenant,
            group_id: group,
            approved: true,
            messages: messages.filter((_, i) => selected.has(i)),
          },
        }),
      );
    },
    onSuccess: ({ accepted, replayed, stale, corrected, withdrawn }) => {
      toast.success(
        `${accepted} diterima, termasuk ${corrected} koreksi dan ${withdrawn} penarikan. ${replayed} duplikat, ${stale} revisi lama.`,
      );
      close();
      void client.invalidateQueries({ queryKey: queryKeys.intelligence.all });
    },
    onError: toastApiError,
    onSettled: () => setPending(false),
  });
  async function read(convertOnly = false) {
    setReading(true);
    setError("");
    try {
      const data: unknown =
        convertOnly || !/^\s*\[(?!\d{1,2}\/)/.test(raw)
          ? await parseWhatsAppExport(raw)
          : JSON.parse(raw);
      if (convertOnly) {
        setRaw(JSON.stringify(data, null, 2));
        return;
      }
      const result = whatsappMessages.safeParse(data);
      if (!result.success)
        throw new Error(
          "Periksa format dan jumlah pesan (1–100). Lihat format JSON di bawah.",
        );
      setMessages(result.data);
      setSelected(new Set(result.data.map((_, i) => i)));
      setConsent(null);
    } catch (e) {
      setError(
        e instanceof SyntaxError
          ? "Masukkan array JSON yang valid."
          : e instanceof Error
            ? e.message
            : "Ekspor tidak valid.",
      );
    } finally {
      setReading(false);
    }
  }
  function back() {
    setMessages([]);
    setConsent(null);
  }
  return (
    <>
      {reviewing && (
        <Button
          disabled={upload.isPending}
          variant="link"
          className="h-7 justify-self-start px-0"
          onClick={back}
        >
          <ArrowLeft />
          Kembali
        </Button>
      )}
      <div className="grid gap-1 pr-8">
        <DialogTitle className="font-bold text-2xl">
          {reviewing ? "Tinjau pesan" : "Impor pesan"}
        </DialogTitle>
        <DialogDescription>{name}</DialogDescription>
      </div>
      {reviewing && target ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-primary/10 p-4">
          <div className="min-w-0">
            <strong className="text-base">{target.label}</strong>
            <p className="text-muted-foreground">{target.id}</p>
          </div>
          <Button
            variant="link"
            size="sm"
            disabled={upload.isPending}
            onClick={back}
          >
            Ubah
          </Button>
        </div>
      ) : (
        <div className="grid min-w-0 gap-2">
          Grup tujuan
          <UpdateSelect
            options={Object.fromEntries(
              destinations.map((d) => [d.id, `${d.label} · ${d.id}`]),
            )}
            label="Grup tujuan"
            placeholder="Pilih grup dan project"
            value={target?.id ?? ""}
            onChange={(value) => {
              setGroup(value);
              setConsent(null);
            }}
          />
        </div>
      )}
      {reviewing ? (
        <>
          <div className="flex items-center justify-between">
            <strong aria-live="polite">
              {selected.size} dari {messages.length} dipilih
            </strong>
            <Button
              disabled={upload.isPending}
              variant="link"
              onClick={() => {
                setConsent(null);
                setSelected(
                  selected.size === messages.length
                    ? new Set()
                    : new Set(messages.map((_, i) => i)),
                );
              }}
            >
              {selected.size === messages.length
                ? "Batal pilih semua"
                : "Pilih semua"}
            </Button>
          </div>
          <div className="max-h-[40dvh] divide-y overflow-y-auto border-y">
            {messages.map((message, i) => (
              <label
                htmlFor={`${id}-${i}`}
                key={JSON.stringify([message.id, message.revision, i])}
                className="flex cursor-pointer items-start gap-3 p-2 py-4 hover:bg-muted/50"
              >
                <Checkbox
                  id={`${id}-${i}`}
                  className="mt-1"
                  disabled={upload.isPending}
                  checked={selected.has(i)}
                  onCheckedChange={(checked) => {
                    const next = new Set(selected);
                    if (checked === true) next.add(i);
                    else next.delete(i);
                    setSelected(next);
                    setConsent(null);
                  }}
                />
                <span className="grid min-w-0 flex-1 gap-1">
                  <span className="flex flex-wrap items-center justify-between gap-1">
                    <strong>
                      {message.withdrawn ? "Tarik pesan" : message.sender}
                    </strong>
                    <span className="text-muted-foreground text-xs">
                      {message.occurred_at <= 8640000000000000
                        ? updateTime(message.occurred_at)
                        : "Waktu tidak valid"}
                    </span>
                  </span>
                  {message.revision !== undefined && (
                    <span className="text-muted-foreground text-xs">
                      Revisi {message.revision} · {message.id}
                    </span>
                  )}
                  {!message.withdrawn && (
                    <span className="whitespace-pre-wrap">{message.body}</span>
                  )}
                </span>
              </label>
            ))}
          </div>
          <label htmlFor={id} className="flex cursor-pointer items-start gap-3">
            <Checkbox
              id={id}
              className="mt-1"
              checked={approved}
              disabled={!target || !selected.size || upload.isPending}
              onCheckedChange={(v) =>
                setConsent(v === true && target ? target : null)
              }
            />
            Saya memiliki izin memproses pesan ini untuk project yang dipilih.
          </label>
          <Button
            size="lg"
            disabled={
              disabled || upload.isPending || !approved || !selected.size
            }
            onClick={() => {
              setPending(true);
              upload.mutate();
            }}
          >
            {upload.isPending
              ? "Mengimpor…"
              : `Impor ${selected.size} pesan untuk ditinjau`}
          </Button>
        </>
      ) : (
        <>
          <label htmlFor={id} className="grid gap-2">
            Tempel ekspor WhatsApp atau JSON
            <Textarea
              id={id}
              className="min-h-32"
              aria-label="Ekspor pesan JSON atau teks"
              placeholder="22/12/2026, 09:32 - Dina: Uji migrasi selesai."
              value={raw}
              disabled={reading}
              onChange={(e) => {
                setRaw(e.target.value);
                setError("");
              }}
            />
            <span className="text-muted-foreground">
              1–100 pesan dari satu grup, satu pesan per baris (WIB). Pratinjau
              diproses di perangkat ini.
            </span>
          </label>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Disclosure label="Format JSON dan koreksi">
            <div className="mt-2 grid gap-2 text-muted-foreground">
              <p>
                Gunakan array berisi id, sender, body, dan occurred_at (epoch
                milidetik).
              </p>
              <p>
                Untuk koreksi, gunakan id yang sama dan naikkan revision. Untuk
                menarik pesan, kirim hanya id, occurred_at, revision yang lebih
                tinggi dan withdrawn bernilai true.
              </p>
              <Button
                variant="outline"
                disabled={reading || !raw.trim()}
                onClick={() => void read(true)}
              >
                Konversi teks ke JSON
              </Button>
            </div>
          </Disclosure>
          {import.meta.env.DEV && !live && (
            <div className="grid gap-1">
              <Button
                variant="outline"
                disabled={reading || !!raw}
                onClick={() => {
                  setRaw(sample());
                  setError("");
                }}
              >
                Isi contoh simulasi
              </Button>
              <p className="text-muted-foreground text-xs">
                Pesan simulasi juga masuk ke antrean project jika diimpor.
              </p>
            </div>
          )}
          <Button
            disabled={reading || !raw.trim() || !target}
            onClick={() => void read()}
          >
            Tinjau pesan
          </Button>
        </>
      )}
    </>
  );
}

function sample() {
  const now = Date.now();
  return JSON.stringify(
    [
      "Update: Demo dijadwalkan",
      "Action: Kirim agenda",
      "Blocker: Menunggu akses",
    ].map((body, i) => ({
      id: `mock-${now}-${i}`,
      sender: "Simulasi",
      body,
      occurred_at: now - 3000 + i * 1000,
    })),
    null,
    2,
  );
}
