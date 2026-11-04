import { Hono } from "hono";
import { onError } from "./middleware/error";
import { type RequestIdVariables, requestId } from "./middleware/request-id";

type AppEnv = {
  Bindings: Env;
  Variables: RequestIdVariables;
};

const app = new Hono<AppEnv>().basePath("/api");

app.use("*", requestId);
app.onError(onError);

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
const routes = app.get("/health", (c) => {
  return c.json({
    status: "ok" as const,
    version: c.env.APP_VERSION ?? "dev",
  });
});

export type AppType = typeof routes;

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
