import { formatTanggal } from "@shared/format";
import { KIND_LABELS, STATUS_LABELS } from "@shared/schemas/certification";
import type {
  ActivityView,
  CertificationView,
  PersonnelView,
} from "@shared/types";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { ExpiryBadge } from "@/components/expiry-badge";
import { MemberProfileContent, ProfileName } from "@/components/member-profile";
import {
  PanelField,
  PanelPerson,
  panelBody,
  panelFieldGrid,
} from "@/components/panel-patterns";
import { ProductLogo } from "@/components/product-logo";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { activityLabel } from "@/lib/activity-label";

export type SearchDetail =
  | { kind: "person"; item: PersonnelView }
  | { kind: "activity"; item: ActivityView }
  | { kind: "certificate"; item: CertificationView };

export function SearchDetailSheet({
  detail,
  onClose,
  onBack,
}: {
  detail: SearchDetail;
  onClose: () => void;
  onBack?: () => void;
}) {
  const back = onBack && (
    <button
      type="button"
      className="control-focus -my-1 min-h-11 self-start text-sm font-medium text-primary hover:underline"
      onClick={onBack}
    >
      Kembali ke hasil pencarian
    </button>
  );
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {detail.kind === "person" ? (
        <MemberProfileContent person={detail.item} beforeTitle={back} />
      ) : (
        <SheetContent className="w-full gap-0 overflow-y-auto [overflow-wrap:anywhere] sm:max-w-lg">
          <SheetHeader className="panel-cover">
            {back}
            <SheetTitle>
              {detail.kind === "activity" ? (
                <SheetClose asChild>
                  <Link
                    to="/activities"
                    search={{ type: detail.item.type.id }}
                    className="panel-data-link"
                    title="Lihat aktivitas sejenis"
                  >
                    {activityLabel(detail.item.type.name)}
                  </Link>
                </SheetClose>
              ) : (
                detail.item.name
              )}
            </SheetTitle>
            <SheetDescription>
              <time dateTime={detail.item.date} className="tabular-nums">
                {formatTanggal(detail.item.date)}
              </time>
            </SheetDescription>
          </SheetHeader>
          <div className={panelBody}>
            <PanelPerson
              name={detail.item.personnel.full_name}
              nameContent={<ProfileName person={detail.item.personnel} />}
              roleLabel={
                detail.kind === "activity"
                  ? detail.item.tenant.name
                  : "Pemegang Sertifikat"
              }
            />
            {detail.kind === "activity" ? (
              <>
                <section className="space-y-2">
                  <h3 className="text-base font-semibold">
                    Ringkasan Aktivitas
                  </h3>
                  <p className="whitespace-pre-wrap leading-relaxed">
                    {detail.item.summary}
                  </p>
                </section>
                {detail.item.project_id && (
                  <dl>
                    <PanelField label="Project">
                      <SheetClose asChild>
                        <Link
                          className="control-focus rounded-sm text-link underline-offset-4 hover:underline"
                          to="/funnel"
                          search={{ project: detail.item.project_id }}
                        >
                          {detail.item.project_name?.trim() || "Buka project"}
                        </Link>
                      </SheetClose>
                    </PanelField>
                  </dl>
                )}
                <SheetClose asChild>
                  <Link
                    className="radar-action-row -mx-2 flex items-center justify-between gap-3 p-2 font-medium text-link"
                    to="/activities"
                    search={{
                      tps: detail.item.personnel.id,
                      from: detail.item.date,
                      to: detail.item.date,
                    }}
                  >
                    Lihat aktivitas pada {formatTanggal(detail.item.date)}
                    <ArrowUpRight aria-hidden className="size-4 shrink-0" />
                  </Link>
                </SheetClose>
              </>
            ) : (
              <>
                <dl className={panelFieldGrid}>
                  <PanelField label="Jenis">
                    <SheetClose asChild>
                      <Link
                        to="/certifications"
                        search={{ kind: detail.item.kind }}
                        className="panel-data-link"
                        title="Filter sertifikasi"
                      >
                        {KIND_LABELS[detail.item.kind]}
                      </Link>
                    </SheetClose>
                  </PanelField>
                  <PanelField label="Status">
                    <SheetClose asChild>
                      <Link
                        to="/certifications"
                        search={{ status: detail.item.status }}
                        className="panel-data-link"
                        title="Filter sertifikasi"
                      >
                        {STATUS_LABELS[detail.item.status]}
                      </Link>
                    </SheetClose>
                  </PanelField>
                  {detail.item.issuer && (
                    <PanelField label="Penerbit">
                      <SheetClose asChild>
                        <Link
                          to="/certifications"
                          search={{ issuer: detail.item.issuer }}
                          className="panel-data-link"
                          title="Filter sertifikasi"
                        >
                          {detail.item.issuer}
                        </Link>
                      </SheetClose>
                    </PanelField>
                  )}
                  {detail.item.product && (
                    <PanelField label="Produk">
                      <SheetClose asChild>
                        <Link
                          to="/funnel"
                          search={{ product: detail.item.product.id }}
                          className="panel-data-link"
                          title="Lihat produk di Funnel"
                        >
                          <ProductLogo name={detail.item.product.name} />
                          {detail.item.product.name}
                        </Link>
                      </SheetClose>
                    </PanelField>
                  )}
                  {detail.item.expiry && (
                    <PanelField label="Berlaku Hingga" wide>
                      {formatTanggal(detail.item.expiry)}
                      <ExpiryBadge status={detail.item.expiry_status} />
                    </PanelField>
                  )}
                </dl>
                <SheetClose asChild>
                  <Link
                    className="radar-action-row -mx-2 flex items-center justify-between gap-3 p-2 font-medium text-link"
                    to="/certifications"
                    search={{ tps: detail.item.personnel.id }}
                  >
                    Lihat sertifikasi {detail.item.personnel.short_name}
                    <ArrowUpRight aria-hidden className="size-4 shrink-0" />
                  </Link>
                </SheetClose>
              </>
            )}
          </div>
        </SheetContent>
      )}
    </Sheet>
  );
}
