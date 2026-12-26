import { formatNumber } from "@shared/format";
import { TENANT_DIVISION_LABELS } from "@shared/tenant";
import type { NotificationDigest } from "@shared/types";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Disclosure } from "@/components/ui/disclosure";
import { type DigestRow, digestRows } from "@/lib/notification-links";
import { gapPeriod, gapText } from "@/lib/notification-text";

const ROW =
  "flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** Ringkasan Senin pagi: angka minggu lalu dan hal yang menunggu di semua tim orang itu. */
export function DigestCard({
  digest,
  onFollow,
}: {
  digest: NotificationDigest;
  onFollow: () => void;
}) {
  const { last_week, counts, gaps, people, divisions, week } = digest;
  const rows = digestRows(counts, week);
  const period = gaps[0] ? gapPeriod(gaps[0].month) : "";

  return (
    <div className="flex flex-col gap-3">
      <dl className="grid grid-cols-3 gap-2 text-center">
        <Figure label="Deal baru" value={last_week.created} />
        <Figure label="Close Won" value={last_week.won} />
        <Figure label="Aktivitas" value={last_week.activities} />
      </dl>
      <p className="-mt-2 text-center text-muted-foreground text-xs">
        Angka minggu lalu
      </p>

      <Disclosure label="Lihat rincian">
        <div className="mt-2 flex flex-col gap-3">
          {divisions && divisions.length > 0 ? (
            <DivisionTable
              rows={rows}
              divisions={divisions}
              onFollow={onFollow}
            />
          ) : rows.length > 0 ? (
            <Section title="Perlu perhatian">
              <ul>
                {rows.map(({ key, label, count, link }) => (
                  <li key={key}>
                    <Link {...link} onClick={onFollow} className={ROW}>
                      <span className="min-w-0 flex-1">{label}</span>
                      <span className="font-medium tabular-nums">
                        {formatNumber(count)}
                      </span>
                      <ChevronRight
                        className="size-4 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {gaps.length > 0 ? (
            <Section title={`Gap brand terbesar, ${period}`}>
              <ul>
                {gaps.map((gap) => (
                  <li key={gap.brand}>
                    <Link
                      to="/hoshin"
                      search={{ year: Number(week.slice(0, 4)) }}
                      onClick={onFollow}
                      className={ROW}
                    >
                      <span className="min-w-0 flex-1 break-words">
                        {gapText(gap)}
                      </span>
                      <ChevronRight
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {people && people.length > 0 ? (
            <Section title="Paling banyak menunggu">
              <ul>
                {people.map((person) => (
                  <li key={person.id}>
                    <Link
                      to="/funnel"
                      search={{ tps: person.id, status: "open" }}
                      onClick={onFollow}
                      className={ROW}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {person.short_name}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {[
                          person.stale > 0
                            ? `${person.stale} perlu diupdate`
                            : "",
                          person.overdue > 0
                            ? `${person.overdue} lewat target`
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          <p className="px-2 text-muted-foreground text-xs">
            Angka mencakup semua tim Anda. Funnel mengikuti lingkup data yang
            dipilih.
          </p>
        </div>
      </Disclosure>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse rounded-lg bg-muted px-2 py-2">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="font-semibold text-lg tabular-nums">
        {formatNumber(value)}
      </dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="px-2 pb-1 font-medium text-muted-foreground text-xs">
        {title}
      </h4>
      {children}
    </section>
  );
}

/** Lingkup perusahaan: angka PS, TPS, dan gabungan dalam satu tabel. */
function DivisionTable({
  rows,
  divisions,
  onFollow,
}: {
  rows: DigestRow[];
  divisions: NonNullable<NotificationDigest["divisions"]>;
  onFollow: () => void;
}) {
  return (
    <Section title="Perlu perhatian">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-muted-foreground text-xs">
            <th scope="col" className="px-2 py-1 text-left font-medium">
              Hal
            </th>
            {divisions.map(({ division }) => (
              <th
                key={division}
                scope="col"
                className="w-12 px-1 py-1 text-right font-medium"
              >
                {TENANT_DIVISION_LABELS[division]}
              </th>
            ))}
            <th scope="col" className="w-14 px-2 py-1 text-right font-medium">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, label, count, link }) => (
            <tr key={key} className="border-t">
              <th scope="row" className="text-left font-normal">
                <Link {...link} onClick={onFollow} className={ROW}>
                  {label}
                </Link>
              </th>
              {/* Kunci yang tidak dikirim berarti tidak berlaku untuk divisi itu. */}
              {divisions.map(({ division, counts }) => (
                <td
                  key={division}
                  className="px-1 text-right text-muted-foreground tabular-nums"
                >
                  {counts[key] ?? "–"}
                </td>
              ))}
              <td className="px-2 text-right font-medium tabular-nums">
                {formatNumber(count)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
