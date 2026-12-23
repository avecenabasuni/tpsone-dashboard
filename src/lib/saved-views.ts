import type { SavedViewCreateInput } from "@shared/schemas/saved-views";
import { queryOptions } from "@tanstack/react-query";
import { api } from "./api";
import { unwrap } from "./api-error";

export const savedViewsKey = ["saved-views", "funnel"] as const;

export const funnelSavedViewsQueryOptions = queryOptions({
  queryKey: savedViewsKey,
  queryFn: () =>
    unwrap(api.api["saved-views"].$get({ query: { page: "funnel" } })),
});

export function createSavedView(input: SavedViewCreateInput) {
  return unwrap(api.api["saved-views"].$post({ json: input }));
}

export function deleteSavedView(id: string) {
  return unwrap(api.api["saved-views"][":id"].$delete({ param: { id } }));
}

const HIDDEN_KEY = "radar:funnel-hidden-columns";
/** Tersembunyi sampai pengguna memilih kolomnya sendiri. */
const DEFAULT_HIDDEN = ["license_end"];

/** Kolom tersembunyi terakhir (per browser) bila tidak memakai tampilan tersimpan. */
export function readHiddenColumns(): string[] {
  try {
    const stored = localStorage.getItem(HIDDEN_KEY);
    if (stored === null) return [...DEFAULT_HIDDEN];
    const value: unknown = JSON.parse(stored);
    return Array.isArray(value)
      ? value.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

export function writeHiddenColumns(ids: string[]): void {
  localStorage.setItem(HIDDEN_KEY, JSON.stringify(ids));
}

const CHARTS_KEY = "radar:funnel-charts";

/** Grafik Funnel tampil kecuali pengguna menyembunyikannya di browser ini. */
export function readChartsVisible(): boolean {
  try {
    return localStorage.getItem(CHARTS_KEY) !== "hidden";
  } catch {
    return true;
  }
}

export function writeChartsVisible(visible: boolean): void {
  localStorage.setItem(CHARTS_KEY, visible ? "visible" : "hidden");
}
