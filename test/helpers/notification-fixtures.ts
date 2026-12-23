import type { NotificationItem, NotificationView } from "../../shared/types";

export function item(extra: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: "item",
    kind: "overdue",
    state: null,
    due: "2026-10",
    project: {
      id: "deal",
      tenant_id: "ps",
      customer: "Globex",
      products: ["Acme"],
    },
    certification: null,
    person: null,
    excerpt: null,
    count: null,
    batch_id: null,
    ...extra,
  };
}

export function view(extra: Partial<NotificationView> = {}): NotificationView {
  return {
    id: "n",
    kind: "overdue",
    at: Date.parse("2026-12-22T03:00:00Z"),
    read_at: null,
    snoozed_until: null,
    total: 1,
    items: [item()],
    digest: null,
    ...extra,
  };
}
