import type {
  ProjectOption,
  WhatsAppAction,
  WhatsAppConnection,
} from "@shared/schemas/intelligence";
import type { TenantRef } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Plus } from "lucide-react";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { updateTime } from "@/lib/intelligence";
import { queryKeys } from "@/lib/query-keys";
import { ConfirmDialog } from "./confirm-dialog";
import { InboxAvatar, InboxPanel, InboxStatus, InboxToolbar } from "./inbox-ui";
import { ProjectSelect } from "./project-select";
import { QueryError } from "./query-error";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Skeleton } from "./ui/skeleton";
import { Textarea } from "./ui/textarea";
import { UpdateSelect } from "./update-editor";
import { ImportMessages } from "./whatsapp-import";

const statusNames = {
  enabled: "Aktif",
  disabled: "Nonaktif",
  disconnected: "Terputus",
};
const sensitive = {
  disconnect: {
    title: "Putuskan koneksi",
    description: "Pemrosesan berhenti dan semua izin grup TPS dan PS dicabut.",
  },
  purge: {
    title: "Hapus bukti WhatsApp",
    description:
      "Isi pesan, pengirim, hasil ekstraksi, dan usulan yang belum diterapkan untuk semua tim terpilih dihapus. Data operasional yang disetujui dan ID pesan tetap tersimpan.",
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
      <InboxToolbar
        title="WhatsApp organisasi"
        count={connections.length}
        description={
          !available
            ? "Integrasi tidak tersedia."
            : live
              ? "WAHA dikonfigurasi."
              : "Impor manual. Koneksi langsung WAHA tidak aktif."
        }
        busy={health.isFetching || projects.isFetching}
        onRefresh={() => {
          void health.refetch();
          void projects.refetch();
        }}
      />
      {!connections.length && <p>Tidak ada tim terpilih.</p>}
      {connections.map((c, index) => (
        <Connection
          key={c.tenant_id}
          connection={c}
          initiallyOpen={index === 0}
          name={
            connections.length === 1
              ? "TPS dan PS"
              : (tenants.find((t) => t.id === c.tenant_id)?.name ?? c.tenant_id)
          }
          available={available}
          live={live}
          projects={canonicalProjects(
            projects.data.projects,
            connections.length === 1 ? undefined : c.tenant_id,
          )}
        />
      ))}
    </div>
  );
}

// One option per canonical project. Prefer its origin when visible.
function canonicalProjects(rows: ProjectOption[], tenant?: string) {
  const unique = new Map<string, ProjectOption>();
  for (const row of rows) {
    if (tenant && row.tenant_id !== tenant) continue;
    const prev = unique.get(row.id);
    const preferred = !prev || row.origin ? row : prev;
    unique.set(row.id, {
      ...preferred,
      products: [...(prev?.products ?? []), ...(row.products ?? [])],
    });
  }
  return [...unique.values()];
}

function suggestProject(projects: ProjectOption[], title: string) {
  const words = (v: string) =>
    " " +
    v
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim() +
    " ";
  const text = words(title);
  const mentions = (v: string) =>
    words(v).trim().length > 1 && text.includes(words(v));
  const customers = projects.filter((p) => p.customer && mentions(p.customer));
  const matches =
    customers.length > 1
      ? customers.filter((p) => p.products?.some(mentions))
      : customers;
  return matches.length === 1 ? (matches[0]?.id ?? "") : "";
}

function Connection({
  initiallyOpen,
  connection: c,
  name,
  available,
  live,
  projects,
}: {
  initiallyOpen: boolean;
  connection: WhatsAppConnection;
  name: string;
  available: boolean;
  live: boolean;
  projects: ProjectOption[];
}) {
  const client = useQueryClient();
  const groupId = useId();
  const groupField = useRef<HTMLInputElement>(null);
  const [group, setGroup] = useState("");
  const [project, setProject] = useState("");
  const [title, setTitle] = useState("");
  const [confirm, setConfirm] = useState<keyof typeof sensitive | null>(null);
  const enabled = c.status === "enabled";
  const action = useMutation({
    mutationFn: (input: Omit<WhatsAppAction, "tenant_id">) =>
      unwrap(
        api.api.intelligence.whatsapp.$post({
          json: {
            ...input,
            tenant_id:
              c.groups.find((g) => g.group_id === input.group_id)?.tenant_id ??
              projects.find((p) => p.id === input.project_id)?.tenant_id ??
              c.tenant_id,
          },
        }),
      ),
    onSuccess: async (_, input) => {
      setConfirm(null);
      if (input.action === "map") {
        setGroup("");
        setProject("");
        setTitle("");
        setAdding(false);
      }
      await client.invalidateQueries({ queryKey: queryKeys.intelligence.all });
      toast.success("Pengaturan WhatsApp diperbarui.");
    },
    onError: toastApiError,
  });
  const busy = action.isPending;
  const [settings, setSettings] = useState(false);
  const [showGroups, setShowGroups] = useState(initiallyOpen);
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState("");
  const active = enabled && available;
  const labels = new Map(projects.map((p) => [p.id, p.label]));
  const destinations = c.groups
    .filter((g) => g.enabled)
    .map((g) => ({
      id: g.group_id,
      tenantId: g.tenant_id,
      projectId: g.project_id,
      label: labels.get(g.project_id) ?? "Project tidak tersedia",
    }));
  const toggleSettings = (
    <Button
      variant="outline"
      aria-expanded={settings}
      onClick={() => setSettings(!settings)}
    >
      Pengaturan
    </Button>
  );
  return (
    <section aria-label={name} className="min-w-0">
      <InboxPanel>
        <div className="grid min-w-0 gap-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <InboxAvatar name={name} />
              <div className="grid min-w-0 gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-base">{name}</h3>
                  <InboxStatus tone={active ? "positive" : "neutral"}>
                    {available ? statusNames[c.status] : "Tidak tersedia"}
                  </InboxStatus>
                </div>
                <span className="text-muted-foreground text-xs">
                  {active
                    ? (c.mode === "assisted"
                        ? "Rutinitas otomatis"
                        : "Tinjau semua") + " · "
                    : ""}
                  Pesan terakhir {updateTime(c.last_event_at)}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {toggleSettings}
              {!enabled ? (
                <Button
                  disabled={busy || !available}
                  onClick={() => action.mutate({ action: "enable" })}
                >
                  Aktifkan
                </Button>
              ) : (
                active &&
                destinations.length > 0 && (
                  <ImportMessages
                    tenant={c.tenant_id}
                    name={name}
                    live={live}
                    destinations={destinations}
                    disabled={busy}
                  />
                )
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-3 text-muted-foreground">
            <Button
              variant="link"
              size="sm"
              className="mr-auto px-0 dark:text-blue-200"
              aria-expanded={showGroups}
              onClick={() => setShowGroups(!showGroups)}
            >
              <ChevronRight className={showGroups ? "rotate-90" : ""} />
              Grup WhatsApp ({c.groups.length})
            </Button>
            <p>
              Dalam antrean{" "}
              <strong className="ml-1 text-foreground">{c.queued} pesan</strong>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              Gagal{" "}
              <strong
                className={c.failed ? "text-destructive" : "text-foreground"}
              >
                {c.failed} pesan
              </strong>
              {c.failed > 0 && (
                <Button
                  variant="link"
                  size="sm"
                  disabled={busy || !active}
                  onClick={() => action.mutate({ action: "retry" })}
                >
                  Proses ulang
                </Button>
              )}
            </div>
          </div>
          {c.gateway_state && (
            <p className="text-muted-foreground">
              Status terakhir WAHA · {c.gateway_state} ·{" "}
              {updateTime(c.gateway_at)}
            </p>
          )}
          {(c.last_error || c.gap_since) && (
            <div role="alert" className="rounded-xl bg-destructive/10 p-3">
              {c.gap_since && (
                <p>
                  Kemungkinan pesan terlewat sejak {updateTime(c.gap_since)}.
                </p>
              )}
              {c.last_error && <p>{c.last_error}</p>}
            </div>
          )}
          <div hidden={!settings}>
            {active && (
              <ProcessingSettings
                key={[c.mode, c.interval_minutes, c.window_minutes].join(":")}
                connection={c}
                busy={busy}
                save={(input) => action.mutate(input)}
              />
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {enabled && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => action.mutate({ action: "disable" })}
                >
                  Nonaktifkan
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={busy || c.status === "disconnected"}
                onClick={() => setConfirm("disconnect")}
              >
                Putuskan
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                disabled={busy}
                onClick={() => setConfirm("purge")}
              >
                Hapus bukti WhatsApp
              </Button>
            </div>
          </div>
        </div>
        <div hidden={!showGroups} className="min-w-0 border-t pb-1">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <h4 className="font-semibold">Grup {name}</h4>
            <Button
              variant="outline"
              size="sm"
              disabled={!active || busy}
              aria-expanded={adding}
              onClick={() => {
                setAdding(!adding);
                setGroup("");
                setProject("");
                setTitle("");
              }}
            >
              {adding ? (
                "Batal"
              ) : (
                <>
                  <Plus />
                  Tambah grup
                </>
              )}
            </Button>
          </div>
          {!adding && !destinations.length && (
            <p className="px-4 pb-4 text-muted-foreground sm:px-5">
              {active
                ? "Tambahkan satu grup untuk mulai mengimpor pesan."
                : "Aktifkan integrasi untuk mengimpor pesan."}
            </p>
          )}
          {adding && active && (
            <form
              className="mx-4 mb-4 grid min-w-0 items-end gap-3 rounded-2xl bg-muted/50 p-4 sm:mx-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                if (group.trim() && project && !busy && active)
                  action.mutate({
                    action: "map",
                    group_id: group.trim(),
                    project_id: project,
                  });
              }}
            >
              <p className="lg:col-span-3">
                Hubungkan hanya grup yang telah menyetujui pemrosesan pesan
                untuk project ini.
              </p>
              <label
                htmlFor={`${groupId}-title`}
                className="grid min-w-0 gap-1 lg:col-span-3"
              >
                Nama grup atau konteks project (opsional)
                <Input
                  id={`${groupId}-title`}
                  value={title}
                  maxLength={250}
                  placeholder="Nama customer dan produk"
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setProject(suggestProject(projects, e.target.value));
                  }}
                />
              </label>
              <label htmlFor={groupId} className="grid min-w-0 gap-1">
                ID grup WhatsApp
                <Input
                  ref={groupField}
                  id={groupId}
                  required
                  maxLength={100}
                  pattern="[a-zA-Z0-9_\-]+@g[.]us"
                  placeholder="120363…@g.us"
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                />
              </label>
              <div className="grid min-w-0 gap-1">
                Project tujuan
                <ProjectSelect
                  label="Project untuk grup"
                  projects={projects}
                  value={project}
                  onChange={setProject}
                />
              </div>
              <Button
                type="submit"
                disabled={busy || !group.trim().endsWith("@g.us") || !project}
              >
                Izinkan grup
              </Button>
            </form>
          )}
          {c.groups.length > 0 && (
            <div className="hidden bg-muted/40 px-5 py-2 text-xs font-semibold text-muted-foreground md:grid md:grid-cols-[1.15fr_1fr_9rem_6rem] md:gap-4">
              <span>Project tujuan</span>
              <span>ID grup</span>
              <span>Izin pemrosesan</span>
            </div>
          )}
          <ul className="divide-y px-4 sm:px-5">
            {c.groups.map((g) => {
              const label =
                labels.get(g.project_id) ?? "Project tidak tersedia";
              const open = expanded === g.group_id;
              return (
                <li key={g.group_id} className="py-3">
                  <div className="grid grid-cols-[1fr_auto] items-center gap-2 md:grid-cols-[1.15fr_1fr_9rem_6rem] md:gap-4">
                    <div className="col-span-2 flex min-w-0 items-center gap-3 font-semibold text-base md:col-span-1">
                      <InboxAvatar name={label} /> {label}
                    </div>
                    <span className="col-span-2 min-w-0 text-muted-foreground md:col-span-1">
                      {g.group_id}
                    </span>
                    <InboxStatus tone={g.enabled ? "positive" : "neutral"}>
                      <span className="sr-only">Izin pemrosesan </span>
                      {g.enabled ? "Aktif" : "Nonaktif"}
                    </InboxStatus>
                    <Button
                      className="justify-self-end px-1 dark:text-violet-300"
                      variant="link"
                      aria-expanded={open}
                      onClick={() => setExpanded(open ? "" : g.group_id)}
                    >
                      Kelola{" "}
                      <ChevronRight className={open ? "rotate-90" : ""} />
                    </Button>
                  </div>
                  <div
                    hidden={!open}
                    className="mt-3 rounded-xl bg-muted/40 p-4"
                  >
                    {g.enabled && active && (
                      <RoutineSettings
                        key={JSON.stringify(g)}
                        group={g}
                        busy={busy}
                        save={(input) => action.mutate(input)}
                      />
                    )}
                    {g.enabled ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="mt-2 text-destructive"
                        disabled={busy}
                        onClick={() =>
                          action.mutate({
                            action: "unmap",
                            group_id: g.group_id,
                          })
                        }
                      >
                        Cabut izin
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        disabled={!active || busy}
                        onClick={() => {
                          setGroup(g.group_id);
                          setProject(
                            labels.has(g.project_id) ? g.project_id : "",
                          );
                          setAdding(true);
                          requestAnimationFrame(() =>
                            groupField.current?.focus(),
                          );
                          setExpanded("");
                        }}
                      >
                        Atur ulang izin
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </InboxPanel>
      {confirm && (
        <ConfirmDialog
          open
          destructive
          title={`${sensitive[confirm].title} · ${name}?`}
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
            options={{ shadow: "Tinjau semua", assisted: "Rutinitas otomatis" }}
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
        Setujui satu draf sejak aktivasi terakhir sebelum mengaktifkan
        pencatatan otomatis. Hanya rutinitas yang disetujui dicatat untuk
        pengirim dan pemilik project yang cocok. Perubahan komitmen dan funnel
        selalu ditinjau.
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
    g.routines.map((r) => `${r.kind} | ${r.summary}`).join("\n"),
  );
  return (
    <details className="w-full">
      <summary className="cursor-pointer text-primary">
        Rutinitas otomatis ({g.routines.length})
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
          Satu rutinitas per baris · activity, update, action atau blocker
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
