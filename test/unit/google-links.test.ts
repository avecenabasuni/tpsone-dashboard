import { describe, expect, it } from "vitest";
import { eventLink, gmailLink } from "../../worker/google/links";

describe("link bukti Google", () => {
  it("gmailLink memakai rfc822msgid tanpa <> dan authuser viewer", () => {
    expect(gmailLink("<CAF=abc+1@mail.gmail.com>", "rizki@berca.co.id")).toBe(
      "https://mail.google.com/mail/?authuser=rizki%40berca.co.id#search/rfc822msgid%3ACAF%3Dabc%2B1%40mail.gmail.com",
    );
  });

  it("eventLink menambah authuser", () => {
    expect(
      eventLink(
        "https://www.google.com/calendar/event?eid=YWJjMTIz",
        "rizki@berca.co.id",
      ),
    ).toBe(
      "https://www.google.com/calendar/event?eid=YWJjMTIz&authuser=rizki%40berca.co.id",
    );
  });
});
