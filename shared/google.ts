// Konstanta Google Workspace yang dipakai browser dan Worker.

export const GMAIL_READONLY_SCOPE =
  "https://www.googleapis.com/auth/gmail.readonly";

export const CALENDAR_READONLY_SCOPE =
  "https://www.googleapis.com/auth/calendar.readonly";

export const GOOGLE_WORKSPACE_SCOPES = [
  GMAIL_READONLY_SCOPE,
  CALENDAR_READONLY_SCOPE,
] as const;

export type GoogleStatus = "not_connected" | "connected" | "reconnect_required";
