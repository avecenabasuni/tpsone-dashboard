// Enkripsi nilai rahasia yang disimpan di D1 (API key provider AI).
//
// AES-256-GCM dengan kunci yang diturunkan (HKDF-SHA-256) dari secret server
// `AI_PROVIDER_SECRET`. Setiap nilai memakai IV acak 12 byte; hasilnya
// disimpan sebagai `v1.<iv base64url>.<ciphertext base64url>`. Nilai asli
// tidak pernah dikirim ke client atau ditulis ke log/audit.
import { AppError } from "../errors";

const VERSION = "v1";
const MIN_SECRET_LENGTH = 32;
const INFO = new TextEncoder().encode("radar/ai-provider-key/v1");

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Secret server wajib ada dan cukup panjang; kalau tidak, gagal dengan pesan jelas. */
function requireSecret(secret: string | undefined): string {
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new AppError(
      "internal",
      "Server belum dikonfigurasi untuk menyimpan API key (AI_PROVIDER_SECRET). Hubungi pengelola server.",
    );
  }
  return secret;
}

async function deriveKey(secret: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    "HKDF",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: INFO },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Enkripsi `plaintext` dengan secret server. */
export async function sealSecret(
  secret: string | undefined,
  plaintext: string,
): Promise<string> {
  const key = await deriveKey(requireSecret(secret));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(plaintext),
    ),
  );
  return `${VERSION}.${toBase64Url(iv)}.${toBase64Url(ciphertext)}`;
}

/**
 * Buka nilai hasil `sealSecret`. Gagal (secret server berganti atau data
 * rusak) dilempar sebagai error yang meminta admin mengisi ulang API key.
 */
export async function openSecret(
  secret: string | undefined,
  sealed: string,
): Promise<string> {
  const key = await deriveKey(requireSecret(secret));
  const [version, ivPart, dataPart] = sealed.split(".");
  if (version !== VERSION || !ivPart || !dataPart) {
    throw unreadable();
  }
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64Url(ivPart) },
      key,
      fromBase64Url(dataPart),
    );
    return new TextDecoder().decode(plaintext);
  } catch {
    throw unreadable();
  }
}

function unreadable(): AppError {
  return new AppError(
    "conflict",
    "API key provider AI tidak bisa dibaca (kunci server berubah). Isi ulang API key di menu API.",
  );
}

/** Petunjuk API key untuk UI: hanya 4 karakter terakhir. */
export function secretHint(plaintext: string): string {
  const tail = plaintext.trim().slice(-4);
  return tail.length === 4 ? `…${tail}` : "…";
}
