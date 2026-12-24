// Hoshin Plan divisi Marketing: KPI per orang dengan target, capaian, dan bukti
// per bulan. Agnostik runtime: dipakai form, import, dan tipe client API.
import { z } from "zod";
import { TARGET_YEAR_MAX, TARGET_YEAR_MIN } from "./targets";

export const KPI_NUMBER_MAX = 1_000_000_000_000;
export const KPI_IMPORT_MAX = 300;
export const KPI_EVIDENCE_MAX = 10;
export const KPI_NOTE_MAX = 500;

const yearSchema = z.coerce
  .number({ error: "Tahun harus angka." })
  .int()
  .min(TARGET_YEAR_MIN)
  .max(TARGET_YEAR_MAX);

const numberSchema = z
  .number({ error: "Isi dengan angka." })
  .min(0, { error: "Tidak boleh negatif." })
  .max(KPI_NUMBER_MAX, { error: "Angka terlalu besar." });

export const kpiMonthsSchema = z
  .array(numberSchema)
  .length(12, { error: "Isi 12 bulan, Januari sampai Desember." });

/** Bukti tampil sebagai link untuk rekan lain, jadi hanya alamat https biasa. */
export const evidenceUrlSchema = z
  .string()
  .trim()
  .max(1000, { error: "Link maksimal 1.000 karakter." })
  .refine(
    (value) => {
      if (!URL.canParse(value) || /\s/.test(value)) return false;
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password;
    },
    { error: "Link harus diawali https://." },
  );

/** Query `GET /api/kpis`. */
export const kpiListQuerySchema = z.object({ year: yearSchema });

/** Body `PUT /api/kpis/:id/results/:month`. `value` null = laporan bulan itu ditarik. */
export const kpiResultSchema = z.object({
  value: numberSchema.nullable(),
  note: z
    .string()
    .trim()
    .max(KPI_NOTE_MAX, {
      error: `Catatan maksimal ${KPI_NOTE_MAX} karakter.`,
    })
    .optional(),
  evidence: z
    .array(evidenceUrlSchema)
    .max(KPI_EVIDENCE_MAX, { error: `Maksimal ${KPI_EVIDENCE_MAX} link.` })
    .optional(),
});
export type KpiResultInput = z.output<typeof kpiResultSchema>;

/** Body `PUT /api/kpis/:id` (admin). Yang tidak dikirim tidak berubah. */
export const kpiUpdateSchema = z.object({
  title: z.string().trim().min(1, { error: "Nama KPI wajib diisi." }).max(1000),
  category: z
    .string()
    .trim()
    .min(1, { error: "Kategori wajib diisi." })
    .max(60),
  measurement: z.string().trim().max(2000),
  unit: z.string().trim().max(40, { error: "Satuan maksimal 40 karakter." }),
  pic_id: z.string().max(64).nullable(),
  months: kpiMonthsSchema,
});
export type KpiUpdateInput = z.output<typeof kpiUpdateSchema>;

const kpiPeopleSchema = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(120),
      personnel_id: z.string().max(64).nullable(),
    }),
  )
  .max(KPI_IMPORT_MAX);

const kpiImportRowSchema = z.object({
  code: z.string().min(1).max(40),
  parent_code: z.string().max(40).nullable(),
  category: z.string().min(1).max(60),
  objective: z.string().max(1000),
  goal: z.string().max(2000),
  title: z.string().min(1).max(1000),
  measurement: z.string().max(2000),
  unit: z.string().max(40),
  pic_name: z.string().min(1).max(120),
  months: kpiMonthsSchema,
  actuals: kpiMonthsSchema.nullable(),
});
export type KpiImportRow = z.output<typeof kpiImportRowSchema>;

/** Body `POST /api/kpis/import`: semua baris tersimpan atau tidak sama sekali. */
export const kpiImportSchema = z.object({
  tenant_id: z.string().min(1).max(64),
  year: yearSchema,
  people: kpiPeopleSchema,
  rows: z.array(kpiImportRowSchema).min(1).max(KPI_IMPORT_MAX),
});

/** Body `PUT /api/kpis/people`: hubungkan nama PIC di file ke akun. */
export const kpiPeopleUpdateSchema = z.object({
  tenant_id: z.string().min(1).max(64),
  year: yearSchema,
  people: kpiPeopleSchema.min(1),
});
