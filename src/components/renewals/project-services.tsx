import { todayJakarta } from "@shared/dates";
import { formatDealValue } from "@shared/format";
import type { ProjectService } from "@shared/types";
import { useState } from "react";
import { FormField } from "@/components/form-field";
import { ProductLogo } from "@/components/product-logo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  followsLicense,
  periodFields,
  type ServiceDraft,
  type ServiceInput,
  type TermInput,
} from "@/lib/funnel-renewals";
import { PROJECT_LABELS } from "@/lib/project-labels";
import {
  type Contract,
  type Currency,
  type Kind,
  serviceLabels,
  shortDate,
} from "@/lib/renewals";
import { Amount, Choice } from "./fields";

function ServiceIdentity({
  item,
}: {
  item: Pick<Contract, "product" | "kind" | "contract_number">;
}) {
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 [overflow-wrap:anywhere]">
      <span className="font-semibold">
        <ProductLogo name={item.product} />
        {item.product}
      </span>
      <span className="text-xs text-muted-foreground">
        {serviceLabels[item.kind]}
      </span>
      {item.contract_number && (
        <span className="text-xs tabular-nums">{item.contract_number}</span>
      )}
    </span>
  );
}

type Deal = {
  currency: Currency;
  value: number;
  license: string;
  single: boolean;
  error?: { id: string; message: string };
};
function message(deal: Deal, id: string) {
  return deal.error?.id === id ? deal.error.message : undefined;
}
function focusAfterChange(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.focus());
}
const grid = "grid items-start gap-3 sm:grid-cols-2 [&>*]:min-w-0";

function Allocation({
  id,
  deal,
  amount,
  change,
}: {
  id: string;
  deal: Deal;
  amount: number | null;
  change: (n: number | null) => void;
}) {
  const [reset, setReset] = useState(0);
  return (
    <div className="space-y-1">
      <Amount
        key={reset}
        error={message(deal, id)}
        id={id}
        currency={deal.currency}
        value={amount}
        onChange={change}
      />
      {deal.single && amount !== deal.value && (
        <button
          type="button"
          className="min-h-8 max-sm:min-h-11 text-xs font-medium text-primary control-focus hover:underline"
          onClick={() => {
            setReset((n) => n + 1);
            change(deal.value);
            focusAfterChange(id);
          }}
        >
          Gunakan nilai deal
        </button>
      )}
    </div>
  );
}

function Period({
  entry,
  deal,
  input,
  update,
}: {
  entry: ProjectService;
  deal: Deal;
  input?: TermInput;
  update: (v?: TermInput) => void;
}) {
  const { start, end, amount, earliest } = periodFields(
    entry,
    input ?? {},
    deal.single,
    deal.value,
    deal.license,
  );
  const prefix = `pf-term-${entry.id}`;
  const change = (v: TermInput) => update({ ...input, ...v });
  return (
    <fieldset className="min-w-0 space-y-3 pt-3 text-sm">
      <legend className="sr-only">
        {serviceLabels[entry.kind]} ({entry.product}) {entry.contract_number}{" "}
        berakhir {shortDate(entry.ends_on)}
      </legend>
      <div>
        <ServiceIdentity item={entry} />
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
          <span>
            {entry.pending ? "Periode lama berakhir" : "Berakhir"}{" "}
            {shortDate(entry.ends_on)}
          </span>
          {!entry.pending && (
            <span>
              {entry.amount === null
                ? "Nilai belum diisi"
                : formatDealValue(entry.amount, deal.currency)}
            </span>
          )}
        </p>
      </div>
      {entry.pending ? (
        <label
          htmlFor={`${prefix}-later`}
          className="flex min-h-8 max-sm:min-h-11 cursor-pointer items-center gap-2"
        >
          <Checkbox
            id={`${prefix}-later`}
            checked={!!input?.later}
            onCheckedChange={(checked) => change({ later: checked === true })}
          />
          Tanggal belum tersedia
        </label>
      ) : (
        !entry.locked && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="max-sm:min-h-11"
            aria-expanded={!!input}
            onClick={() => {
              update(input ? undefined : {});
              if (!input) focusAfterChange(`${prefix}-end`);
            }}
          >
            {input ? "Batalkan koreksi" : "Koreksi periode"}
          </Button>
        )
      )}
      {entry.pending && input?.later && (
        <p className="text-xs text-muted-foreground" role="status">
          Lengkapi periode di Edit project setelah tanggalnya tersedia.
        </p>
      )}
      {((entry.pending && !input?.later) || (!entry.pending && input)) && (
        <div className={grid}>
          {entry.pending && (
            <FormField
              id={`${prefix}-start`}
              label="Mulai Periode Baru"
              error={message(deal, `${prefix}-start`)}
              required
            >
              <DateInput
                id={`${prefix}-start`}
                name={`${prefix}-start`}
                autoComplete="off"
                required
                min={earliest}
                value={start ?? ""}
                onValueChange={(start) => change({ start })}
              />
            </FormField>
          )}
          <FormField
            id={`${prefix}-end`}
            label={entry.pending ? "Akhir Periode Baru" : "Tanggal Akhir"}
            error={message(deal, `${prefix}-end`)}
            required
          >
            <DateInput
              id={`${prefix}-end`}
              name={`${prefix}-end`}
              autoComplete="off"
              required
              min={start || earliest}
              value={end}
              onValueChange={(end) => change({ end })}
            />
          </FormField>
          <Allocation
            id={`${prefix}-value`}
            deal={deal}
            amount={amount}
            change={(amount) => change({ amount })}
          />
          {!entry.pending && (
            <FormField
              className="sm:col-span-2"
              id={`${prefix}-reason`}
              label="Alasan Koreksi"
              error={message(deal, `${prefix}-reason`)}
              required
            >
              <Input
                id={`${prefix}-reason`}
                name={`${prefix}-reason`}
                autoComplete="off"
                required
                maxLength={500}
                value={input?.reason ?? ""}
                onChange={(e) => change({ reason: e.target.value })}
              />
            </FormField>
          )}
        </div>
      )}
    </fieldset>
  );
}

export function WonServices({
  entries,
  draft,
  change,
  products,
  total,
  ...details
}: Omit<Deal, "single"> & {
  entries: ProjectService[];
  draft: ServiceDraft;
  change: (v: ServiceDraft) => void;
  products: Record<string, string>;
  total?: number;
}) {
  const rows = draft.services ?? [];
  const ids = Object.keys(products);
  const count = entries.length + rows.length;
  const deal = { ...details, single: count === 1 };
  function add(kind: Kind | "") {
    const service: ServiceInput = {
      key: crypto.randomUUID(),
      kind,
      product: ids.length === 1 ? (ids[0] ?? "") : "",
      end: !count && followsLicense(kind) ? deal.license : "",
      amount: null,
    };
    change({ services: [...rows, service], once: false });
    focusAfterChange(
      `pf-service-${service.key}-${!kind ? "kind" : service.product ? "end" : "product"}`,
    );
  }
  return (
    <div className="space-y-3 pb-4 [overflow-wrap:anywhere]">
      {entries.map((entry) => (
        <Period
          key={entry.id}
          entry={entry}
          deal={deal}
          input={draft.terms?.[entry.id]}
          update={(v) => {
            const terms = { ...draft.terms };
            if (v) terms[entry.id] = v;
            else delete terms[entry.id];
            change({ terms });
          }}
        />
      ))}
      {!count && (
        <Choice
          id="pf-kind"
          label="Jenis Renewal (opsional)"
          value={draft.once ? "none" : ""}
          placeholder="Pilih jika perlu dipantau"
          disabled={!ids.length}
          options={{ none: "Sekali Beli", ...serviceLabels }}
          onChange={(kind) => {
            if (kind === "none") change({ once: true });
            else add(kind as Kind);
          }}
        />
      )}
      {!count && !ids.length && (
        <p role="status" className="text-xs text-muted-foreground">
          Pilih produk aktif yang ditangani tim PS.
        </p>
      )}
      {rows.map((row, i) => {
        const prefix = `pf-service-${row.key}`;
        const update = (v: Partial<ServiceInput>) =>
          change({
            services: rows.map((r) => (r.key === row.key ? { ...r, ...v } : r)),
          });
        return (
          <fieldset key={row.key} className="min-w-0 space-y-2 pt-3">
            <legend className="sr-only">
              Layanan {entries.length + i + 1}
            </legend>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold">
                {ids.length === 1 && products[row.product] ? (
                  <>
                    <ProductLogo name={products[row.product] ?? ""} />
                    {products[row.product]}
                  </>
                ) : (
                  `Layanan ${entries.length + i + 1}`
                )}
              </p>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="max-sm:min-h-11"
                aria-label={`Hapus layanan ${entries.length + i + 1}`}
                onClick={() => {
                  change({ services: rows.filter((r) => r.key !== row.key) });
                  const next = rows[i + 1] ?? rows[i - 1];
                  focusAfterChange(
                    next
                      ? `pf-service-${next.key}-kind`
                      : entries.length
                        ? "pf-add-service"
                        : "pf-kind",
                  );
                }}
              >
                Hapus
              </Button>
            </div>
            <div className={grid}>
              <Choice
                id={`${prefix}-kind`}
                label="Jenis Renewal"
                error={message(deal, `${prefix}-kind`)}
                required
                value={row.kind}
                options={serviceLabels}
                placeholder="Pilih jenis renewal"
                onChange={(kind) => {
                  const next = kind as Kind;
                  update({
                    kind: next,
                    end:
                      count === 1 && !row.end && followsLicense(next)
                        ? deal.license
                        : row.end,
                  });
                }}
              />
              {(ids.length !== 1 || ids[0] !== row.product) && (
                <Choice
                  id={`${prefix}-product`}
                  label="Produk Layanan"
                  error={message(deal, `${prefix}-product`)}
                  required
                  value={products[row.product] ? row.product : ""}
                  options={products}
                  placeholder="Pilih produk"
                  onChange={(product) => update({ product })}
                />
              )}
              <FormField
                id={`${prefix}-start`}
                label="Tanggal Mulai (opsional)"
              >
                <DateInput
                  id={`${prefix}-start`}
                  name={`${prefix}-start`}
                  autoComplete="off"
                  value={row.start ?? ""}
                  onValueChange={(start) => update({ start })}
                />
              </FormField>
              <FormField
                id={`${prefix}-end`}
                error={message(deal, `${prefix}-end`)}
                label="Tanggal Berakhir"
                required
              >
                <DateInput
                  id={`${prefix}-end`}
                  name={`${prefix}-end`}
                  autoComplete="off"
                  required
                  value={row.end}
                  onValueChange={(end) => update({ end })}
                />
              </FormField>
              <FormField
                id={`${prefix}-number`}
                label="Nomor Kontrak (opsional)"
              >
                <Input
                  id={`${prefix}-number`}
                  maxLength={64}
                  value={row.number ?? ""}
                  onChange={(e) => update({ number: e.target.value })}
                />
              </FormField>
              <Allocation
                id={`${prefix}-amount`}
                deal={deal}
                amount={row.amount}
                change={(amount) => update({ amount })}
              />
            </div>
            <FormField
              id={`${prefix}-notes`}
              label="Catatan Kontrak (opsional)"
            >
              <Textarea
                id={`${prefix}-notes`}
                maxLength={2000}
                value={row.notes ?? ""}
                onChange={(e) => update({ notes: e.target.value })}
                placeholder="Misalnya, jumlah lisensi atau cakupan layanan"
              />
            </FormField>
          </fieldset>
        );
      })}
      {count > 1 &&
        (rows.length > 0 ||
          entries.some((e) => e.pending) ||
          Object.keys(draft.terms ?? {}).length > 0) && (
          <p className="text-muted-foreground text-xs tabular-nums">
            {total !== undefined ? (
              <>
                Nilai yang diisi {formatDealValue(total, deal.currency)} dari{" "}
                {formatDealValue(deal.value, deal.currency)}.{" "}
              </>
            ) : (
              <>
                Total nilai layanan maksimal{" "}
                {formatDealValue(deal.value, deal.currency)}.{" "}
              </>
            )}
            Sisihkan biaya sekali beli.
          </p>
        )}
      {count > 0 &&
        entries.every((e) => e.initial) &&
        rows.length < 50 &&
        count < ids.length * Object.keys(serviceLabels).length && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            id="pf-add-service"
            className="max-sm:min-h-11"
            onClick={() => add("")}
          >
            Tambah layanan
          </Button>
        )}
    </div>
  );
}

export function RenewalFields({
  quote,
  change,
  candidates,
  links,
  entries,
}: {
  quote: string;
  change: (v: ServiceDraft) => void;
  candidates: Contract[];
  links: NonNullable<ServiceDraft["links"]>;
  entries: ProjectService[];
}) {
  return (
    <div className="space-y-3 sm:col-span-2 [overflow-wrap:anywhere]">
      <FormField
        id="pf-quote"
        label={`${PROJECT_LABELS.quotation_sent_on} (opsional)`}
      >
        <DateInput
          id="pf-quote"
          name="quotation_sent_on"
          autoComplete="off"
          value={quote}
          max={todayJakarta()}
          onValueChange={(quote) => change({ quote })}
        />
      </FormField>
      {entries.map((row) => (
        <p key={row.id} className="text-sm">
          <ServiceIdentity item={row} />
          <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
            Berakhir {shortDate(row.ends_on)}
          </span>
        </p>
      ))}
      {candidates.length > 0 && (
        <fieldset className="min-w-0 space-y-1 text-sm">
          <legend className="mb-2 font-semibold">
            Tautkan layanan (opsional)
          </legend>
          {candidates.map((c) => (
            <label
              key={c.id}
              htmlFor={`pf-link-${c.id}`}
              className="radar-action-row -mx-2 flex items-center gap-3 p-2 [content-visibility:auto] [contain-intrinsic-size:auto_3rem]"
            >
              <Checkbox
                id={`pf-link-${c.id}`}
                checked={links.some((l) => l.id === c.id)}
                onCheckedChange={(checked) =>
                  change({
                    links:
                      checked === true
                        ? [
                            ...links,
                            { id: c.id, revision: c.revision as number },
                          ]
                        : links.filter((l) => l.id !== c.id),
                  })
                }
              />
              <span className="min-w-0">
                <ServiceIdentity item={c} />
                <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
                  Berakhir {shortDate(c.ends_on)}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {links.length > 0 && (
        <div className="text-sm text-muted-foreground">
          Simpan tautan sebelum menutup deal.{" "}
          <button
            type="button"
            className="min-h-8 max-sm:min-h-11 text-primary control-focus hover:underline"
            onClick={() => change({ links: [] })}
          >
            Batalkan pilihan
          </button>
        </div>
      )}
    </div>
  );
}
