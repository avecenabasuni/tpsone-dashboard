// Jawaban AI kadang memuat nama field, nama tool, atau id deal dari data yang
// ia baca. Di sini semuanya diganti dengan istilah yang dipakai di halaman.
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import { STAGES } from "@shared/stages";
import type { UIMessage } from "ai";

const TERMS: Record<string, string> = {
  ...Object.fromEntries(STAGES.map(({ key, label }) => [key, label])),
  ...FUNNEL_STATUS_LABELS,
  current_stage: "stage",
  days_since_update: "hari tanpa update",
  deal_currency: "mata uang",
  deal_value: "nilai deal",
  dq_actual: "realisasi laporan DQ",
  funnel_status: "status funnel",
  is_stale: "perlu diupdate",
  last_update: "update terakhir",
  needs_update: "perlu diupdate",
  pipeline_value_idr: "nilai pipeline rupiah",
  pipeline_value_usd: "nilai pipeline dolar",
  poc_end: "tanggal selesai POC",
  poc_overdue: "POC lewat jadwal",
  poc_result: "hasil POC",
  poc_start: "tanggal mulai POC",
  radar_won: "Close Won di RADAR",
  target_close_month: "target close",
  target_close_overdue: "target close lewat",
  cert_summary: "data sertifikasi",
  funnel_summary: "ringkasan funnel",
  get_project: "detail deal",
  list_activities: "data aktivitas",
  recent_changes: "riwayat perubahan",
  search_projects: "data funnel",
  show_steps: "kartu langkah",
  target_summary: "data target",
};

// Kata biasa seperti "won" atau "sizing" hanya diganti bila ditulis sebagai kode.
const WORDS = Object.keys(TERMS).filter((key) => key.includes("_"));
const CODE = /`([^`\n]+)`/g;
const WORD = new RegExp(`\\b(?:${WORDS.join("|")})\\b`, "g");

// "tanggal selesai POC (`poc_end`)" menjadi istilah yang sama dua kali.
const REPEATED = new RegExp(
  `(${WORDS.map((key) => TERMS[key]).join("|")}) \\(\\1\\)`,
  "gi",
);

/** Id semua deal yang dibaca AI di percakapan ini. */
export function dealIdsOf(messages: readonly UIMessage[]): Set<string> {
  const ids = new Set<string>();
  for (const { parts } of messages) {
    for (const part of parts) {
      if (!("output" in part)) continue;
      const output = part.output as {
        project?: { id?: unknown };
        projects?: unknown;
      } | null;
      const found = Array.isArray(output?.projects) ? output.projects : [];
      for (const project of [output?.project, ...found]) {
        const id = (project as { id?: unknown } | null | undefined)?.id;
        if (typeof id === "string") ids.add(id);
      }
    }
  }
  return ids;
}

export function readableAnswer(text: string, dealIds: ReadonlySet<string>) {
  let out = text;
  for (const id of dealIds) {
    if (!out.includes(id)) continue;
    // Bersama pemisah atau kurungnya: "PT A – `id` → isi" menjadi "PT A → isi".
    const quoted = `\`?${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\`?`;
    out = out
      .replace(new RegExp(`\\s*\\((?:id:? ?)?${quoted}\\)`, "g"), "")
      .replace(new RegExp(`\\s*[–—,-]?\\s*${quoted}(?![\\w-])`, "g"), "");
  }
  return out
    .replace(CODE, (whole, code: string) => TERMS[code.trim()] ?? whole)
    .replace(WORD, (word) => TERMS[word] ?? word)
    .replace(REPEATED, "$1");
}
