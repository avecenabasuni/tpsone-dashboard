// Normalisasi nama customer dan sales untuk mencegah duplikat
// (`normalized_name`). Agnostik runtime.

/** Kata yang diabaikan saat membandingkan nama perusahaan. */
const IGNORED_WORDS = new Set(["pt", "tbk"]);

/**
 * Bentuk pembanding sebuah nama:
 * 1. Unicode NFKC dan huruf kecil.
 * 2. Tanda baca dan simbol dihapus (contoh "PT." menjadi "pt").
 * 3. Spasi berlebih dirapikan.
 * 4. Kata "pt" dan "tbk" diabaikan.
 *
 * Contoh: "PT. Bukit Asam Tbk" dan "bukit  asam" sama-sama menjadi "bukit asam".
 */
export function normalizeName(name: string): string {
  return name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, "")
    .split(/\s+/)
    .filter((word) => word !== "" && !IGNORED_WORDS.has(word))
    .join(" ");
}
