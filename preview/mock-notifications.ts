// Synthetic notification fixtures for the standalone UI preview. Never imported by production.
import { todayJakarta } from "../shared/dates";
import type { NotificationTab } from "../shared/schemas/notification";
import {
  type AutomationView,
  type GoogleAutoScan,
  NOTIFICATION_KINDS,
  type NotificationItem,
  type NotificationList,
  type NotificationPreferences,
  type NotificationView,
} from "../shared/types";
import { priorityOf } from "../src/lib/notification-text";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = Date.now();
const date = (offset: number) =>
  new Date(now + offset * DAY).toISOString().slice(0, 10);
const owner = { id: "demo-owner", short_name: "Raka", full_name: "Raka Demo" };

function deal(
  kind: NotificationItem["kind"],
  index: number,
  extra: Partial<NotificationItem> = {},
): NotificationItem {
  return {
    id: `demo-item-${kind}-${index}`,
    kind,
    state: null,
    due: null,
    project: {
      id: `demo-project-0-0-${index}`,
      tenant_id: "demo-team-0",
      customer: ["Globex", "Initech", "Umbrella", "Hooli"][index % 4] as string,
      products: ["Observability", "Cloud Platform"].slice(0, 1 + (index % 2)),
    },
    certification: null,
    person: null,
    excerpt: null,
    count: null,
    batch_id: null,
    ...extra,
  };
}

function view(
  kind: NotificationView["kind"],
  age: number,
  items: NotificationItem[],
  extra: Partial<NotificationView> = {},
): NotificationView {
  return {
    id: `demo-notification-${kind}`,
    kind,
    at: now - age,
    read_at: null,
    snoozed_until: null,
    total: items.length,
    items,
    digest: null,
    ...extra,
  };
}

const monday = date(-((new Date(now).getUTCDay() + 6) % 7));

const items: NotificationView[] = [
  view("digest", HOUR, [], {
    digest: {
      week: monday,
      scope: "company",
      counts: { open: 42, stale: 6, overdue: 4, license: 3, poc: 2 },
      last_week: { created: 5, won: 2, activities: 31 },
      gaps: [
        {
          brand: "Example Cloud",
          currency: "USD",
          target: 1_200_000,
          actual: 480_000,
          month: 12,
        },
      ],
      people: [{ id: "demo-owner", short_name: "Raka", stale: 3, overdue: 1 }],
      divisions: [
        { division: "ps", counts: { open: 30, stale: 2, overdue: 4 } },
        { division: "tps", counts: { open: 18, stale: 4, poc: 2 } },
      ],
    },
  }),
  view("overdue", 2 * HOUR, [
    deal("overdue", 0, { due: date(-40).slice(0, 7) }),
    deal("overdue", 1, { due: date(-70).slice(0, 7) }),
  ]),
  view("license", 3 * HOUR, [
    deal("license", 2, { state: "30", due: date(12) }),
    deal("license", 3, { state: "past", due: date(-3) }),
  ]),
  view("renewal", 4 * HOUR, [
    deal("renewal", 1, { state: "60", due: date(45) }),
  ]),
  view("next_stage", 4 * HOUR, [
    deal("next_stage", 0, { state: "tech_proposal", due: date(-2) }),
  ]),
  view("follow_up", 4 * HOUR, [
    deal("follow_up", 1, {
      due: date(-1),
      excerpt: "Minta sales mengatur meeting pembahasan hasil POC.",
    }),
  ]),
  view("google", 5 * HOUR, [
    { ...deal("google", 0, { due: date(-1), count: 3 }), project: null },
  ]),
  view("dq", 5 * HOUR, [
    { ...deal("dq", 0, { due: date(-30).slice(0, 7) }), project: null },
  ]),
  view("escalation", 5 * HOUR, [
    deal("overdue", 1, { due: date(-40).slice(0, 7), person: owner }),
  ]),
  view("mention", DAY, [
    deal("mention", 0, {
      person: owner,
      excerpt: "@Alex tolong cek penawaran terbaru untuk deal ini.",
    }),
  ]),
  view("assigned", DAY + HOUR, [deal("assigned", 2, { person: owner })]),
  view("poc", 2 * DAY, [deal("poc", 3, { state: "overdue", due: date(-3) })]),
  view("deal_reg", 3 * DAY, [deal("deal_reg", 0)], { read_at: now - DAY }),
  view("stale", 4 * DAY, [deal("stale", 1, { due: date(-21) })], {
    read_at: now - DAY,
  }),
  view("certification", 9 * DAY, [
    {
      ...deal("certification", 0, { state: "30", due: date(20) }),
      project: null,
      certification: {
        id: "demo-cert",
        name: "Certified Expert",
        issuer: "Example Cloud",
      },
    },
  ]),
];

const individual = items.flatMap((view) =>
  view.items.length <= 1
    ? [view]
    : view.items.map((item) => ({
        ...view,
        id: `${view.id}-${item.id}`,
        items: [item],
        total: 1,
      })),
);
function list(
  tab: NotificationTab,
  query = new URLSearchParams(),
): NotificationList {
  const items = individual.map((view) => ({
    ...view,
    priority: priorityOf(view, todayJakarta()),
  }));
  const unread = items.filter((item) => item.read_at === null);
  const shown = { inbox: items, unread, snoozed: [] }[tab];
  return {
    unread: unread.length,
    snoozed: 0,
    items: shown.filter(
      (v) => !query.has("priority") || v.priority === query.get("priority"),
    ),
    next: null,
  };
}

const automation: AutomationView = {
  enabled: true,
  escalate_days: 7,
  renewal_days: [120, 90, 60, 30],
  renewal_preview: { services: 4, new: 0 },
  autoscan_daily_usd: 1,
  email: {
    configured: true,
    queued: 2,
    failed: 0,
    last_sent_at: now - 3 * HOUR,
  },
  backup: {
    state: "ok",
    last: {
      started_at: now - 9 * HOUR,
      finished_at: now - 9 * HOUR + 20_000,
      state: "ok",
      size_bytes: 48 * 1_048_576,
      restore_checked: true,
      error_code: null,
    },
  },
  jobs: [
    {
      name: "reminders",
      last: {
        run_key: date(0),
        state: "done",
        attempts: 1,
        started_at: now - 2 * HOUR,
        finished_at: now - 2 * HOUR,
      },
    },
    { name: "digest", last: null },
    { name: "scan", last: null },
  ],
};

/** Answer for a notification GET, or `undefined` when the path is something else. */
export function notificationFixture(path: string, query: URLSearchParams) {
  switch (path) {
    case "/api/notifications":
      return list((query.get("tab") ?? "inbox") as NotificationTab, query);
    case "/api/notifications/count":
      return { unread: list("unread").items.length };
    case "/api/notifications/preferences":
      return {
        muted: NOTIFICATION_KINDS.filter((kind) => kind === "deal_reg"),
        email_digest: true,
        email_reminders: false,
        email_available: true,
      } satisfies NotificationPreferences;
    case "/api/google-import/auto":
      return {
        enabled: true,
        connected: true,
        last_run_at: now - 5 * HOUR,
        last_state: "ok",
      } satisfies GoogleAutoScan;
    case "/api/automation":
      return automation;
    case "/api/automation/smtp":
      return {
        source: "database",
        enabled: true,
        host: "smtp.example.com",
        port: 587,
        security: "starttls",
        username: "radar@example.com",
        hasPassword: true,
        from: "RADAR <radar@example.com>",
        revision: 1,
      };
    default:
      return undefined;
  }
}
