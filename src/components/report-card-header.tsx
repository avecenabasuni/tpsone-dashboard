import { InfoHint } from "@/components/info-hint";
import type { ReactNode } from "react";
import { SegmentedControl } from "@/components/segmented-control";
import { CardHeader, CardTitle } from "@/components/ui/card";

/** Header kartu laporan: judul, subjudul opsional, dan aksi di kanan (turun ke bawah di layar sempit). */
export function ReportCardHeader({
  title,
  subtitle,
  info,
  actions,
}: {
  title: string;
  subtitle?: string;
  info?: string;
  actions?: ReactNode;
}) {
  return (
    <CardHeader className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-1">
          <CardTitle role="heading" aria-level={2}>
            {title}
          </CardTitle>
          {info && <InfoHint label={`Tentang ${title}`}>{info}</InfoHint>}
        </div>
        {subtitle ? (
          <p className="text-muted-foreground text-sm">{subtitle}</p>
        ) : null}
      </div>
      {actions}
    </CardHeader>
  );
}

/** Pilihan tampilan kartu (misalnya Grafik | Tabel). */
export function ViewToggle<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <SegmentedControl
      value={value}
      onChange={onChange}
      options={options}
      label={label}
    />
  );
}
