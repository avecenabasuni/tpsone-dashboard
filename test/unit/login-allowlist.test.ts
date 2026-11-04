import { describe, expect, it } from "vitest";
import {
  checkLoginAllowed,
  checkPersonnelAllowed,
  decodeIdTokenClaims,
} from "../../worker/login-allowlist";

const active = { active: true };
const inactive = { active: false };

describe("checkLoginAllowed", () => {
  it("mengizinkan personnel aktif dari domain berca", () => {
    expect(
      checkLoginAllowed("a@berca.co.id", "berca.co.id", true, active),
    ).toEqual({ ok: true });
  });

  it.each([
    ["hd tidak ada", undefined, true, "a@berca.co.id"],
    ["hd domain lain", "gmail.com", true, "a@berca.co.id"],
    ["hd string kosong", "", true, "a@berca.co.id"],
    ["hd null", null, true, "a@berca.co.id"],
    [
      "subdomain berca bukan berca.co.id",
      "mail.berca.co.id",
      true,
      "a@berca.co.id",
    ],
    ["domain email mirip berca", "berca.co.id", true, "a@evilberca.co.id"],
    ["email belum terverifikasi", "berca.co.id", false, "a@berca.co.id"],
    [
      "email_verified bukan boolean true",
      "berca.co.id",
      "true",
      "a@berca.co.id",
    ],
    ["domain email bukan berca", "berca.co.id", true, "a@gmail.com"],
  ])("menolak dengan domain_not_allowed: %s", (_name, hd, verified, email) => {
    const decision = checkLoginAllowed(email, hd, verified, active);
    expect(decision).toMatchObject({ ok: false, code: "domain_not_allowed" });
  });

  it("tidak peka huruf besar-kecil untuk hd dan email", () => {
    expect(
      checkLoginAllowed("A@Berca.Co.Id", "BERCA.CO.ID", true, active),
    ).toEqual({ ok: true });
  });

  it("memeriksa domain sebelum status personnel", () => {
    const decision = checkLoginAllowed("a@gmail.com", undefined, true, null);
    expect(decision).toMatchObject({ ok: false, code: "domain_not_allowed" });
  });

  it("menolak email yang tidak terdaftar", () => {
    const decision = checkLoginAllowed(
      "a@berca.co.id",
      "berca.co.id",
      true,
      null,
    );
    expect(decision).toMatchObject({ ok: false, code: "not_registered" });
  });

  it("menolak personnel nonaktif", () => {
    const decision = checkLoginAllowed(
      "a@berca.co.id",
      "berca.co.id",
      true,
      inactive,
    );
    expect(decision).toMatchObject({ ok: false, code: "inactive" });
  });
});

describe("checkPersonnelAllowed", () => {
  it("membedakan tidak terdaftar, nonaktif, dan aktif", () => {
    expect(checkPersonnelAllowed(null)).toMatchObject({
      code: "not_registered",
    });
    expect(checkPersonnelAllowed(inactive)).toMatchObject({ code: "inactive" });
    expect(checkPersonnelAllowed(active)).toEqual({ ok: true });
  });
});

describe("decodeIdTokenClaims", () => {
  const toBase64Url = (value: unknown) =>
    btoa(
      String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))),
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

  it("membaca klaim payload JWT", () => {
    const token = `${toBase64Url({ alg: "RS256" })}.${toBase64Url({
      email: "a@berca.co.id",
      hd: "berca.co.id",
      name: "Rizki",
    })}.sig`;
    expect(decodeIdTokenClaims(token)).toEqual({
      email: "a@berca.co.id",
      hd: "berca.co.id",
      name: "Rizki",
    });
  });

  it.each(["", "abc", "a.!!!.c", `a.${toBase64Url([1])}.c`])(
    "mengembalikan null untuk token tidak valid: %s",
    (token) => {
      expect(decodeIdTokenClaims(token)).toBeNull();
    },
  );
});
