export type PageItem = number | "ellipsis";

/** Nomor halaman yang ditampilkan: semua jika ≤ 7, selain itu 1, terakhir, dan page±1, dengan "ellipsis" di celah. */
export function pageWindow(page: number, pageCount: number): PageItem[] {
  if (pageCount <= 7) {
    return Array.from({ length: pageCount }, (_, index) => index + 1);
  }
  const pages = [...new Set([1, pageCount, page - 1, page, page + 1])]
    .filter((n) => n >= 1 && n <= pageCount)
    .sort((a, b) => a - b);
  const items: PageItem[] = [];
  for (const [index, n] of pages.entries()) {
    const prev = pages[index - 1];
    if (prev !== undefined && n - prev > 1) items.push("ellipsis");
    items.push(n);
  }
  return items;
}
