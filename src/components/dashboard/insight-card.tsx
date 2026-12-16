import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Sparkles, TrendingUp } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Insight } from "@/lib/dashboard-insights";
import { cn } from "@/lib/utils";
import { DeckPanel } from "./deck";

const STORAGE_PREFIX = "radar.insight.later.";

function isSnoozed(key: string): boolean {
  try {
    return sessionStorage.getItem(STORAGE_PREFIX + key) === "1";
  } catch {
    return false;
  }
}

/**
 * Insight utama di deck dengan satu aksi. "Nanti" menyembunyikannya selama
 * sesi browser ini; insight dengan isi berbeda (kunci baru) tampil lagi.
 */
export function InsightCard({ insight }: { insight: Insight }) {
  // Dicek per kunci setiap render: insight baru (mis. ganti bulan) tampil
  // lagi, insight yang pernah ditunda tetap tersembunyi.
  const [snoozedKey, setSnoozedKey] = useState<string | null>(null);
  if (snoozedKey === insight.key || isSnoozed(insight.key)) return null;

  const Icon = insight.tone === "good" ? TrendingUp : Sparkles;
  const snooze = () => {
    try {
      sessionStorage.setItem(STORAGE_PREFIX + insight.key, "1");
    } catch {
      // Storage diblokir: cukup sembunyikan di layar ini.
    }
    setSnoozedKey(insight.key);
  };

  return (
    <DeckPanel className="motion-fade flex flex-col gap-4 [--enter-delay:240ms]">
      <div className="flex items-center gap-2 text-deck-muted text-xs">
        <span
          className={cn(
            "flex size-7 items-center justify-center rounded-full",
            insight.tone === "good"
              ? "bg-deck-accent/15 text-deck-accent"
              : "bg-white/10 text-deck-foreground",
          )}
        >
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
        Insight
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="font-medium text-lg leading-snug">{insight.title}</p>
        <p className="text-deck-muted text-sm leading-relaxed">
          {insight.body}
        </p>
      </div>
      {insight.action ? (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={snooze}
            className="motion-press bg-white/8 text-deck-foreground hover:bg-white/14 hover:text-deck-foreground"
          >
            Nanti
          </Button>
          <Button
            asChild
            size="sm"
            className="motion-press bg-deck-foreground text-deck hover:bg-white"
          >
            <Link to={insight.action.to} search={insight.action.search ?? {}}>
              {insight.action.label}
              <ArrowUpRight />
            </Link>
          </Button>
        </div>
      ) : null}
    </DeckPanel>
  );
}
