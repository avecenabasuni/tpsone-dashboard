import { describe, expect, it, vi } from "vitest";
import {
  ApiError,
  apiErrorToastMessage,
  toastApiError,
} from "../../src/lib/api-error";

const errorToast = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: errorToast } }));

describe("Notifikasi kesalahan API", () => {
  it("menampilkan petunjuk validasi selama delapan detik", () => {
    toastApiError(
      new ApiError(400, "validation", "Data tidak valid.", {
        name: "Isi nama tim.",
      }),
    );
    expect(errorToast).toHaveBeenCalledWith("Isi nama tim.", {
      duration: 8000,
    });
  });

  it("menyertakan kode bantuan tanpa membuka rincian server", () => {
    const message = apiErrorToastMessage(
      new ApiError(500, "internal", "SQL error", undefined, "req-42"),
    );
    expect(message).toContain("req-42");
    expect(message).not.toContain("SQL error");
  });

  it("tidak menyatakan penyimpanan gagal ketika koneksi terputus", () => {
    expect(apiErrorToastMessage(new TypeError("Failed to fetch"))).toContain(
      "Periksa koneksi",
    );
  });

  it("menyembunyikan pesan teknis browser", () => {
    expect(apiErrorToastMessage(new SyntaxError("Unexpected token"))).toContain(
      "Periksa data terbaru",
    );
  });
});
