import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// Animasi yang berjalan terus hanya boleh mengubah properti yang dikerjakan
// GPU. Yang lain (mis. background-position atau sudut gradien) membuat browser
// menggambar ulang 60 kali per detik selama halaman terbuka.
const CHEAP = new Set(["opacity", "transform", "translate", "rotate", "scale"]);
/** Hanya tampil selama memuat. */
const WHILE_LOADING = new Set(["skeleton-shimmer"]);

const css = env.INDEX_CSS.replace(/\/\*[\s\S]*?\*\//g, "");

/** Isi blok `{ ... }` yang dimulai pada atau setelah `from`. */
function block(from: number): string {
  const open = css.indexOf("{", from);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error("Blok CSS tidak ditutup");
}

const endless = [
  ...new Set(
    [...css.matchAll(/animation:\s*([\w-]+)[^;]*\binfinite\b/g)].map(
      ([, name = ""]) => name,
    ),
  ),
].filter((name) => !WHILE_LOADING.has(name));

describe("animasi yang berjalan terus", () => {
  it("menggerakkan sorotan AI tanpa memutar seluruh gradien", () => {
    expect(endless).not.toContain("brand-flow");
    expect(endless).not.toContain("ai-glow-spin");
    expect(endless).toContain("ai-orbit");
    expect(endless).not.toContain("login-wave-flow");
    expect(endless).toContain("route-progress-slide");
  });

  it.each(endless)("%s hanya memakai properti ringan", (name) => {
    const frames = block(css.indexOf(`@keyframes ${name} `));
    const used = [...frames.matchAll(/([\w-]+)\s*:/g)].map(([, prop]) => prop);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((prop) => !CHEAP.has(prop ?? ""))).toEqual([]);
  });
});
