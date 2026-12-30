// Settings > API (admin saja), bagian bawah: model OpenRouter bawaan, ZDR,
// batas harian, dan biaya per orang bulan berjalan. Penegakan tetap di server (`canManageSettings`).
import {
  AI_DAILY_LIMIT_MAX,
  AI_DAILY_LIMIT_MIN,
} from "@shared/schemas/settings";
import type { SettingsView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronsUpDown } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { SettingsTable } from "@/components/settings-table";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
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
import { api } from "@/lib/api";
import { errorMessage, toastApiError, unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { monthLabel } from "@/lib/report-month";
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
      toast.success("Pengaturan AI disimpan.");
    },
    onError: toastApiError,
  });

  if (settings.isPending) {
    return (
      <LoadingBlock label="Memuat pengaturan AI…">
        <Skeleton className="h-60 w-full" />
      </LoadingBlock>
    );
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
    <Card className="w-full min-w-0 px-(--panel-space)">
      <div className="flex w-full flex-col gap-1">
        <div className="grid min-w-0 gap-1">
          <h2 className="font-semibold text-lg">
            OpenRouter dan Batas Organisasi
          </h2>
          <p className="text-xs text-muted-foreground">
            RADAR menggunakan OpenRouter jika belum ada provider aktif atau
            sebagai cadangan terakhir. Batas harian berlaku untuk semua
            provider.
          </p>
        </div>
      </div>
      <form
        className="flex w-full flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty && limitValid && !save.isPending) save.mutate();
        }}
      >
        <div className="flex flex-col gap-1">
          <span className="font-medium text-sm">Model AI</span>
          <ModelCombobox value={model} onChange={setModel} />
          <p className="text-muted-foreground text-xs">
            Hanya model yang mendukung pemanggilan alat.
          </p>
        </div>
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <label className="font-medium text-sm" htmlFor="ai-zdr">
              Hanya endpoint Zero Data Retention
            </label>
            <p id="ai-zdr-hint" className="text-muted-foreground text-xs">
              Pilihan model bisa berkurang jika diaktifkan. RADAR selalu meminta
              OpenRouter untuk menolak pengumpulan data.
            </p>
          </div>
          <Switch
            id="ai-zdr"
            aria-describedby="ai-zdr-hint"
            checked={zdr}
            onCheckedChange={setZdr}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="font-medium text-sm" htmlFor="ai-limit">
            Batas Pemakaian AI per Orang per Hari
          </label>
          <p id="ai-limit-hint" className="text-muted-foreground text-xs">
            Batas ini mencakup pesan chat dan permintaan saran tindak lanjut.
          </p>
          <Input
            id="ai-limit"
            aria-describedby={
              limitValid ? "ai-limit-hint" : "ai-limit-hint ai-limit-error"
            }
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
            <p
              id="ai-limit-error"
              role="alert"
              className="text-destructive text-xs"
            >
              Batas harian harus {AI_DAILY_LIMIT_MIN} sampai{" "}
              {AI_DAILY_LIMIT_MAX}.
            </p>
          ) : null}
        </div>
        <div className="flex justify-end">
          <Button
            className="w-full sm:w-52"
            type="submit"
            aria-busy={save.isPending}
            disabled={!dirty || !limitValid || save.isPending}
          >
            {save.isPending ? "Menyimpan…" : "Simpan pengaturan AI"}
          </Button>
        </div>
      </form>
      <AiUsageTable />
    </Card>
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
          aria-label="Model AI"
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
        aria-label="Pilih model AI"
        className="w-(--radix-popover-trigger-width) max-w-[calc(100vw-2rem)] p-0"
        align="start"
      >
        <Command>
          <CommandInput aria-label="Cari model AI" placeholder="Cari model" />
          <CommandList>
            {models.isPending ? (
              <div role="status" className="p-3 text-muted-foreground text-sm">
                Memuat daftar model…
              </div>
            ) : models.isError ? (
              <div
                role="alert"
                className="p-3 text-destructive text-sm [overflow-wrap:anywhere]"
              >
                {errorMessage(models.error)}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2 block text-foreground"
                  disabled={models.isFetching}
                  onClick={() => void models.refetch()}
                >
                  {models.isFetching ? "Memuat daftar model…" : "Coba lagi"}
                </Button>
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
                        {option.id}
                      </span>
                      <span className="text-muted-foreground text-xs whitespace-normal">
                        Konteks {integer.format(option.context_length)} token
                      </span>
                      <span className="text-muted-foreground text-xs whitespace-normal">
                        Harga per sejuta token:{" "}
                        {usd.format(option.prompt_usd_per_mtok)} untuk input dan{" "}
                        {usd.format(option.completion_usd_per_mtok)} untuk
                        output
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
    <div className="flex w-full flex-col gap-2">
      <h3 className="font-semibold text-base">
        Pemakaian AI {usage.data ? monthLabel(usage.data.month) : "bulan ini"}
      </h3>
      {usage.isPending ? (
        <LoadingBlock label="Memuat pemakaian AI…">
          <Skeleton className="h-24" />
        </LoadingBlock>
      ) : usage.isError ? (
        <QueryError error={usage.error} onRetry={() => void usage.refetch()} />
      ) : usage.data.rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Belum ada pemakaian AI bulan ini.
        </p>
      ) : (
        <SettingsTable rows={usage.data.rows} noun="pengguna">
          {(visibleRows) => (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nama</TableHead>
                  <TableHead className="text-right">Giliran</TableHead>
                  <TableHead className="text-right">Token Input</TableHead>
                  <TableHead className="text-right">Token Output</TableHead>
                  <TableHead className="text-right">Biaya</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((row) => (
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
                  <TableCell>Total Bulanan</TableCell>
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
          )}
        </SettingsTable>
      )}
    </div>
  );
}
