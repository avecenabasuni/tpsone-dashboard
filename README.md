# TPS One Dashboard

Dashboard internal tim TPS (Technical Product Specialist) Berca. React SPA + Hono API di
atas Cloudflare Workers dengan static assets.

Spec lengkap ada di `.kiro/specs/tpsone-dashboard/` dan panduan di
`.kiro/steering/`.

## Prasyarat

- Node.js >= 22
- Akun Cloudflare dan `npx wrangler login`

## Setup

```sh
npm install
npx wrangler types     # generate tipe Env (worker-configuration.d.ts)
```

Salin `.dev.vars.example` menjadi `.dev.vars` dan isi nilainya untuk lokal.
Jangan pernah meng-commit `.dev.vars`.

## Perintah

| Tujuan            | Perintah             |
| ----------------- | -------------------- |
| Dev server        | `npm run dev`        |
| Typecheck         | `npm run typecheck`  |
| Lint dan format   | `npm run lint`       |
| Test sekali jalan | `npm test`           |
| Build             | `npm run build`      |
| Deploy            | `npm run deploy`     |
| Generate tipe Env | `npx wrangler types` |

## Struktur

- `src/` — React SPA (TanStack Router file-based, TanStack Query, shadcn/ui)
- `worker/` — Hono app (`basePath('/api')`), entry `worker/index.ts`
- `shared/` — kode agnostik runtime (zod schema, helper tanggal dan format)
- `test/` — Vitest (`@cloudflare/vitest-plugin`)

Produksi: https://tpsone-dashboard.rroihans.id
