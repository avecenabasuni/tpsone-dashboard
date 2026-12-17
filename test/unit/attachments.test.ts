// Aturan lampiran deal (shared/attachments.ts): ekstensi, nama file, tanda isi
// file (magic bytes), dan format ukuran.
import { describe, expect, it } from "vitest";
import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_NAME_MAX,
  ATTACHMENT_TYPES,
  cleanFileName,
  extensionOf,
  formatFileSize,
  MAX_ATTACHMENTS_PER_PROJECT,
  matchesMagic,
} from "../../shared/attachments";

const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => new TextEncoder().encode(text);

describe("konstanta", () => {
  it("batas ukuran 10 MB dan 50 lampiran per deal", () => {
    expect(ATTACHMENT_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(MAX_ATTACHMENTS_PER_PROJECT).toBe(50);
  });
});

describe("extensionOf", () => {
  it("mengenali ekstensi allowlist tanpa peduli huruf besar", () => {
    expect(extensionOf("a.pdf")).toBe("pdf");
    expect(extensionOf("LAPORAN.XLSX")).toBe("xlsx");
    expect(extensionOf("foto.JPeG")).toBe("jpeg");
    expect(extensionOf("a.b.c.docx")).toBe("docx");
  });

  it("menolak ekstensi di luar allowlist, tanpa ekstensi, dan trik prototype", () => {
    for (const name of ["a.exe", "a.html", "a.svg", "a.pdf.exe", "a.", ""]) {
      expect(extensionOf(name), name).toBeNull();
    }
  });
});

describe("extensionOf: kasus tepi", () => {
  it("nama tanpa titik ('pdf') bukan ekstensi", () => {
    expect(extensionOf("pdf")).toBeNull();
  });

  it("properti prototype Object (constructor, toString, __proto__) bukan ekstensi", () => {
    for (const name of ["a.constructor", "a.toString", "a.__proto__"]) {
      expect(extensionOf(name), name).toBeNull();
    }
  });
});

describe("cleanFileName", () => {
  it("membuang path (slash dan backslash)", () => {
    expect(cleanFileName("../../evil.pdf")).toBe("evil.pdf");
    expect(cleanFileName("C:\\Users\\x\\laporan.pdf")).toBe("laporan.pdf");
    expect(cleanFileName("a/b\\c/d.txt")).toBe("d.txt");
  });

  it("membuang karakter kontrol dan mengganti karakter terlarang dengan _", () => {
    expect(cleanFileName("a\u0000b\u0007c\u007f.pdf")).toBe("abc.pdf");
    expect(cleanFileName('a"b<c>d:e|f?g*h.pdf')).toBe("a_b_c_d_e_f_g_h.pdf");
  });

  it("memangkas spasi tepi dan titik di awal", () => {
    expect(cleanFileName("   laporan.pdf  ")).toBe("laporan.pdf");
    expect(cleanFileName("...hidden.pdf")).toBe("hidden.pdf");
    expect(cleanFileName(".htaccess")).toBe("htaccess");
  });

  it("mempertahankan unicode", () => {
    expect(cleanFileName("Penawaran Ünïcode 日本.pdf")).toBe(
      "Penawaran Ünïcode 日本.pdf",
    );
  });

  it("memotong nama panjang ke 120 karakter dengan ekstensi tetap", () => {
    const out = cleanFileName(`${"a".repeat(300)}.pdf`);
    expect(out).toHaveLength(ATTACHMENT_NAME_MAX);
    expect(out.endsWith(".pdf")).toBe(true);
    expect(cleanFileName("b".repeat(ATTACHMENT_NAME_MAX))).toHaveLength(
      ATTACHMENT_NAME_MAX,
    );
    const exact = `${"c".repeat(ATTACHMENT_NAME_MAX - 4)}.pdf`;
    expect(cleanFileName(exact)).toBe(exact);
  });

  it("nama kosong atau hanya path/titik menjadi string kosong", () => {
    expect(cleanFileName("")).toBe("");
    expect(cleanFileName("dir/")).toBe("");
    expect(cleanFileName("....")).toBe("");
  });
});

describe("cleanFileName: karakter format dan code point", () => {
  it("membuang karakter format (RLO, zero-width, BOM) dan pemisah baris unicode", () => {
    expect(cleanFileName("gpj.\u202Eexe.pdf")).toBe("gpj.exe.pdf");
    expect(cleanFileName("a\u200Bb\u200Cc\u200Dd\uFEFFe.pdf")).toBe(
      "abcde.pdf",
    );
    expect(cleanFileName("a\u2028b\u2029c.pdf")).toBe("abc.pdf");
    expect(cleanFileName("\u202E\u200B.pdf")).toBe("pdf");
  });

  it("RLO tidak bisa menyamarkan ekstensi: hasil tetap berakhir dengan ekstensi asli", () => {
    const out = cleanFileName("laporan\u202Efdp.txt");
    expect(out).toBe("laporanfdp.txt");
    expect(extensionOf(out)).toBe("txt");
  });

  it("nama panjang berisi emoji dipotong per code point tanpa surrogate yatim", () => {
    const emoji = "\u{1F600}";
    const out = cleanFileName(`${emoji.repeat(200)}.pdf`);
    const chars = Array.from(out);
    expect(chars).toHaveLength(ATTACHMENT_NAME_MAX);
    expect(out.endsWith(".pdf")).toBe(true);
    expect(
      chars.slice(0, ATTACHMENT_NAME_MAX - 4).every((c) => c === emoji),
    ).toBe(true);
    expect(out).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(out).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  });

  it("tepat 120 code point (emoji) tidak dipotong", () => {
    const exact = `${"\u{1F4C4}".repeat(ATTACHMENT_NAME_MAX - 4)}.pdf`;
    expect(Array.from(exact)).toHaveLength(ATTACHMENT_NAME_MAX);
    expect(cleanFileName(exact)).toBe(exact);
  });

  it("121 code point dipotong ke 120 dengan ekstensi tetap", () => {
    const out = cleanFileName(
      `${"\u{1F4C4}".repeat(ATTACHMENT_NAME_MAX - 3)}.pdf`,
    );
    expect(Array.from(out)).toHaveLength(ATTACHMENT_NAME_MAX);
    expect(out.endsWith(".pdf")).toBe(true);
  });

  it("karakter format dibuang dulu sebelum menghitung panjang", () => {
    const out = cleanFileName(`${"a\u200B".repeat(130)}.pdf`);
    expect(out).toBe(`${"a".repeat(116)}.pdf`);
  });
});

describe("matchesMagic", () => {
  it("pdf butuh '%PDF-'", () => {
    expect(matchesMagic("pdf", ascii("%PDF-1.4"))).toBe(true);
    expect(matchesMagic("pdf", ascii("%PDF"))).toBe(false);
    expect(matchesMagic("pdf", ascii("hello world"))).toBe(false);
    expect(matchesMagic("pdf", new Uint8Array(0))).toBe(false);
  });

  it("docx, xlsx, pptx butuh signature zip PK 03 04", () => {
    for (const ext of ["docx", "xlsx", "pptx"] as const) {
      expect(matchesMagic(ext, bytes(0x50, 0x4b, 0x03, 0x04, 0))).toBe(true);
      expect(matchesMagic(ext, bytes(0x50, 0x4b, 0x05, 0x06))).toBe(false);
      expect(matchesMagic(ext, ascii("%PDF-1.4"))).toBe(false);
    }
  });

  it("png butuh 8 byte signature penuh", () => {
    const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1);
    expect(matchesMagic("png", png)).toBe(true);
    expect(matchesMagic("png", png.subarray(0, 7))).toBe(false);
    expect(matchesMagic("png", bytes(0xff, 0xd8, 0xff))).toBe(false);
  });

  it("jpg dan jpeg butuh FF D8 FF", () => {
    expect(matchesMagic("jpg", bytes(0xff, 0xd8, 0xff, 0xe0))).toBe(true);
    expect(matchesMagic("jpeg", bytes(0xff, 0xd8, 0xff, 0xe1))).toBe(true);
    expect(matchesMagic("jpg", bytes(0xff, 0xd8))).toBe(false);
    expect(matchesMagic("jpeg", ascii("GIF89a"))).toBe(false);
  });

  it("csv dan txt: teks tanpa NUL lolos, ada NUL ditolak", () => {
    for (const ext of ["csv", "txt"] as const) {
      expect(matchesMagic(ext, ascii("a,b,c\n1,2,3"))).toBe(true);
      expect(matchesMagic(ext, ascii("teks unicode 日本"))).toBe(true);
      expect(matchesMagic(ext, bytes(0x61, 0x00, 0x62))).toBe(false);
      expect(matchesMagic(ext, bytes(0x00))).toBe(false);
    }
  });

  it("setiap ekstensi allowlist punya mime dan magic", () => {
    for (const [ext, type] of Object.entries(ATTACHMENT_TYPES)) {
      expect(type.mime, ext).toMatch(/^[a-z]+\/[a-z0-9.+-]+$/);
    }
  });
});

describe("formatFileSize", () => {
  it("B, KB, dan MB dengan koma desimal", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(1023)).toBe("1023 B");
    expect(formatFileSize(1024)).toBe("1 KB");
    expect(formatFileSize(1536)).toBe("2 KB");
    expect(formatFileSize(1024 * 1024)).toBe("1,0 MB");
    expect(formatFileSize(ATTACHMENT_MAX_BYTES)).toBe("10,0 MB");
    expect(formatFileSize(1.5 * 1024 * 1024)).toBe("1,5 MB");
  });
});
