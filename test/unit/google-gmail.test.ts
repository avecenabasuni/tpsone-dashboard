import { describe, expect, it, vi } from "vitest";
import {
  getMessageMetadata,
  readMessage,
  searchMessages,
} from "../../worker/google/gmail";
import { GoogleApiError } from "../../worker/google/http";
import html from "../fixtures/google/message-full-html.json";
import long from "../fixtures/google/message-full-long.json";
import full from "../fixtures/google/message-full-multipart.json";
import metadata from "../fixtures/google/message-metadata.json";
import list from "../fixtures/google/messages-list.json";

function jsonFetch(body: unknown, status = 200) {
  return vi.fn<typeof fetch>(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  );
}

describe("searchMessages", () => {
  it("mengembalikan id dan threadId, dengan q dan maxResults di URL", async () => {
    const fetchFn = jsonFetch(list);
    const result = await searchMessages(
      "tok",
      { q: "veeam newer_than:30d", maxResults: 5 },
      fetchFn,
    );
    expect(result).toHaveLength(5);
    expect(result[0]).toEqual({ id: "m1", threadId: "t1" });
    const url = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(url.host).toBe("gmail.googleapis.com");
    expect(url.searchParams.get("q")).toBe("veeam newer_than:30d");
    expect(url.searchParams.get("maxResults")).toBe("5");
  });

  it("hasil kosong (tanpa field messages) menjadi array kosong", async () => {
    const result = await searchMessages(
      "tok",
      { q: "", maxResults: 5 },
      jsonFetch({ resultSizeEstimate: 0 }),
    );
    expect(result).toEqual([]);
  });

  it("respons yang gagal di-parse menjadi invalid_response", async () => {
    await expect(
      searchMessages(
        "tok",
        { q: "", maxResults: 5 },
        jsonFetch({ messages: 1 }),
      ),
    ).rejects.toMatchObject({ kind: "invalid_response" });
  });
});

describe("getMessageMetadata", () => {
  it("memetakan header tanpa membedakan huruf besar-kecil dan menghapus <> pada Message-ID", async () => {
    const [meta] = await getMessageMetadata("tok", ["m1"], jsonFetch(metadata));
    expect(meta).toEqual({
      gmailId: "m1",
      threadId: "t1",
      messageIdHeader: "CAF=abc+1@mail.gmail.com",
      from: "Virgo <virgo@berca.co.id>",
      to: "customer@indexim.co.id",
      cc: "rizki.ardiansyah@berca.co.id",
      subject: "Jadwal POC Veeam",
      date: 1780279200000,
      snippet: "Halo, jadwal POC Veeam hari Senin",
    });
  });

  it("10 id hanya menghasilkan 8 fetch metadata", async () => {
    const fetchFn = jsonFetch(metadata);
    const ids = Array.from({ length: 10 }, (_, i) => `m${i}`);
    const result = await getMessageMetadata("tok", ids, fetchFn);
    expect(fetchFn).toHaveBeenCalledTimes(8);
    expect(result).toHaveLength(8);
  });

  it("meminta format=metadata dengan metadataHeaders", async () => {
    const fetchFn = jsonFetch(metadata);
    await getMessageMetadata("tok", ["m1"], fetchFn);
    const url = new URL(String(fetchFn.mock.calls[0]?.[0]));
    expect(url.searchParams.get("format")).toBe("metadata");
    expect(url.searchParams.getAll("metadataHeaders")).toEqual([
      "From",
      "To",
      "Cc",
      "Subject",
      "Date",
      "Message-ID",
    ]);
  });
});

describe("readMessage", () => {
  it("multipart memilih text/plain tanpa filename dan men-decode UTF-8", async () => {
    const message = await readMessage("tok", "m2", jsonFetch(full));
    expect(message.body).toContain("Jadwal POC Veeam — Senin");
    expect(message.body).not.toContain("HTML");
    expect(message.body).not.toContain("lampiran");
    expect(message.truncated).toBe(false);
  });

  it("HTML dibersihkan: tanpa tag, tanpa script/style, entity di-decode", async () => {
    const message = await readMessage("tok", "m3", jsonFetch(html));
    expect(message.body).not.toContain("<");
    expect(message.body).not.toContain("alert(1)");
    expect(message.body).not.toContain("color:red");
    expect(message.body).not.toContain("Judul");
    expect(message.body).toContain("Halo & selamat");
    expect(message.body).toContain("Baris dua\nbaris tiga");
  });

  it("body panjang dipotong tepat 3.000 karakter dan truncated true", async () => {
    const message = await readMessage("tok", "m4", jsonFetch(long));
    expect(message.body).toHaveLength(3000);
    expect(message.truncated).toBe(true);
  });

  it("status 401 menjadi GoogleApiError unauthorized", async () => {
    const promise = readMessage("tok", "m2", jsonFetch({}, 401));
    await expect(promise).rejects.toBeInstanceOf(GoogleApiError);
    await expect(promise).rejects.toMatchObject({
      kind: "unauthorized",
      status: 401,
    });
  });
});
