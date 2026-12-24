// Teks notifikasi. Fungsi murni dengan impor relatif, supaya bisa diuji Vitest.
import { daysBetween, type IsoDate, toJakartaDate } from "../../shared/dates";
import { formatNumber } from "../../shared/format";
import type { AutomationJob } from "../../shared/schemas/notification";
import type {
  AutomationView,
  BackupRun,
  GoogleAutoScan,
  NotificationItem,
  NotificationKind,
  NotificationView,
} from "../../shared/types";
import { formatCompactMoney } from "./insights";
import { monthLabel } from "./report-month";

const DAY_MS = 86_400_000;
const WIB = "Asia/Jakarta";

const shortDate = new Intl.DateTimeFormat("id-ID", {
  timeZone: WIB,
  day: "numeric",
  month: "short",
});
const dateTime = new Intl.DateTimeFormat("id-ID", {
  timeZone: WIB,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const monthName = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  month: "long",
});

export const KIND_INFO: Record<
  NotificationKind,
  { label: string; description: string }
> = {
  overdue: {
    label: "Lewat target close",
    description: "Deal open yang bulan targetnya sudah lewat.",
  },
  license: {
    label: "Lisensi segera berakhir",
    description:
      "Lisensi deal open yang berakhir dalam 90 hari atau sudah lewat.",
  },
  deal_reg: {
    label: "Belum ada deal reg",
    description: "Deal In funnel atau Commit tanpa deal registration.",
  },
  poc: {
    label: "POC perlu perhatian",
    description:
      "POC yang mendekati atau lewat tenggat, terlalu lama, atau belum ada hasil.",
  },
  stale: {
    label: "Deal perlu diupdate",
    description: "Deal open yang tidak diupdate melewati ambang.",
  },
  certification: {
    label: "Sertifikat segera berakhir",
    description: "Sertifikat Anda yang berakhir dalam 90 hari.",
  },
  renewal: {
    label: "Saran renewal",
    description:
      "Deal Close Won yang lisensinya berakhir dalam 90 hari dan belum punya renewal.",
  },
  next_stage: {
    label: "Saran stage",
    description: "Data POC menunjukkan deal sudah masuk stage berikutnya.",
  },
  dq: {
    label: "DQ bulan lalu belum diisi",
    description: "Setelah tanggal 5, bila angka DQ bulan lalu masih kosong.",
  },
  follow_up: {
    label: "Tindak lanjut jatuh tempo",
    description: "Next step yang Anda simpan, mulai hari tenggatnya.",
  },
  assigned: {
    label: "Deal diberikan kepada Anda",
    description: "Saat orang lain menjadikan Anda pemilik deal.",
  },
  mention: {
    label: "Disebut di komentar",
    description: "Saat rekan menyebut nama Anda di komentar deal.",
  },
  escalation: {
    label: "Belum ditindak di tim Anda",
    description: "Pengingat bawahan yang dibiarkan terlalu lama.",
  },
  digest: {
    label: "Ringkasan mingguan",
    description: "Angka dan prioritas minggu ini, setiap Senin pagi.",
  },
  google: {
    label: "Import Google",
    description:
      "Usulan dari pindai otomatis, dan saat izin Google perlu dihubungkan ulang.",
  },
  backup: {
    label: "Backup database",
    description:
      "Saat backup gagal atau tidak ada yang berhasil 26 jam terakhir.",
  },
};

export function badgeLabel(unread: number): string {
  return unread > 99 ? "99+" : String(unread);
}

export function bellLabel(unread: number): string {
  return unread > 0
    ? `Notifikasi, ${formatNumber(unread)} belum dibaca`
    : "Notifikasi";
}

export function notificationTitle({
  kind,
  total,
  digest,
  items,
}: Pick<NotificationView, "kind" | "total" | "digest" | "items">): string {
  const n = formatNumber(total);
  switch (kind) {
    case "overdue":
      return `${n} deal lewat target close`;
    case "license":
      return `${n} lisensi segera berakhir`;
    case "deal_reg":
      return `${n} deal belum ada deal reg`;
    case "poc":
      return `${n} POC perlu perhatian`;
    case "stale":
      return `${n} deal perlu diupdate`;
    case "certification":
      return `${n} sertifikat segera berakhir`;
    case "renewal":
      return `${n} deal siap dibuatkan renewal`;
    case "next_stage":
      return `${n} deal bisa lanjut stage`;
    case "dq":
      return "DQ bulan lalu belum diisi";
    case "follow_up":
      return `${n} tindak lanjut jatuh tempo`;
    case "assigned":
      return `${n} deal diberikan kepada Anda`;
    case "mention":
      return `Anda disebut di ${n} komentar`;
    case "escalation":
      return `${n} hal di tim Anda belum ditindak`;
    case "digest":
      return digest
        ? `Ringkasan minggu ${weekRange(digest.week)}`
        : "Ringkasan mingguan";
    case "google":
      return items.every((item) => item.state === "reconnect")
        ? "Izin Google perlu dihubungkan ulang"
        : "Usulan dari Google siap ditinjau";
    case "backup":
      return "Backup database bermasalah";
  }
}

/** "21–27 Des", atau "28 Des – 3 Jan" bila minggunya melewati akhir bulan. */
export function weekRange(monday: IsoDate): string {
  const start = new Date(`${monday}T12:00:00Z`);
  const end = new Date(start.getTime() + 6 * DAY_MS);
  if (start.getUTCMonth() === end.getUTCMonth()) {
    return `${start.getUTCDate()}–${shortDate.format(end)}`;
  }
  return `${shortDate.format(start)} – ${shortDate.format(end)}`;
}

export function relativeTime(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "Baru saja";
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  const days = daysBetween(toJakartaDate(at), toJakartaDate(now));
  if (days <= 1) return "Kemarin";
  return days < 7 ? `${days} hari lalu` : shortDate.format(at);
}

export function snoozedText(until: number): string {
  return `Ditunda sampai ${shortDate.format(until)}`;
}

export function runTime(at: number): string {
  return dateTime.format(at);
}

function expiryText(due: IsoDate, today: IsoDate): string {
  const days = daysBetween(today, due);
  if (days > 0) return `Berakhir ${days} hari lagi`;
  return days === 0 ? "Berakhir hari ini" : `Lewat ${-days} hari`;
}

function pocText({ state, due }: NotificationItem, today: IsoDate): string {
  if (state === "long") return "POC berjalan terlalu lama";
  if (state === "unresolved" || !due) return "POC belum ada hasil";
  const days = daysBetween(today, due);
  if (state === "overdue") return `POC lewat tenggat ${-days} hari`;
  return days <= 0 ? "POC berakhir hari ini" : `POC berakhir ${days} hari lagi`;
}

/** Keadaan singkat satu item, dihitung terhadap hari ini di Asia/Jakarta. */
export function itemState(item: NotificationItem, today: IsoDate): string {
  const { kind, due, person } = item;
  switch (kind) {
    case "overdue":
      return due ? `Target close ${shortMonth(due)}` : "Lewat target close";
    case "license":
    case "renewal":
    case "certification":
      return due ? expiryText(due, today) : "Segera berakhir";
    case "next_stage":
      return item.state === "tech_proposal"
        ? "POC Success, lanjut ke Tech Proposal"
        : "POC sudah mulai, stage belum dicatat";
    case "dq":
      return "Isi di Hoshin Plan supaya gap target benar";
    case "follow_up": {
      const late = due ? daysBetween(due, today) : 0;
      return late > 0 ? `Lewat ${late} hari` : "Jatuh tempo hari ini";
    }
    case "google":
      return item.state === "reconnect"
        ? "Pindai otomatis berhenti sampai dihubungkan ulang"
        : `${formatNumber(item.count ?? 0)} usulan menunggu tinjauan`;
    case "backup":
      return due
        ? `Berhasil terakhir ${shortDate.format(Date.parse(due))}`
        : "Belum pernah berhasil";
    case "deal_reg":
      return "Deal reg belum diisi";
    case "poc":
      return pocText(item, today);
    case "stale":
      return due
        ? `Belum diupdate ${daysBetween(due, today)} hari`
        : "Belum diupdate";
    case "assigned":
      return person ? `Dari ${person.short_name}` : "Deal baru untuk Anda";
    case "mention":
      return person ? `Disebut oleh ${person.short_name}` : "Komentar baru";
  }
}

function shortMonth(month: string): string {
  const label = monthLabel(month);
  const [name = "", year = ""] = label.split(" ");
  return `${name.slice(0, 3)} ${year}`;
}

/** Judul baris item: customer, nama sertifikat, bulan DQ, atau hari pindai. */
export function itemName({
  kind,
  state,
  due,
  project,
  certification,
}: NotificationItem): string {
  if (kind === "dq" && due) return `DQ ${monthLabel(due)}`;
  if (kind === "google") {
    return due
      ? `Agenda dan email ${shortDate.format(Date.parse(due))}`
      : "Koneksi Google";
  }
  if (kind === "backup") {
    return state === "failed" ? "Backup terakhir gagal" : "Backup terlambat";
  }
  return project?.customer ?? certification?.name ?? "Tanpa nama";
}

export function itemDetail({
  project,
  certification,
}: NotificationItem): string {
  return project?.products.join(", ") ?? certification?.issuer ?? "";
}

type Gap = NonNullable<NotificationView["digest"]>["gaps"][number];

export function gapText({ brand, currency, target, actual }: Gap): string {
  const money = (value: number) => formatCompactMoney(value, currency);
  return `${brand}: ${money(actual)} dari ${money(target)}, kurang ${money(target - actual)}`;
}

export function gapPeriod(month: number): string {
  const last = monthName.format(Date.UTC(2000, month - 1, 1));
  return month === 1 ? last : `Januari sampai ${last}`;
}

/** Hasil jadwal terakhir, otomatis atau dijalankan admin. */
export function lastRunText(
  last: AutomationView["jobs"][number]["last"],
): string {
  if (!last) return "Belum pernah berjalan.";
  if (last.run_key === "manual") {
    return `Terakhir dijalankan admin ${runTime(last.started_at)}.`;
  }
  const when = `Terakhir berjalan otomatis ${runTime(last.started_at)}`;
  if (last.state === "running") return `${when} dan belum selesai.`;
  if (last.state === "done") return `${when}. Hasilnya berhasil.`;
  return `${when}. Hasilnya gagal setelah ${last.attempts} percobaan.`;
}

export function jobResultText(job: AutomationJob, created: string): string {
  if (created === "0") return "Selesai. Tidak ada yang baru.";
  return job === "reminders"
    ? `Selesai. ${created} pengingat baru dibuat.`
    : `Selesai. ${created} ringkasan dikirim.`;
}

/** Hasil pindai Google otomatis terakhir milik sendiri. */
export function autoScanText({
  last_run_at: at,
  last_state: state,
}: Pick<GoogleAutoScan, "last_run_at" | "last_state">): string {
  if (state === "reconnect") {
    return "Izin Google berakhir. Hubungkan ulang supaya pindai otomatis berjalan lagi.";
  }
  if (!at) return "Pindai pertama berjalan malam ini.";
  if (state === "failed") {
    return `Pindai ${runTime(at)} gagal. Dicoba lagi malam berikutnya.`;
  }
  if (state === "budget") {
    return `Batas biaya AI habis pada ${runTime(at)}. Sisanya dipindai malam berikutnya.`;
  }
  return `Terakhir dipindai ${runTime(at)}.`;
}

export function emailStatusText({
  configured,
  queued,
  failed,
  last_sent_at: sentAt,
}: AutomationView["email"]): string {
  if (!configured) {
    return "Belum aktif. Isi pengaturan SMTP di server untuk mengaktifkannya.";
  }
  const parts = [
    sentAt ? `Terakhir terkirim ${runTime(sentAt)}` : "Belum ada yang terkirim",
    `${formatNumber(queued)} menunggu`,
    `${formatNumber(failed)} gagal dalam 7 hari terakhir`,
  ];
  return `${parts.join(", ")}.`;
}

const BACKUP_ERRORS: Record<NonNullable<BackupRun["error_code"]>, string> = {
  dump_failed: "Database tidak bisa disalin.",
  write_failed: "File backup tidak bisa ditulis. Periksa folder dan sisa disk.",
  check_create_failed: "Database untuk uji restore tidak bisa dibuat.",
  restore_failed: "File backup tidak bisa di-restore.",
  restore_mismatch: "Isi hasil restore berbeda dari database asli.",
};

export function backupStatusText({
  state,
  last,
}: AutomationView["backup"]): string {
  if (!last) {
    return "Belum pernah berjalan. Isi RADAR_BACKUP_DIR di server untuk mengaktifkannya.";
  }
  const when = runTime(last.started_at);
  if (state === "failed") {
    const reason = last.error_code ? ` ${BACKUP_ERRORS[last.error_code]}` : "";
    return `Backup ${when} gagal.${reason}`;
  }
  const size = last.size_bytes
    ? ` (${formatNumber(Math.max(1, Math.round(last.size_bytes / 1_048_576)))} MB)`
    : "";
  const done = `Backup ${when} berhasil dan sudah diuji restore${size}.`;
  return state === "late" ? `${done} Belum ada backup baru sejak itu.` : done;
}
