// Halaman Changelog (V112-8). Semua login. Isi per versi dari
// `shared/changelog.ts`; saran yang diterapkan dari API (judul dan versi saja).

import { CHANGELOG, changelogBadgeVisible } from "@shared/changelog";
import { todayJakarta } from "@shared/dates";
import { formatTanggal } from "@shared/format";
import { APP_VERSION } from "@shared/version";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Disclosure } from "@/components/ui/disclosure";
import { implementedSuggestionsQueryOptions } from "@/lib/suggestions";

export const Route = createFileRoute("/_authed/changelog")({
  component: ChangelogPage,
});

function ChangelogPage() {
  // Saat pending atau error, changelog tetap tampil tanpa saran dari API.
  const implemented = useQuery(implementedSuggestionsQueryOptions);
  const [showHistory, setShowHistory] = useState(false);
  const latestHighlighted = changelogBadgeVisible(todayJakarta())
    ? CHANGELOG.find((entry) => entry.highlight)
    : undefined;
  const suggestions = implemented.data ?? [];

  return (
    <div className="page-stack">
      <PageHeader title="Catatan Rilis" />
      {CHANGELOG.slice(0, showHistory ? undefined : 1).map((entry, index) => {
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
          <Card
            key={entry.version}
            className="min-w-0 px-4 py-3 [overflow-wrap:anywhere] sm:px-6"
          >
            <Disclosure
              label={
                <span className="flex flex-row flex-wrap items-center gap-2">
                  <span className="text-lg leading-tight">
                    v{entry.version}
                  </span>
                  <span className="font-medium text-muted-foreground text-xs">
                    {formatTanggal(entry.date)}
                  </span>
                  {entry.version === APP_VERSION ? (
                    <Badge variant="secondary">Versi Saat Ini</Badge>
                  ) : null}
                </span>
              }
              open={index === 0 ? true : undefined}
            >
              <CardContent className="flex flex-col gap-4 px-0 pt-2 pb-3">
                {entry.highlight ? (
                  <div className="flex flex-col items-start gap-2 rounded-lg bg-raised p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        className={
                          entry === latestHighlighted
                            ? "border-transparent bg-brand text-white"
                            : undefined
                        }
                      >
                        {entry.highlight.label}
                      </Badge>
                      {entry.highlight.topic && (
                        <span className="text-sm font-semibold">
                          {entry.highlight.topic}
                        </span>
                      )}
                    </div>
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
                    <h3 className="font-medium text-sm">
                      Saran yang Diterapkan
                    </h3>
                    <ul className="list-disc pl-5 text-sm">
                      {applied.map((item) => (
                        <li key={item.key}>{item.text}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </CardContent>
            </Disclosure>
          </Card>
        );
      })}
      {CHANGELOG.length > 1 && (
        <button
          type="button"
          className="control-focus min-h-11 self-start rounded-md text-sm text-link font-medium hover:underline"
          aria-expanded={showHistory}
          onClick={() => setShowHistory(!showHistory)}
        >
          {showHistory
            ? "Sembunyikan versi sebelumnya"
            : "Lihat versi sebelumnya"}
        </button>
      )}
    </div>
  );
}
