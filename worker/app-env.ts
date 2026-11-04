import type { RequestIdVariables } from "./middleware/request-id";
import type { SessionVariables } from "./middleware/session";

/** Tipe env Hono bersama untuk app utama dan route per resource. */
export type AppEnv = {
  Bindings: Env;
  Variables: RequestIdVariables & SessionVariables;
};
