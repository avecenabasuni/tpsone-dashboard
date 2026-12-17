// Tool AI untuk menampilkan grafik di chat. Tidak membaca atau mengubah data:
// hanya memvalidasi spesifikasi grafik dari model. Angkanya wajib diambil dari
// tool data lain lebih dulu (aturan di prompt), sehingga grafik hanya memuat
// data yang memang boleh dilihat pengguna.
import { tool } from "ai";
import { chartSpecSchema, chartSpecShape } from "../../../shared/schemas/chart";
import { runTool, toolFailure } from "./result";

export function createChartTools(options: { requestId?: string }) {
  return {
    show_chart: tool({
      description:
        "Menampilkan grafik atau tabel di chat dari angka yang SUDAH didapat dari tool lain di giliran ini (funnel_summary, cert_summary, search_projects, recent_changes, dll.). Jangan mengarang atau memperkirakan angka.",
      inputSchema: chartSpecShape,
      execute: (input) =>
        runTool("show_chart", options.requestId, async () => {
          const parsed = chartSpecSchema.safeParse(input);
          if (!parsed.success) {
            return toolFailure(
              "invalid_chart",
              parsed.error.issues.map((issue) => issue.message).join(" "),
            );
          }
          return { chart: parsed.data };
        }),
    }),
  };
}
