import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { api, type SmtpView } from "@/lib/api";
import { ApiError, errorMessage, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { ConfirmDialog } from "./confirm-dialog";
import { FormField } from "./form-field";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Input } from "./ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";

type Action = "save" | "disable" | "test" | "send";

function initialFields(config: SmtpView) {
  const mailbox = /^(.*?)\s*<([^<>]+)>$/.exec(config.from.trim());
  return {
    host: config.host,
    port: String(config.port || 587),
    security:
      config.security === "tls" ? ("tls" as const) : ("starttls" as const),
    username: config.username,
    password: "",
    name: mailbox?.[1] ?? "",
    address: mailbox?.[2] ?? config.from,
  };
}

export function SmtpSettings({
  config,
  email,
  back,
  reload,
  result,
  setResult,
}: {
  config: SmtpView;
  email: string;
  back: () => void;
  reload: () => void;
  result: string;
  setResult: (message: string) => void;
}) {
  const client = useQueryClient();
  const [fields, setFields] = useState(() => initialFields(config));
  const [changing, setChanging] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState<Action | null>(null);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);

  const locked = config.source === "server";
  const { host, port, security, username, password, name, address } = fields;
  const keep =
    config.hasPassword &&
    host.trim() === config.host &&
    Number(port) === config.port &&
    security === config.security &&
    username.trim() === config.username;
  const masked = locked ? config.hasPassword : keep && !changing;
  const update = (changes: Partial<typeof fields>) => {
    const connectionChanged =
      "host" in changes ||
      "port" in changes ||
      "security" in changes ||
      "username" in changes;
    setFields({
      ...fields,
      ...changes,
      ...(connectionChanged ? { password: "" } : {}),
    });
    if (!conflict) setError("");
    setResult("");
  };
  async function execute(action: Action) {
    if (pending || (locked && (action === "save" || action === "disable")))
      return;
    setPending(action);
    setError("");
    setResult("");
    const draft = {
      enabled: true as const,
      host: host.trim(),
      port: Number(port),
      security,
      username: username.trim(),
      ...(!masked && username.trim() ? { password } : {}),
      from: name.trim() ? `${name.trim()} <${address.trim()}>` : address.trim(),
      revision: config.revision,
    };
    try {
      if (action === "send") {
        await unwrap(api.api.automation["test-email"].$post());
        setResult("Email percobaan dikirim ke alamat email Anda.");
      } else if (action === "test") {
        await unwrap(
          api.api.automation.smtp.test({ json: locked ? {} : draft }),
        );
        const time = new Date().toLocaleTimeString("id-ID", {
          timeZone: "Asia/Jakarta",
          hour: "2-digit",
          minute: "2-digit",
        });
        setResult(`Uji koneksi berhasil pukul ${time} WIB.`);
      } else {
        const saved = await unwrap(
          api.api.automation.smtp.$post({
            json:
              action === "disable"
                ? { enabled: false, revision: config.revision }
                : draft,
          }),
        );
        setResult(
          saved.enabled
            ? "Pengaturan email disimpan."
            : "Pengiriman email dinonaktifkan.",
        );
        client.setQueryData(queryKeys.smtp, saved);
        void client.invalidateQueries({ queryKey: queryKeys.automation });
        void client.invalidateQueries({
          queryKey: queryKeys.notifications.preferences,
        });
      }
    } catch (e) {
      setError(errorMessage(e));
      setConflict(e instanceof ApiError && e.status === 409);
    } finally {
      setConfirm(false);
      setPending(null);
    }
  }
  return (
    <Card className="w-full min-w-0 px-(--panel-space) text-sm">
      <header className="space-y-2">
        <Button
          type="button"
          className="h-auto p-0 has-[>svg]:px-0"
          variant="link"
          onClick={back}
          disabled={!!pending}
        >
          <ArrowLeft aria-hidden />
          Integrasi
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-lg">Email (SMTP)</h2>
          <SmtpStatus config={config} />
        </div>
        <p className="text-muted-foreground text-xs">
          {locked
            ? "Pengaturan email dikelola di server. Hubungi pengelola server untuk mengubahnya."
            : config.enabled
              ? "Pengaturan aktif tetap digunakan sampai perubahan disimpan."
              : "Simpan pengaturan untuk mengaktifkan pengiriman email."}
        </p>
      </header>
      <form
        className="grid min-w-0 gap-5"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          void execute(
            submitter?.getAttribute("value") === "test" ? "test" : "save",
          );
        }}
      >
        <fieldset
          disabled={!!pending || locked}
          className="grid min-w-0 gap-4 md:grid-cols-2"
        >
          <div className="col-span-full grid min-w-0 gap-4 md:grid-cols-[minmax(0,1.4fr)_6.5rem_minmax(11rem,1fr)]">
            <FormField label="Server SMTP" id="smtp-host">
              <Input
                id="smtp-host"
                required
                placeholder="smtp.example.com"
                value={host}
                onChange={(e) => update({ host: e.target.value })}
              />
            </FormField>
            <FormField label="Port" id="smtp-port">
              <Input
                id="smtp-port"
                type="number"
                min={1}
                max={65535}
                inputMode="numeric"
                required
                value={port}
                onChange={(e) => update({ port: e.target.value })}
              />
            </FormField>
            <FormField label="Keamanan Koneksi" id="smtp-security">
              <Select
                value={locked ? config.security : security}
                disabled={locked || !!pending}
                onValueChange={(value) =>
                  update({ security: value === "tls" ? "tls" : "starttls" })
                }
              >
                <SelectTrigger id="smtp-security" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="starttls">STARTTLS</SelectItem>
                  <SelectItem value="tls">TLS</SelectItem>
                  {locked && (
                    <SelectItem value="none">Tanpa Enkripsi</SelectItem>
                  )}
                </SelectContent>
              </Select>
            </FormField>
          </div>
          <FormField
            label="Nama Pengguna"
            id="smtp-user"
            hint={
              !locked && !username.trim()
                ? "Kosongkan jika server tidak memerlukan autentikasi."
                : undefined
            }
          >
            <Input
              id="smtp-user"
              value={username}
              onChange={(e) => update({ username: e.target.value })}
            />
          </FormField>
          <FormField
            label="Kata Sandi"
            id="smtp-password"
            hint={
              !locked && !keep && config.hasPassword && username.trim()
                ? "Server, port, keamanan, atau nama pengguna berubah. Masukkan kembali kata sandi."
                : undefined
            }
          >
            <div className="relative">
              <Input
                id="smtp-password"
                type="password"
                autoComplete="new-password"
                value={masked ? "" : password}
                readOnly={masked}
                disabled={!username.trim()}
                required={!!username.trim() && !masked}
                placeholder={masked ? "••••••••••" : ""}
                onChange={(e) => update({ password: e.target.value })}
              />
              {!locked && keep && (
                <Button
                  variant="link"
                  type="button"
                  className="absolute right-0 top-0"
                  onClick={() => {
                    setChanging(!changing);
                    update({ password: "" });
                  }}
                >
                  {changing ? "Batal" : "Ganti"}
                </Button>
              )}
            </div>
          </FormField>
          <FormField label="Nama Pengirim" id="smtp-name">
            <Input
              id="smtp-name"
              value={name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </FormField>
          <FormField label="Email Pengirim" id="smtp-address">
            <Input
              id="smtp-address"
              required
              type="email"
              value={address}
              onChange={(e) => update({ address: e.target.value })}
            />
          </FormField>
        </fieldset>
        <div className="grid gap-3 empty:hidden">
          {result && (
            <p role="status" className="text-positive">
              {result}
            </p>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {conflict && (
            <Button type="button" variant="outline" onClick={reload}>
              Muat ulang pengaturan
            </Button>
          )}
          {config.enabled && (
            <p className="text-muted-foreground [overflow-wrap:anywhere]">
              Email percobaan akan dikirim ke {email} menggunakan pengaturan
              aktif.
            </p>
          )}
        </div>
        <div className="flex flex-col flex-wrap gap-3 sm:flex-row sm:justify-end">
          <Button
            type="submit"
            variant="outline"
            value="test"
            disabled={!!pending || conflict}
          >
            {pending === "test" ? "Menguji koneksi…" : "Uji koneksi"}
          </Button>
          {config.enabled && (
            <Button
              type="button"
              variant="outline"
              disabled={!!pending || conflict}
              onClick={() => void execute("send")}
            >
              {pending === "send" ? "Mengirim…" : "Kirim email percobaan"}
            </Button>
          )}
          {!locked && (
            <Button
              type="submit"
              value="save"
              disabled={!!pending || conflict}
              className="sm:ml-auto"
            >
              {pending === "save"
                ? "Menyimpan…"
                : config.enabled
                  ? "Simpan perubahan"
                  : "Simpan dan aktifkan"}
            </Button>
          )}
        </div>
        {!locked && config.enabled && (
          <Button
            type="button"
            variant="link"
            className="justify-self-start px-0 text-destructive"
            disabled={!!pending || conflict}
            onClick={() => setConfirm(true)}
          >
            Nonaktifkan email
          </Button>
        )}
      </form>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Nonaktifkan pengiriman email?"
        description="RADAR akan berhenti mengirim email untuk semua tim. Pengaturan terakhir tetap tersimpan."
        confirmLabel="Nonaktifkan"
        destructive
        pending={pending === "disable"}
        onConfirm={() => void execute("disable")}
      />
    </Card>
  );
}
export function SmtpStatus({ config }: { config: SmtpView }) {
  return (
    <span
      className={config.enabled ? "text-positive" : "text-muted-foreground"}
    >
      <span
        className="mr-2 inline-block size-2 rounded-full bg-current"
        aria-hidden
      />
      {config.enabled
        ? "Aktif"
        : config.source === "none"
          ? "Belum Diatur"
          : "Nonaktif"}
    </span>
  );
}
