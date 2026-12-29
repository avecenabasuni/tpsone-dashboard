import { STAGE_HEADERS } from "./report-stages";

/** Label mandiri untuk metrik yang muncul di beberapa tampilan RADAR. */
export const REPORT_LABELS = {
  projects_handled: "Project Ditangani",
  poc: "Project Masuk POC",
  bundle: "Project Bundling",
  pipeline_count: "Pipeline Aktif",
  win_rate: "Win Rate",
  close_won: STAGE_HEADERS.close_won,
  close_lost: STAGE_HEADERS.close_lost,
} as const;

export const SALES_LABELS = {
  achievement: "Pencapaian Target",
  actual: "Realisasi",
  forecast: "Forecast",
  potential: "Potensi Maksimum",
  surplus: "Potensi Surplus",
  shortfall: "Potensi Kekurangan",
  onTarget: "Potensi Sesuai Target",
  brand: "Pencapaian per Brand",
  renewal: "Renewal Aktif",
  overdue: "Target Close Terlewat",
  unregistered: "Deal tanpa Nomor Registrasi",
} as const;
