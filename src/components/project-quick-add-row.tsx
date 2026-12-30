import { LINK_REQUIRED } from "@shared/schemas/project";
import type { MeResponse } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { EntityOption } from "@/components/entity-combobox";
import { MoneyEditor, type MoneyValue } from "@/components/inline-edit";
import {
  CustomerCombobox,
  SalesCombobox,
  type SalesOption,
} from "@/components/master-comboboxes";
import { ProductCombobox } from "@/components/product-picker";
import { PartnerPicker, useProjectPartner } from "@/components/project-partner";
import { SaveLabel } from "@/components/save-label";

import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDealProducts } from "@/hooks/use-deal-products";
import { api } from "@/lib/api";
import { ApiError, toastApiError, unwrap } from "@/lib/api-error";
import { PIC_LABELS } from "@/lib/project-labels";
import { linkCandidatesQueryOptions } from "@/lib/projects";
import { queryKeys } from "@/lib/query-keys";
import { QueryError } from "./query-error";

export type QuickProjectDraft = {
  customer: EntityOption;
  sales: SalesOption | null;
  ownerId: string;
  tenantId: string;
  productId: string;
  money: MoneyValue;
};

/**
 * Form "Tambah baris" di atas tabel Funnel (desktop), dibuka dari tombol di
 * toolbar: customer, pemilik,
 * produk, sales, dan deal value cukup untuk membuat project. Field lain
 * diisi lewat sel tabel atau form lengkap. Bila ada deal yang sama di divisi
 * lain, baris ini tidak menyimpan dan mengarahkan ke form lengkap supaya
 * pengguna memilih gabung atau deal terpisah.
 */
export function ProjectQuickAddRow({
  me,
  onClose,
  onOpenFullForm,
}: {
  me: MeResponse;
  onClose: () => void;
  onOpenFullForm: (draft: QuickProjectDraft) => void;
}) {
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  // Fokus ke field pertama saat form dibuka dari toolbar.
  useEffect(() => {
    formRef.current
      ?.querySelector<HTMLElement>(
        "button:not([disabled]), input:not([disabled])",
      )
      ?.focus();
  }, []);
  const canPickOwner = me.permissions.manageTeamRecords;
  const [ownerId, setOwnerId] = useState<string>(
    canPickOwner && me.actor.role !== "staff" ? "" : me.actor.personnelId,
  );
  const [customer, setCustomer] = useState<EntityOption | null>(null);
  const [sales, setSales] = useState<SalesOption | null>(null);
  const [productId, setProductId] = useState("");
  const [money, setMoney] = useState<MoneyValue>({
    amount: 0,
    currency: "IDR",
  });
  const [conflict, setConflict] = useState(false);

  const dealProducts = useDealProducts(
    me,
    ownerId,
    productId ? [productId] : [],
  );
  const { tenantId, productIds, staff, personnelQuery } = dealProducts;
  const technical =
    me.tenants.access.find((t) => t.id === tenantId)?.division === "tps";
  const canCheck =
    !!tenantId && !!ownerId && !!customer && productIds.length === 1;
  const matches = useQuery({
    ...linkCandidatesQueryOptions({
      tenantId,
      ownerId,
      productIds,
      customerId: customer?.id ?? "",
    }),
    enabled: canCheck,
  });
  const needsReview = canCheck && (conflict || !!matches.data?.length);
  const partner = useProjectPartner(
    tenantId,
    ownerId,
    productIds,
    !needsReview,
  );
  const ownerLabel = !tenantId
    ? "PIC PS atau TPS"
    : technical
      ? PIC_LABELS.tps
      : PIC_LABELS.ps;
  const teamHasNoProducts =
    dealProducts.query.isSuccess && dealProducts.team.length === 0;
  const ready =
    !!tenantId &&
    dealProducts.ownerValid &&
    productIds.length === 1 &&
    !personnelQuery.isError &&
    !dealProducts.query.isError &&
    !partner.failed &&
    !needsReview &&
    matches.isSuccess &&
    !matches.isFetching &&
    ownerId !== "" &&
    customer !== null &&
    productId !== "" &&
    sales !== null &&
    !!partner.partner;

  const reset = () => {
    setCustomer(null);
    setSales(null);
    setProductId("");
    setMoney({ amount: 0, currency: "IDR" });
    setConflict(false);
  };

  const create = useMutation({
    mutationFn: async () => {
      if (!customer || !sales) return null;
      return unwrap(
        api.api.projects.$post({
          json: {
            tenant_id: tenantId,
            owner_id: canPickOwner ? ownerId : undefined,
            partner: partner.partner,
            customer_id: customer.id,
            product_ids: productIds,
            sales_person_id: sales.id,
            sales_division_id: sales.divisionId,
            deal_value: money.amount,
            deal_currency: money.currency,
            link: "none",
          },
        }),
      );
    },
    onSuccess: async (saved) => {
      if (!saved) return;
      toast.success(`Project ${saved.customer.name} dibuat.`);
      reset();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.projects.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.personnel.all }),
      ]);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.fields?.partner)
        void partner.retry();
      if (error instanceof ApiError && error.fields?.link === LINK_REQUIRED) {
        setConflict(true);
        void matches.refetch();
        return;
      }
      toastApiError(error);
    },
  });

  // Satu simpan per klik/Enter walau dipanggil dua kali di tick yang sama.
  const submitting = useRef(false);
  function submit() {
    if (!ready || submitting.current) return;
    submitting.current = true;
    create.mutate(undefined, {
      onSettled: () => {
        submitting.current = false;
      },
    });
  }

  return (
    <form
      ref={formRef}
      aria-label="Tambah project cepat"
      className="flex flex-col gap-2 rounded-xl border border-dashed p-3"
      onKeyDown={(event) => {
        // Esc di dropdown yang terbuka (portal) tidak boleh menutup form.
        if (
          event.key === "Escape" &&
          event.currentTarget.contains(event.target as Node)
        ) {
          reset();
          onClose();
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] items-end gap-2 [&>*]:min-w-0">
        <CustomerCombobox
          value={customer}
          onChange={(option) => {
            setCustomer(option);
            setConflict(false);
          }}
        />
        <ProductCombobox
          groups={[{ heading: "Produk Aktif", products: dealProducts.team }]}
          value={productId}
          onChange={(next) => {
            setProductId(next);
            setConflict(false);
          }}
          disabled={!dealProducts.query.isSuccess || teamHasNoProducts}
          placeholder={
            teamHasNoProducts ? "Tim belum punya produk" : "Pilih produk"
          }
        />
        {canPickOwner || dealProducts.options.length > 1 ? (
          <Select
            value={
              tenantId && dealProducts.ownerValid
                ? JSON.stringify([ownerId, tenantId])
                : ""
            }
            onValueChange={(value) => {
              const [person, team] = JSON.parse(value) as [string, string];
              setOwnerId(person);
              dealProducts.chooseTeam(team, person);
              setConflict(false);
            }}
          >
            <SelectTrigger className="w-full" aria-label={ownerLabel}>
              <SelectValue placeholder={ownerLabel} />
            </SelectTrigger>
            <SelectContent>
              {dealProducts.assignments
                .filter((a) => canPickOwner || a.ownerId === ownerId)
                .map((a) => {
                  const value = JSON.stringify([a.ownerId, a.teamId]);
                  return (
                    <SelectItem key={value} value={value}>
                      {a.caption}
                    </SelectItem>
                  );
                })}
            </SelectContent>
          </Select>
        ) : (
          <span className="text-sm">
            {me.actor.fullName} {tenantId && (technical ? "(TPS)" : "(PS)")}
          </span>
        )}
        {!needsReview && tenantId && (
          <PartnerPicker
            state={partner}
            label={technical ? PIC_LABELS.ps : PIC_LABELS.tps}
          />
        )}
        <SalesCombobox
          value={sales}
          onChange={(next) => {
            setSales(next);
            setConflict(false);
          }}
        />
        <MoneyEditor
          className="col-span-2 min-w-0 [&_input]:min-w-0"
          autoFocus={false}
          commitOnBlur={false}
          label="Nilai Deal"
          value={money}
          onChange={setMoney}
          // Enter di kolom nilai menyimpan baris; keluar fokus tidak.
          onCommit={submit}
          onCancel={() => undefined}
        />
      </div>

      {dealProducts.query.isError && (
        <QueryError
          error={dealProducts.query.error}
          onRetry={() => void dealProducts.query.refetch()}
        />
      )}
      {personnelQuery.isError && (
        <QueryError
          error={personnelQuery.error}
          onRetry={() => void personnelQuery.refetch()}
        />
      )}
      {productId && personnelQuery.isSuccess && !staff.length && (
        <p role="status" className="text-sm">
          Tidak ada PIC yang tersedia. Pilih produk lain.
        </p>
      )}
      {dealProducts.added.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Saat disimpan, produk ini akan ditambahkan ke produk PIC.
        </p>
      )}
      {canCheck && matches.isError && (
        <QueryError
          error={matches.error}
          onRetry={() => void matches.refetch()}
        />
      )}
      {needsReview && customer && tenantId ? (
        <p className="flex flex-wrap items-center gap-2 text-sm" role="alert">
          Ada deal serupa di divisi lain. Periksa apakah tim Anda perlu
          bergabung atau membuat project terpisah.
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-border"
            onClick={() =>
              onOpenFullForm({
                customer,
                sales,
                tenantId,
                ownerId,
                productId,
                money,
              })
            }
          >
            Buka form lengkap
          </Button>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <div className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Batal
          </Button>
          <Button
            aria-busy={create.isPending}
            type="submit"
            size="sm"
            disabled={!ready || create.isPending}
          >
            <SaveLabel
              pending={create.isPending}
              saved={false}
              label="Simpan project"
            />
          </Button>
        </div>
      </div>
    </form>
  );
}
