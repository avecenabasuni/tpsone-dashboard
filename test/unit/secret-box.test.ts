import { describe, expect, it } from "vitest";
import {
  openSecret,
  sealSecret,
  secretHint,
} from "../../worker/crypto/secret-box";

const SECRET = "unit-test-secret-0123456789-abcdefghijklmnop";

describe("secret-box", () => {
  it("seal lalu open mengembalikan nilai asli; ciphertext tidak memuat plaintext", async () => {
    const sealed = await sealSecret(SECRET, "sk-test-abcdef123456");
    expect(sealed.startsWith("v1.")).toBe(true);
    expect(sealed).not.toContain("sk-test-abcdef123456");
    expect(await openSecret(SECRET, sealed)).toBe("sk-test-abcdef123456");
  });

  it("IV acak: nilai sama menghasilkan ciphertext berbeda", async () => {
    const a = await sealSecret(SECRET, "same-value-123456");
    const b = await sealSecret(SECRET, "same-value-123456");
    expect(a).not.toBe(b);
  });

  it("secret server berbeda atau data rusak tidak bisa dibuka", async () => {
    const sealed = await sealSecret(SECRET, "sk-test-abcdef123456");
    await expect(
      openSecret("other-secret-0123456789-abcdefghijklmnop", sealed),
    ).rejects.toThrow(/tidak bisa dibaca/);
    await expect(openSecret(SECRET, "v1.rusak")).rejects.toThrow(
      /tidak bisa dibaca/,
    );
  });

  it("secret server kosong atau pendek ditolak dengan pesan jelas", async () => {
    await expect(sealSecret(undefined, "value-123456")).rejects.toThrow(
      /AI_PROVIDER_SECRET/,
    );
    await expect(sealSecret("pendek", "value-123456")).rejects.toThrow(
      /AI_PROVIDER_SECRET/,
    );
  });

  it("hint hanya empat karakter terakhir", () => {
    expect(secretHint("sk-test-abcdef123456")).toBe("…3456");
    expect(secretHint("abc")).toBe("…");
  });
});
