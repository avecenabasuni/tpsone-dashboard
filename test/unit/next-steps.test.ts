import { describe, expect, it } from "vitest";
import {
  nextStepDismissSchema,
  nextStepSaveSchema,
} from "../../shared/schemas/next-step";
import { salesPersonRenameSchema } from "../../shared/schemas/sales-person";
import type { NextStep } from "../../shared/types";
import { calendarUrl, mailUrl } from "../../src/lib/next-steps";

const step: NextStep = {
  id: "n",
  kind: "meeting",
  title: "Minta Contoh atur meeting",
  reason: "Alasan internal",
  due: "2026-12-28",
  due_time: "14:30",
  contact: {
    type: "sales",
    id: "s",
    name: "Contoh",
    email: "sales@example.invalid",
  },
  subject: "Hasil POC & langkah berikutnya",
  message: "Halo Contoh,\n\nboleh dibantu?",
  created_at: 0,
  outdated: false,
  deal: { id: "p", customer: "Example", products: [], can_edit: true },
};
const me = "saya@example.invalid";
const params = (url: string) => new URL(url).searchParams;

describe("form Google Calendar", () => {
  it("berisi waktu Jakarta selama satu jam, tamu, dan pesan", () => {
    const url = calendarUrl(step, me);
    expect(new URL(url).origin).toBe("https://calendar.google.com");
    expect(Object.fromEntries(params(url))).toEqual({
      action: "TEMPLATE",
      text: "Hasil POC & langkah berikutnya",
      dates: "20261228T143000/20261228T153000",
      ctz: "Asia/Jakarta",
      details: "Halo Contoh,\n\nboleh dibantu?",
      add: "sales@example.invalid",
      authuser: me,
    });
  });

  it("melewati tengah malam tanpa mengubah tanggal mulai", () => {
    const url = calendarUrl({ ...step, due_time: "23:30" }, me);
    expect(params(url).get("dates")).toBe("20261228T233000/20261229T003000");
  });

  it("memakai judul bila subjek kosong, dan tidak membocorkan alasannya", () => {
    const url = calendarUrl(
      { ...step, subject: null, message: null, contact: null },
      me,
    );
    expect(params(url).get("text")).toBe("Minta Contoh atur meeting");
    expect(params(url).has("add")).toBe(false);
    expect(params(url).has("details")).toBe(false);
    expect(url).not.toContain("internal");
  });
});

describe("draft Gmail", () => {
  it("berisi tujuan, subjek, dan isi", () => {
    const url = mailUrl(step, me);
    expect(new URL(url).origin).toBe("https://mail.google.com");
    expect(params(url).get("to")).toBe("sales@example.invalid");
    expect(params(url).get("su")).toBe("Hasil POC & langkah berikutnya");
    expect(params(url).get("body")).toBe(step.message);
  });

  it("mengosongkan tujuan bila emailnya belum ada", () => {
    const contact = { ...step.contact, email: null } as NextStep["contact"];
    expect(params(mailUrl({ ...step, contact }, me)).get("to")).toBe("");
  });

  it("teks dari AI tidak bisa menambah parameter", () => {
    const url = mailUrl({ ...step, subject: "a&bcc=x@example.invalid" }, me);
    expect(params(url).has("bcc")).toBe(false);
    expect(params(url).get("su")).toBe("a&bcc=x@example.invalid");
  });
});

describe("schema", () => {
  const valid = {
    summary: " Hubungi sales ",
    assignee: null,
    deadline: "2026-12-28",
    deadline_time: "09:00",
  };

  it("menyimpan butuh ringkasan dan tenggat", () => {
    expect(nextStepSaveSchema.parse(valid).summary).toBe("Hubungi sales");
    for (const wrong of [
      { ...valid, summary: " " },
      { ...valid, deadline: null },
      { ...valid, deadline: "2026-02-31" },
      { ...valid, deadline_time: "24:00" },
    ]) {
      expect(nextStepSaveSchema.safeParse(wrong).success).toBe(false);
    }
    expect(nextStepDismissSchema.safeParse({}).success).toBe(false);
  });

  it("email sales opsional dan bisa dikosongkan", () => {
    const check = (email: unknown) =>
      salesPersonRenameSchema.safeParse({ name: "Contoh", email }).success;
    expect([undefined, "", "a@example.invalid"].map(check)).toEqual([
      true,
      true,
      true,
    ]);
    expect(
      ["a@b", "a", "a@example.invalid, b@example.invalid"].map(check),
    ).toEqual([false, false, false]);
  });
});
