// Halaman Changelog (V112-8). Semua login. Isi per versi dari
// `shared/changelog.ts`; saran yang diterapkan dari API (judul dan versi saja).
import { CHANGELOG, changelogBadgeVisible } from "@shared/changelog";
import { todayJakarta } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import { APP_VERSION } from "@shared/version";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { syncChangelogBadgeAnimations } from "@/lib/changelog-badge";
import { implementedSuggestionsQueryOptions } from "@/lib/suggestions";

export const Route = createFileRoute("/_authed/changelog")({
  component: ChangelogPage,
});

function ChangelogPage() {
  // Saat pending atau error, changelog tetap tampil tanpa saran dari API.
  const implemented = useQuery(implementedSuggestionsQueryOptions);
  // Kilau label sorotan dibuat sefase dengan badge "Baru" di sidebar.
  useEffect(() => syncChangelogBadgeAnimations(), []);
  // Selama badge "Baru" di sidebar tampil, label sorotan rilis besar terbaru
  // memakai gradien yang sama. Sesudahnya, dan untuk versi lama, tetap hitam.
  const latestHighlighted = changelogBadgeVisible(todayJakarta())
    ? CHANGELOG.find((entry) => entry.highlight)
    : undefined;
  const suggestions = implemented.data ?? [];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Pembaruan"
        title="Changelog"
        description="Perubahan di setiap versi TPS One."
      />
      {CHANGELOG.map((entry) => {
        const applied = [
          ...(entry.feedback ?? []).map((text) => ({
            key: `feedback-${text}`,
            text,
          })),
          ...suggestions
            .filter((s) => s.implemented_version === entry.version)
            .map((s) => ({ key: s.id, text: s.title })),
        ];
        return (
          <Card key={entry.version}>
            <CardHeader className="flex flex-row flex-wrap items-center gap-2">
              <CardTitle>v{entry.version}</CardTitle>
              <span className="text-muted-foreground text-xs">
                {formatTanggal(entry.date)}
              </span>
              {entry.version === APP_VERSION ? (
                <Badge variant="secondary">Versi saat ini</Badge>
              ) : null}
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {entry.highlight ? (
                <div className="flex flex-col items-start gap-2 rounded-lg bg-raised p-4">
                  <Badge
                    className={
                      entry === latestHighlighted
                        ? "changelog-new-badge relative overflow-hidden border-transparent text-white"
                        : undefined
                    }
                  >
                    {entry.highlight.label}
                  </Badge>
                  <p className="text-sm">
                    <span className="font-semibold">
                      {entry.highlight.title}
                    </span>
                    {entry.highlight.text ? ` ${entry.highlight.text}` : null}
                  </p>
                </div>
              ) : null}
              {entry.sections.map((section) => (
                <div key={section.title} className="flex flex-col gap-1">
                  <h3 className="font-medium text-sm">{section.title}</h3>
                  <ul className="list-disc pl-5 text-sm">
                    {section.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              ))}
              {applied.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <h3 className="font-medium text-sm">Saran yang diterapkan</h3>
                  <ul className="list-disc pl-5 text-sm">
                    {applied.map((item) => (
                      <li key={item.key}>{item.text}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
