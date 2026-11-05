// Versi aplikasi. Sumber tunggalnya field `version` di package.json, dinaikkan
// setiap task utama selesai (lihat `.kiro/steering/tech.md`, "Versi aplikasi").
// Dipakai footer sidebar dan `GET /api/health`.
import { version } from "../package.json";

export const APP_VERSION: string = version;
