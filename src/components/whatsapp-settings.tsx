import {
  type ProjectOption,
  type WhatsAppAction,
  type WhatsAppConnection,
  whatsappMessages,
} from "@shared/schemas/intelligence";
import type { TenantRef } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { updateTime } from "@/lib/intelligence";
import { queryKeys } from "@/lib/query-keys";
import { parseWhatsAppExport } from "@/lib/whatsapp-export";
import { ConfirmDialog } from "./confirm-dialog";
import { ProjectSelect } from "./project-select";
import { QueryError } from "./query-error";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Skeleton } from "./ui/skeleton";
import { Textarea } from "./ui/textarea";
import { UpdateSelect } from "./update-editor";

const statusNames = {
  enabled: "Aktif",
  disabled: "Nonaktif",
  disconnected: "Terputus",
};
const sensitive = {
  disconnect: {
    title: "Putuskan koneksi",
    description: "Pemrosesan berhenti dan semua izin grup tim ini dicabut.",
  },
  purge: {
    title: "Hapus bukti WhatsApp",
    description:
      "Isi pesan, pengirim, hasil ekstraksi, dan usulan yang belum diterapkan untuk tim ini dihapus. Data operasional yang disetujui dan ID pesan tetap tersimpan.",
  },
};
export function WhatsAppSettings({ tenants }: { tenants: TenantRef[] }) {
  const health = useQuery({
    queryKey: queryKeys.intelligence.whatsapp,
    queryFn: () => unwrap(api.api.intelligence.whatsapp.$get()),
    refetchInterval: (query) =>
      query.state.data?.available &&
      query.state.data.connections.some(
        (c) => c.queued > 0 && c.status === "enabled",
      )
        ? 5000
        : false,
  });
  const projects = useQuery({
    queryKey: [...queryKeys.projects.all, "activity-options"],
    queryFn: () =>
      unwrap(api.api.intelligence.$get({ query: { projects_only: "1" } })),
  });
  if (health.isPending || projects.isPending)
    return <Skeleton className="h-48 rounded-xl" />;
  if (health.isError)
    return (
      <QueryError error={health.error} onRetry={() => void health.refetch()} />
    );
  if (projects.isError)
    return (
      <QueryError
        error={projects.error}
        onRetry={() => void projects.refetch()}
      />
    );
  const { available, live, connections } = health.data;
  return (
    <div className="motion-enter grid min-w-0 gap-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          {!available
            ? "Integrasi tidak tersedia."
            : live
              ? "WAHA dikonfigurasi. Periksa waktu pesan terakhir untuk memantau penerimaan."
              : "Mode impor dan simulasi. WAHA belum dikonfigurasi."}
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={health.isFetching}
          onClick={() => void health.refetch()}
        >
          Muat ulang
        </Button>
      </div>
      {!connections.length && <p>Tidak ada tim terpilih.</p>}
      {connections.map((c) => (
        <Connection
          key={c.tenant_id}
          connection={c}
          name={tenants.find((t) => t.id === c.tenant_id)?.name ?? c.tenant_id}
          available={available}
          live={live}
          projects={projects.data.projects.filter(
            (p) => p.tenant_id === c.tenant_id,
          )}
        />
      ))}
    </div>
  );
}

function Connection({
  connection: c,
  name,
  available,
  live,
  projects,
}: {
  connection: WhatsAppConnection;
  name: string;
  available: boolean;
  live: boolean;
  projects: ProjectOption[];
}) {
  const client = useQueryClient();
  const [group, setGroup] = useState("");
  const [project, setProject] = useState("");
  const [confirm, setConfirm] = useState<keyof typeof sensitive | null>(null);
  const enabled = c.status === "enabled";
  const action = useMutation({
    mutationFn: (input: Omit<WhatsAppAction, "tenant_id">) =>
      unwrap(
        api.api.intelligence.whatsapp.$post({
          json: { ...input, tenant_id: c.tenant_id },
        }),
      ),
    onSuccess: async (_, input) => {
      setConfirm(null);
      if (input.action === "map") {
        setGroup("");
        setProject("");
      }
      await client.invalidateQueries({ queryKey: queryKeys.intelligence.all });
      toast.success("Pengaturan WhatsApp diperbarui.");
    },
    onError: toastApiError,
  });
  const busy = action.isPending;
  const approved = c.groups.filter((g) => g.enabled);
  const groupOptions = Object.fromEntries(
    approved.map((g) => [
      g.group_id,
      `${g.group_id} Â· ${projects.find((p) => p.id === g.project_id)?.label ?? "Project tidak tersedia"}`,
    ]),
  );
  return (
    <section className="grid min-w-0 gap-4 rounded-2xl bg-card p-4 [overflow-wrap:anywhere] sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium text-base">{name}</h2>
        <Badge variant="outline">
          {enabled && available
            ? c.mode === "assisted"
              ? "Assisted"
              : "Shadow"
            : statusNames[c.status]}
        </Badge>
        <Button
          className="sm:ml-auto"
          size="sm"
          disabled={busy || (!enabled && !available)}
          onClick={() =>
            action.mutate({ action: enabled ? "disable" : "enable" })
          }
        >
          {enabled ? "Nonaktifkan" : "Aktifkan"}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || c.status === "disconnected"}
          onClick={() => setConfirm("disconnect")}
        >
          Putuskan
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-muted-foreground">
        {c.gateway_state && (
          <p>
            Status terakhir WAHA Â· {c.gateway_state} Â·{" "}
            {updateTime(c.gateway_at)}
          </p>
        )}
        <p>Pesan terakhir Â· {updateTime(c.last_event_at)}</p>
        <p>
          Antrean {c.queued} Â· Gagal {c.failed}
        </p>
        {c.failed > 0 && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy || !enabled || !available}
            onClick={() => action.mutate({ action: "retry" })}
          >
            Proses ulang
          </Button>
        )}
      </div>
      {(c.last_error || c.gap_since) && (
        <div className="rounded-xl bg-destructive/10 p-3">
          {c.gap_since && (
            <p>Kemungkinan pesan terlewat sejak {updateTime(c.gap_since)}.</p>
          )}
          {c.last_error && <p>{c.last_error}</p>}
        </div>
      )}
      {enabled && available && (
        <ProcessingSettings
          key={[c.mode, c.interval_minutes, c.window_minutes].join(":")}
          connection={c}
          busy={busy}
          save={(input) => action.mutate(input)}
        />
      )}
      <h3 className="font-medium">Grup yang diizinkan</h3>
      <p className="text-muted-foreground">
        Hubungkan hanya grup yang telah menyetujui pemrosesan pesan untuk
        project ini.
      </p>
      <ul className="divide-y">
        {c.groups.map((g) => (
          <li
            key={g.group_id}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <span>
              {g.group_id} Â·{" "}
              {projects.find((p) => p.id === g.project_id)?.label ??
                "Project tidak tersedia"}
              {!g.enabled && " Â· Nonaktif"}
            </span>
            {g.enabled && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  action.mutate({ action: "unmap", group_id: g.group_id })
                }
              >
                Cabut izin
              </Button>
            )}
            {g.enabled && enabled && available && (
              <RoutineSettings
                key={JSON.stringify(g)}
                group={g}
                busy={busy}
                save={(input) => action.mutate(input)}
              />
            )}
          </li>
        ))}
      </ul>
      <form
        className="grid min-w-0 gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          if (group.trim() && project && !busy && enabled && available)
            action.mutate({
              action: "map",
              group_id: group.trim(),
              project_id: project,
            });
        }}
      >
        <Input
          required
          maxLength={100}
          pattern="[a-zA-Z0-9_\-]+@g[.]us"
          placeholder="ID grup â€¦@g.us"
          aria-label="ID grup WhatsApp"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
        />
        <ProjectSelect
          label="Project untuk grup"
          projects={projects}
          value={project}
          onChange={setProject}
        />
        <Button
          disabled={
            busy ||
            !enabled ||
            !available ||
            !group.trim().endsWith("@g.us") ||
            !project
          }
          type="submit"
          variant="outline"
        >
          Izinkan grup
        </Button>
      </form>
      {available && enabled && approved.length > 0 ? (
        <ImportMessages
          live={live}
          tenant={c.tenant_id}
          options={groupOptions}
          disabled={busy}
        />
      ) : (
        <p className="text-muted-foreground">
          Aktifkan integrasi dan izinkan satu grup untuk mengimpor pesan.
        </p>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="justify-self-start text-destructive"
        disabled={busy}
        onClick={() => setConfirm("purge")}
      >
        Hapus bukti WhatsApp
      </Button>
      {confirm && (
        <ConfirmDialog
          open
          destructive
          title={`${sensitive[confirm].title} Â· ${name}?`}
          description={sensitive[confirm].description}
          confirmLabel={sensitive[confirm].title}
          onOpenChange={(open) => {
            if (!open) setConfirm(null);
          }}
          pending={busy}
          onConfirm={() => action.mutate({ action: confirm })}
        />
      )}
    </section>
  );
}

type PolicyProps = {
  busy: boolean;
  save: (input: Omit<WhatsAppAction, "tenant_id">) => void;
};

function ProcessingSettings({
  connection: c,
  busy,
  save,
}: PolicyProps & { connection: WhatsAppConnection }) {
  const prefix = useId();
  const [mode, setMode] = useState(
    c.mode === "assisted" ? "assisted" : "shadow",
  );
  const [interval, setIntervalMinutes] = useState(c.interval_minutes);
  const [windowMinutes, setWindowMinutes] = useState(c.window_minutes);
  const [consent, setConsent] = useState(false);
  return (
    <form
      className="grid gap-3 rounded-xl bg-raised p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (mode === "assisted" && !consent) return;
        save({
          action: "configure",
          mode: mode === "assisted" ? "assisted" : "shadow",
          interval_minutes: interval,
          window_minutes: windowMinutes,
          confirmed: consent,
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          Mode pemrosesan
          <UpdateSelect
            label="Mode pemrosesan"
            options={{ shadow: "Shadow", assisted: "Assisted" }}
            value={mode}
            onChange={(value) => {
              setMode(value);
              setConsent(false);
            }}
          />
        </div>
        <label htmlFor={`${prefix}-interval`}>
          Interval (menit)
          <Input
            id={`${prefix}-interval`}
            required
            type="number"
            min={15}
            max={30}
            value={interval}
            onChange={(e) => setIntervalMinutes(Number(e.target.value))}
          />
        </label>
        <label htmlFor={`${prefix}-window`}>
          Konteks (menit)
          <Input
            id={`${prefix}-window`}
            required
            type="number"
            min={5}
            max={120}
            value={windowMinutes}
            onChange={(e) => setWindowMinutes(Number(e.target.value))}
          />
        </label>
      </div>
      <p>
        Shadow hanya membuat draf. Assisted mencatat rutinitas yang disetujui
        untuk pengirim dan pemilik project yang cocok. Perubahan komitmen dan
        funnel selalu ditinjau.
      </p>
      {mode === "assisted" && (
        <label htmlFor={`${prefix}-consent`} className="flex gap-2">
          <Checkbox
            id={`${prefix}-consent`}
            checked={consent}
            onCheckedChange={(v) => setConsent(v === true)}
          />
          Izinkan pencatatan otomatis untuk rutinitas terdaftar.
        </label>
      )}
      <Button
        className="justify-self-start"
        size="sm"
        type="submit"
        disabled={busy || (mode === "assisted" && !consent)}
      >
        Simpan mode
      </Button>
    </form>
  );
}

function RoutineSettings({
  group: g,
  busy,
  save,
}: PolicyProps & { group: WhatsAppConnection["groups"][number] }) {
  const prefix = useId();
  const [sender, setSender] = useState(g.sender ?? "");
  const [rules, setRules] = useState(
    g.routines.map((r) => r.kind + " | " + r.summary).join("\n"),
  );
  return (
    <details className="w-full">
      <summary className="cursor-pointer text-primary">
        Rutinitas Assisted ({g.routines.length})
      </summary>
      <form
        className="mt-3 grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const routines = rules
            .split("\n")
            .filter((line) => line.trim())
            .map((line) => {
              const [kind = "", ...summary] = line.split("|");
              return { kind: kind.trim(), summary: summary.join("|").trim() };
            });
          save({
            action: "routines",
            group_id: g.group_id,
            project_id: g.project_id,
            owner_id: g.owner_id,
            sender: sender.trim(),
            routines,
          });
        }}
      >
        <label htmlFor={`${prefix}-sender`}>
          Pengirim terverifikasi untuk pemilik project ({g.owner_id})
          <Input
            id={`${prefix}-sender`}
            required={!!rules.trim()}
            maxLength={120}
            value={sender}
            onChange={(e) => setSender(e.target.value)}
            placeholder="Identitas persis pengirim"
          />
        </label>
        {g.routine_owner && g.routine_owner !== g.owner_id && (
          <p>
            Pemilik berubah. Periksa kembali identitas pengirim sebelum
            menyimpan.
          </p>
        )}
        <label htmlFor={`${prefix}-rules`}>
          Satu rutinitas per baris Â· activity, update, action atau blocker
          <Textarea
            id={`${prefix}-rules`}
            rows={3}
            value={rules}
            onChange={(e) => setRules(e.target.value)}
            placeholder={"activity | Demo\nupdate | Pengujian berjalan"}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          Cocokkan teks pekerjaan secara persis. Kosongkan daftar untuk mencabut
          izin. Menonaktifkan integrasi juga menghapus izin rutin.
        </p>
        <Button
          size="sm"
          variant="outline"
          className="justify-self-start"
          disabled={busy || !g.owner_id}
        >
          Simpan izin rutinitas
        </Button>
      </form>
    </details>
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

function ImportMessages({
  live,
  tenant,
  options,
  disabled,
}: {
  tenant: string;
  options: Record<string, string>;
  live: boolean;
  disabled: boolean;
}) {
  const [group, setGroup] = useState("");
  const [raw, setRaw] = useState("");
  const [approved, setApproved] = useState(false);
  const id = useId();
  const client = useQueryClient();
  const upload = useMutation({
    mutationFn: () => {
      let messages: unknown;
      try {
        messages = JSON.parse(raw);
      } catch {
        throw new Error("Masukkan array JSON yang valid.");
      }
      const parsed = whatsappMessages.safeParse(messages);
      if (!parsed.success)
        throw new Error(
          "Gunakan 1â€“100 pesan dengan id, sender, body, dan occurred_at dalam milidetik.",
        );
      if (!approved || !options[group])
        throw new Error("Periksa izin dan tujuan grup.");
      return unwrap(
        api.api.intelligence.whatsapp.import({
          json: {
            tenant_id: tenant,
            group_id: group,
            approved: true,
            messages: parsed.data,
          },
        }),
      );
    },
    onSuccess: async ({ accepted, replayed, stale, corrected, withdrawn }) => {
      setRaw("");
      setApproved(false);
      toast.success(
        `${accepted} diterima, termasuk ${corrected} koreksi dan ${withdrawn} penarikan. ${replayed} duplikat, ${stale} revisi lama.`,
      );
      await client.invalidateQueries({ queryKey: queryKeys.intelligence.all });
    },
    onError: toastApiError,
  });
  return (
    <details>
      <summary className="cursor-pointer font-medium text-primary">
        Impor percakapan atau pesan simulasi
      </summary>
      <div className="mt-3 grid min-w-0 gap-3">
        <p className="text-muted-foreground text-xs">
          Untuk koreksi, gunakan id yang sama dan naikkan revision. Untuk
          menarik pesan, kirim id, occurred_at, revision yang lebih tinggi dan
          withdrawn bernilai true.
        </p>
        <UpdateSelect
          options={options}
          label="Grup tujuan"
          value={options[group] ? group : ""}
          onChange={(value) => {
            setGroup(value);
            setApproved(false);
          }}
        />
        <p className="text-muted-foreground">
          Tempel array berisi 1â€“100 pesan. Setiap pesan memuat id, sender,
          body, dan occurred_at (epoch milidetik). Pesan simulasi juga masuk ke
          antrean project.
        </p>
        {import.meta.env.DEV && !live && (
          <Button
            size="sm"
            variant="outline"
            className="justify-self-start"
            disabled={!!raw || upload.isPending}
            onClick={() => {
              setRaw(sample());
              setApproved(false);
            }}
          >
            Isi contoh simulasi
          </Button>
        )}
        <p className="text-muted-foreground">
          Untuk ekspor teks, tempel cuplikan satu grup dengan format DD/MM/YYYY,
          HH:mm - Nama: Pesan (WIB). Konversi di perangkat ini, lalu periksa
          JSON dan hapus pesan yang tidak relevan sebelum memberi izin.
        </p>
        <Button
          size="sm"
          variant="outline"
          className="justify-self-start"
          disabled={!raw.trim() || upload.isPending}
          onClick={async () => {
            try {
              const messages = await parseWhatsAppExport(raw);
              setApproved(false);
              setRaw(JSON.stringify(messages, null, 2));
            } catch (error) {
              toast.error(
                error instanceof Error ? error.message : "Ekspor tidak valid.",
              );
            }
          }}
        >
          Konversi teks ke JSON
        </Button>
        <Textarea
          aria-label="Ekspor pesan JSON atau teks"
          value={raw}
          rows={6}
          disabled={upload.isPending}
          onChange={(e) => {
            setRaw(e.target.value);
            setApproved(false);
          }}
        />
        <label htmlFor={id} className="flex items-start gap-2">
          <Checkbox
            id={id}
            checked={approved}
            onCheckedChange={(v) => setApproved(v === true)}
          />
          Saya memiliki izin memproses pesan ini untuk project yang dipilih.
        </label>
        <Button
          className="justify-self-start"
          disabled={
            disabled ||
            upload.isPending ||
            !approved ||
            !raw.trim() ||
            !options[group]
          }
          onClick={() => upload.mutate()}
        >
          Impor untuk ditinjau
        </Button>
      </div>
    </details>
  );
}
