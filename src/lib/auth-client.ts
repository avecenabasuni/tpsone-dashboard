// Klien Better Auth untuk browser.
//
// SPA dan API Rust berada di origin yang sama, jadi `baseURL` tidak perlu diisi.
// `basePath` bawaan (`/api/auth`) sama dengan tempat handler di-mount di Axum.
// Modul ini khusus browser: JANGAN mengimpor `worker/auth.ts` atau modul
// runtime Worker lain.
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();
