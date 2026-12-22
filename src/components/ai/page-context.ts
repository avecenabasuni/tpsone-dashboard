// Konteks halaman yang dikirim ke server bersama pesan user, supaya AI tahu
// user sedang melihat apa (halaman, deal yang terbuka, bulan laporan).
import { useRouterState } from "@tanstack/react-router";

export type PageContext = {
  path: string;
  project_id?: string;
  month?: string;
};

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_PROJECT_ID_CHARS = 64;

export function usePageContext(): PageContext {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({ select: (s) => s.location.search }) as Record<
    string,
    unknown
  >;
  const project = search.project;
  const month = search.month;
  return {
    path,
    ...(typeof project === "string" &&
    project.length > 0 &&
    project.length <= MAX_PROJECT_ID_CHARS
      ? { project_id: project }
      : {}),
    ...(typeof month === "string" && MONTH_PATTERN.test(month)
      ? { month }
      : {}),
  };
}
