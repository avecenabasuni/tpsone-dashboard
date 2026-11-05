// Hasil tool AI yang terstruktur. Tool tidak pernah melempar exception.
import { AppError } from "../../errors";

export type ToolFailure = { ok: false; code: string; message: string };

export function toolFailure(code: string, message: string): ToolFailure {
  return { ok: false, code, message };
}

/**
 * Jalankan isi tool. `AppError` dipetakan ke code dan message-nya. Jika error
 * punya `fields`, nilainya ikut di message supaya AI tahu field mana yang
 * salah. Error lain menjadi `internal` dengan `internalMessage`, dan hanya
 * requestId serta nama tool yang dicatat ke log (tanpa pesan error, karena
 * bisa memuat data pengguna).
 */
export async function runTool<T extends object>(
  toolName: string,
  requestId: string | undefined,
  fn: () => Promise<T | ToolFailure>,
  internalMessage = "Terjadi kesalahan saat membaca data.",
): Promise<({ ok: true } & T) | ToolFailure> {
  try {
    const result = await fn();
    if ("ok" in result && result.ok === false) return result as ToolFailure;
    return { ok: true as const, ...(result as T) };
  } catch (error) {
    if (error instanceof AppError) {
      const details = error.fields ? Object.values(error.fields).join(" ") : "";
      return toolFailure(
        error.code,
        details ? `${error.message}. ${details}` : error.message,
      );
    }
    console.log(
      JSON.stringify({
        level: "error",
        event: "tool_error",
        tool: toolName,
        requestId: requestId ?? "unknown",
      }),
    );
    return toolFailure("internal", internalMessage);
  }
}
