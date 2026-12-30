import type { ProjectService } from "./types";

export const serviceLabels = {
  license: "License",
  subscription: "Subscription",
  principal: "Principal Support",
  jsl: "JSL Maintenance",
  managed_services: "Managed Services",
  other: "Lainnya",
} satisfies Record<ProjectService["kind"], string>;
