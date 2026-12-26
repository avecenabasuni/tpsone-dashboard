import type { ReactNode } from "react";

/**
 * Judul halaman: eyebrow kecil opsional, judul besar, deskripsi, dan slot aksi
 * di kanan (turun ke bawah di layar sempit).
 */
export function PageHeader({
  title,
  description,
  eyebrow,
  controls,
  actions,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  controls?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="motion-enter flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="flex min-w-0 flex-col gap-2">
        {eyebrow ? (
          <span className="font-semibold text-muted-foreground text-xs uppercase tracking-[0.16em]">
            {eyebrow}
          </span>
        ) : null}
        <h1 className="font-medium text-[32px] leading-[1.05] tracking-tight md:text-[40px]">
          {title}
        </h1>
        {description ? (
          <p className="text-[15px] text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {controls ? (
        <div className="order-last flex w-full flex-wrap items-center justify-between gap-2 md:order-none md:w-auto md:flex-1 md:gap-4">
          {controls}
        </div>
      ) : null}
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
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
    <div className="flex flex-col gap-8">
      <PageHeader title={title} />
      <div className="rounded-xl border border-foreground/15 border-dashed p-10 text-center text-muted-foreground text-sm">
        {description}
      </div>
    </div>
  );
}
