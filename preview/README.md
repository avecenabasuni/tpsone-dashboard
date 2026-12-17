# UI-only preview

Run `npx vite build --config preview/vite.config.ts` and serve `dist-preview` with SPA fallback. The standard production build is unchanged. The preview uses fictional fixtures, does not connect to D1 or Google OAuth, and rejects API writes. Dashboard role views and reports are the primary supported pages; other modules are partial previews. Never connect real customer or personnel data to this static preview.
