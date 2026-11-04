import { describe, expect, it } from "vitest";
import {
  getLoginErrorMessage,
  LOGIN_ERROR_CODES,
  LOGIN_ERROR_FALLBACK_MESSAGE,
  LOGIN_ERROR_MESSAGES,
} from "../../shared/login-errors";

describe("getLoginErrorMessage", () => {
  it.each(LOGIN_ERROR_CODES)("memetakan kode %s ke pesannya", (code) => {
    expect(getLoginErrorMessage(code)).toBe(LOGIN_ERROR_MESSAGES[code]);
  });

  it("memakai pesan Requirement 1.4 untuk domain_not_allowed", () => {
    expect(getLoginErrorMessage("domain_not_allowed")).toBe(
      "Gunakan akun Google @berca.co.id.",
    );
  });

  it.each([
    "state_not_found",
    "validation_failed",
    "",
    "<script>alert(1)</script>",
  ])("memakai pesan fallback untuk kode tidak dikenal %j", (code) => {
    expect(getLoginErrorMessage(code)).toBe(LOGIN_ERROR_FALLBACK_MESSAGE);
  });
});
