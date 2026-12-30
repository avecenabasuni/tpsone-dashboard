import { daysBetween, todayJakarta } from "@shared/dates";
import { formatDealValue } from "@shared/format";
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CheckCheck,
  ChevronRight,
  FileCheck2,
  MoreHorizontal,
  RefreshCw,
} from "lucide-react";
import { type MouseEvent, useCallback, useId, useRef, useState } from "react";
import { InfoHint } from "@/components/info-hint";
import { ProductBadge } from "@/components/product-badge";
import { PageCheckbox, registerColumns } from "@/components/register-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useWideScreen } from "@/hooks/use-wide-screen";
import { formatCompactMoney } from "@/lib/insights";
import { PROJECT_LABELS } from "@/lib/project-labels";
import { type ColumnId, columns, columnValue } from "@/lib/renewal-columns";
import {
  activeAmounts,
  type Contract,
  filters,
  type Register,
  serviceLabels,
  shortDate,
  statusLabels,
} from "@/lib/renewals";
import { cn } from "@/lib/utils";
import { ExportContracts } from "./export";

export function Summary({
  summary,
  commercial,
  status,
  choose,
}: {
  summary: Register["summary"];
  commercial: boolean;
  status?: string;
  choose: (v: string) => void;
}) {
  const amounts = activeAmounts(summary.amounts);
  const cells = "min-w-0 rounded-lg px-2 py-3 text-left sm:px-5 lg:px-6";
  const label =
    "block text-muted-foreground text-xs font-semibold [overflow-wrap:anywhere]";
  const value =
    "block mt-2 text-2xl font-semibold tabular-nums lg:text-[32px] leading-tight";
  function metric(key: "active" | "upcoming" | "in_progress" | "renewed") {
    const Icon = {
      upcoming: CalendarClock,
      in_progress: RefreshCw,
      active: FileCheck2,
      renewed: CheckCheck,
    }[key];
    return (
      <button
        type="button"
        aria-pressed={status === key}
        onClick={() => choose(key)}
        className={cn(
          cells,
          "control-focus group flex w-full flex-col items-start hover:bg-control-hover aria-pressed:bg-primary/10 aria-pressed:inset-ring aria-pressed:inset-ring-primary/50",
        )}
      >
        <span className={cn(label, "min-h-8 sm:min-h-0")}>{filters[key]}</span>
        <span className="flex w-full items-center gap-2 pt-3 sm:gap-3">
          <Icon
            aria-hidden
            className={cn(
              "size-5 shrink-0 text-primary sm:size-6",
              !summary[key]
                ? "text-muted-foreground"
                : key === "upcoming"
                  ? "text-amber-700 dark:text-amber-400"
                  : key === "active" &&
                    "text-emerald-700 dark:text-emerald-400",
            )}
          />
          <span className={cn(value, "mt-0", status === key && "text-primary")}>
            {summary[key].toLocaleString("id-ID")}
          </span>
          <ChevronRight
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground group-hover:text-primary group-aria-pressed:text-primary"
          />
        </span>
      </button>
    );
  }
  return (
    <section
      aria-label="Ringkasan Kontrak"
      className="glass-panel relative isolate grid grid-cols-2 items-stretch gap-1 rounded-xl bg-card p-2 sm:p-3 lg:grid-cols-4"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] bg-[radial-gradient(ellipse_42%_150%_at_100%_100%,var(--primary)_0%,transparent_100%)] opacity-10"
      />
      {metric("upcoming")}
      {metric("in_progress")}
      {metric("active")}
      {commercial ? (
        <div className={cells}>
          <div className="relative flex items-center gap-1 [&>button]:-my-2">
            <span className={label}>Nilai Kontrak Aktif</span>
            <InfoHint label="Rincian nilai kontrak aktif">
              <p>
                Nilai layanan yang berlaku hari ini di tim PS yang dipilih.
                Filter daftar tidak mengubah ringkasan.
              </p>
              {amounts.map((a) => (
                <p key={a.currency} className="mt-2 font-semibold tabular-nums">
                  {a.amount === null
                    ? `Nilai ${a.currency} belum diisi`
                    : formatDealValue(a.amount, a.currency)}
                </p>
              ))}
            </InfoHint>
          </div>
          {!amounts.length ? (
            <span className={value}>—</span>
          ) : (
            amounts.map((a, index) => (
              <div key={a.currency}>
                {a.amount !== null && (
                  <span
                    className={cn(
                      value,
                      "text-primary [overflow-wrap:anywhere]",
                      amounts.length > 1 && "text-lg lg:text-xl",
                      index > 0 && "mt-0.5",
                    )}
                  >
                    {formatCompactMoney(a.amount, a.currency)}
                  </span>
                )}
                {a.unknown > 0 && (
                  <span className="mt-1 block text-muted-foreground text-xs">
                    {a.unknown} nilai {a.currency} belum diisi
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        metric("renewed")
      )}
    </section>
  );
}

export function Status({
  item,
  linked = false,
}: {
  item: Contract;
  linked?: boolean;
}) {
  return (
    <span
      className={cn(
        "text-muted-foreground",
        item.status === "renewed" && "text-positive",
        item.status === "awaiting_date" && "text-warning",
      )}
    >
      {linked ? (
        <Link
          to="/renewals"
          search={{ status: item.status }}
          className="panel-data-link"
          title="Filter berdasarkan status"
        >
          {statusLabels[item.status]}
        </Link>
      ) : (
        statusLabels[item.status]
      )}
      {linked && item.status === "in_progress" && item.funnel_status && (
        <span className="mt-1 block text-xs text-muted-foreground">
          <span className="sr-only">{PROJECT_LABELS.funnel_status} </span>
          <span className="inline-block rounded-md bg-foreground/[0.06] px-1.5 py-0.5 text-foreground">
            <Link
              to="/funnel"
              search={{ funnel_status: item.funnel_status }}
              className="panel-data-link"
              title="Filter berdasarkan status"
            >
              {FUNNEL_STATUS_LABELS[item.funnel_status]}
            </Link>
          </span>
        </span>
      )}
    </span>
  );
}

type Open = (item: Contract, deal?: boolean) => void;
function contractName(item: Contract) {
  return [
    item.customer,
    item.project_name,
    item.product,
    serviceLabels[item.kind],
    item.contract_number,
    shortDate(item.ends_on),
  ]
    .filter(Boolean)
    .join(", ");
}
type RowProps = { item: Contract; open: Open };
function Actions({ item, open }: RowProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-sm"
          variant="ghost"
          className="max-sm:size-11"
          aria-label={`Aksi untuk ${contractName(item)}`}
        >
          <MoreHorizontal aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={() => open(item)}>
          Lihat detail kontrak
        </DropdownMenuItem>
        {item.can_edit && item.status === "pending" && (
          <DropdownMenuItem onSelect={() => open(item, true)}>
            {item.has_candidates ? "Tinjau deal" : "Buat renewal"}
          </DropdownMenuItem>
        )}
        {item.successor_id && (
          <DropdownMenuItem asChild>
            <Link to="/funnel" search={{ project: item.successor_id }}>
              {item.status === "awaiting_date" && item.can_edit
                ? "Lengkapi di Funnel"
                : "Lihat project renewal"}
            </Link>
          </DropdownMenuItem>
        )}
        {item.source_id && (
          <DropdownMenuItem asChild>
            <Link to="/funnel" search={{ project: item.source_id }}>
              Lihat project asal
            </Link>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
function Customer({ item, open }: RowProps) {
  const subtitle = item.project_name || item.contract_number;
  return (
    <Button
      variant="link"
      className="block h-auto max-w-full truncate p-0 text-left font-medium underline decoration-primary/35 hover:decoration-primary"
      data-open-contract
      aria-label={`Detail kontrak ${contractName(item)}`}
      title={contractName(item)}
      onClick={() => open(item)}
    >
      {item.customer}
      {subtitle && (
        <span
          className="block truncate text-muted-foreground text-xs"
          title={subtitle}
        >
          {subtitle}
        </span>
      )}
    </Button>
  );
}
function Owners({ item }: { item: Contract }) {
  return (
    <span className="flex min-w-0 flex-col gap-1 text-xs">
      {(["TPS", "PS"] as const).map((role) => {
        const name = role === "TPS" ? item.technical_owner : item.owner;
        return (
          <span
            key={role}
            className="flex min-w-0 items-baseline gap-1.5"
            title={name ?? undefined}
          >
            <span className="min-w-7 text-muted-foreground">{role}</span>
            <span className="truncate font-medium">{name || "—"}</span>
          </span>
        );
      })}
    </span>
  );
}
function Cell({ item, id }: { item: Contract; id: ColumnId }) {
  const value = columnValue(item, id);
  switch (id) {
    case "product":
      return (
        <ProductBadge
          className="max-w-full whitespace-normal [overflow-wrap:anywhere]"
          name={item.product}
          color={item.product_color ?? "currentColor"}
          active={item.product_active}
        />
      );
    case "amount":
      return !item.currency ? (
        "—"
      ) : item.amount == null ? (
        <span className="text-xs text-muted-foreground">Belum diisi</span>
      ) : (
        formatDealValue(item.amount, item.currency)
      );
    case "remaining": {
      if (!value) return "—";
      const days = daysBetween(todayJakarta(), item.ends_on);
      return (
        <Badge
          variant="outline"
          className={cn(
            "border-transparent",
            days <= 30
              ? "bg-destructive/10 text-destructive"
              : days <= 60
                ? "bg-warning/15 text-warning"
                : days <= 90
                  ? "bg-warning/5 text-warning"
                  : "text-muted-foreground",
          )}
        >
          {value}
        </Badge>
      );
    }
    case "status":
      return <Status item={item} />;
    case "starts_on":
    case "ends_on":
    case "next_reminder":
    case "quotation_sent_on":
      return item[id] ? (
        <time dateTime={item[id]}>{shortDate(item[id])}</time>
      ) : (
        "—"
      );
    case "target_close_month":
      return item.target_close_month
        ? new Date(`${item.target_close_month}-01`).toLocaleDateString(
            "id-ID",
            { month: "short", year: "numeric", timeZone: "Asia/Jakarta" },
          )
        : "—";
    default:
      return value ?? "—";
  }
}
const fixed = [
  { id: "action", label: "Aksi", style: registerColumns.actions },
  { id: "pic", label: "PIC", style: registerColumns.owners },
  { id: "customer", label: "Customer", style: registerColumns.customer },
] as const;

function columnClass(id: ColumnId) {
  return cn(
    "border-b whitespace-nowrap",
    id === "product" && registerColumns.product,
    id === "amount" && "min-w-40 text-right tabular-nums",
    id === "remaining" && "min-w-28",
    (id === "contract_number" ||
      id === "sales_person" ||
      id === "team" ||
      id === "distributor") &&
      "min-w-40",
  );
}
export function ContractList({
  data,
  open,
  openedId,
  busy,
  changing,
  descending,
  toggleSort,
  viewportRef,
  visible,
}: {
  data: Register;
  open: Open;
  openedId?: string;
  busy: boolean;
  changing: boolean;
  descending: boolean;
  toggleSort: () => void;
  viewportRef: (element: HTMLElement | null) => void;
  visible: ColumnId[];
}) {
  const wide = useWideScreen();
  // Ekspor memakai baris yang terlihat, termasuk kontrak yang hanya bisa dibaca.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const ids = data.items.map((item) => item.id);
  const selection = data.items.filter((item) => selected.has(item.id));
  const pageToggle = useRef<HTMLButtonElement>(null);
  const pageToggleId = useId();
  const pageCheckbox = (
    <PageCheckbox
      id={pageToggleId}
      ref={pageToggle}
      label="Pilih semua kontrak di halaman ini"
      ids={ids}
      selected={selected}
      onChange={(checked) => setSelected(new Set(checked ? ids : []))}
    />
  );
  function rowCheckbox(item: Contract) {
    return (
      <Checkbox
        className="relative after:absolute after:-inset-2 max-lg:after:-inset-3"
        aria-label={`Pilih kontrak ${contractName(item)}`}
        checked={selected.has(item.id)}
        onCheckedChange={(checked) =>
          setSelected((previous) => {
            const next = new Set(previous);
            if (checked === true) next.add(item.id);
            else next.delete(item.id);
            return next;
          })
        }
      />
    );
  }
  const openRow = useCallback(
    (event: MouseEvent<HTMLElement>, item: Contract) => {
      const target = event.target;
      if (
        !(target instanceof Element) ||
        !event.currentTarget.contains(target) ||
        target.closest(
          "button, a, input, select, textarea, [role=combobox], [data-row-control]",
        ) ||
        window.getSelection()?.type === "Range"
      )
        return;
      event.currentTarget
        .querySelector<HTMLElement>("[data-open-contract]")
        ?.focus({ preventScroll: true });
      open(item);
    },
    [open],
  );
  const active = columns.filter((c) => visible.includes(c.id));
  const SortIcon = descending ? ArrowDown : ArrowUp;
  const sort = (
    <button
      type="button"
      onClick={toggleSort}
      className="control-focus inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
      aria-label={
        descending
          ? "Urutkan dari tanggal berakhir terdekat"
          : "Urutkan dari tanggal berakhir terjauh"
      }
    >
      Tanggal Berakhir <SortIcon aria-hidden className="size-3.5" />
    </button>
  );
  return (
    <section
      aria-labelledby="contract-list"
      aria-busy={busy}
      inert={changing}
      className={cn("min-w-0 rounded-xl", wide && "@container/funnel")}
    >
      <h2 id="contract-list" className="sr-only">
        Daftar Kontrak
      </h2>
      {selection.length > 0 && (
        <section
          aria-label="Kontrak Terpilih"
          className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl glass-panel bg-card p-2 shadow-soft"
        >
          <span role="status" className="px-2 font-medium text-sm tabular-nums">
            {selection.length} kontrak dipilih
          </span>
          <ExportContracts
            selection={selection}
            visible={visible}
            disabled={busy}
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              pageToggle.current?.focus();
              setSelected(new Set());
            }}
          >
            Batal pilih
          </Button>
        </section>
      )}
      {wide ? (
        <section
          ref={viewportRef}
          aria-label="Tabel Kontrak"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: fokus pada area gulir mendukung navigasi keyboard.
          tabIndex={0}
          className="funnel-scroll table-surface register-viewport max-h-[60dvh] min-h-48 overflow-auto rounded-xl focus-visible:outline-2 focus-visible:outline-ring"
        >
          <table
            data-slot="table"
            className="w-full caption-bottom border-separate border-spacing-0 text-sm"
          >
            <TableHeader className="sticky top-0 z-20 bg-card-solid">
              <TableRow>
                <TableHead
                  scope="col"
                  className={cn("border-b", registerColumns.select)}
                >
                  {pageCheckbox}
                </TableHead>
                {fixed.map((c) => (
                  <TableHead
                    key={c.id}
                    scope="col"
                    className={cn("border-b", c.style)}
                  >
                    {c.id === "action" ? (
                      <span className="sr-only">{c.label}</span>
                    ) : (
                      c.label
                    )}
                  </TableHead>
                ))}
                {active.map((c) => (
                  <TableHead
                    key={c.id}
                    scope="col"
                    className={columnClass(c.id)}
                    aria-sort={
                      c.id === "ends_on"
                        ? descending
                          ? "descending"
                          : "ascending"
                        : undefined
                    }
                  >
                    {c.id === "ends_on" ? sort : c.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((item) => (
                <TableRow
                  key={item.id}
                  className="cursor-pointer"
                  onClick={(event) => openRow(event, item)}
                  data-state={
                    openedId === item.id || selected.has(item.id)
                      ? "selected"
                      : undefined
                  }
                >
                  <TableCell
                    data-row-control=""
                    className={cn(
                      "border-b cursor-default",
                      registerColumns.select,
                    )}
                  >
                    {rowCheckbox(item)}
                  </TableCell>
                  {fixed.map((c) => (
                    <TableCell
                      data-row-control={c.id === "action" ? "" : undefined}
                      key={c.id}
                      className={cn("border-b", c.style)}
                    >
                      {c.id === "action" ? (
                        <Actions item={item} open={open} />
                      ) : c.id === "pic" ? (
                        <Owners item={item} />
                      ) : (
                        <Customer item={item} open={open} />
                      )}
                    </TableCell>
                  ))}
                  {active.map((c) => (
                    <TableCell key={c.id} className={columnClass(c.id)}>
                      <Cell item={item} id={c.id} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </table>
        </section>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={pageToggleId}
              className="inline-flex min-h-11 cursor-pointer items-center gap-2 px-2 text-sm"
            >
              {pageCheckbox}
              Pilih semua
            </label>
            {sort}
          </div>
          <ul className="grid gap-3 md:grid-cols-2">
            {data.items.map((item) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: Tombol Customer di dalam kartu membuka kontrak lewat keyboard tanpa membuat fokus kedua.
              <li
                key={item.id}
                onClick={(event) => openRow(event, item)}
                className={cn(
                  "record-card cursor-pointer flex min-w-0 flex-col gap-3 text-sm [overflow-wrap:anywhere]",
                  (openedId === item.id || selected.has(item.id)) &&
                    "bg-control-hover",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div
                    data-row-control=""
                    className="flex min-h-11 items-center"
                  >
                    {rowCheckbox(item)}
                  </div>
                  <div className="grid min-w-0 flex-1 justify-items-start gap-1">
                    <Customer item={item} open={open} />
                    <Cell id="product" item={item} />
                  </div>
                  <Actions item={item} open={open} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{serviceLabels[item.kind]}</span>
                  <Status item={item} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 tabular-nums">
                  <span>
                    {item.starts_on ? (
                      <>
                        <span className="sr-only">Tanggal Mulai </span>
                        {shortDate(item.starts_on)} –{" "}
                        <span className="sr-only">Tanggal Berakhir </span>
                      </>
                    ) : (
                      "Berakhir "
                    )}
                    {shortDate(item.ends_on)}
                  </span>
                  {columnValue(item, "remaining") && (
                    <Cell id="remaining" item={item} />
                  )}
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                  <Owners item={item} />
                  {item.currency && (
                    <span className="tabular-nums">
                      <span className="sr-only">Nilai Kontrak </span>
                      <Cell id="amount" item={item} />
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
