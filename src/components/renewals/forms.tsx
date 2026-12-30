import { todayJakarta } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import type { MeResponse, TenantAccessView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { EntityOption } from "@/components/entity-combobox";
import { FormDialog } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import {
  CustomerCombobox,
  SalesCombobox,
} from "@/components/master-comboboxes";
import { ProductLogo } from "@/components/product-logo";
import { PartnerPicker, useProjectPartner } from "@/components/project-partner";
import { QueryError } from "@/components/query-error";
import { SaveLabel } from "@/components/save-label";
import { TargetClose } from "@/components/target-close";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Disclosure } from "@/components/ui/disclosure";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, apiErrorToastMessage, unwrap } from "@/lib/api-error";
import { dealCatalog } from "@/lib/deal-assignment";
import { personnelQueryOptions, productsQueryOptions } from "@/lib/master-data";
import { canAssignTo } from "@/lib/me";
import {
  PIC_LABELS,
  PROJECT_LABELS,
  SALES_PIC_LABEL,
} from "@/lib/project-labels";
import {
  type ContractDetail,
  type Currency,
  type Kind,
  refreshRenewals,
  renewals,
  serviceLabels,
} from "@/lib/renewals";
import { Amount, Choice } from "./fields";

function Footer({
  label,
  pending,
  error,
  blocked,
  disabled = false,
}: {
  label: string;
  pending: boolean;
  error: unknown;
  blocked?: string;
  disabled?: boolean;
}) {
  return (
    <div className="grid min-w-0 gap-3 px-4 pb-4 sm:px-6 sm:pb-6">
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error instanceof ApiError &&
          error.status === 409 &&
          error.message === "Terjadi konflik data"
            ? "Data kontrak berubah atau sudah tercatat. Periksa kembali kontraknya."
            : apiErrorToastMessage(error)}
        </p>
      ) : null}
      {blocked && !pending && (
        <p role="status" className="text-sm text-muted-foreground">
          {blocked}
        </p>
      )}
      <DialogFooter className="sm:justify-end max-sm:[&>button]:min-h-11">
        <DialogClose asChild>
          <Button variant="outline" type="button" disabled={pending}>
            Batal
          </Button>
        </DialogClose>
        <Button
          type="submit"
          disabled={disabled || !!blocked || pending}
          aria-busy={pending}
        >
          <SaveLabel label={label} pending={pending} saved={false} />
        </Button>
      </DialogFooter>
    </div>
  );
}

function focusField(id: string) {
  const field = document.getElementById(id);
  const group = field?.closest("details");
  if (group) group.open = true;
  field?.focus();
}

export function ManualDialog({
  readOnly,
  me,
  teams,
  close,
}: {
  me: MeResponse;
  readOnly: boolean;
  teams: TenantAccessView[];
  close: () => void;
}) {
  const client = useQueryClient();
  const [chosenPS, setChosenPS] = useState("");
  const [product, setProduct] = useState("");
  const [customer, setCustomer] = useState<EntityOption | null>(null);
  const [sales, setSales] = useState<EntityOption | null>(null);
  const [number, setNumber] = useState("");
  const [kind, setKind] = useState<Kind | "">("");
  const [attempted, setAttempted] = useState(false);
  const [start, setStart] = useState("");
  const [notes, setNotes] = useState("");
  const [day, setDay] = useState("");
  const [currency, setCurrency] = useState<Currency>("IDR");
  const [amount, setAmount] = useState<number | null>(null);
  const personnelQuery = useQuery(personnelQueryOptions(false));
  const query = useQuery(productsQueryOptions(true));
  const { assignments, products } = useMemo(() => {
    const { choices, byId } = dealCatalog(teams, query.data ?? []);
    const staff = (personnelQuery.data ?? []).filter(
      (person) =>
        person.active && person.role === "staff" && canAssignTo(me, person.id),
    );
    // Kontrak manual hanya boleh memakai produk yang sudah ditugaskan kepada PS.
    const assignments = choices.flatMap((product) => {
      const variants = byId.get(product.id);
      return staff.flatMap((person) =>
        person.memberships.flatMap((m) => {
          const p = m.active && variants?.get(m.tenant.id);
          if (!p || !person.product_ids.includes(p.id)) return [];
          return [
            {
              person,
              p,
              key: JSON.stringify([person.id, p.id]),
              brand: product.id,
              caption: product.name,
            },
          ];
        }),
      );
    });
    return {
      assignments,
      products: new Map(assignments.map((a) => [a.brand, a.caption] as const)),
    };
  }, [teams, query.data, personnelQuery.data, me]);
  const selectedProduct =
    product || (products.size === 1 ? assignments[0]?.brand : "") || "";
  const choices = assignments.filter((a) => a.brand === selectedProduct);
  const own = choices.filter((a) => a.person.id === me.actor.personnelId);
  const assignment = chosenPS
    ? choices.find((a) => a.key === chosenPS)
    : own.length === 1
      ? own[0]
      : choices.length === 1
        ? choices[0]
        : undefined;
  const team = assignment?.p.tenant.id ?? "";
  const owner = assignment?.person.id ?? "";
  const productId = assignment?.p.id ?? "";
  const partner = useProjectPartner(team, owner, productId ? [productId] : []);
  const blocked =
    personnelQuery.isPending || query.isPending
      ? "Memuat PIC dan produk…"
      : personnelQuery.isError || query.isError
        ? "Muat ulang PIC dan produk sebelum menyimpan."
        : !assignments.length
          ? "Belum ada penugasan produk untuk PS aktif. Periksa Struktur Tim."
          : partner.ready && partner.loading
            ? "Mencari PIC Technical…"
            : partner.failed
              ? "Muat ulang daftar PIC Technical sebelum menyimpan."
              : undefined;
  const missing = !customer
    ? "renewal-customer"
    : !products.has(selectedProduct)
      ? "renewal-product"
      : !kind
        ? "renewal-service"
        : !day || day < start
          ? "renewal-end"
          : !assignment
            ? "renewal-ps"
            : partner.options.length && !partner.partner
              ? "renewal-tps"
              : undefined;
  const save = useMutation({
    mutationFn: (kind: Kind) =>
      unwrap(
        renewals.create({
          json: {
            tenant_id: team,
            owner_id: owner,
            technical_team_id: partner.partner?.tenant_id,
            technical_owner_id: partner.partner?.owner_id,
            product_id: productId,
            customer_id: customer?.id ?? "",
            kind,
            starts_on: start || undefined,
            notes: notes.trim() || undefined,
            ends_on: day,
            amount,
            currency,
            contract_number: number.trim() || undefined,
            sales_person_id: sales?.id,
          },
        }),
      ),
    onError: (error) => {
      if (error instanceof ApiError && error.fields?.technical_owner_id)
        void partner.retry();
    },
    onSuccess: async () => {
      await refreshRenewals(client);
      toast.success("Kontrak berhasil disimpan.");
      close();
    },
  });
  const dirty = !!(
    start ||
    notes ||
    day ||
    customer ||
    product ||
    number ||
    sales ||
    amount !== null ||
    kind ||
    chosenPS ||
    partner.changed ||
    currency !== "IDR"
  );
  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      pending={save.isPending}
      dirty={() => !readOnly && dirty}
      className="max-h-[92svh] grid-rows-[auto_minmax(0,1fr)] gap-4 overflow-hidden p-0 sm:max-w-2xl sm:p-0 [overflow-wrap:anywhere]"
    >
      <DialogHeader className="px-4 pt-4 pr-14 text-left sm:pl-6 sm:pt-6">
        <DialogTitle>Tambah kontrak</DialogTitle>
        <DialogDescription>
          {readOnly
            ? "Anda bisa mencoba formulir ini. Kontrak tidak dapat disimpan dalam mode pratinjau."
            : "Untuk kontrak yang belum tercatat di Funnel."}
        </DialogDescription>
      </DialogHeader>
      <form
        className="grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_auto] gap-4"
        onInvalidCapture={(event) => {
          setAttempted(true);
          if (event.target instanceof HTMLElement) {
            const section = event.target.closest("details");
            if (section) section.open = true;
          }
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (readOnly || blocked || save.isPending) return;
          setAttempted(true);
          if (missing) return focusField(missing);
          if (kind) save.mutate(kind);
        }}
      >
        <div className="grid min-w-0 content-start gap-6 overflow-y-auto overscroll-contain px-4 py-1 sm:px-6">
          {personnelQuery.isError ? (
            <QueryError
              error={personnelQuery.error}
              onRetry={() => void personnelQuery.refetch()}
            />
          ) : null}
          {query.isError ? (
            <QueryError
              error={query.error}
              onRetry={() => void query.refetch()}
            />
          ) : null}
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <h3 className="text-base font-semibold sm:col-span-2">
              Informasi Kontrak
            </h3>
            <FormField
              id="renewal-customer"
              label="Customer"
              required
              error={attempted && !customer ? "Pilih customer." : undefined}
            >
              <CustomerCombobox
                id="renewal-customer"
                value={customer}
                onChange={setCustomer}
              />
            </FormField>
            <Choice
              id="renewal-product"
              label="Produk"
              required
              options={Object.fromEntries(products)}
              value={products.has(selectedProduct) ? selectedProduct : ""}
              placeholder="Pilih produk"
              disabled={!products.size}
              onChange={(value) => {
                setProduct(value);
                const samePS = assignments.find(
                  (a) =>
                    a.brand === value &&
                    a.person.id === owner &&
                    a.p.tenant.id === team,
                );
                setChosenPS(chosenPS && samePS ? samePS.key : "");
              }}
              error={
                attempted && !products.has(selectedProduct)
                  ? "Pilih produk."
                  : undefined
              }
            />
            <Choice
              id="renewal-service"
              label="Jenis Renewal"
              options={serviceLabels}
              value={kind}
              placeholder="Pilih jenis renewal"
              error={attempted && !kind ? "Pilih jenis renewal." : undefined}
              onChange={(v) => setKind(v as Kind)}
              required
            />
            <FormField
              id="renewal-end"
              label="Tanggal Berakhir"
              required
              error={
                attempted && !day
                  ? "Pilih tanggal berakhir."
                  : day && day < start
                    ? "Tanggal berakhir tidak boleh sebelum tanggal mulai."
                    : undefined
              }
            >
              <DateInput
                id="renewal-end"
                name="ends_on"
                autoComplete="off"
                required
                min="1900-01-01"
                max="2200-12-31"
                value={day}
                onValueChange={setDay}
              />
            </FormField>
          </div>
          <section className="grid min-w-0 gap-4 sm:grid-cols-2">
            <h3 className="text-base font-semibold sm:col-span-2">
              Penanggung Jawab
            </h3>
            <Choice
              id="renewal-ps"
              label={PIC_LABELS.ps}
              required
              value={assignment?.key ?? ""}
              disabled={!choices.length}
              options={Object.fromEntries(
                choices.map(({ key, person, p }) => [
                  key,
                  `${person.full_name}${person.id === me.actor.personnelId ? " (Anda)" : ""}${choices.some((a) => a.person.id === person.id && a.p.id !== p.id) ? ` (${p.tenant.name})` : ""}`,
                ]),
              )}
              placeholder={
                choices.length ? "Pilih PIC Commercial" : "Pilih produk dulu"
              }
              onChange={setChosenPS}
              error={
                attempted && choices.length > 0 && !assignment
                  ? "Pilih PIC Commercial."
                  : undefined
              }
            />
            <PartnerPicker
              state={partner}
              id="renewal-tps"
              label={PIC_LABELS.tps}
              allowUnassigned
              error={
                attempted && partner.options.length > 0 && !partner.partner
                  ? "Pilih PIC Technical."
                  : undefined
              }
            />
            <FormField
              id="renewal-sales"
              label={`${SALES_PIC_LABEL} (opsional)`}
            >
              <SalesCombobox
                id="renewal-sales"
                value={sales}
                onChange={setSales}
                allowClear
              />
            </FormField>
          </section>
          <Disclosure label="Detail Kontrak (opsional)">
            <div className="grid min-w-0 gap-4 pt-2 sm:grid-cols-2">
              <FormField id="renewal-number" label="Nomor Kontrak (opsional)">
                <Input
                  id="renewal-number"
                  name="contract_number"
                  autoComplete="off"
                  spellCheck={false}
                  value={number}
                  onChange={(e) => setNumber(e.target.value)}
                  maxLength={64}
                />
              </FormField>
              <FormField id="renewal-start" label="Tanggal Mulai (opsional)">
                <DateInput
                  id="renewal-start"
                  name="starts_on"
                  autoComplete="off"
                  min="1900-01-01"
                  max="2200-12-31"
                  value={start}
                  onValueChange={setStart}
                />
              </FormField>
              <Choice
                id="renewal-currency"
                label={PROJECT_LABELS.deal_currency}
                options={{ IDR: "IDR", USD: "USD" }}
                value={currency}
                onChange={(v) => setCurrency(v as Currency)}
              />
              <Amount value={amount} currency={currency} onChange={setAmount} />
              <FormField
                id="renewal-notes"
                label="Catatan Kontrak (opsional)"
                className="sm:col-span-2"
              >
                <Textarea
                  id="renewal-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={2000}
                  placeholder="Misalnya, jumlah lisensi atau cakupan layanan"
                />
              </FormField>
            </div>
          </Disclosure>
        </div>
        <Footer
          label="Simpan kontrak"
          disabled={readOnly}
          pending={save.isPending}
          blocked={blocked}
          error={save.error}
        />
      </form>
    </FormDialog>
  );
}

export function DealDialog({
  item,
  close,
}: {
  item: ContractDetail;
  close: () => void;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const committed = useRef(false);
  const today = todayJakarta();
  const initial =
    item.ends_on < today ? today.slice(0, 7) : item.ends_on.slice(0, 7);
  const [month, setMonth] = useState(initial);
  const [amount, setAmount] = useState(item.amount ?? null);
  const [sales, setSales] = useState<EntityOption | null>(
    item.sales_person_id && item.sales_person
      ? { id: item.sales_person_id, label: item.sales_person }
      : null,
  );
  const partner = useProjectPartner(
    item.tenant_id,
    item.owner_id,
    item.product_id ? [item.product_id] : [],
    true,
    { ownerId: item.technical_owner_id, teamId: item.technical_team_id },
  );
  const [attempted, setAttempted] = useState(false);
  const blocked =
    !partner.ready ||
    partner.loading ||
    partner.failed ||
    !partner.options.length;
  const save = useMutation({
    mutationFn: async () => {
      if (!partner.partner || !sales || !item.revision || amount === null)
        throw new Error("Lengkapi data project.");
      return unwrap(
        renewals.deal({
          param: { id: item.id },
          json: {
            revision: item.revision,
            deal_value: amount,
            target_close_month: month,
            sales_person_id: sales.id,
            partner: partner.partner,
            separate_deal: !!item.candidates?.length,
          },
        }),
      );
    },
    onSuccess: async (project) => {
      committed.current = true;
      await refreshRenewals(client, true);
      toast.success("Project renewal berhasil dibuat.");
      close();
      void navigate({ to: "/funnel", search: { project: project.id } });
    },
  });
  return (
    <FormDialog
      open
      dirty={() =>
        !committed.current &&
        (month !== initial ||
          amount !== (item.amount ?? null) ||
          sales?.id !== (item.sales_person_id ?? undefined) ||
          partner.changed)
      }
      pending={save.isPending}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      className="max-h-[92svh] grid-rows-[auto_minmax(0,1fr)] gap-4 overflow-hidden p-0 sm:max-w-2xl sm:p-0 [overflow-wrap:anywhere]"
    >
      <DialogHeader className="px-4 pt-4 pr-14 text-left sm:pl-6 sm:pt-6">
        <DialogTitle>
          {item.candidates?.length ? "Buat deal terpisah" : "Buat renewal"}
        </DialogTitle>
        <DialogDescription className="space-y-1">
          <span className="block text-foreground font-medium">
            {item.customer}
          </span>
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            <span>
              <ProductLogo name={item.product} />
              {item.product}
            </span>
            <span>{serviceLabels[item.kind]}</span>
            {item.contract_number && <span>{item.contract_number}</span>}
          </span>
          <span className="block">Berakhir {formatTanggal(item.ends_on)}</span>
        </DialogDescription>
      </DialogHeader>
      <form
        className="grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_auto] gap-4"
        onInvalidCapture={(event) => {
          setAttempted(true);
          if (event.target instanceof HTMLElement) {
            const section = event.target.closest("details");
            if (section) section.open = true;
          }
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (blocked || save.isPending) return;
          setAttempted(true);
          if (!sales) return focusField("deal-sales");
          if (!partner.partner) return focusField("deal-partner");
          if (month && amount !== null && item.revision) save.mutate();
        }}
      >
        <div className="grid min-w-0 content-start gap-6 overflow-y-auto overscroll-contain px-4 py-1 sm:px-6">
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <Amount
              deal
              error={
                attempted && amount === null
                  ? "Isi nilai deal. Gunakan 0 jika tidak ada biaya."
                  : undefined
              }
              currency={item.currency ?? "IDR"}
              value={amount}
              onChange={setAmount}
            />
            <FormField
              id="renewal-month"
              error={
                attempted && !month ? "Pilih bulan target close." : undefined
              }
              label={
                <>
                  {PROJECT_LABELS.target_close_month}
                  {month && <TargetClose value={month} quarterOnly />}
                </>
              }
              required
            >
              <Input
                type="month"
                id="renewal-month"
                name="target_close_month"
                required
                min="1900-01"
                max="2200-12"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </FormField>
          </div>
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <FormField
              label={SALES_PIC_LABEL}
              id="deal-sales"
              required
              error={attempted && !sales ? "Pilih Sales PIC." : undefined}
            >
              <SalesCombobox
                id="deal-sales"
                value={sales}
                onChange={setSales}
              />
            </FormField>
            <PartnerPicker
              id="deal-partner"
              state={partner}
              label={PIC_LABELS.tps}
              error={
                attempted && !partner.partner
                  ? "Pilih PIC Technical."
                  : undefined
              }
            />
          </div>
          {item.candidates?.length ? (
            <p className="text-sm text-warning">
              Deal baru ini tidak terhubung dengan kandidat di Funnel.
            </p>
          ) : null}
        </div>
        <Footer
          label={
            item.candidates?.length ? "Buat deal terpisah" : "Buat renewal"
          }
          pending={save.isPending}
          disabled={blocked}
          error={save.error}
        />
      </form>
    </FormDialog>
  );
}
