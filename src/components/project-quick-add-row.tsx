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
import { toastApiError, unwrap } from "@/lib/api-error";
import { personnelQueryOptions } from "@/lib/master-data";
import { canAssignTo } from "@/lib/me";
import { queryKeys } from "@/lib/query-keys";
import { useTenantField } from "@/lib/tenant-create";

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
  onOpenFullForm: () => void;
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
  const tenantField = useTenantField(me, "can_create");
  const tenantId = tenantField.tenantId ?? undefined;
  const canPickOwner = me.permissions.manageTeamRecords;
  const { data: personnel = [] } = useQuery(
    personnelQueryOptions(false, tenantId),
  );
  const staff = personnel.filter(
    (person) => person.role === "staff" && canAssignTo(me, person.id),
  );
  const [ownerId, setOwnerId] = useState<string>(
    canPickOwner ? "" : me.actor.personnelId,
  );
  const [customer, setCustomer] = useState<EntityOption | null>(null);
  const [sales, setSales] = useState<SalesOption | null>(null);
  const [productId, setProductId] = useState("");
  const [money, setMoney] = useState<MoneyValue>({
    amount: 0,
    currency: "IDR",
  });
  const [conflict, setConflict] = useState(false);

  const owner = personnel.find((person) => person.id === ownerId);
  const dealProducts = useDealProducts(tenantId, owner);
  const teamHasNoProducts =
    dealProducts.query.isSuccess && dealProducts.team.length === 0;
  const ready =
    ownerId !== "" && customer !== null && productId !== "" && sales !== null;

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
      const candidates = await unwrap(
        api.api.projects["link-candidates"].$get({
          query: {
            customer_id: customer.id,
            product_ids: productId,
            ...(tenantId ? { tenant_id: tenantId } : {}),
          },
        }),
      );
      if (candidates.length > 0) {
        setConflict(true);
        return null;
      }
      return unwrap(
        api.api.projects.$post({
          json: {
            tenant_id: tenantId,
            owner_id: canPickOwner ? ownerId : undefined,
            customer_id: customer.id,
            product_ids: [productId],
            sales_person_id: sales.id,
            sales_division_id: sales.divisionId,
            deal_value: money.amount,
            deal_currency: money.currency,
            link: "new",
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
    onError: toastApiError,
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
      className="motion-enter flex flex-col gap-2 rounded-xl border border-dashed p-3"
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
      <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] items-center gap-2">
        {tenantField.visible ? (
          <Select
            value={tenantField.tenantId ?? undefined}
            onValueChange={(next) => {
              tenantField.setTenantId(next);
              setOwnerId(canPickOwner ? "" : me.actor.personnelId);
              setProductId("");
              setConflict(false);
            }}
          >
            <SelectTrigger className="h-9 w-full" aria-label="Tim">
              <SelectValue placeholder="Tim" />
            </SelectTrigger>
            <SelectContent>
              {tenantField.options.map((tenant) => (
                <SelectItem key={tenant.id} value={tenant.id}>
                  {tenant.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {canPickOwner ? (
          <Select
            value={ownerId}
            onValueChange={(next) => {
              setOwnerId(next);
              setProductId("");
              setConflict(false);
            }}
          >
            <SelectTrigger className="h-9 w-full" aria-label="Pemilik">
              <SelectValue placeholder="Pemilik" />
            </SelectTrigger>
            <SelectContent>
              {staff.map((person) => (
                <SelectItem key={person.id} value={person.id}>
                  {person.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <CustomerCombobox
          value={customer}
          onChange={(option) => {
            setCustomer(option);
            setConflict(false);
          }}
        />
        <ProductCombobox
          groups={[
            { heading: "Produk saya", products: dealProducts.mine },
            {
              heading: "Produk lain di tim (otomatis ditambahkan ke pemilik)",
              products: dealProducts.others,
            },
          ]}
          value={productId}
          onChange={(next) => {
            setProductId(next);
            setConflict(false);
          }}
          disabled={ownerId === "" || teamHasNoProducts}
          placeholder={teamHasNoProducts ? "Tim belum punya produk" : "Produk"}
        />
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
          label="Deal value"
          value={money}
          onChange={setMoney}
          // Enter di kolom nilai menyimpan baris; keluar fokus tidak.
          onCommit={submit}
          onCancel={() => undefined}
        />
      </div>
      {conflict ? (
        <p className="flex flex-wrap items-center gap-2 text-sm" role="alert">
          Deal yang sama sudah ada di divisi lain. Pakai form lengkap untuk
          memilih bergabung atau membuat deal terpisah.
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-border"
            onClick={onOpenFullForm}
          >
            Buka form lengkap
          </Button>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs">
          Status, deal value, dan POC bisa diubah langsung di tabel. Stage,
          BANT, dan catatan lewat form lengkap.
        </span>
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
          <Button type="submit" size="sm" disabled={!ready || create.isPending}>
            {create.isPending ? "Menyimpan..." : "Tambah"}
          </Button>
        </div>
      </div>
    </form>
  );
}
