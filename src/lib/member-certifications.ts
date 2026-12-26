import type { CertificationView } from "@shared/types";

/** Hanya sertifikasi lulus yang belum kedaluwarsa dihitung aktif. */
export function memberCertifications(
  items: readonly CertificationView[],
  personnelId: string,
) {
  const active: CertificationView[] = [];
  const ongoing: CertificationView[] = [];
  const planned: CertificationView[] = [];
  const history: CertificationView[] = [];
  for (const item of items) {
    if (item.personnel.id !== personnelId || item.kind !== "certification")
      continue;
    switch (item.status) {
      case "pass":
        if (item.expiry_status === "expired") history.push(item);
        else active.push(item);
        break;
      case "ongoing":
        ongoing.push(item);
        break;
      case "planned":
        planned.push(item);
        break;
      case "failed":
        history.push(item);
        break;
    }
  }
  // Dahulukan tenggat perpanjangan dan rencana terdekat.
  active.sort((a, b) =>
    (a.expiry ?? "9999-12-31").localeCompare(b.expiry ?? "9999-12-31"),
  );
  planned.sort((a, b) => a.date.localeCompare(b.date));
  return { active, ongoing, planned, history };
}
