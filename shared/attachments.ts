// Aturan lampiran deal yang dipakai server (validasi) dan client (UX).

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_PROJECT = 50;
export const ATTACHMENT_NAME_MAX = 120;

/** Tipe file yang diterima, per ekstensi. `magic` = tanda isi file. */
export const ATTACHMENT_TYPES = {
  pdf: { mime: "application/pdf", magic: "pdf" },
  docx: {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    magic: "zip",
  },
  xlsx: {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    magic: "zip",
  },
  pptx: {
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    magic: "zip",
  },
  png: { mime: "image/png", magic: "png" },
  jpg: { mime: "image/jpeg", magic: "jpeg" },
  jpeg: { mime: "image/jpeg", magic: "jpeg" },
  csv: { mime: "text/csv", magic: "text" },
  txt: { mime: "text/plain", magic: "text" },
} as const;

export type AttachmentExtension = keyof typeof ATTACHMENT_TYPES;

export const ATTACHMENT_ACCEPT = Object.keys(ATTACHMENT_TYPES)
  .map((ext) => `.${ext}`)
  .join(",");

export function extensionOf(name: string): AttachmentExtension | null {
  const dot = name.lastIndexOf(".");
  // Wajib ada nama sebelum titik: "pdf" atau ".pdf" saja bukan file PDF.
  if (dot <= 0) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  return Object.hasOwn(ATTACHMENT_TYPES, ext)
    ? (ext as AttachmentExtension)
    : null;
}

// Karakter format tersembunyi (mis. U+202E pembalik arah) bisa memalsukan
// tampilan nama file.
const FORMAT_CHARS = /[\p{Cf}\u2028\u2029]/u;

/** Nama file aman untuk tampilan dan header unduhan. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  let out = "";
  for (const char of base) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 32 || code === 127 || FORMAT_CHARS.test(char)) continue;
    out += /["<>:|?*]/.test(char) ? "_" : char;
  }
  out = out.trim().replace(/^\.+/, "");
  // Dihitung per code point supaya emoji tidak terpotong setengah.
  const chars = Array.from(out);
  if (chars.length <= ATTACHMENT_NAME_MAX) return out;
  const dot = out.lastIndexOf(".");
  const ext = dot > 0 ? Array.from(out.slice(dot)) : [];
  return [...chars.slice(0, ATTACHMENT_NAME_MAX - ext.length), ...ext].join("");
}

/** Apakah awal isi file cocok dengan tipenya (bukan sekadar ganti ekstensi). */
export function matchesMagic(
  ext: AttachmentExtension,
  head: Uint8Array,
): boolean {
  const starts = (...bytes: number[]) =>
    bytes.every((byte, index) => head[index] === byte);
  switch (ATTACHMENT_TYPES[ext].magic) {
    case "pdf":
      return starts(0x25, 0x50, 0x44, 0x46, 0x2d);
    case "zip":
      return starts(0x50, 0x4b, 0x03, 0x04);
    case "png":
      return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "jpeg":
      return starts(0xff, 0xd8, 0xff);
    case "text":
      // Teks: tidak boleh ada byte NUL di awal file.
      return !head.includes(0);
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}
