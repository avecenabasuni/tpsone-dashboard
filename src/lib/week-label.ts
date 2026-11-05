const shortDate = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

/** Label rentang minggu, misalnya "1–3 Mei" atau "27 Apr–3 Mei". */
export function weekLabel(week: { start: string; end: string }): string {
  const from = new Date(`${week.start}T00:00:00Z`);
  const to = new Date(`${week.end}T00:00:00Z`);
  if (week.start === week.end) {
    return shortDate.format(from);
  }
  if (week.start.slice(0, 7) === week.end.slice(0, 7)) {
    return `${from.getUTCDate()}–${shortDate.format(to)}`;
  }
  return `${shortDate.format(from)}–${shortDate.format(to)}`;
}
