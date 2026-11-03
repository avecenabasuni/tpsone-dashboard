import { createMiddleware } from "hono/factory";

/**
 * Variabel Hono yang di-set middleware request-id.
 * Modul lain memperluas tipe ini lewat module augmentation bila perlu.
 */
export type RequestIdVariables = {
  requestId: string;
};

/**
 * Memberi setiap request sebuah id unik. Dipakai di log terstruktur dan
 * disertakan dalam payload error standar untuk korelasi.
 */
export const requestId = createMiddleware<{ Variables: RequestIdVariables }>(
  async (c, next) => {
    const incoming = c.req.header("cf-ray") ?? c.req.header("x-request-id");
    const id = incoming ?? crypto.randomUUID();
    c.set("requestId", id);
    c.header("x-request-id", id);
    await next();
  },
);
