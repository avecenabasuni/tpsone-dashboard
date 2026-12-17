import { z } from "zod";

export const projectAttachmentParamSchema = z.object({
  id: z.string().min(1).max(64),
  attachmentId: z.string().min(1).max(64),
});
