import { addDays } from "@shared/dates";
import type { ProjectService } from "@shared/types";
import type { Kind } from "./renewals";

export type ServiceInput = {
  key: string;
  kind: Kind | "";
  product: string;
  start?: string;
  notes?: string;
  number?: string;
  end: string;
  amount: number | null;
};
export type TermInput = {
  start?: string;
  end?: string;
  amount?: number | null;
  later?: boolean;
  reason?: string;
};
export type ServiceDraft = {
  once?: boolean;
  quote?: string;
  services?: ServiceInput[];
  terms?: Record<string, TermInput>;
  links?: { id: string; revision: number }[];
};

export const followsLicense = (kind: Kind | "") =>
  kind === "license" || kind === "subscription" || kind === "principal";
export function periodFields(
  entry: ProjectService,
  input: TermInput,
  single: boolean,
  value: number,
  license: string,
) {
  const earliest = entry.pending
    ? addDays(entry.ends_on, 1)
    : (entry.starts_on ?? undefined);
  return {
    earliest,
    start: input.start ?? earliest,
    end:
      input.end ??
      (entry.pending
        ? single && followsLicense(entry.kind)
          ? license
          : ""
        : entry.ends_on),
    amount:
      input.amount !== undefined
        ? input.amount
        : entry.pending
          ? single && entry.full_value
            ? value
            : null
          : entry.amount,
  };
}

// Recompute allocations from the current deal at submit time. Blank and zero
// are distinct. An unanswered service choice never creates a contract.
export function serviceChanges(
  entries: ProjectService[],
  draft: ServiceDraft,
  value: number,
  license: string,
  products: string[],
) {
  const services = draft.services ?? [];
  const single = entries.length + services.length === 1;
  const initial = services.map((s) => ({
    kind: s.kind,
    product_id: s.product,
    ...(s.start && { starts_on: s.start }),
    ...(s.notes?.trim() && { notes: s.notes.trim() }),
    ...(s.number?.trim() && { contract_number: s.number.trim() }),
    ends_on: s.end,
    amount: s.amount,
  }));
  let total = 0;
  let known = false;
  const seen = new Set(
    entries
      .filter((e) => e.initial)
      .map((e) => JSON.stringify([e.kind, e.product_id])),
  );
  for (const [index, row] of initial.entries()) {
    const prefix = `pf-service-${services[index]?.key}`;
    if (!row.kind)
      return { error: "Pilih jenis renewal.", field: `${prefix}-kind` };
    if (!products.includes(row.product_id))
      return {
        error: "Pilih produk layanan yang ada di project ini.",
        field: `${prefix}-product`,
      };
    if (!row.ends_on)
      return { error: "Isi tanggal akhir layanan.", field: `${prefix}-end` };
    if (row.starts_on && row.ends_on < row.starts_on)
      return {
        error: "Tanggal berakhir tidak boleh sebelum tanggal mulai.",
        field: `${prefix}-end`,
      };
    const key = JSON.stringify([row.kind, row.product_id]);
    if (seen.has(key))
      return {
        error: "Jenis renewal yang sama sudah dipilih untuk produk ini.",
        field: `${prefix}-kind`,
      };
    seen.add(key);
    if (row.amount !== null) known = true;
    total += row.amount ?? 0;
  }
  const periods = [];
  let newLicense: string | null | undefined;
  if (single && initial[0] && followsLicense(initial[0].kind))
    newLicense = initial[0].ends_on;
  for (const entry of entries) {
    const input = draft.terms?.[entry.id];
    if (!entry.pending && !input) {
      if (entry.amount !== null) known = true;
      total += entry.amount ?? 0;
      continue;
    }
    if (entry.pending && input?.later) {
      if (single && followsLicense(entry.kind)) newLicense = null;
      continue;
    }
    const { start, end, amount, earliest } = periodFields(
      entry,
      input ?? {},
      single,
      value,
      license,
    );
    const prefix = `pf-term-${entry.id}`;
    if (!end || (entry.pending && !start))
      return {
        error: entry.pending
          ? "Isi periode baru atau pilih Tanggal belum tersedia."
          : "Isi tanggal akhir layanan.",
        field: `${prefix}-${entry.pending && !start ? "start" : "end"}`,
      };
    if ((start && end < start) || (earliest && start && start < earliest))
      return {
        error: "Periksa tanggal mulai dan akhir periode layanan.",
        field: `${prefix}-${entry.pending && earliest && start && start < earliest ? "start" : "end"}`,
      };
    if (!entry.pending && !input?.reason?.trim())
      return {
        error: "Isi alasan koreksi periode.",
        field: `${prefix}-reason`,
      };
    if (
      (single && followsLicense(entry.kind)) ||
      (!entry.pending &&
        followsLicense(entry.kind) &&
        license === entry.ends_on &&
        entries.filter((e) => e.ends_on === license).length === 1)
    )
      newLicense = end;
    periods.push({
      id: entry.id,
      revision: entry.revision,
      ends_on: end,
      amount,
      ...(entry.pending
        ? { starts_on: start }
        : { reason: input?.reason?.trim() }),
    });
    if (amount !== null) known = true;
    total += amount ?? 0;
  }
  if (total > value) {
    const term = entries.find(
      (e) => !draft.terms?.[e.id]?.later && (e.pending || draft.terms?.[e.id]),
    );
    const row = services.at(-1);
    return {
      error:
        "Total nilai kontrak melebihi nilai deal. Periksa alokasi tiap layanan.",
      field: row
        ? `pf-service-${row.key}-amount`
        : term
          ? `pf-term-${term.id}-value`
          : "pf-deal",
    };
  }
  return {
    total: known ? total : undefined,
    fields: {
      ...(initial.length ? { renewal_services: initial } : {}),
      ...(periods.length ? { renewal_periods: periods } : {}),
      ...(newLicense !== undefined ? { license_end: newLicense } : {}),
    },
  };
}
