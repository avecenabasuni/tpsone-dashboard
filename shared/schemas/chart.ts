// Spesifikasi grafik yang dibuat Asisten AI (tool `show_chart`) dan dirender
// UI chat. Hanya data tampilan: angkanya wajib berasal dari tool data lain
// yang sudah dibatasi hak akses pengguna (lihat worker/ai/prompt.ts).
import { z } from "zod";

export const CHART_TYPES = ["bar", "line", "area", "pie", "table"] as const;
export type ChartType = (typeof CHART_TYPES)[number];

/** Satuan nilai: angka biasa, Rupiah, USD, atau persen (0–100). */
export const CHART_UNITS = ["number", "idr", "usd", "percent"] as const;
export type ChartUnit = (typeof CHART_UNITS)[number];

/** Maksimal seri = jumlah warna seri yang tervalidasi (--chart-1..5). */
export const MAX_CHART_SERIES = 5;
export const MAX_CHART_POINTS = 40;

/**
 * Bentuk spesifikasi tanpa aturan lintas-field: dipakai sebagai input schema
 * tool AI (dikonversi ke JSON Schema untuk model). Aturan lintas-field ada di
 * `chartSpecSchema` dan dicek saat tool berjalan, supaya model mendapat pesan
 * yang jelas untuk diperbaiki.
 */
export const chartSpecShape = z.object({
  type: z
    .enum(CHART_TYPES)
    .describe(
      "bar untuk membandingkan kategori, line/area untuk tren waktu, pie untuk porsi satu total (maks 5 irisan), table untuk angka rinci.",
    ),
  title: z.string().trim().min(1).max(120).describe("Judul singkat grafik."),
  description: z
    .string()
    .trim()
    .max(300)
    .optional()
    .describe(
      "Keterangan sumber atau periode data, mis. 'Laporan Desember 2026'.",
    ),
  unit: z.enum(CHART_UNITS).default("number"),
  categories: z
    .array(z.string().trim().min(1).max(60))
    .min(1)
    .max(MAX_CHART_POINTS)
    .describe(
      "Label sumbu X (bulan, nama orang, stage, dll.), urut sesuai tampilan.",
    ),
  series: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(40),
        values: z
          .array(z.number().finite().nullable())
          .max(MAX_CHART_POINTS)
          .describe(
            "Satu nilai per kategori, urutan sama dengan categories. null = tidak ada data.",
          ),
      }),
    )
    .min(1)
    .max(MAX_CHART_SERIES),
  stacked: z.boolean().optional().describe("Bar/area bertumpuk."),
});

export const chartSpecSchema = chartSpecShape
  .refine(
    (spec) =>
      spec.series.every((s) => s.values.length === spec.categories.length),
    { error: "Jumlah nilai setiap seri harus sama dengan jumlah kategori." },
  )
  .refine((spec) => spec.type !== "pie" || spec.series.length === 1, {
    error: "Pie hanya untuk satu seri.",
  });

export type ChartSpec = z.output<typeof chartSpecSchema>;
