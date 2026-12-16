// Struktur organisasi: validasi atasan langsung (`personnel.supervisor_id`).
//
// Jumlah personnel kecil (puluhan sampai ratusan), jadi seluruh pohon dimuat
// sekali lalu dicek di memori. Aturan:
// - admin tidak punya atasan dan tidak menjadi atasan;
// - atasan wajib personnel aktif dengan jenjang lebih tinggi (`canSupervise`);
// - tidak boleh ada siklus (atasan bukan diri sendiri atau bawahannya);
// - perubahan role tidak boleh membuat bawahan langsung berjenjang setara
//   atau lebih tinggi.
import {
  canSupervise,
  descendantsOf,
  ROLE_LABELS,
  type Role,
} from "../../shared/org";
import { type Db, schema } from "../db/client";
import { AppError } from "../errors";

const { personnel } = schema;

type OrgRow = {
  id: string;
  supervisorId: string | null;
  role: Role;
  active: boolean;
};

function invalidSupervisor(message: string): AppError {
  return new AppError("validation", "Input tidak valid", {
    supervisor_id: message,
  });
}

async function loadOrgRows(db: Db): Promise<OrgRow[]> {
  return db
    .select({
      id: personnel.id,
      supervisorId: personnel.supervisorId,
      role: personnel.role,
      active: personnel.active,
    })
    .from(personnel);
}

/**
 * Validasi posisi personnel `id` (boleh belum ada, untuk create) dengan role
 * `role` dan atasan `supervisorId`. Lempar 400 field `supervisor_id` atau
 * `role` jika melanggar aturan di atas.
 */
export async function assertValidOrgPosition(
  db: Db,
  target: { id: string; role: Role; supervisorId: string | null },
): Promise<void> {
  const rows = await loadOrgRows(db);
  const byId = new Map(rows.map((row) => [row.id, row]));

  if (target.supervisorId !== null) {
    if (target.role === "admin") {
      throw invalidSupervisor("Admin tidak memiliki atasan.");
    }
    const supervisor = byId.get(target.supervisorId);
    if (!supervisor?.active) {
      throw invalidSupervisor("Atasan tidak ditemukan atau nonaktif.");
    }
    if (!canSupervise(supervisor.role, target.role)) {
      throw invalidSupervisor(
        `Atasan harus berjenjang di atas ${ROLE_LABELS[target.role]}.`,
      );
    }
    const nodes = rows.map((row) =>
      row.id === target.id ? { ...row, supervisorId: null } : row,
    );
    if (
      target.supervisorId === target.id ||
      descendantsOf(target.id, nodes).includes(target.supervisorId)
    ) {
      throw invalidSupervisor(
        "Atasan tidak boleh diri sendiri atau bawahannya.",
      );
    }
  }

  const reports = rows.filter((row) => row.supervisorId === target.id);
  const invalidReport = reports.find(
    (row) => !canSupervise(target.role, row.role),
  );
  if (invalidReport) {
    throw new AppError("validation", "Input tidak valid", {
      role:
        target.role === "admin"
          ? "Pindahkan bawahan langsungnya ke atasan lain sebelum dijadikan admin."
          : `Masih ada bawahan langsung ber-role ${ROLE_LABELS[invalidReport.role]}. Pindahkan dulu ke atasan lain.`,
    });
  }
}
