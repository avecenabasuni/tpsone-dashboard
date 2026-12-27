import type {
  ActivityTypeView,
  CustomerView,
  SalesPersonView,
} from "@shared/types";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { activityLabel } from "@/lib/activity-label";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import { divisionsQueryOptions } from "@/lib/master-data";
import { meQueryOptions } from "@/lib/me";
import { queryKeys } from "@/lib/query-keys";
import { EntityCombobox, type EntityOption } from "./entity-combobox";

export function customerOption(customer: CustomerView): EntityOption {
  return {
    id: customer.id,
    label: customer.name,
    normalized: customer.normalized_name,
  };
}

/** Opsi sales. Kode divisi tampil di `hint`; `divisionId` mengisi divisi project. */
export type SalesOption = EntityOption & { divisionId: string };

export function salesOption(sales: SalesPersonView): SalesOption {
  return {
    id: sales.id,
    label: sales.name,
    hint: sales.division.code,
    normalized: sales.normalized_name,
    divisionId: sales.division.id,
  };
}

type CommonProps = {
  id?: string;
  value: EntityOption | null;
  invalid?: boolean;
  disabled?: boolean;
  allowClear?: boolean;
  excludeId?: string;
  /** `false` menyembunyikan opsi "Tambah baru" (contoh: tujuan merge). */
  allowCreate?: boolean;
};

/** Combobox customer: cari atau tambah baru (semua role). */
export function CustomerCombobox({
  onChange,
  allowCreate = true,
  ...props
}: CommonProps & { onChange: (option: EntityOption | null) => void }) {
  const queryClient = useQueryClient();
  return (
    <EntityCombobox
      {...props}
      onChange={onChange}
      placeholder="Pilih customer"
      searchPlaceholder="Cari customer..."
      queryKey={queryKeys.customers.options}
      search={async (q) =>
        (await unwrap(api.api.customers.$get({ query: { q } }))).map(
          customerOption,
        )
      }
      onCreate={
        allowCreate
          ? async (name) => {
              const result = await unwrap(
                api.api.customers.$post({ json: { name } }),
              );
              await queryClient.invalidateQueries({
                queryKey: queryKeys.customers.all,
              });
              return customerOption(result.item);
            }
          : undefined
      }
    />
  );
}

/**
 * Combobox sales: cari atau tambah baru. Sales baru wajib memilih divisi
 * aktif lewat langkah kedua di popover.
 */
export function SalesCombobox({
  onChange,
  allowCreate = true,
  divisionId,
  ...props
}: CommonProps & {
  onChange: (option: SalesOption | null) => void;
  /** Batasi pencarian ke satu divisi (contoh: tujuan merge). */
  divisionId?: string;
}) {
  const queryClient = useQueryClient();
  const { data: divisions = [] } = useQuery(divisionsQueryOptions);
  const choices = divisions
    .filter((division) => division.active)
    .map((division) => ({
      id: division.id,
      label: division.code,
      hint: division.name !== division.code ? division.name : undefined,
    }));

  return (
    <EntityCombobox
      {...props}
      onChange={(option) => onChange(option as SalesOption | null)}
      placeholder="Pilih sales"
      searchPlaceholder="Cari sales..."
      queryKey={(q) => queryKeys.salesPeople.options(q, divisionId)}
      search={async (q) =>
        (
          await unwrap(
            api.api["sales-people"].$get({
              query: divisionId ? { q, division_id: divisionId } : { q },
            }),
          )
        ).map(salesOption)
      }
      createChoices={{ title: "Pilih divisi", options: choices }}
      onCreate={
        allowCreate
          ? async (name, choiceId) => {
              if (!choiceId) throw new Error("Divisi sales wajib dipilih.");
              const result = await unwrap(
                api.api["sales-people"].$post({
                  json: { name, division_id: choiceId },
                }),
              );
              await queryClient.invalidateQueries({
                queryKey: queryKeys.salesPeople.all,
              });
              return salesOption(result.item);
            }
          : undefined
      }
    />
  );
}

export function activityTypeOption(type: ActivityTypeView): EntityOption {
  return {
    id: type.id,
    label: activityLabel(type.name),
    normalized: type.normalized_name,
  };
}

/**
 * Combobox tipe aktivitas: semua role memilih dari daftar. Opsi "Tambah baru"
 * hanya untuk Admin_Global (`permissions.manageActivityTypes`, Req 5.7).
 * Tipe aktivitas adalah Data_Bersama, jadi query key-nya tanpa Pilihan_Tenant.
 */
export function ActivityTypeCombobox({
  onChange,
  ...props
}: Omit<CommonProps, "allowCreate" | "excludeId"> & {
  onChange: (option: EntityOption | null) => void;
}) {
  const queryClient = useQueryClient();
  const me = useQuery(meQueryOptions);
  const canCreate = me.data?.permissions.manageActivityTypes ?? false;
  return (
    <EntityCombobox
      {...props}
      onChange={onChange}
      placeholder="Pilih tipe"
      searchPlaceholder={
        canCreate ? "Cari atau ketik tipe baru..." : "Cari tipe..."
      }
      queryKey={queryKeys.activityTypes.options}
      search={async (q) =>
        (await unwrap(api.api["activity-types"].$get({ query: { q } }))).map(
          activityTypeOption,
        )
      }
      onCreate={
        canCreate
          ? async (name) => {
              const result = await unwrap(
                api.api["activity-types"].$post({ json: { name } }),
              );
              await queryClient.invalidateQueries({
                queryKey: queryKeys.activityTypes.all,
              });
              return activityTypeOption(result.item);
            }
          : undefined
      }
    />
  );
}
