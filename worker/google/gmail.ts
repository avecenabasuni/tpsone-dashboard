// Klien Gmail (REST + zod). Hanya baca: gmail.readonly.
import { z } from "zod";
import { googleGet } from "./http";

const GMAIL_BASE = "https://gmail.googleapis.com/gmail/v1/users/me/messages";

/** Maksimum email yang diambil metadata-nya dalam satu panggilan. */
export const MAX_METADATA_IDS = 8;
/** Batas panjang isi email yang dikembalikan. */
export const MAX_BODY_CHARS = 3000;

export type GmailMessageMeta = {
  gmailId: string;
  threadId: string;
  /** Header Message-ID tanpa tanda `<>`. */
  messageIdHeader: string | null;
  from: string;
  to: string;
  cc: string;
  subject: string;
  /** `internalDate` dalam epoch ms. */
  date: number;
  snippet: string;
};

export type GmailMessageFull = Omit<GmailMessageMeta, "snippet"> & {
  body: string;
  truncated: boolean;
};

const listSchema = z.object({
  messages: z
    .array(z.object({ id: z.string(), threadId: z.string() }))
    .optional(),
});

const headerSchema = z.object({ name: z.string(), value: z.string() });

type Part = {
  mimeType?: string | undefined;
  filename?: string | undefined;
  body?: { data?: string | undefined } | undefined;
  parts?: Part[] | undefined;
};

const partSchema: z.ZodType<Part> = z.lazy(() =>
  z.object({
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    body: z.object({ data: z.string().optional() }).optional(),
    parts: z.array(partSchema).optional(),
  }),
);

const messageSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  internalDate: z.string(),
  snippet: z.string().optional(),
  payload: z.object({
    headers: z.array(headerSchema).optional(),
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    body: z.object({ data: z.string().optional() }).optional(),
    parts: z.array(partSchema).optional(),
  }),
});

type GmailMessage = z.infer<typeof messageSchema>;

export async function searchMessages(
  accessToken: string,
  params: { q: string; maxResults: number },
  fetchFn: typeof fetch = fetch,
): Promise<{ id: string; threadId: string }[]> {
  const url = new URL(GMAIL_BASE);
  if (params.q) url.searchParams.set("q", params.q);
  url.searchParams.set("maxResults", String(params.maxResults));
  const result = await googleGet(
    accessToken,
    url.toString(),
    listSchema,
    fetchFn,
  );
  return result.messages ?? [];
}

function header(message: GmailMessage, name: string): string | null {
  const lower = name.toLowerCase();
  const found = message.payload.headers?.find(
    (h) => h.name.toLowerCase() === lower,
  );
  return found ? found.value : null;
}

function stripAngle(value: string): string {
  return value.trim().replace(/^<+/, "").replace(/>+$/, "");
}

function toMeta(message: GmailMessage): GmailMessageMeta {
  const messageId = header(message, "Message-ID");
  return {
    gmailId: message.id,
    threadId: message.threadId,
    messageIdHeader: messageId ? stripAngle(messageId) : null,
    from: header(message, "From") ?? "",
    to: header(message, "To") ?? "",
    cc: header(message, "Cc") ?? "",
    subject: header(message, "Subject") ?? "",
    date: Number(message.internalDate),
    snippet: message.snippet ?? "",
  };
}

export async function getMessageMetadata(
  accessToken: string,
  ids: string[],
  fetchFn: typeof fetch = fetch,
): Promise<GmailMessageMeta[]> {
  return Promise.all(
    ids.slice(0, MAX_METADATA_IDS).map(async (id) => {
      const url = new URL(`${GMAIL_BASE}/${encodeURIComponent(id)}`);
      url.searchParams.set("format", "metadata");
      for (const name of [
        "From",
        "To",
        "Cc",
        "Subject",
        "Date",
        "Message-ID",
      ]) {
        url.searchParams.append("metadataHeaders", name);
      }
      const message = await googleGet(
        accessToken,
        url.toString(),
        messageSchema,
        fetchFn,
      );
      return toMeta(message);
    }),
  );
}

function decodeBase64Url(data: string): string {
  const base64 = data.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

/** Telusuri bagian MIME secara rekursif; kembalikan bagian pertama yang cocok. */
function findPart(part: Part, mimeType: string): { data: string } | null {
  if (part.mimeType === mimeType && !part.filename && part.body?.data) {
    return { data: part.body.data };
  }
  for (const child of part.parts ?? []) {
    const found = findPart(child, mimeType);
    if (found) return found;
  }
  return null;
}

const BLOCK_TAGS = new Set(["p", "div", "li", "tr"]);
const DROPPED_TAGS = new Set(["script", "style", "head"]);

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

function tidyWhitespace(text: string): string {
  return text
    .replace(/\r/g, "")
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function htmlToText(html: string): Promise<string> {
  const rewritten = new HTMLRewriter()
    .on("*", {
      element(element) {
        const tag = element.tagName.toLowerCase();
        if (DROPPED_TAGS.has(tag)) {
          element.remove();
        } else if (tag === "br") {
          element.replace("\n");
        } else if (BLOCK_TAGS.has(tag)) {
          element.before("\n");
          element.after("\n");
          element.removeAndKeepContent();
        } else {
          element.removeAndKeepContent();
        }
      },
    })
    .transform(new Response(html));
  return tidyWhitespace(decodeEntities(await rewritten.text()));
}

async function extractBody(message: GmailMessage): Promise<string> {
  const root: Part = message.payload;
  const plain = findPart(root, "text/plain");
  if (plain) return tidyWhitespace(decodeBase64Url(plain.data));
  const html = findPart(root, "text/html");
  if (html) return htmlToText(decodeBase64Url(html.data));
  return "";
}

export async function readMessage(
  accessToken: string,
  id: string,
  fetchFn: typeof fetch = fetch,
): Promise<GmailMessageFull> {
  const url = new URL(`${GMAIL_BASE}/${encodeURIComponent(id)}`);
  url.searchParams.set("format", "full");
  const message = await googleGet(
    accessToken,
    url.toString(),
    messageSchema,
    fetchFn,
  );
  const { snippet: _snippet, ...meta } = toMeta(message);
  const text = await extractBody(message);
  const truncated = text.length > MAX_BODY_CHARS;
  return {
    ...meta,
    body: truncated ? text.slice(0, MAX_BODY_CHARS) : text,
    truncated,
  };
}
