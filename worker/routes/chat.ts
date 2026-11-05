// Route chat AI dan thread. Hanya definisi route, validasi, dan pemanggilan.
import { Hono } from "hono";
import {
  chatRequestSchema,
  threadIdParamSchema,
} from "../../shared/schemas/chat";
import { handleChat } from "../ai/chat";
import type { AppEnv } from "../app-env";
import { validate } from "../middleware/validate";
import { deleteThread, getThread, listThreads } from "../services/chat-store";
import { createServiceCtx } from "../services/context";

export const chatRoutes = new Hono<AppEnv>()
  .post("/", validate("json", chatRequestSchema), async (c) => {
    return handleChat({
      ctx: createServiceCtx(c),
      env: c.env,
      requestId: c.get("requestId"),
      body: c.req.valid("json"),
      waitUntil: (promise) => c.executionCtx.waitUntil(promise),
    });
  })
  .get("/threads", async (c) => {
    return c.json(await listThreads(createServiceCtx(c)));
  })
  .get("/threads/:id", validate("param", threadIdParamSchema), async (c) => {
    return c.json(
      await getThread(createServiceCtx(c), c.req.valid("param").id),
    );
  })
  .delete("/threads/:id", validate("param", threadIdParamSchema), async (c) => {
    return c.json(
      await deleteThread(createServiceCtx(c), c.req.valid("param").id),
    );
  });
