import { formatTanggal } from "@shared/format";
import { KIND_LABELS, STATUS_LABELS } from "@shared/schemas/certification";
import type {
  ActivityView,
  CertificationView,
  PersonnelView,
} from "@shared/types";
import { Link } from "@tanstack/react-router";
import { ExpiryBadge } from "@/components/expiry-badge";
import { MemberProfileContent } from "@/components/member-profile";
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
      className="mb-2 min-h-11 self-start text-sm font-medium text-primary hover:underline"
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
          <SheetHeader className="pr-12">
            {back}
            <SheetTitle className="text-xl">
              {detail.kind === "activity"
                ? activityLabel(detail.item.type.name)
                : detail.item.name}
            </SheetTitle>
            <SheetDescription>
              {detail.item.personnel.full_name}
              <br />
              {formatTanggal(detail.item.date)}
            </SheetDescription>
          </SheetHeader>
          <div className="space-y-4 border-t p-4 text-sm">
            {detail.kind === "activity" ? (
              <>
                <p className="text-muted-foreground">
                  {detail.item.tenant.name}
                </p>
                <p className="whitespace-pre-wrap">{detail.item.summary}</p>
                {detail.item.project_id && (
                  <SheetClose asChild>
                    <Link
                      className="block font-medium text-primary hover:underline"
                      to="/funnel"
                      search={{ project: detail.item.project_id }}
                    >
                      {detail.item.project_name ?? "Buka project"}
                    </Link>
                  </SheetClose>
                )}
                <SheetClose asChild>
                  <Link
                    className="block font-medium text-primary hover:underline"
                    to="/activities"
                    search={{
                      tps: detail.item.personnel.id,
                      from: detail.item.date,
                      to: detail.item.date,
                    }}
                  >
                    Lihat aktivitas pada {formatTanggal(detail.item.date)}
                  </Link>
                </SheetClose>
              </>
            ) : (
              <>
                <p>
                  {KIND_LABELS[detail.item.kind]}
                  {" — "}
                  {STATUS_LABELS[detail.item.status]}
                </p>
                {detail.item.issuer && <p>Penerbit {detail.item.issuer}</p>}
                {detail.item.product && (
                  <p>Produk {detail.item.product.name}</p>
                )}
                {detail.item.expiry && (
                  <p className="flex flex-wrap items-center gap-2">
                    Berlaku Hingga {formatTanggal(detail.item.expiry)}
                    <ExpiryBadge status={detail.item.expiry_status} />
                  </p>
                )}
                <SheetClose asChild>
                  <Link
                    className="block font-medium text-primary hover:underline"
                    to="/certifications"
                    search={{ tps: detail.item.personnel.id }}
                  >
                    Lihat sertifikasi {detail.item.personnel.short_name}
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
