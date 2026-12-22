// Empty state panel AI: saran bergantung pada halaman yang sedang dibuka.
// `draft` berarti teks masih butuh dilengkapi user (nama deal, dll), jadi
// hanya diisi ke kolom pesan, tidak langsung dikirim.
import { PencilLine, Search, Sparkles } from "lucide-react";
import type { PageContext } from "@/components/ai/page-context";
import { cn } from "@/lib/utils";

type Kind = "read" | "action";

type SuggestionItem = {
  text: string;
  kind: Kind;
  draft?: boolean;
};

const FUNNEL: SuggestionItem[] = [
  { text: "Ringkas deal yang belum update 30 hari", kind: "read" },
  { text: "Deal mana yang paling dekat closing kuartal ini?", kind: "read" },
  { text: "Update next step deal ", kind: "action", draft: true },
  { text: "Buat deal baru untuk customer ", kind: "action", draft: true },
];

const FUNNEL_WITH_DEAL: SuggestionItem[] = [
  { text: "Ringkas deal yang sedang saya buka", kind: "read" },
  { text: "Apa next step yang disarankan untuk deal ini?", kind: "read" },
  { text: "Tambah komentar di deal ini: ", kind: "action", draft: true },
  { text: "Catat aktivitas untuk deal ini: ", kind: "action", draft: true },
];

const ACTIVITIES: SuggestionItem[] = [
  { text: "Rangkum aktivitas tim minggu ini", kind: "read" },
  {
    text: "Catat aktivitas meeting hari ini dengan ",
    kind: "action",
    draft: true,
  },
  { text: "Siapa yang belum mencatat aktivitas minggu ini?", kind: "read" },
];

const DASHBOARD: SuggestionItem[] = [
  { text: "Bandingkan pipeline TPS vs PS bulan ini (grafik)", kind: "read" },
  { text: "Berapa close won bulan ini dan siapa paling banyak?", kind: "read" },
  { text: "Berapa pencapaian target kuartal ini?", kind: "read" },
  { text: "Project mana yang perlu diupdate?", kind: "read" },
];

const HOSHIN: SuggestionItem[] = [
  { text: "Brand mana yang paling jauh dari target tahun ini?", kind: "read" },
  {
    text: "Bandingkan target dan realisasi kuartal ini (grafik)",
    kind: "read",
  },
  { text: "Berapa gap bulan ini untuk brand ", kind: "read", draft: true },
];

const CERTIFICATIONS: SuggestionItem[] = [
  { text: "Sertifikasi apa yang segera expired?", kind: "read" },
  { text: "Ringkas status sertifikasi tim", kind: "read" },
];

const GENERIC: SuggestionItem[] = [
  { text: "Berapa close won bulan ini dan siapa paling banyak?", kind: "read" },
  { text: "Project mana yang perlu diupdate?", kind: "read" },
  {
    text: "Catat aktivitas meeting hari ini dengan ",
    kind: "action",
    draft: true,
  },
  { text: "Ada email penting soal deal minggu ini?", kind: "read" },
];

function suggestionsFor(context: PageContext): SuggestionItem[] {
  const { path } = context;
  if (path.startsWith("/funnel")) {
    return context.project_id ? FUNNEL_WITH_DEAL : FUNNEL;
  }
  if (path.startsWith("/activities")) return ACTIVITIES;
  if (path.startsWith("/dashboard")) return DASHBOARD;
  if (path.startsWith("/certifications")) return CERTIFICATIONS;
  if (path.startsWith("/hoshin")) return HOSHIN;
  return GENERIC;
}

type ChatEmptyStateProps = {
  context: PageContext;
  onSend: (text: string) => void;
  onDraft: (text: string) => void;
};

export function ChatEmptyState({
  context,
  onSend,
  onDraft,
}: ChatEmptyStateProps) {
  const items = suggestionsFor(context);
  return (
    <div className="flex flex-col gap-5 px-1 py-4">
      <div className="space-y-3">
        <span
          aria-hidden="true"
          className="grid size-10 place-items-center rounded-2xl bg-brand-gradient text-white shadow-[0_8px_22px_-10px_var(--brand-shadow)]"
        >
          <Sparkles className="size-5" />
        </span>
        <div className="space-y-1">
          <h3 className="font-semibold text-base">Mau dikerjakan apa?</h3>
          <p className="text-muted-foreground text-sm">
            Tanya data funnel, target, aktivitas, dan sertifikasi, atau minta AI
            menyiapkan perubahan deal. Email dan kalender ikut dibaca bila
            Google Workspace sudah terhubung.
          </p>
        </div>
      </div>
      <ul className="flex flex-col gap-1.5" aria-label="Saran perintah">
        {items.map((item) => (
          <li key={item.text}>
            <button
              type="button"
              onClick={() =>
                item.draft ? onDraft(item.text) : onSend(item.text)
              }
              className={cn(
                "group flex w-full items-start gap-2.5 rounded-xl bg-raised px-3 py-2.5 text-left text-sm outline-none",
                "border border-transparent transition-[border-color,background-color] duration-150 ease-enterprise motion-reduce:transition-none",
                "hover:border-brand/30 focus-visible:ring-[3px] focus-visible:ring-ring/50",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md [&_svg]:size-3",
                  item.kind === "action"
                    ? "bg-brand/10 text-brand"
                    : "bg-secondary text-muted-foreground",
                )}
              >
                {item.kind === "action" ? <PencilLine /> : <Search />}
              </span>
              <span className="min-w-0 flex-1 break-words">
                {item.text}
                <span className="sr-only">
                  {item.kind === "action" ? " (aksi)" : " (pertanyaan)"}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
