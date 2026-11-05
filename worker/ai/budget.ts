// Anggaran per giliran chat (design.md, Anggaran per giliran).
//
// Satu `TurnBudget` dibuat per request `/api/chat`. Panggilan Google dihitung
// sebelum fetch, supaya total subrequest tetap di bawah batas Workers Free
// (8 langkah LLM + 24 panggilan Google ≤ 50).
export const TURN_LIMITS = { googleCalls: 24, readEmail: 3 } as const;

export type TurnLimits = { googleCalls: number; readEmail: number };

export class TurnBudget {
  private readonly limits: TurnLimits;
  private google = 0;
  private reads = 0;

  constructor(limits: TurnLimits = TURN_LIMITS) {
    this.limits = limits;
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

  get googleUsed(): number {
    return this.google;
  }

  get readEmailUsed(): number {
    return this.reads;
  }
}

export const BUDGET_EXHAUSTED_MESSAGE =
  "Anggaran panggilan Google untuk giliran ini habis. Simpulkan dari data yang sudah ada.";
