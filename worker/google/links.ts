// Pembuat link bukti yang membuka Gmail/Calendar dengan akun viewer.

function stripAngle(value: string): string {
  return value.trim().replace(/^<+/, "").replace(/>+$/, "");
}

/** Link pencarian Gmail berdasarkan header Message-ID. */
export function gmailLink(
  messageIdHeader: string,
  viewerEmail: string,
): string {
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(viewerEmail)}#search/rfc822msgid%3A${encodeURIComponent(stripAngle(messageIdHeader))}`;
}

/** Link event Calendar dengan `authuser` viewer. */
export function eventLink(htmlLink: string, viewerEmail: string): string {
  const url = new URL(htmlLink);
  url.searchParams.set("authuser", viewerEmail);
  return url.toString();
}
