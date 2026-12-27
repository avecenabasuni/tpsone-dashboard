import type {
  CertificationListResponse,
  CertificationView,
} from "@shared/types";

/** Server lama tidak mengirim has_more. Jangan ajukan offset jika dukungan belum pasti. */
export async function loadCertificationBatches(
  load: (offset?: string) => Promise<CertificationListResponse>,
  signal: AbortSignal,
  onProgress?: (count: number) => void,
): Promise<CertificationListResponse> {
  let batch = await load();
  if (batch.has_more !== true) return batch;

  const rows = new Map<string, CertificationView>();
  let offset = 0;
  while (true) {
    const previousSize = rows.size;
    for (const item of batch.items) rows.set(item.id, item);
    if (batch.has_more !== true)
      return { items: [...rows.values()], has_more: batch.has_more };
    if (rows.size === previousSize)
      throw new Error("Tidak dapat memuat halaman berikutnya. Coba lagi.");
    offset += batch.items.length;
    signal.throwIfAborted();
    onProgress?.(rows.size);
    batch = await load(String(offset));
  }
}
