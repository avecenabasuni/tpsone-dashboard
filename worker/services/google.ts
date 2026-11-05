// Service koneksi Google Workspace: status dan tes koneksi.
import type { GoogleStatus } from "../../shared/google";
import { AppError } from "../errors";
import { type CalendarEvent, listEvents } from "../google/calendar";
import {
  type GmailMessageMeta,
  getMessageMetadata,
  searchMessages,
} from "../google/gmail";
import { GoogleApiError } from "../google/http";
import { eventLink, gmailLink } from "../google/links";
import {
  getGoogleAccessToken,
  markGoogleReconnectRequired,
  readGoogleStatus,
} from "../google/token";
import type { ServiceCtx } from "./context";

const DAY_MS = 24 * 60 * 60 * 1000;
const TEST_ITEMS = 5;

export async function getGoogleStatus(
  ctx: ServiceCtx,
): Promise<{ status: GoogleStatus }> {
  return { status: await readGoogleStatus(ctx.db, ctx.actor.userId) };
}

/**
 * Petakan error Google ke AppError. Google 401 menandai koneksi perlu
 * dihubungkan ulang. Isi error Google tidak diteruskan ke klien.
 */
export async function mapGoogleError(
  ctx: ServiceCtx,
  error: unknown,
): Promise<AppError> {
  if (error instanceof GoogleApiError && error.kind === "unauthorized") {
    await markGoogleReconnectRequired(ctx.db, ctx.actor.userId);
    return new AppError(
      "google_reconnect_required",
      "Koneksi Google kedaluwarsa, hubungkan ulang.",
    );
  }
  return new AppError(
    "upstream_error",
    "Google tidak bisa dihubungi. Coba lagi sebentar lagi.",
  );
}

export type GoogleTestResult = {
  emails: (GmailMessageMeta & { link: string | null })[];
  events: (CalendarEvent & { link: string })[];
};

export async function testGoogleConnection(
  ctx: ServiceCtx,
  env: Env,
  fetchFn: typeof fetch = fetch,
): Promise<GoogleTestResult> {
  const token = await getGoogleAccessToken(env, ctx.db, ctx.actor.userId);
  if (!token.ok) {
    if (token.code === "google_not_connected") {
      throw new AppError("conflict", "Google Workspace belum terhubung.");
    }
    throw new AppError(
      "google_reconnect_required",
      "Koneksi Google kedaluwarsa, hubungkan ulang.",
    );
  }

  try {
    const found = await searchMessages(
      token.accessToken,
      { q: "", maxResults: TEST_ITEMS },
      fetchFn,
    );
    const [metas, events] = await Promise.all([
      getMessageMetadata(
        token.accessToken,
        found.map((m) => m.id),
        fetchFn,
      ),
      listEvents(
        token.accessToken,
        {
          calendarId: "primary",
          timeMin: new Date(ctx.now).toISOString(),
          timeMax: new Date(ctx.now + 30 * DAY_MS).toISOString(),
          maxResults: TEST_ITEMS,
        },
        fetchFn,
      ),
    ]);
    return {
      emails: metas.slice(0, TEST_ITEMS).map((meta) => ({
        ...meta,
        link: meta.messageIdHeader
          ? gmailLink(meta.messageIdHeader, ctx.actor.email)
          : null,
      })),
      events: events.slice(0, TEST_ITEMS).map((event) => ({
        ...event,
        link: eventLink(event.htmlLink, ctx.actor.email),
      })),
    };
  } catch (error) {
    throw await mapGoogleError(ctx, error);
  }
}
