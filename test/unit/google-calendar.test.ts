import { describe, expect, it, vi } from "vitest";
import { listEvents } from "../../worker/google/calendar";
import events from "../fixtures/google/events.json";

function respond(body: unknown, status = 200) {
  return vi.fn<typeof fetch>(
    async () => new Response(JSON.stringify(body), { status }),
  );
}

const params = {
  calendarId: "virgo@berca.co.id",
  timeMin: "2026-06-01T00:00:00+07:00",
  timeMax: "2026-07-01T00:00:00+07:00",
};

describe("listEvents", () => {
  it("memetakan field event dan membentuk URL sesuai design", async () => {
    const fetchFn = respond(events);
    const result = await listEvents("tok", { ...params, q: "veeam" }, fetchFn);
    expect(result[0]).toEqual({
      eventId: "e1",
      calendarId: "virgo@berca.co.id",
      summary: "POC Veeam Indexim",
      start: "2026-06-02T09:00:00+07:00",
      end: "2026-06-02T11:00:00+07:00",
      location: "Kantor Indexim",
      organizer: "virgo@berca.co.id",
      attendees: ["rizki.ardiansyah@berca.co.id"],
      htmlLink: "https://www.google.com/calendar/event?eid=YWJjMTIz",
    });
    // Event seharian memakai `date`.
    expect(result[1]).toMatchObject({
      summary: "(tanpa judul)",
      start: "2026-06-03",
      location: null,
      organizer: null,
      attendees: [],
    });
    const url = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(url.pathname).toBe(
      "/calendar/v3/calendars/virgo%40berca.co.id/events",
    );
    expect(url.searchParams.get("singleEvents")).toBe("true");
    expect(url.searchParams.get("orderBy")).toBe("startTime");
    expect(url.searchParams.get("q")).toBe("veeam");
    expect(url.searchParams.get("maxResults")).toBe("20");
  });

  it("maxResults dibatasi 20", async () => {
    const fetchFn = respond(events);
    await listEvents("tok", { ...params, maxResults: 99 }, fetchFn);
    const url = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(url.searchParams.get("maxResults")).toBe("20");
  });

  it("404 pada kalender orang lain menjadi calendar_not_shared", async () => {
    await expect(
      listEvents("tok", params, respond({}, 404)),
    ).rejects.toMatchObject({ kind: "calendar_not_shared" });
  });

  it("403 pada kalender orang lain menjadi calendar_not_shared", async () => {
    await expect(
      listEvents("tok", params, respond({}, 403)),
    ).rejects.toMatchObject({ kind: "calendar_not_shared" });
  });

  it("403 pada kalender primary tetap forbidden", async () => {
    await expect(
      listEvents("tok", { ...params, calendarId: "primary" }, respond({}, 403)),
    ).rejects.toMatchObject({ kind: "forbidden" });
  });

  it("401 menjadi unauthorized", async () => {
    await expect(
      listEvents("tok", params, respond({}, 401)),
    ).rejects.toMatchObject({ kind: "unauthorized" });
  });

  it("429 menjadi rate_limited dan 500 menjadi upstream", async () => {
    await expect(
      listEvents("tok", params, respond({}, 429)),
    ).rejects.toMatchObject({ kind: "rate_limited" });
    await expect(
      listEvents("tok", params, respond({}, 500)),
    ).rejects.toMatchObject({ kind: "upstream" });
  });
});
