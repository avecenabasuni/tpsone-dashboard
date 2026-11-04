// Klien Better Auth untuk browser.
//
// SPA dan Worker berada di origin yang sama, jadi `baseURL` tidak perlu diisi.
// `basePath` bawaan (`/api/auth`) sama dengan tempat handler di-mount di Worker.
// Modul ini khusus browser: JANGAN mengimpor `worker/auth.ts` atau modul
// runtime Worker lain.
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();
