// Body request import Funnel (pratinjau dan simpan). Sel dikirim sebagai teks
// apa adanya; arti setiap sel ditentukan server (shared/project-import.ts).
import { z } from "zod";
import {
  IMPORT_CHUNK_SIZE,
  IMPORT_COLUMNS,
  type ImportColumn,
  MAX_IMPORT_ROWS,
} from "../project-import";

const cellSchema = z
  .string({ error: "Isi sel harus teks." })
  .max(5000, { error: "Isi sel maksimal 5000 karakter." })
  .optional();

export const importRawRowSchema = z.object(
  Object.fromEntries(IMPORT_COLUMNS.map((key) => [key, cellSchema])) as Record<
    ImportColumn,
    typeof cellSchema
  >,
);

const tenantIdSchema = z
  .string({ error: "Tim tidak valid." })
  .trim()
  .min(1)
  .max(64)
  .optional();

/** Body `POST /api/projects/import/preview`. */
export const importPreviewSchema = z.object({
  tenant_id: tenantIdSchema,
  rows: z
    .array(importRawRowSchema)
    .min(1, { error: "File tidak berisi baris data." })
    .max(MAX_IMPORT_ROWS, {
      error: `Maksimal ${MAX_IMPORT_ROWS} baris per file.`,
    }),
});
export type ImportPreviewInput = z.output<typeof importPreviewSchema>;

export const IMPORT_ACTIONS = ["create", "update", "skip"] as const;
export type ImportAction = (typeof IMPORT_ACTIONS)[number];

/**
 * Body `POST /api/projects/import/commit`: satu potongan baris (maks 50).
 * `index` = nomor baris di file, untuk mencocokkan hasil dengan pratinjau.
 */
export const importCommitSchema = z.object({
  tenant_id: tenantIdSchema,
  rows: z
    .array(
      z.object({
        index: z.number().int().min(0).max(MAX_IMPORT_ROWS),
        row: importRawRowSchema,
        action: z.enum(IMPORT_ACTIONS),
      }),
    )
    .min(1)
    .max(IMPORT_CHUNK_SIZE, {
      error: `Maksimal ${IMPORT_CHUNK_SIZE} baris per permintaan.`,
    }),
});
export type ImportCommitInput = z.output<typeof importCommitSchema>;
