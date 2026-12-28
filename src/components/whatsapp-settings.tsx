import type {
  GatewayView,
  ProjectOption,
  WhatsAppAction,
  WhatsAppConnection,
} from "@shared/schemas/intelligence";
import type { TenantRef } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Inbox, Plus, Settings2, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { IconAction } from "@/components/icon-action";
import { Disclosure, DisclosureChevron } from "@/components/ui/disclosure";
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
export function WhatsAppSettings({
  tenants,
  inbox = false,
}: {
  tenants: TenantRef[];
  inbox?: boolean;
}) {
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
  const { available, live, managed, connections } = health.data;
  return (
    <div className="grid min-w-0 gap-4 text-sm">
      <InboxToolbar
        title={inbox ? "Impor pesan WhatsApp" : "WhatsApp Organisasi"}
        count={connections.length}
        description={
          inbox
            ? "Pilih pesan dari grup yang sudah dipetakan."
            : managed
              ? "Satu akun untuk TPS dan PS. RADAR hanya memproses grup yang diizinkan."
              : !available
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
          inbox={inbox}
          initiallyOpen={!inbox && index === 0}
          name={
            connections.length === 1
              ? "TPS dan PS"
              : (tenants.find((t) => t.id === c.tenant_id)?.name ?? c.tenant_id)
          }
          available={available}
          live={live}
          managed={!!managed}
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
  inbox,
  initiallyOpen,
  connection: c,
  name,
  available,
  live,
  managed,
  projects,
}: {
  inbox: boolean;
  initiallyOpen: boolean;
  connection: WhatsAppConnection;
  name: string;
  available: boolean;
  live: boolean;
  managed: boolean;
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
  const sessionKey = [...queryKeys.intelligence.whatsapp, "session"];
  const session = useQuery({
    queryKey: sessionKey,
    enabled: managed,
    queryFn: () =>
      unwrap(
        api.api.intelligence.whatsapp.gateway({ json: { action: "status" } }),
      ),
    gcTime: 0,
    retry: false,
    refetchInterval: (q) =>
      ["STARTING", "SCAN_QR_CODE"].includes(q.state.data?.status ?? "")
        ? 3500
        : 20000,
  });
  const gateway = session.isError ? undefined : session.data;
  const connect = useMutation({
    mutationFn: () =>
      unwrap(
        api.api.intelligence.whatsapp.gateway({ json: { action: "connect" } }),
      ),
    gcTime: 0,
    onSuccess: (data) => {
      client.setQueryData(sessionKey, data);
    },
    onError: toastApiError,
  });
  const connected = !!gateway?.account && !gateway.mismatch;
  const ready = !managed || (connected && gateway?.linked);
  const catalog = useQuery({
    queryKey: [...sessionKey, "groups", gateway?.account],
    enabled: !!(managed && ready && enabled),
    queryFn: () =>
      unwrap(
        api.api.intelligence.whatsapp.gateway({
          json: { action: "groups", account: gateway?.account },
        }),
      ),
    gcTime: 0,
    retry: false,
  });
  const groups = catalog.data?.groups ?? [];
  const action = useMutation({
    mutationFn: (input: Omit<WhatsAppAction, "tenant_id">) =>
      unwrap(
        api.api.intelligence.whatsapp.$post({
          json: {
            ...input,
            account: managed ? gateway?.account : undefined,
            tenant_id:
              c.groups.find((g) => g.group_id === input.group_id)?.tenant_id ??
              projects.find((p) => p.id === input.project_id)?.tenant_id ??
              c.tenant_id,
          },
        }),
      ),
    onSuccess: async (_, input) => {
      setConfirm(null);
      if (managed && input.action === "enable") {
        setShowGroups(true);
        setAdding(!c.groups.some((g) => g.enabled));
      }
      if (input.action === "map" || input.action === "disconnect") {
        setGroup("");
        setProject("");
        setTitle("");
        setAdding(false);
      }
      await client.invalidateQueries({ queryKey: queryKeys.intelligence.all });
      toast.success("Pengaturan WhatsApp diperbarui.");
    },
    onError: (error) => {
      toastApiError(error);
      void client.invalidateQueries({
        queryKey: queryKeys.intelligence.whatsapp,
      });
    },
  });
  const busy = action.isPending || connect.isPending;
  const [settings, setSettings] = useState(false);
  const [showGroups, setShowGroups] = useState(initiallyOpen);
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState("");
  const active = !!(enabled && available && ready);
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
    <IconAction
      label="Pengaturan WhatsApp"
      variant="outline"
      aria-expanded={settings}
      onClick={() => setSettings(!settings)}
    >
      <Settings2 />
    </IconAction>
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
                    {managed && !ready
                      ? "Perangkat belum terhubung"
                      : available
                        ? active && !live && !managed
                          ? "Impor manual aktif"
                          : statusNames[c.status]
                        : "Tidak tersedia"}
                  </InboxStatus>
                </div>
                <span className="text-muted-foreground text-xs">
                  {active && (
                    <span className="mr-3">
                      {c.mode === "assisted"
                        ? "Rutinitas Otomatis"
                        : "Tinjau semua"}
                    </span>
                  )}
                  <span className="inline-block">
                    Pesan terakhir {updateTime(c.last_event_at)}
                  </span>
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {inbox ? (
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="order-last"
                >
                  <Link
                    to="/settings"
                    aria-label="Pengaturan WhatsApp"
                    search={{ tab: "whatsapp" }}
                  >
                    <Settings2 />
                    Pengaturan
                  </Link>
                </Button>
              ) : (
                toggleSettings
              )}
              {!enabled ? (
                !inbox &&
                !managed && (
                  <Button
                    disabled={busy || !available}
                    onClick={() => action.mutate({ action: "enable" })}
                  >
                    Aktifkan
                  </Button>
                )
              ) : !inbox ? (
                <IconAction asChild variant="outline" label="Buka Update Inbox">
                  <Link to="/google-import" search={{ tab: "whatsapp" }}>
                    <Inbox />
                  </Link>
                </IconAction>
              ) : (
                inbox &&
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
          {!inbox && managed && (
            <Pairing
              gateway={gateway}
              busy={busy || session.isPending}
              enabled={enabled}
              failed={session.isError}
              refresh={() => void session.refetch()}
              connect={() => connect.mutate()}
              enable={() => action.mutate({ action: "enable" })}
              disconnect={() => setConfirm("disconnect")}
            />
          )}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-3 text-muted-foreground">
            {!inbox && (
              <Button
                variant="link"
                size="sm"
                className="group/disclosure mr-auto min-h-11 px-0 dark:text-link"
                aria-expanded={showGroups}
                onClick={() => setShowGroups(!showGroups)}
              >
                Grup WhatsApp ({c.groups.length})
                <DisclosureChevron />
              </Button>
            )}
            {inbox && active && !destinations.length && (
              <p>
                Petakan grup ke project di Pengaturan WhatsApp untuk mengimpor
                pesan.
              </p>
            )}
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
          {(c.queued > 0 || c.failed > 0) && (
            <p role="status" className="text-sm text-muted-foreground">
              {!active
                ? "Periksa koneksi WhatsApp sebelum melanjutkan pemrosesan pesan."
                : c.failed > 0
                  ? "Pilih Proses ulang untuk mencoba lagi pada pesan yang gagal."
                  : `Pesan dalam antrean diproses setiap ${c.interval_minutes} menit.`}
            </p>
          )}
          {!managed && c.gateway_state && (
            <p className="text-muted-foreground">
              Status WAHA terakhir: {c.gateway_state} (
              {updateTime(c.gateway_at)})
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
          {!inbox && (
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
                  disabled={busy || (!managed && c.status === "disconnected")}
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
          )}
        </div>
        {!inbox && (
          <div hidden={!showGroups} className="min-w-0 border-t pb-1">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
              <h4 className="font-semibold">Grup {name}</h4>
              <IconAction
                variant="outline"
                disabled={!active || busy}
                label={adding ? "Batal" : "Tambah grup"}
                aria-expanded={adding}
                onClick={() => {
                  setAdding(!adding);
                  setGroup("");
                  setProject("");
                  setTitle("");
                }}
              >
                {adding ? <X /> : <Plus />}
              </IconAction>
            </div>
            {!adding && !destinations.length && (
              <p className="px-4 pb-4 text-muted-foreground sm:px-5">
                {active
                  ? "Tambahkan grup dan pilih project tujuan."
                  : "Aktifkan WhatsApp untuk memilih grup."}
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
                {managed ? (
                  <div className="grid min-w-0 gap-1">
                    <div className="flex items-center justify-between">
                      Grup WhatsApp
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        disabled={catalog.isFetching}
                        onClick={() => void catalog.refetch()}
                      >
                        Muat ulang
                      </Button>
                    </div>
                    {catalog.isError ? (
                      <p role="alert">Daftar grup gagal dimuat.</p>
                    ) : catalog.isPending ? (
                      <p role="status">Memuat grup…</p>
                    ) : !groups.length ? (
                      <p>Masukkan akun bot ke grup lalu muat ulang.</p>
                    ) : (
                      <UpdateSelect
                        label="Grup WhatsApp"
                        value={group}
                        placeholder="Pilih grup"
                        options={Object.fromEntries(
                          groups.map((g) => [g.id, g.name]),
                        )}
                        onChange={(id) => {
                          setGroup(id);
                          setProject(
                            suggestProject(
                              projects,
                              groups.find((g) => g.id === id)?.name ?? "",
                            ),
                          );
                        }}
                      />
                    )}
                  </div>
                ) : (
                  <>
                    {" "}
                    <label
                      htmlFor={`${groupId}-title`}
                      className="grid min-w-0 gap-1 lg:col-span-3"
                    >
                      Nama Grup atau Konteks Project (opsional)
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
                      ID Grup WhatsApp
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
                  </>
                )}
                <div className="grid min-w-0 gap-1">
                  Project Tujuan
                  <ProjectSelect
                    label="Project untuk Grup"
                    projects={projects}
                    value={project}
                    onChange={setProject}
                  />
                </div>
                <Button
                  type="submit"
                  disabled={
                    busy ||
                    !group.trim().endsWith("@g.us") ||
                    !project ||
                    (managed && !groups.some((g) => g.id === group))
                  }
                >
                  Izinkan grup
                </Button>
              </form>
            )}
            {c.groups.length > 0 && (
              <div className="hidden bg-muted/40 px-5 py-2 text-xs font-semibold text-muted-foreground md:grid md:grid-cols-[1.15fr_1fr_9rem_6rem] md:gap-4">
                <span>Project Tujuan</span>
                <span>{managed ? "Grup" : "ID Grup"}</span>
                <span>Izin Pemrosesan</span>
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
                        {groups.find((item) => item.id === g.group_id)?.name ??
                          "Grup tanpa nama"}
                      </span>
                      <InboxStatus tone={g.enabled ? "positive" : "neutral"}>
                        <span className="sr-only">Izin Pemrosesan </span>
                        {g.enabled ? "Aktif" : "Nonaktif"}
                      </InboxStatus>
                      <Button
                        className="group/disclosure min-h-11 justify-self-end px-1 dark:text-link"
                        variant="link"
                        aria-expanded={open}
                        onClick={() => setExpanded(open ? "" : g.group_id)}
                      >
                        Kelola
                        <DisclosureChevron />
                      </Button>
                    </div>
                    <div
                      hidden={!open}
                      className="mt-3 rounded-xl bg-muted/40 p-4"
                    >
                      <p className="mb-2 text-sm break-all">
                        ID Grup <code>{g.group_id}</code>
                      </p>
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
        )}
      </InboxPanel>
      {confirm && (
        <ConfirmDialog
          open
          destructive
          title={`${sensitive[confirm].title} untuk ${name}?`}
          description={
            managed && confirm === "disconnect"
              ? "RADAR akan mencabut semua izin grup TPS dan PS dan menghapus sesi perangkat tertaut. Sambungkan ulang dengan kode QR untuk memulai lagi."
              : sensitive[confirm].description
          }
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
          Mode Pemrosesan
          <UpdateSelect
            label="Mode Pemrosesan"
            options={{ shadow: "Tinjau semua", assisted: "Rutinitas Otomatis" }}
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
    <Disclosure
      label={`Rutinitas Otomatis (${g.routines.length})`}
      className="w-full"
    >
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
          Masukkan satu rutinitas per baris. Awali dengan activity, update,
          action, atau blocker, lalu pisahkan teks pekerjaan dengan tanda |.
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
    </Disclosure>
  );
}

function Pairing({
  gateway,
  busy,
  enabled,
  failed,
  refresh,
  connect,
  enable,
  disconnect,
}: {
  gateway?: GatewayView;
  busy: boolean;
  enabled: boolean;
  failed: boolean;
  refresh: () => void;
  connect: () => void;
  enable: () => void;
  disconnect: () => void;
}) {
  const state = gateway?.status;
  if (failed)
    return (
      <div role="alert">
        Layanan WhatsApp belum siap.{" "}
        <Button variant="outline" onClick={refresh}>
          Coba lagi
        </Button>
      </div>
    );
  if (!state) return <p role="status">Memeriksa koneksi…</p>;
  if (gateway?.mismatch)
    return (
      <div role="alert" className="grid justify-items-start gap-2">
        Akun berbeda dari akun sebelumnya. Putuskan koneksi lama sebelum
        mengganti akun dan menyetujui ulang grup.
        <Button disabled={busy} variant="outline" onClick={disconnect}>
          Putuskan koneksi
        </Button>
      </div>
    );
  if (gateway?.account)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status">
          Perangkat terhubung
          {gateway.suffix && ` (nomor berakhiran ${gateway.suffix})`}
        </p>
        {(!enabled || !gateway.linked) && (
          <Button disabled={busy} onClick={enable}>
            Aktifkan WhatsApp
          </Button>
        )}
      </div>
    );
  if (state === "SCAN_QR_CODE")
    return (
      <div className="flex flex-wrap items-center gap-5 border-t pt-4">
        {gateway?.qr ? (
          <img
            width="240"
            height="240"
            className="max-w-full rounded-xl bg-white p-3"
            src={gateway.qr}
            alt="Kode QR untuk menghubungkan WhatsApp organisasi"
          />
        ) : (
          <Skeleton className="size-60" />
        )}
        <div className="grid max-w-sm justify-items-start gap-2">
          <h4 className="font-semibold">Pindai dengan ponsel bot</h4>
          <p>
            Buka WhatsApp, pilih Perangkat tertaut, lalu Tautkan perangkat.
            Arahkan kamera ke kode ini.
          </p>
          <p className="text-muted-foreground">
            Kode diperbarui otomatis. Jangan bagikan kode ini.
          </p>
          <Button variant="outline" disabled={busy} onClick={refresh}>
            Perbarui kode
          </Button>
        </div>
      </div>
    );
  if (state.startsWith("PASSKEY_"))
    return <p role="status">Lanjutkan verifikasi WhatsApp di ponsel bot.</p>;
  if (state === "STARTING" || state === "WORKING")
    return <p role="status">Menyiapkan koneksi WhatsApp…</p>;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
      <p>Siapkan ponsel dengan akun WhatsApp khusus organisasi.</p>
      <Button disabled={busy} onClick={connect}>
        {state === "ABSENT" ? "Hubungkan WhatsApp" : "Hubungkan ulang"}
      </Button>
    </div>
  );
}
