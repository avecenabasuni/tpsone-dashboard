// Anggaran per giliran chat (design.md, Anggaran per giliran).
//
// Satu `TurnBudget` dibuat per request `/api/chat`. Panggilan Google dihitung
// sebelum fetch, supaya total subrequest tetap di bawah batas Workers Free
// (8 langkah LLM + 24 panggilan Google ≤ 50).
//
// Query D1 dihitung dengan cara yang sama untuk tool database. Overhead tetap
// satu giliran sekitar 19 query (session, settings, batas harian, thread,
// pesan, riwayat, tim, simpan hasil, dan token Google), jadi tool database
// mendapat 20 query supaya total ≤ 40 (batas Free 50, satu `batch()` = 1).
// Tool Google memotong anggaran yang sama saat membaca data anggota tim: 3
// query untuk token pertama tiap anggota dan 1 per log akses.
export const TURN_LIMITS = {
  googleCalls: 24,
  readEmail: 3,
  dbQueries: 20,
} as const;

export type TurnLimits = {
  googleCalls: number;
  readEmail: number;
  dbQueries: number;
};

export class TurnBudget {
  private readonly limits: TurnLimits;
  private google = 0;
  private reads = 0;
  private db = 0;

  constructor(limits: Partial<TurnLimits> = {}) {
    this.limits = { ...TURN_LIMITS, ...limits };
  }

  /** Memesan `n` panggilan Google. False (tanpa memesan) jika sisanya kurang. */
  tryGoogle(n: number): boolean {
    if (n < 0 || this.google + n > this.limits.googleCalls) return false;
    this.google += n;
    return true;
  }

  remainingGoogle(): number {
    return this.limits.googleCalls - this.google;
  }

  /** Memesan satu `read_email`. False jika sudah mencapai batas per giliran. */
  tryReadEmail(): boolean {
    if (this.reads >= this.limits.readEmail) return false;
    this.reads += 1;
    return true;
  }

  /** Memesan `n` query D1 untuk tool database. False (tanpa memesan) jika sisanya kurang. */
  tryDb(n: number): boolean {
    if (n < 0 || this.db + n > this.limits.dbQueries) return false;
    this.db += n;
    return true;
  }

  get googleUsed(): number {
    return this.google;
  }

  get readEmailUsed(): number {
    return this.reads;
  }

  get dbUsed(): number {
    return this.db;
  }
}

export const BUDGET_EXHAUSTED_MESSAGE =
  "Anggaran panggilan Google untuk giliran ini habis. Simpulkan dari data yang sudah ada.";

export const DB_BUDGET_EXHAUSTED_MESSAGE =
  "Anggaran baca database untuk giliran ini habis. Simpulkan dari data yang sudah ada.";
