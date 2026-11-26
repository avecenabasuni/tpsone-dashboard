import { describe, expect, it } from "vitest";
import { pageWindow } from "../../src/lib/page-window";

describe("pageWindow", () => {
  it("satu halaman", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
  });

  it("semua nomor jika halaman ≤ 7", () => {
    expect(pageWindow(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("halaman pertama dari banyak halaman", () => {
    expect(pageWindow(1, 10)).toEqual([1, 2, "ellipsis", 10]);
  });

  it("halaman dekat awal", () => {
    expect(pageWindow(3, 10)).toEqual([1, 2, 3, 4, "ellipsis", 10]);
  });

  it("halaman di tengah", () => {
    expect(pageWindow(5, 10)).toEqual([1, "ellipsis", 4, 5, 6, "ellipsis", 10]);
  });

  it("halaman terakhir", () => {
    expect(pageWindow(10, 10)).toEqual([1, "ellipsis", 9, 10]);
  });
});
