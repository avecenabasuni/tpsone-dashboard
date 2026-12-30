import type { MeResponse, ProductView, ProjectDetailView } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { unwrap } from "@/lib/api-error";
import { type ServiceDraft, serviceChanges } from "@/lib/funnel-renewals";
import { canAssignTo } from "@/lib/me";
import { queryKeys } from "@/lib/query-keys";
import { renewals } from "@/lib/renewals";

type Options = {
  open: boolean;
  me: MeResponse;
  project: ProjectDetailView | null;
  psTeam?: string;
  psOwner?: string;
  customerId: string;
  productIds: string[];
  catalog: ProductView[];
  isRenewal: boolean;
  legacy: boolean;
  won: boolean;
  lost: boolean;
  value: number;
  license: string;
};

export function useFunnelRenewals({
  open,
  me,
  project,
  psTeam,
  psOwner,
  customerId,
  productIds,
  catalog,
  isRenewal,
  legacy,
  won,
  lost,
  value,
  license,
}: Options) {
  const enabled = !!(
    open &&
    psTeam &&
    psOwner &&
    me.tenants.selected.includes(psTeam) &&
    me.tenants.access.some((t) => t.id === psTeam && t.division === "ps") &&
    canAssignTo(me, psOwner)
  );
  const entries = project?.renewal_entries ?? [];
  const [state, setState] = useState<{ scope: string; draft: ServiceDraft }>();
  const scope = JSON.stringify([project?.id, psTeam, customerId]);
  useEffect(() => {
    if (!open) setState(undefined);
  }, [open]);
  const draft = state?.scope === scope ? state.draft : {};
  const change = (update: ServiceDraft) =>
    setState({ scope, draft: { ...draft, ...update } });
  const relevantCatalog =
    enabled && (won || (isRenewal && !lost && !legacy)) ? catalog : [];
  const brands = new Set(
    [...relevantCatalog, ...(project?.products ?? [])]
      .filter((p) => productIds.includes(p.id))
      .map((p) => p.brand_key)
      .filter(Boolean),
  );
  const products = Object.fromEntries(
    relevantCatalog
      .filter(
        (p) =>
          p.active &&
          p.tenant.id === psTeam &&
          (productIds.includes(p.id) ||
            (p.brand_key && brands.has(p.brand_key))),
      )
      .map((p) => [p.id, p.name]),
  );
  const ids = Object.keys(products);
  const query = {
    customer_id: customerId,
    owner_id: psOwner,
    status: "pending",
    limit: "200",
    page: "1",
  };
  const lookup =
    enabled &&
    isRenewal &&
    !legacy &&
    !lost &&
    !won &&
    !!customerId &&
    !!ids.length;
  const result = useQuery({
    queryKey: [...queryKeys.renewals.all, "list", query],
    queryFn: () => unwrap(renewals.list({ query })),
    enabled: lookup,
    staleTime: 0,
  });
  const checking = lookup && result.isPending;
  const candidates = lookup
    ? (result.data?.items ?? []).filter(
        (c) =>
          c.can_edit &&
          c.tenant_id === psTeam &&
          c.product_id &&
          ids.includes(c.product_id) &&
          c.revision !== undefined,
      )
    : [];
  const links = isRenewal ? (draft.links ?? []) : [];
  const quote = draft.quote ?? project?.quotation_sent_on ?? "";
  const record = enabled && won && !links.length;
  const changes = record
    ? serviceChanges(entries, draft, value, license, ids)
    : {
        error: undefined,
        fields: undefined,
        field: undefined,
        total: undefined,
      };
  const error =
    enabled && links.length && (won || lost)
      ? "Simpan tautan saat deal masih terbuka sebelum menutupnya."
      : enabled &&
          links.some(
            (l) =>
              !candidates.some(
                (c) => c.id === l.id && c.revision === l.revision,
              ),
          )
        ? "Daftar layanan berubah. Periksa kembali pilihan layanan."
        : changes.error;
  const fields = {
    ...changes.fields,
    ...(enabled && lookup && links.length ? { renewal_links: links } : {}),
    ...(enabled && isRenewal && quote !== (project?.quotation_sent_on ?? "")
      ? { quotation_sent_on: quote || null }
      : {}),
  };
  return {
    dirty:
      enabled &&
      !!(
        draft.services?.length ||
        links.length ||
        Object.keys(draft.terms ?? {}).length ||
        quote !== (project?.quotation_sent_on ?? "")
      ),
    fields,
    error,
    errorField: changes.field,
    checking,
    hideLicense: record && !!(entries.length || draft.services?.length),
    won: record
      ? {
          entries,
          draft,
          change,
          products,
          value,
          license,
          total: changes.total,
        }
      : null,
    quote:
      enabled && isRenewal
        ? { quote, change, candidates, links, entries: won ? [] : entries }
        : null,
    lookupError: lookup && result.error,
    retry: () => void result.refetch(),
    notice:
      enabled && links.length && (won || lost)
        ? "Kembalikan status ke deal terbuka untuk menyimpan tautan layanan."
        : enabled && lost && entries.some((e) => e.pending)
          ? "Tautan deal akan dilepas. Layanan tetap dipantau di Renewals."
          : undefined,
  };
}
