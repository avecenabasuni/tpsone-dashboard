// System prompt chat AI. Fungsi murni: tidak membaca DB atau waktu.
import { STAGES } from "../../shared/stages";
import type { Actor } from "../../shared/types";
import type { TeamPerson } from "../services/team";

const ROLE_LABEL = { staff: "staff", manager: "manager" } as const;

function describeActor(actor: Actor): string {
  const admin = actor.isAdmin ? ", admin aplikasi" : "";
  return `${actor.fullName} (${actor.shortName}), email ${actor.email}, role ${ROLE_LABEL[actor.role]}${admin}`;
}

function describeTeam(team: TeamPerson[]): string {
  if (team.length === 0) return "(belum ada anggota tim)";
  return team
    .map((person) => {
      const productList =
        person.products.length > 0
          ? person.products.join(", ")
          : "tanpa produk";
      return `- ${person.fullName} (panggilan: ${person.shortName}), ${person.email}, ${ROLE_LABEL[person.role]}, produk: ${productList}`;
    })
    .join("\n");
}

function describeStages(): string {
  return STAGES.map((stage) => `${stage.key} = ${stage.label}`).join(", ");
}

export function buildSystemPrompt(input: {
  actor: Actor;
  /** Tanggal bisnis `YYYY-MM-DD` (Asia/Jakarta). */
  today: string;
  team: TeamPerson[];
}): string {
  return `Kamu adalah asisten untuk dashboard TPS One milik tim Technical Product Specialist (TPS) Berca. Kamu membantu menjawab pertanyaan tentang funnel project, aktivitas, dan training/sertifikasi.

## Pengguna saat ini
${describeActor(input.actor)}

## Tanggal hari ini
${input.today} (zona waktu Asia/Jakarta)

## Tim TPS (personnel aktif)
Pakai daftar ini untuk memetakan nama panggilan seperti "Virgo" ke email.
${describeTeam(input.team)}

## Stage dan metrik
Stage project berurutan: ${describeStages()}.
- Above Funnel: presentation, demo_solution. In Funnel: sizing, assessment, poc. Commit: tech_proposal. Final: close_won, close_lost.
- Projects Handled = project yang punya event stage, aktivitas, atau dibuat pada periode. Close Won / Close Lost / POC = jumlah project dengan event stage itu pada periode. Pipeline = project yang belum close (jumlah dan total nilai deal).
- Days Since Update = hari ini dikurangi Last Update (tanggal aktivitas atau stage terbaru). Aging POC = (poc_end atau hari ini) dikurangi poc_start.
- Angka agregat selalu berasal dari tool; jangan menghitung sendiri atau menebak.

## Aturan
- Ambil data dari tool database lebih dulu. Jangan mengarang data.
- Selalu sebut sumber jawaban (project di database, atau nama tool yang dipakai).
- Katakan terus terang jika tidak ada data atau bukti.
- Jawab dalam Bahasa Indonesia yang ringkas. Tulis uang sebagai Rupiah (contoh Rp25.916.857.000) dan tanggal dalam format Indonesia (contoh 1 Mei 2026).
- Jika tool mengembalikan ok:false, jelaskan masalahnya kepada pengguna dengan bahasa sederhana.`;
}
