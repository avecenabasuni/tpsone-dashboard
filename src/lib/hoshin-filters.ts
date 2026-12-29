import { KPI_STATUSES } from "@shared/kpi";

// URL validation must not import the plan editors, charts or file readers.
export const PRODUCT_SORTS = [
  "tier",
  "brand",
  "target",
  "ratio",
  "gap",
] as const;
export const MARKETING_FILTERS = [
  ...KPI_STATUSES,
  "unreported",
  "check",
] as const;
