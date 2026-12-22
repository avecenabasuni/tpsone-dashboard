// Parse a selected excerpt locally. Do not upload the original file, system lines or unparsed text.
export async function parseWhatsAppExport(text: string) {
  if (text.length > 400_000)
    throw new Error("Pilih cuplikan yang lebih pendek.");
  const rows: { sender: string; body: string; occurred_at: number }[] = [];
  // Explicit Indonesian day-first, 24-hour time and WIB. Reject unfamiliar formats.
  const header =
    /^\[?(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4}),? (\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\] | - )(.+)$/;
  for (const original of text.split(/\r?\n/)) {
    const line = original.replaceAll("\u200e", "").trim();
    if (!line) continue;
    const m = header.exec(line);
    if (!m)
      throw new Error(
        "Format tidak didukung. Gunakan satu baris per pesan, tanggal DD/MM/YYYY dan jam 24 jam WIB.",
      );
    const [, d, mo, y, h, minute, second = "00", content] = m;
    if (!d || !mo || !y || !h || !minute || !content)
      throw new Error("Baris ekspor tidak lengkap.");
    const year = y.length === 2 ? 2000 + Number(y) : Number(y);
    const time = new Date(Date.UTC(year, +mo - 1, +d, +h, +minute, +second));
    if (
      time.getUTCFullYear() !== year ||
      time.getUTCMonth() !== +mo - 1 ||
      time.getUTCDate() !== +d ||
      +h > 23 ||
      +minute > 59 ||
      +second > 59
    )
      throw new Error("Waktu ekspor tidak valid.");
    const sep = content.indexOf(": ");
    if (sep < 1) continue;
    rows.push({
      sender: content.slice(0, sep),
      body: content.slice(sep + 2),
      occurred_at: time.getTime() - 7 * 3600000,
    });
  }
  if (!rows.length || rows.length > 100)
    throw new Error("Pilih 1–100 pesan dari satu grup.");
  return Promise.all(
    rows.map(async (row) => {
      const bytes = new TextEncoder().encode(JSON.stringify(row));
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      const id =
        "export-" +
        Array.from(new Uint8Array(digest), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("");
      return { id, ...row };
    }),
  );
}
