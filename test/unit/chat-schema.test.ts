import { describe, expect, it } from "vitest";
import { chatRequestSchema } from "../../shared/schemas/chat";

const THREAD = crypto.randomUUID();

const userBody = {
  thread_id: THREAD,
  message: {
    id: "m1",
    role: "user",
    parts: [{ type: "text", text: "Halo" }],
  },
};

const approvalBody = (count: number) => ({
  thread_id: THREAD,
  approvals: Array.from({ length: count }, (_, i) => ({
    approval_id: `a${i}`,
    approved: i % 2 === 0,
    reason: "alasan",
  })),
});

describe("chatRequestSchema (Task 12.2)", () => {
  it("menerima body giliran user", () => {
    expect(chatRequestSchema.safeParse(userBody).success).toBe(true);
  });

  it("menerima body keputusan approval", () => {
    expect(chatRequestSchema.safeParse(approvalBody(1)).success).toBe(true);
    expect(chatRequestSchema.safeParse(approvalBody(4)).success).toBe(true);
  });

  it("menolak approvals kosong", () => {
    expect(chatRequestSchema.safeParse(approvalBody(0)).success).toBe(false);
  });

  it("menolak lebih dari 4 approvals", () => {
    expect(chatRequestSchema.safeParse(approvalBody(5)).success).toBe(false);
  });

  it("menolak reason lebih dari 200 karakter", () => {
    const body = approvalBody(1);
    const [first] = body.approvals;
    const tooLong = {
      ...body,
      approvals: [{ ...first, reason: "x".repeat(201) }],
    };
    expect(chatRequestSchema.safeParse(tooLong).success).toBe(false);
  });
});
