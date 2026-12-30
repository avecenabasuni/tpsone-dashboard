import { todayJakarta } from "@shared/dates";
import { formatDealValue, formatNumber } from "@shared/format";
import { useQuery } from "@tanstack/react-query";
import { ChartColumn, Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { unwrap } from "@/lib/api-error";
import { PIC_LABELS } from "@/lib/project-labels";
import { queryKeys } from "@/lib/query-keys";
import {
  activeAmounts,
  type ReportPeriod,
  renewalReportSelection,
  renewals,
  serviceLabels,
  shortDate,
  statusLabels,
} from "@/lib/renewals";
import { monthLabel } from "@/lib/report-month";
import { Choice } from "./fields";

function periodAmounts(rows: ReportPeriod[]) {
  return activeAmounts(
    rows.flatMap((r) =>
      r.currency
        ? [
            {
              kind: r.kind,
              currency: r.currency,
              amount: r.amount ?? null,
              unknown: r.amount == null ? 1 : 0,
            },
          ]
        : [],
    ),
  );
}

async function workbook(year: number, rows: ReportPeriod[]) {
  const { downloadWorkbook } = await import("@/lib/renewal-workbook");
  const commercial = rows.some((row) => row.currency);
  const months = [...new Set(rows.map((r) => r.ends_on.slice(0, 7)))];
  const statuses = Object.keys(statusLabels) as ReportPeriod["status"][];
  await downloadWorkbook("Laporan-Renewals-" + year, [
    {
      sheet: "Ringkasan",
      rows: [
        [
          "Bulan Berakhir",
          "Jumlah Periode",
          ...Object.values(statusLabels),
          ...(commercial
            ? ["Nilai IDR", "Nilai USD", "Nilai Belum Diisi"]
            : []),
        ],
        ...months.map((month) => {
          const periods = rows.filter((r) => r.ends_on.startsWith(month));
          const amounts = periodAmounts(periods);
          return [
            month,
            periods.length,
            ...statuses.map(
              (s) => periods.filter((r) => r.status === s).length,
            ),
            ...(commercial
              ? [
                  ...["IDR", "USD"].map(
                    (c) =>
                      amounts.find((a) => a.currency === c)?.amount ?? null,
                  ),
                  amounts.reduce((n, a) => n + a.unknown, 0),
                ]
              : []),
          ];
        }),
      ],
    },
    {
      sheet: "Periode",
      rows: [
        [
          "Tanggal Berakhir",
          "Customer",
          "Produk",
          "Jenis Renewal",
          PIC_LABELS.ps,
          "Status Renewal",
          ...(commercial
            ? [
                "Nomor Kontrak",
                "Periode",
                "Nilai Kontrak",
                "Mata Uang",
                "Tanggal Kirim Quotation",
              ]
            : []),
        ],
        ...rows.map((r) => [
          r.ends_on,
          r.customer,
          r.product,
          serviceLabels[r.kind],
          r.owner,
          statusLabels[r.status],
          ...(commercial
            ? [
                r.contract_number ?? null,
                r.seq ?? null,
                r.amount ?? null,
                r.currency ?? null,
                r.quotation_sent_on ?? null,
              ]
            : []),
        ]),
      ],
    },
  ]);
}

function Periods({
  items,
  year,
  show,
  disabled,
}: {
  items: ReportPeriod[];
  year: number;
  show: (id: string) => void;
  disabled: boolean;
}) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const [kind, setKind] = useState("all");
  const [owner, setOwner] = useState("all");
  const [month, setMonth] = useState("all");
  const [status, setStatus] = useState("all");
  const [limit, setLimit] = useState(25);
  const [busy, setBusy] = useState(false);
  const periods = items.filter(
    (r) =>
      (!term ||
        [r.customer, r.product, r.contract_number].some((value) =>
          value?.toLowerCase().includes(term),
        )) &&
      (kind === "all" || r.kind === kind) &&
      (owner === "all" || owner === r.owner_id) &&
      (month === "all" || r.ends_on.startsWith(month)),
  );
  const { rows, renewed, total } = renewalReportSelection(periods, status);
  const amounts = periodAmounts(rows);
  async function download() {
    setBusy(true);
    try {
      await workbook(year, rows);
    } catch {
      toast.error("Laporan gagal diunduh. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          className="sm:col-span-2"
          type="search"
          aria-label="Cari periode kontrak"
          placeholder={
            items.some((item) => item.currency)
              ? "Cari customer, produk, atau nomor kontrak"
              : "Cari customer atau produk"
          }
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <Choice
          id="report-month"
          label="Bulan Berakhir"
          value={month}
          options={{
            all: "Semua bulan",
            ...Object.fromEntries(
              items.map((r) => [
                r.ends_on.slice(0, 7),
                monthLabel(r.ends_on.slice(0, 7)),
              ]),
            ),
          }}
          onChange={setMonth}
        />
        <Choice
          id="report-kind"
          label="Jenis Renewal"
          value={kind}
          options={{ all: "Semua jenis renewal", ...serviceLabels }}
          onChange={setKind}
        />
        <Choice
          id="report-owner"
          label={PIC_LABELS.ps}
          value={owner}
          options={{
            all: "Semua PIC",
            ...Object.fromEntries(items.map((r) => [r.owner_id, r.owner])),
          }}
          onChange={setOwner}
        />
        <Choice
          id="report-status"
          label="Status Renewal"
          value={status}
          options={{ all: "Semua status renewal", ...statusLabels }}
          onChange={setStatus}
        />
      </div>
      {total > 0 && (
        <p className="text-sm" role="status">
          {formatNumber(renewed)} dari {formatNumber(total)} periode sudah
          diperpanjang ({Math.round((renewed / total) * 100)}%).
        </p>
      )}
      {!rows.length ? (
        <p role="status">Tidak ada periode yang sesuai. Coba ubah filter.</p>
      ) : (
        <>
          <section className="grid gap-2" aria-label="Ringkasan periode">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold">
                {status === "all"
                  ? `${formatNumber(total)} periode berakhir pada ${year}`
                  : `${formatNumber(rows.length)} periode ditampilkan`}
              </h3>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || disabled}
                onClick={() => void download()}
              >
                <Download />
                {busy ? "Menyiapkan…" : "Unduh Excel"}
              </Button>
            </div>
            {amounts.map((a) => (
              <p key={a.currency} className="text-sm tabular-nums">
                Nilai kontrak {a.currency}{" "}
                <strong>
                  {a.amount === null
                    ? "belum diisi"
                    : formatDealValue(a.amount, a.currency)}
                </strong>
                {a.unknown > 0 && a.amount !== null
                  ? ` (${a.unknown} belum diisi)`
                  : ""}
              </p>
            ))}
            {amounts.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Nilai hanya mencakup periode yang data komersialnya dapat Anda
                lihat.
              </p>
            )}
          </section>
          <section className="grid gap-2">
            <h3 className="text-base font-semibold">Rincian Periode</h3>
            <ul className="grid gap-1">
              {rows.slice(0, limit).map((row) => (
                <li key={row.id + ":" + row.ends_on}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => show(row.id)}
                    className="radar-action-row -mx-2 grid w-[calc(100%+1rem)] min-h-11 gap-1 rounded-xl p-2 text-left control-focus [overflow-wrap:anywhere]"
                  >
                    <span className="flex flex-wrap justify-between gap-x-3">
                      <strong className="font-medium">{row.customer}</strong>
                      <time
                        className="text-xs tabular-nums"
                        dateTime={row.ends_on}
                      >
                        {shortDate(row.ends_on)}
                      </time>
                    </span>
                    <span className="text-sm">
                      {row.product} ({serviceLabels[row.kind]})
                      {row.contract_number ? `, ${row.contract_number}` : ""}
                    </span>
                    <span className="flex flex-wrap justify-between gap-x-3 text-sm text-muted-foreground">
                      <span>{row.owner}</span>
                      <span>{statusLabels[row.status]}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {rows.length > limit && (
              <Button variant="outline" onClick={() => setLimit((n) => n + 25)}>
                Tampilkan lebih banyak
              </Button>
            )}
          </section>
        </>
      )}
    </>
  );
}

export function RenewalReport({
  show,
  initialYear,
}: {
  show: (id: string) => void;
  initialYear?: string;
}) {
  const [open, setOpen] = useState(false);
  const [selectedYear, setYear] = useState<string>();
  const year = selectedYear ?? initialYear ?? todayJakarta().slice(0, 4);
  const valid =
    /^\d{4}$/.test(year) && Number(year) >= 1900 && Number(year) <= 2200;
  const result = useQuery({
    queryKey: [...queryKeys.renewals.all, "report", year],
    queryFn: () => unwrap(renewals.report({ query: { year } })),
    enabled: open && valid,
    placeholderData: (previous) => previous,
    staleTime: 0,
  });
  const data = result.data;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline">
          <ChartColumn />
          Laporan
        </Button>
      </SheetTrigger>
      <SheetContent className="sm:max-w-xl gap-0">
        <SheetHeader className="panel-cover">
          <SheetTitle>Laporan Renewals</SheetTitle>
          <SheetDescription>
            Setiap periode dihitung sesuai tanggal berakhirnya. Riwayat periode
            hanya tersedia untuk PS yang berwenang. Pilih baris untuk membuka
            kontrak saat ini.
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 text-sm sm:px-6 sm:pb-6">
          <div className="grid gap-4">
            <label
              htmlFor="report-year"
              className="grid gap-1.5 text-sm font-semibold"
            >
              Tahun Berakhir
              <Input
                id="report-year"
                type="number"
                min={1900}
                max={2200}
                value={year}
                onChange={(e) => setYear(e.target.value)}
              />
            </label>
            {!valid ? (
              <p role="status">Isi tahun dari 1900 sampai 2200.</p>
            ) : result.isError ? (
              <QueryError
                error={result.error}
                onRetry={() => void result.refetch()}
              />
            ) : data ? (
              <>
                {result.isPlaceholderData && (
                  <p role="status">
                    Memuat laporan {year}. Data {data.year} masih ditampilkan.
                  </p>
                )}
                {data.items.length ? (
                  <Periods
                    key={data.year}
                    year={data.year}
                    items={data.items}
                    disabled={result.isPlaceholderData}
                    show={(id) => {
                      setOpen(false);
                      show(id);
                    }}
                  />
                ) : (
                  <p role="status">
                    Tidak ada periode yang berakhir pada {data.year}.
                  </p>
                )}
              </>
            ) : (
              <LoadingBlock label="Memuat laporan…">
                <Skeleton className="h-44 rounded-xl" />
              </LoadingBlock>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
