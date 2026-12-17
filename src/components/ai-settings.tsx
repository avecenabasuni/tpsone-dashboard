// Settings > AI (admin saja): model OpenRouter, ZDR, batas harian, dan biaya
// per orang bulan berjalan. Penegakan tetap di server (`canManageSettings`).
import {
  AI_DAILY_LIMIT_MAX,
  AI_DAILY_LIMIT_MIN,
} from "@shared/schemas/settings";
import type { SettingsView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, ChevronsUpDown } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { aiProvidersQueryOptions } from "@/lib/ai-providers";
import { api } from "@/lib/api";
import { errorMessage, toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { settingsQueryOptions } from "@/lib/settings";
import { cn } from "@/lib/utils";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
const integer = new Intl.NumberFormat("id-ID");

function isFullSettings(value: unknown): value is SettingsView {
  return typeof value === "object" && value !== null && "ai_model" in value;
}

/**
 * Bila admin mengaktifkan provider di menu API, model OpenRouter di bawah
 * tidak dipakai Asisten AI. Batas harian tetap berlaku untuk semua provider.
 */
function ActiveProviderNote() {
  const { data } = useQuery(aiProvidersQueryOptions);
  const active = data?.providers.find((p) => p.id === data.active_id);
  if (!active) return null;
  return (
    <p className="max-w-xl rounded-xl bg-raised p-4 text-sm">
      Asisten AI sedang memakai provider <strong>{active.name}</strong> (model{" "}
      {active.model}) dari menu{" "}
      <Link to="/api-providers" className="underline underline-offset-4">
        API
      </Link>
      . Model OpenRouter di bawah baru dipakai lagi bila provider bawaan
      dipilih. Batas harian tetap berlaku.
    </p>
  );
}

export function AiSettings() {
  const queryClient = useQueryClient();
  const settings = useQuery(settingsQueryOptions);
  const [model, setModel] = useState<string | null>(null);
  const [zdr, setZdr] = useState(false);
  const [limit, setLimit] = useState("50");

  const current = isFullSettings(settings.data) ? settings.data : null;
  useEffect(() => {
    if (current) {
      setModel(current.ai_model);
      setZdr(current.ai_zdr_only);
      setLimit(String(current.ai_daily_limit));
    }
  }, [current]);

  const limitNumber = Number(limit);
  const limitValid =
    Number.isInteger(limitNumber) &&
    limitNumber >= AI_DAILY_LIMIT_MIN &&
    limitNumber <= AI_DAILY_LIMIT_MAX;
  const dirty =
    current !== null &&
    (model !== current.ai_model ||
      zdr !== current.ai_zdr_only ||
      limitNumber !== current.ai_daily_limit);

  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.api.settings.$patch({
          json: {
            ai_model: model,
            ai_zdr_only: zdr,
            ai_daily_limit: limitNumber,
          },
        }),
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKeys.settings.all, saved);
      toast.success("Settings AI disimpan.");
    },
    onError: toastApiError,
  });

  if (settings.isPending) {
    return <Skeleton className="h-60 max-w-xl" />;
  }
  if (settings.isError) {
    return (
      <QueryError
        error={settings.error}
        onRetry={() => void settings.refetch()}
      />
    );
  }
  if (!current) {
    return (
      <p className="text-muted-foreground text-sm">
        Hanya admin yang bisa mengatur AI.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <ActiveProviderNote />
      <form
        className="flex max-w-xl flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (limitValid) save.mutate();
        }}
      >
        <div className="flex flex-col gap-1">
          <span className="font-medium text-sm">Model AI</span>
          <ModelCombobox value={model} onChange={setModel} />
          <p className="text-muted-foreground text-xs">
            Hanya model OpenRouter yang mendukung tool calling. Perubahan
            langsung berlaku tanpa deploy ulang.
          </p>
        </div>
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <label className="font-medium text-sm" htmlFor="ai-zdr">
              Hanya endpoint Zero Data Retention
            </label>
            <p className="text-muted-foreground text-xs">
              Penyedia model tidak menyimpan prompt. Pilihan model bisa
              berkurang. Data collection selalu ditolak.
            </p>
          </div>
          <Switch id="ai-zdr" checked={zdr} onCheckedChange={setZdr} />
        </div>
        <div className="flex flex-col gap-1">
          <label className="font-medium text-sm" htmlFor="ai-limit">
            Batas pesan per orang per hari
          </label>
          <Input
            id="ai-limit"
            type="number"
            inputMode="numeric"
            min={AI_DAILY_LIMIT_MIN}
            max={AI_DAILY_LIMIT_MAX}
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
            className="max-w-40"
            aria-invalid={!limitValid || undefined}
          />
          {!limitValid ? (
            <p className="text-destructive text-xs">
              Batas harian harus {AI_DAILY_LIMIT_MIN} sampai{" "}
              {AI_DAILY_LIMIT_MAX}.
            </p>
          ) : null}
        </div>
        <div>
          <Button
            type="submit"
            disabled={!dirty || !limitValid || save.isPending}
          >
            Simpan settings AI
          </Button>
        </div>
      </form>
      <AiUsageTable />
    </div>
  );
}

function ModelCombobox({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (next: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const models = useQuery({
    queryKey: queryKeys.ai.models,
    queryFn: () => unwrap(api.api.settings["ai-models"].$get()),
    enabled: open,
    staleTime: 60 * 60 * 1000,
  });

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between border-input font-normal hover:border-input"
        >
          <span className={cn("truncate", !value && "text-muted-foreground")}>
            {value ?? "Belum dipilih"}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) min-w-80 p-0"
        align="start"
      >
        <Command>
          <CommandInput placeholder="Cari model..." />
          <CommandList>
            {models.isPending ? (
              <div className="p-3 text-muted-foreground text-sm">
                Memuat daftar model...
              </div>
            ) : models.isError ? (
              <div className="p-3 text-destructive text-sm">
                {errorMessage(models.error)}
              </div>
            ) : (
              <>
                <CommandEmpty>Model tidak ditemukan.</CommandEmpty>
                {models.data.map((option) => (
                  <CommandItem
                    key={option.id}
                    value={`${option.name} ${option.id}`}
                    onSelect={() => {
                      onChange(option.id);
                      setOpen(false);
                    }}
                    className="flex items-start gap-2"
                  >
                    <Check
                      className={cn(
                        "mt-0.5 size-4 shrink-0",
                        value === option.id ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate">{option.name}</span>
                      <span className="truncate text-muted-foreground text-xs">
                        {option.id} · {integer.format(option.context_length)}{" "}
                        token · in {usd.format(option.prompt_usd_per_mtok)} /
                        out {usd.format(option.completion_usd_per_mtok)} per 1M
                      </span>
                    </div>
                  </CommandItem>
                ))}
              </>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function AiUsageTable() {
  const usage = useQuery({
    queryKey: queryKeys.ai.usage("current"),
    queryFn: () => unwrap(api.api.settings["ai-usage"].$get({ query: {} })),
  });

  return (
    <div className="flex max-w-3xl flex-col gap-2">
      <h3 className="font-medium text-sm">
        Pemakaian AI {usage.data ? `bulan ${usage.data.month}` : "bulan ini"}
      </h3>
      {usage.isPending ? (
        <Skeleton className="h-24" />
      ) : usage.isError ? (
        <QueryError error={usage.error} onRetry={() => void usage.refetch()} />
      ) : usage.data.rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Belum ada pemakaian AI bulan ini.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-card px-2 pb-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead className="text-right">Giliran</TableHead>
                <TableHead className="text-right">Token input</TableHead>
                <TableHead className="text-right">Token output</TableHead>
                <TableHead className="text-right">Biaya</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {usage.data.rows.map((row) => (
                <TableRow key={row.personnel_id}>
                  <TableCell>{row.full_name}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {integer.format(row.turns)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {integer.format(row.input_tokens)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {integer.format(row.output_tokens)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {usd.format(row.cost_usd)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell>Total</TableCell>
                <TableCell className="text-right tabular-nums">
                  {integer.format(usage.data.total.turns)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {integer.format(usage.data.total.input_tokens)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {integer.format(usage.data.total.output_tokens)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {usd.format(usage.data.total.cost_usd)}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
    </div>
  );
}
