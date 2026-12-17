import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { APP_VERSION } from "../shared/version";
import type { AppEnv } from "./app-env";
import { onError, onNotFound } from "./middleware/error";
import { requestId } from "./middleware/request-id";
import { withSession } from "./middleware/session";
import {
  requireTenantAccess,
  requireTenantAccessForSuggestions,
  requireTenantAccessOrAdmin,
} from "./middleware/tenant";
import { activityRoutes } from "./routes/activities";
import { activityTypeRoutes } from "./routes/activity-types";
import { aiProviderRoutes } from "./routes/ai-providers";
import { certificationRoutes } from "./routes/certifications";
import { chatRoutes } from "./routes/chat";
import { customerRoutes } from "./routes/customers";
import { divisionRoutes } from "./routes/divisions";
import { googleRoutes } from "./routes/google";
import { googleImportRoutes } from "./routes/google-import";
import { meRoutes } from "./routes/me";
import { personnelRoutes } from "./routes/personnel";
import { productRoutes } from "./routes/products";
import { projectRoutes } from "./routes/projects";
import { reportRoutes } from "./routes/reports";
import { salesPeopleRoutes } from "./routes/sales-people";
import { savedViewRoutes } from "./routes/saved-views";
import { settingsRoutes } from "./routes/settings";
import { suggestionRoutes } from "./routes/suggestions";
import { targetRoutes } from "./routes/targets";
import { tenantRoutes } from "./routes/tenants";

const app = new Hono<AppEnv>().basePath("/api");

app.use("*", requestId);
// Tolak request pengubah data lintas-origin (cek Origin dan Sec-Fetch-Site).
// Default Hono: hanya origin yang sama dengan URL request, jadi cocok untuk
// produksi dan dev lokal tanpa konfigurasi. Better Auth punya pemeriksaan
// origin sendiri (trustedOrigins); keduanya berlaku untuk `/api/auth/*`.
app.use("*", csrf());
app.onError(onError);
app.notFound(onNotFound);

// Handler Better Auth menangani semua endpoint OAuth/session di bawah
// `/api/auth/*` (callback Google, sign-in, sign-out, get-session, dll).
// Di-mount langsung di `app` (bukan di rantai `routes`) supaya tidak ikut ke
// dalam tipe RPC `AppType`: client memanggilnya lewat auth-client, bukan hc.
//
// `./auth` (dan better-auth di dalamnya) diimpor dinamis supaya graf modul
// yang besar itu hanya dimuat saat ada request auth. Route lain seperti
// `/api/health` tidak ikut menanggung biaya startup Worker dan cold load test.
app.on(["GET", "POST"], "/auth/*", async (c) => {
  const { createAuth } = await import("./auth");
  const auth = createAuth(c.env);
  return auth.handler(c.req.raw);
});

// Routes di-mount secara berantai supaya tipe RPC (`AppType`) terbentuk.
// Urutan penting: route publik (`/health`, dan `/auth/*` di atas) didaftarkan
// sebelum `withSession`. Semua route sesudahnya wajib login (401 tanpa session
// valid atau personnel aktif), termasuk path yang tidak dikenal.
const routes = app
  .get("/health", (c) => {
    return c.json({
      status: "ok" as const,
      version: APP_VERSION,
    });
  })
  .use("*", withSession)
  // Tenant_Akses (Req 9.6): `/me` dan `/google/*` terbuka untuk personnel aktif
  // tanpa Tenant_Akses. Rute admin terbuka untuk Admin_Global tanpa Tenant
  // aktif. Rute data lain wajib Tenant_Akses. Rute baru wajib didaftarkan di
  // salah satu baris di bawah. `/tenants/*` sengaja tanpa middleware: service
  // menolak non Admin_Global (403) dan Admin_Global tanpa Tenant aktif tetap
  // boleh membukanya.
  .use("/personnel/*", requireTenantAccessOrAdmin)
  .use("/divisions/*", requireTenantAccessOrAdmin)
  .use("/settings/*", requireTenantAccessOrAdmin)
  .use("/suggestions/*", requireTenantAccessForSuggestions)
  .use("/products/*", requireTenantAccess)
  .use("/customers/*", requireTenantAccess)
  .use("/sales-people/*", requireTenantAccess)
  .use("/projects/*", requireTenantAccess)
  .use("/activities/*", requireTenantAccess)
  .use("/activity-types/*", requireTenantAccess)
  .use("/certifications/*", requireTenantAccess)
  .use("/reports/*", requireTenantAccess)
  .use("/chat/*", requireTenantAccess)
  .route("/me", meRoutes)
  .route("/personnel", personnelRoutes)
  .route("/products", productRoutes)
  .route("/divisions", divisionRoutes)
  .route("/customers", customerRoutes)
  .route("/sales-people", salesPeopleRoutes)
  .route("/projects", projectRoutes)
  .route("/activities", activityRoutes)
  .route("/activity-types", activityTypeRoutes)
  .route("/certifications", certificationRoutes)
  .route("/reports", reportRoutes)
  .route("/saved-views", savedViewRoutes)
  .route("/targets", targetRoutes)
  .route("/settings", settingsRoutes)
  .route("/ai-providers", aiProviderRoutes)
  .route("/tenants", tenantRoutes)
  .route("/google", googleRoutes)
  .route("/google-import", googleImportRoutes)
  .route("/chat", chatRoutes)
  .route("/suggestions", suggestionRoutes);

export type AppType = typeof routes;

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
