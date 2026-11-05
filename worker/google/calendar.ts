// Klien Google Calendar (REST + zod). Hanya baca: calendar.readonly.
import { z } from "zod";
import { GoogleApiError, googleGet } from "./http";

const CALENDAR_BASE = "https://www.googleapis.com/calendar/v3/calendars";

export const MAX_EVENTS = 20;

export type CalendarEvent = {
  eventId: string;
  calendarId: string;
  summary: string;
  /** `dateTime` atau `date` (event seharian). */
  start: string;
  end: string;
  location: string | null;
  /** Email penyelenggara. */
  organizer: string | null;
  /** Email peserta saja. */
  attendees: string[];
  htmlLink: string;
};

const whenSchema = z.object({
  dateTime: z.string().optional(),
  date: z.string().optional(),
});

const eventsSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        summary: z.string().optional(),
        start: whenSchema,
        end: whenSchema,
        location: z.string().optional(),
        organizer: z.object({ email: z.string().optional() }).optional(),
        attendees: z
          .array(z.object({ email: z.string().optional() }))
          .optional(),
        htmlLink: z.string(),
      }),
    )
    .optional(),
});

export async function listEvents(
  accessToken: string,
  params: {
    calendarId: string;
    timeMin: string;
    timeMax: string;
    q?: string;
    maxResults?: number;
  },
  fetchFn: typeof fetch = fetch,
): Promise<CalendarEvent[]> {
  const url = new URL(
    `${CALENDAR_BASE}/${encodeURIComponent(params.calendarId)}/events`,
  );
  url.searchParams.set("timeMin", params.timeMin);
  url.searchParams.set("timeMax", params.timeMax);
  if (params.q) url.searchParams.set("q", params.q);
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set(
    "maxResults",
    String(Math.min(params.maxResults ?? MAX_EVENTS, MAX_EVENTS)),
  );

  let result: z.infer<typeof eventsSchema>;
  try {
    result = await googleGet(
      accessToken,
      url.toString(),
      eventsSchema,
      fetchFn,
    );
  } catch (error) {
    if (
      error instanceof GoogleApiError &&
      (error.kind === "forbidden" || error.kind === "not_found") &&
      params.calendarId !== "primary"
    ) {
      throw new GoogleApiError("calendar_not_shared", error.status);
    }
    throw error;
  }

  return (result.items ?? []).map((item) => ({
    eventId: item.id,
    calendarId: params.calendarId,
    summary: item.summary ?? "(tanpa judul)",
    start: item.start.dateTime ?? item.start.date ?? "",
    end: item.end.dateTime ?? item.end.date ?? "",
    location: item.location ?? null,
    organizer: item.organizer?.email ?? null,
    attendees: (item.attendees ?? [])
      .map((a) => a.email)
      .filter((email): email is string => typeof email === "string"),
    htmlLink: item.htmlLink,
  }));
}
