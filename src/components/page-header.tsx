import type { ReactNode } from "react";

/**
 * Judul halaman: judul besar, deskripsi, dan slot aksi
 * di kanan (turun ke bawah di layar sempit).
 */
export function PageHeader({
  title,
  description,
  controls,
  actions,
  compactActions = false,
}: {
  title: string;
  description?: string;
  controls?: ReactNode;
  actions?: ReactNode;
  compactActions?: boolean;
}) {
  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-4 ${compactActions ? "sm:gap-x-4" : "sm:gap-x-6"}`}
    >
      <div className="flex min-w-0 flex-col gap-2">
        <h1 className="font-semibold text-[28px] leading-tight tracking-tight md:text-[32px]">
          {title}
        </h1>
        {description ? (
          <p className="max-w-prose text-sm text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {controls ? (
        <div className="order-last flex w-full flex-wrap items-center justify-between gap-2 md:order-none md:w-auto md:flex-1 md:gap-4">
          {controls}
        </div>
      ) : null}
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 [&>[data-button-size=sm]]:h-10 [&>[data-button-size=icon-sm]]:size-10">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

/** Halaman yang fiturnya belum dibangun. */
export function PagePlaceholder({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="page-stack">
      <PageHeader title={title} />
      <div className="rounded-xl border border-foreground/15 border-dashed p-10 text-center text-muted-foreground text-sm">
        {description}
      </div>
    </div>
  );
}
