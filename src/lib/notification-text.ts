// Teks notifikasi. Fungsi murni dengan impor relatif, supaya bisa diuji Vitest.
import { daysBetween, type IsoDate, toJakartaDate } from "../../shared/dates";
import { formatNumber } from "../../shared/format";
import { serviceLabels } from "../../shared/renewal-labels";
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
    label: "Lewat Target Close",
    description: "Deal aktif yang melewati bulan target close.",
  },
  license: {
    label: "Masa Berlaku Lisensi",
    description:
      "Lisensi pada deal aktif yang akan berakhir dalam 90 hari atau sudah kedaluwarsa.",
  },
  deal_reg: {
    label: "Registrasi Deal Belum Tercatat",
    description:
      "Deal In Funnel atau Commit yang belum memiliki data registrasi.",
  },
  poc: {
    label: "POC Perlu Perhatian",
    description:
      "POC yang mendekati atau lewat tenggat, terlalu lama, atau belum ada hasil.",
  },
  stale: {
    label: "Deal Perlu Diperbarui",
    description:
      "Deal aktif yang belum diperbarui dalam batas waktu yang ditentukan.",
  },
  certification: {
    label: "Masa Berlaku Sertifikat",
    description:
      "Sertifikat yang akan berakhir dalam 90 hari atau baru kedaluwarsa.",
  },
  contract: {
    label: "Pengingat Kontrak",
    description:
      "Layanan yang mendekati tanggal berakhir dan belum ditautkan ke deal renewal.",
  },
  renewal: {
    label: "Saran Renewal",
    description:
      "Deal Close Won tanpa renewal yang lisensinya akan berakhir dalam 90 hari atau sudah kedaluwarsa.",
  },
  next_stage: {
    label: "Saran Tahap Deal",
    description:
      "Tanggal atau hasil POC menunjukkan tahap deal perlu diperbarui.",
  },
  dq: {
    label: "DQ Bulan Lalu Belum Diisi",
    description: "Setelah tanggal 5, bila angka DQ bulan lalu masih kosong.",
  },
  follow_up: {
    label: "Tindak Lanjut Jatuh Tempo",
    description: "Pengingat saat tindak lanjut Anda jatuh tempo.",
  },
  assigned: {
    label: "Deal Diberikan kepada Anda",
    description: "Saat orang lain menjadikan Anda pemilik deal.",
  },
  mention: {
    label: "Disebut di Komentar",
    description: "Saat rekan menyebut nama Anda di komentar deal.",
  },
  escalation: {
    label: "Tindak Lanjut Tim",
    description:
      "Pengingat anggota tim yang melewati batas waktu tindak lanjut.",
  },
  digest: {
    label: "Ringkasan Mingguan",
    description:
      "Setiap Senin, lihat hasil minggu sebelumnya dan prioritas minggu ini.",
  },
  google: {
    label: "Import Google",
    description:
      "Usulan dari pemindaian otomatis atau permintaan untuk menghubungkan kembali akun Google.",
  },
  backup: {
    label: "Backup Database",
    description:
      "Backup gagal atau belum ada backup yang berhasil dalam 26 jam terakhir.",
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
      return `${n} deal melewati target close`;
    case "license":
      return items.some((i) => i.state === "past")
        ? `${n} lisensi perlu perhatian`
        : `${n} lisensi segera berakhir`;
    case "deal_reg":
      return `${n} deal belum memiliki data registrasi`;
    case "poc":
      return `${n} POC perlu perhatian`;
    case "stale":
      return `${n} deal perlu diperbarui`;
    case "certification":
      return `${n} sertifikat segera berakhir`;
    case "contract":
      return `${n} kontrak perlu ditindaklanjuti`;
    case "renewal":
      return `${n} deal siap untuk renewal`;
    case "next_stage":
      return `${n} deal siap ke tahap berikutnya`;
    case "dq":
      return "DQ bulan lalu belum diisi";
    case "follow_up":
      return `${n} tindak lanjut jatuh tempo`;
    case "assigned":
      return `${n} deal diberikan kepada Anda`;
    case "mention":
      return `Anda disebut di ${n} komentar`;
    case "escalation":
      return `${n} pengingat tim perlu ditindaklanjuti`;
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

export const priorityLabels = {
  urgent: "Mendesak",
  attention: "Perlu Perhatian",
  info: "Informasi",
} as const;

export function priorityOf(view: NotificationView, today: string) {
  if (view.priority) return view.priority;
  const { kind, items } = view;
  if (
    kind === "escalation" ||
    kind === "backup" ||
    items.some(
      (i) =>
        (i.kind === "poc" && i.state === "overdue") ||
        (i.kind === "contract" && i.state === "30") ||
        ((i.kind === "license" || i.kind === "certification") &&
          i.due &&
          i.due < today),
    )
  )
    return "urgent";
  if (
    kind === "digest" ||
    kind === "assigned" ||
    (kind === "google" && !items.some((i) => i.state === "reconnect"))
  )
    return "info";
  return "attention";
}

const productsList = new Intl.ListFormat("id-ID", { type: "conjunction" });

function expiryPhrase(days: number | null) {
  if (days === null) return "segera berakhir";
  if (days < 0) return `kedaluwarsa ${-days} hari lalu`;
  return days === 0 ? "berakhir hari ini" : `berakhir ${days} hari lagi`;
}

/** The title carries the event. The body adds only context needed for the next action. */
export function notificationCopy(
  item: NotificationItem,
  today: IsoDate,
  escalation = false,
) {
  const { kind, due, state, person, project, certification } = item;
  const name = itemName(item);
  const days = due && due.length === 10 ? daysBetween(today, due) : null;
  const owner = escalation ? person?.full_name : undefined;
  const actor = person?.short_name;
  const products = project?.products ?? [];
  const product =
    products.length > 0 && products.length <= 2
      ? ` ${productsList.format(products)}`
      : "";
  const message = (title: string, body: string) => ({
    title,
    body: owner ? `Koordinasikan tindak lanjut dengan ${owner}.` : body,
  });
  switch (kind) {
    case "overdue": {
      const target = due ? monthLabel(due) : "";
      if (escalation)
        return {
          title: `Deal ${name} perlu ditindaklanjuti`,
          body: `Deal${owner ? ` yang ditangani ${owner}` : " ini"} telah melewati target close${target ? ` ${target}` : ""}.`,
        };
      return message(
        `Deal ${name} melewati target close`,
        target
          ? `Target sebelumnya ${target}. Tentukan target baru.`
          : "Perbarui estimasi penutupan deal.",
      );
    }
    case "license":
      return message(
        `Lisensi ${name} ${expiryPhrase(days)}`,
        `Periksa ${days !== null && days < 0 ? "status" : "rencana"} perpanjangan${product}.`,
      );
    case "certification":
      return message(
        `Sertifikat ${name} ${expiryPhrase(days)}`,
        certification?.issuer
          ? `Periksa ketentuan perpanjangan dari ${certification.issuer}.`
          : "Periksa persyaratan perpanjangan sertifikat.",
      );
    case "contract":
      return message(
        `Kontrak ${name} ${expiryPhrase(days)}`,
        "Tinjau kontrak dan koordinasikan perpanjangan dengan PIC Commercial.",
      );
    case "renewal":
      return message(
        `${name} siap untuk renewal`,
        `Lisensi${product} ${expiryPhrase(days)}.`,
      );
    case "deal_reg":
      return message(
        `Registrasi deal ${name} belum tercatat`,
        "Lengkapi data registrasi di detail deal.",
      );
    case "stale":
      return message(
        `Deal ${name} belum diperbarui${days !== null && days < 0 ? ` selama ${-days} hari` : ""}`,
        "Catat perkembangan terakhir dan langkah berikutnya.",
      );
    case "next_stage":
      return state === "tech_proposal"
        ? message(
            `POC ${name} berhasil`,
            "Perbarui tahap deal ke Tech Proposal.",
          )
        : message(`POC ${name} sudah dimulai`, "Perbarui tahap deal ke POC.");
    case "poc":
      if (state === "unresolved")
        return message(
          `Hasil POC ${name} belum dicatat`,
          "Masukkan hasil POC di detail deal.",
        );
      if (state === "long")
        return message(
          `POC ${name} melebihi durasi yang ditetapkan`,
          "Periksa progres dan tanggal selesai POC.",
        );
      if (days === null)
        return message(
          `Tinjau jadwal POC ${name}`,
          "Periksa tanggal selesai POC.",
        );
      return days < 0
        ? message(
            `POC ${name} melewati tenggat ${-days} hari lalu`,
            "Catat hasil POC atau perbarui jadwalnya.",
          )
        : message(
            `POC ${name} berakhir ${days === 0 ? "hari ini" : `${days} hari lagi`}`,
            "Konfirmasikan hasilnya dengan customer.",
          );
    case "follow_up":
      return message(
        `Tindak lanjut ${name} ${days === null ? "perlu ditinjau" : days < 0 ? `jatuh tempo ${-days} hari lalu` : days === 0 ? "jatuh tempo hari ini" : `jatuh tempo ${days} hari lagi`}`,
        item.excerpt ? "" : "Periksa langkah berikutnya di detail deal.",
      );
    case "assigned":
      return message(
        actor
          ? `${actor} menugaskan deal ${name} kepada Anda`
          : `Anda ditugaskan menangani deal ${name}`,
        "Tinjau perkembangan deal dan langkah berikutnya.",
      );
    case "mention":
      return message(
        `${actor ? `${actor} menyebut Anda` : "Anda disebut"} di komentar deal ${name}`,
        item.excerpt ? "" : "Baca komentar lengkap di detail deal.",
      );
    case "dq":
      return message(
        `${due ? name : "DQ bulan lalu"} belum diisi`,
        "Lengkapi DQ di Hoshin Plan agar selisih target dapat dihitung.",
      );
    case "google":
      if (state === "reconnect")
        return message(
          "Koneksi Google terputus",
          "Hubungkan kembali akun Google untuk melanjutkan pemindaian otomatis.",
        );
      return message(
        `${formatNumber(item.count ?? 0)} usulan Google siap ditinjau`,
        due
          ? `Usulan berasal dari agenda dan email ${shortDate.format(Date.parse(due))}.`
          : "Periksa usulan sebelum mengimpornya.",
      );
    case "backup":
      return message(
        state === "failed"
          ? "Backup database gagal"
          : "Backup database terlambat",
        due
          ? `Backup terakhir berhasil pada ${shortDate.format(Date.parse(due))}.`
          : "Belum ada backup yang berhasil.",
      );
  }
}

export function notificationAction(item: NotificationItem) {
  switch (item.kind) {
    case "license":
      return "Buka project";
    case "contract":
      return "Buka kontrak";
    case "renewal":
      return "Tinjau deal";
    case "certification":
      return "Lihat sertifikasi";
    case "backup":
      return "Buka pengaturan";
    case "dq":
      return "Buka Hoshin Plan";
    case "google":
      return "Buka impor Google";
    default:
      return "Lihat deal";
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

/** Judul baris item: customer, nama sertifikat, bulan DQ, atau hari pindai. */
export function itemName({
  kind,
  state,
  due,
  project,
  contract,
  certification,
}: NotificationItem): string {
  if (contract)
    return `${contract.customer} (${contract.product}, ${serviceLabels[contract.kind]})`;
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
    return "Email belum aktif. Buka Integrasi dan pilih Kelola email untuk mengatur SMTP.";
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
