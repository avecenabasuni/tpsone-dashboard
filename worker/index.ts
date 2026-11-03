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
