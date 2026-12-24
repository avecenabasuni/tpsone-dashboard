// Langkah berikutnya dari AI. AI hanya menulis saran; semua aksi dimulai pengguna.
import { queryOptions } from "@tanstack/react-query";
import type { NextStep } from "../../shared/types";
import { api } from "./api";
import { unwrap } from "./api-error";
import type { FunnelFilters } from "./projects";
import { queryKeys } from "./query-keys";

/** Saran untuk satu deal, atau untuk deal yang cocok dengan filter Funnel. */
export type NextStepSource =
  | { project: string }
  | { filters: Omit<FunnelFilters, "sort" | "page" | "page_size"> };

function toQuery(filters: object): Record<string, string> {
  return Object.fromEntries(
    Object.entries(filters)
      .filter(([, value]) => value !== undefined && value !== "")
      .map(([key, value]) => [key, String(value)]),
  );
}

export function nextStepsQueryOptions(source: NextStepSource) {
  if ("project" in source) {
    const id = source.project;
    return queryOptions({
      queryKey: queryKeys.projects.nextSteps({ project: id }),
      queryFn: () =>
        unwrap(api.api.projects[":id"]["next-steps"].$get({ param: { id } })),
    });
  }
  const query = toQuery(source.filters);
  return queryOptions({
    queryKey: queryKeys.projects.nextSteps(query),
    queryFn: () => unwrap(api.api["next-steps"].$get({ query })),
  });
}

export function generateNextSteps(source: NextStepSource) {
  return "project" in source
    ? unwrap(
        api.api.projects[":id"]["next-steps"].$post({
          param: { id: source.project },
        }),
      )
    : unwrap(api.api["next-steps"].$post({ json: toQuery(source.filters) }));
}

const EVENT_MINUTES = 60;

/** Form event Google Calendar yang sudah terisi. Undangan baru terkirim setelah disimpan di sana. */
export function calendarUrl(step: NextStep, account: string): string {
  const time = step.due_time ?? "10:00";
  // Dihitung sebagai jam dinding; zona waktunya dikirim lewat `ctz`.
  const stamp = (addMinutes: number) =>
    new Date(Date.parse(`${step.due}T${time}:00Z`) + addMinutes * 60_000)
      .toISOString()
      .replace(/[-:]|\.\d{3}Z$/g, "");
  const url = new URL("https://calendar.google.com/calendar/render");
  url.search = new URLSearchParams({
    action: "TEMPLATE",
    text: step.subject ?? step.title,
    dates: `${stamp(0)}/${stamp(EVENT_MINUTES)}`,
    ctz: "Asia/Jakarta",
    ...(step.message ? { details: step.message } : {}),
    ...(step.contact?.email ? { add: step.contact.email } : {}),
    authuser: account,
  }).toString();
  return url.href;
}

/** Draft email di Gmail. Tujuan dikosongkan bila alamatnya belum ada di RADAR. */
export function mailUrl(step: NextStep, account: string): string {
  const url = new URL("https://mail.google.com/mail/");
  url.search = new URLSearchParams({
    authuser: account,
    view: "cm",
    fs: "1",
    to: step.contact?.email ?? "",
    su: step.subject ?? step.title,
    body: step.message ?? "",
  }).toString();
  return url.href;
}

export const CONTACT_LABELS: Record<
  NonNullable<NextStep["contact"]>["type"],
  string
> = {
  sales: "Sales",
  customer: "Customer",
  colleague: "Rekan di deal ini",
};
