// Kartu bukti dari email dan event yang dibaca AI (Task 11.4, requirements 12.4).
//
// Data diambil dari output tool `search_email`, `read_email`, dan
// `list_events` di pesan assistant. Link sudah memakai `authuser` email
// viewer (pemilik thread = viewer). Semua teks dirender sebagai teks biasa,
// karena isinya berasal dari pihak luar.
import type { UIMessage } from "ai";
import { CalendarDays, ExternalLink, Mail } from "lucide-react";
import {
  Sources,
  SourcesContent,
  SourcesTrigger,
} from "@/components/ai-elements/sources";

const MAX_EVIDENCE = 10;
const SNIPPET_MAX = 200;

export type Evidence = {
  key: string;
  kind: "gmail" | "calendar";
  who: string;
  title: string;
  /** ISO datetime atau tanggal `YYYY-MM-DD`. */
  date: string;
  snippet: string;
  link: string | null;
};

type EmailOutput = {
  gmail_id?: unknown;
  from?: unknown;
  subject?: unknown;
  date?: unknown;
  snippet?: unknown;
  body?: unknown;
  link?: unknown;
};

type EventOutput = {
  event_id?: unknown;
  summary?: unknown;
  organizer?: unknown;
  start?: unknown;
  location?: unknown;
  link?: unknown;
};

const str = (value: unknown): string =>
  typeof value === "string" ? value : "";

function fromEmail(email: EmailOutput): Evidence | null {
  const id = str(email.gmail_id);
  if (!id) return null;
  return {
    key: `gmail:${id}`,
    kind: "gmail",
    who: str(email.from),
    title: str(email.subject) || "(tanpa subjek)",
    date: str(email.date),
    snippet: str(email.snippet) || str(email.body),
    link: str(email.link) || null,
  };
}

function fromEvent(event: EventOutput): Evidence | null {
  const id = str(event.event_id);
  if (!id) return null;
  return {
    key: `calendar:${id}`,
    kind: "calendar",
    who: str(event.organizer),
    title: str(event.summary) || "(tanpa judul)",
    date: str(event.start),
    snippet: str(event.location),
    link: str(event.link) || null,
  };
}

/** Kumpulkan bukti dari output tool Google yang berhasil, tanpa duplikat. */
export function collectEvidence(message: UIMessage): Evidence[] {
  const seen = new Map<string, Evidence>();
  for (const part of message.parts) {
    if (
      part.type !== "tool-search_email" &&
      part.type !== "tool-read_email" &&
      part.type !== "tool-list_events"
    ) {
      continue;
    }
    if (!("state" in part) || part.state !== "output-available") continue;
    const output = (part as { output?: unknown }).output as
      | {
          ok?: unknown;
          untrusted_content?: {
            emails?: unknown;
            email?: unknown;
            events?: unknown;
          };
        }
      | undefined;
    if (output?.ok !== true || !output.untrusted_content) continue;
    const content = output.untrusted_content;
    const items: (Evidence | null)[] = [];
    if (Array.isArray(content.emails)) {
      items.push(...(content.emails as EmailOutput[]).map(fromEmail));
    }
    if (content.email && typeof content.email === "object") {
      items.push(fromEmail(content.email as EmailOutput));
    }
    if (Array.isArray(content.events)) {
      items.push(...(content.events as EventOutput[]).map(fromEvent));
    }
    for (const item of items) {
      if (item && !seen.has(item.key)) seen.set(item.key, item);
    }
  }
  return [...seen.values()].slice(0, MAX_EVIDENCE);
}

const dateTimeFormat = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});
const dateFormat = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function formatWhen(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return dateFormat.format(new Date(`${value}T00:00:00Z`));
  }
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? value : dateTimeFormat.format(ms);
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export function EvidenceCard({ evidence }: { evidence: Evidence }) {
  const Icon = evidence.kind === "gmail" ? Mail : CalendarDays;
  const body = (
    <>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-medium text-foreground text-sm">
            {evidence.title}
          </span>
          {evidence.who && (
            <span className="truncate text-muted-foreground text-xs">
              {evidence.who}
            </span>
          )}
          {evidence.date && (
            <span className="text-muted-foreground text-xs">
              {formatWhen(evidence.date)}
            </span>
          )}
        </div>
        {evidence.link ? (
          <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
        ) : null}
      </div>
      {evidence.snippet ? (
        <p className="line-clamp-2 break-words text-muted-foreground text-xs">
          {truncate(evidence.snippet, SNIPPET_MAX)}
        </p>
      ) : null}
    </>
  );
  const className =
    "flex w-full min-w-0 flex-col gap-1 rounded-lg bg-raised p-3 text-left";
  return evidence.link ? (
    <a
      href={evidence.link}
      target="_blank"
      rel="noopener noreferrer"
      className={`${className} hover:bg-raised/70`}
    >
      {body}
    </a>
  ) : (
    <div className={className}>{body}</div>
  );
}

/** Bagian "Sumber" di bawah jawaban AI. Tidak tampil jika tidak ada bukti. */
export function EvidenceSources({ message }: { message: UIMessage }) {
  const evidence = collectEvidence(message);
  if (evidence.length === 0) return null;
  return (
    <Sources className="mb-0 text-foreground">
      <SourcesTrigger count={evidence.length}>
        <span className="font-medium text-muted-foreground text-xs">
          Sumber: {evidence.length} email/event
        </span>
      </SourcesTrigger>
      <SourcesContent className="w-full">
        {evidence.map((item) => (
          <EvidenceCard key={item.key} evidence={item} />
        ))}
      </SourcesContent>
    </Sources>
  );
}
