import type { FunnelStatus } from "@shared/funnel-status";

// Teks memakai nada yang lebih kontras daripada bidang grafik.
export const funnelText = {
  above_funnel: "text-steel",
  in_funnel: "text-activity",
  commit: "text-link",
  won: "text-positive",
  lost: "text-destructive",
  dropped: "text-muted-foreground",
} satisfies Record<FunnelStatus, string>;

export const funnelColors = {
  above_funnel: `border-funnel-above/30 bg-funnel-above/8 ${funnelText.above_funnel}`,
  in_funnel: `border-funnel-in/30 bg-funnel-in/8 ${funnelText.in_funnel}`,
  commit: `border-funnel-commit/30 bg-funnel-commit/8 ${funnelText.commit}`,
  won: `border-funnel-won/30 bg-funnel-won/8 ${funnelText.won}`,
  lost: `border-funnel-lost/30 bg-funnel-lost/8 ${funnelText.lost}`,
  dropped: `border-funnel-dropped/25 bg-funnel-dropped/8 ${funnelText.dropped}`,
} satisfies Record<FunnelStatus, string>;
