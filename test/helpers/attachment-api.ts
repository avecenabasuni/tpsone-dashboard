// Helper request multipart untuk lampiran deal. `api()` selalu mengirim JSON,
// sedangkan unggahan butuh FormData (content-type + boundary diisi fetch).
import { exports } from "cloudflare:workers";
import { ORIGIN } from "./api";

export const PDF_BYTES = new TextEncoder().encode(
  "%PDF-1.7\nisi pdf uji\n%%EOF",
);

export function uploadAttachment(
  projectId: string,
  options: {
    cookie?: string;
    headers?: Record<string, string>;
    name?: string;
    bytes?: Uint8Array;
    /** Kirim form tanpa field `file`. */
    omitFile?: boolean;
  } = {},
): Promise<Response> {
  const form = new FormData();
  if (!options.omitFile) {
    const bytes = options.bytes ?? PDF_BYTES;
    form.append(
      "file",
      new File([bytes as BlobPart], options.name ?? "penawaran.pdf"),
    );
  } else {
    form.append("other", "x");
  }
  const headers: Record<string, string> = {
    ...options.headers,
    origin: ORIGIN,
  };
  if (options.cookie) headers.cookie = options.cookie;
  return exports.default.fetch(
    `${ORIGIN}/api/projects/${projectId}/attachments`,
    {
      method: "POST",
      headers,
      body: form,
    },
  );
}
