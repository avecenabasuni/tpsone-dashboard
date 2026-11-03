---

## inclusion: always

# Structure Steering

## Struktur folder target

Struktur ini terbentuk bertahap mulai Task 1. Jangan membuat folder kosong lebih awal dari task yang membutuhkannya.

```
.
├─ src/                         React SPA (browser)
│  ├─ routes/                   TanStack Router file-based (__root.tsx, dashboard.tsx, funnel.tsx, ...)
│  ├─ components/               komponen fitur (kpi-card.tsx, project-drawer.tsx, ...)
│  │  ├─ ui/                    komponen shadcn hasil generate (jangan diedit kecuali perlu)
│  │  └─ ai-elements/           komponen AI Elements hasil generate
│  ├─ lib/                      api.ts (hc<AppType>), auth-client.ts, query-keys.ts, utils.ts
│  └─ main.tsx
├─ worker/                      Hono app (Cloudflare Worker)
│  ├─ index.ts                  entry: middleware, mount routes, export AppType + default { fetch }
│  ├─ auth.ts                   createAuth(env) untuk Better Auth
│  ├─ policy.ts                 aturan otorisasi (pure functions can*)
│  ├─ db/
│  │  ├─ schema.ts              tabel aplikasi (Drizzle)
│  │  ├─ auth-schema.ts         tabel Better Auth (hasil CLI, di-commit)
│  │  └─ client.ts              getDb(env)
│  ├─ middleware/               session.ts, error.ts, request-id.ts
│  ├─ routes/                   satu file per resource (projects.ts, activities.ts, chat.ts, ...)
│  ├─ services/                 logika bisnis, db.batch, audit (projects.ts, reports.ts, audit.ts, ...)
│  ├─ google/                   token.ts, gmail.ts, calendar.ts, scope.ts, links.ts
│  └─ ai/                       chat.ts, prompt.ts, budget.ts, openrouter.ts, tools/{db,google,write}.ts
├─ shared/                      kode yang dipakai browser dan Worker
│  ├─ schemas/                  zod schema per resource (project.ts, activity.ts, ...)
│  ├─ stages.ts                 konstanta STAGES dan deriveStageState
│  ├─ dates.ts                  helper tanggal Asia/Jakarta
│  ├─ format.ts                 format Rupiah dan tanggal id-ID
│  ├─ normalize.ts, bant.ts, aging.ts, expiry.ts
│  └─ types.ts                  tipe bersama (Role, Actor, dll)
├─ migrations/                  migrasi SQL (output drizzle-kit, diterapkan wrangler)
├─ test/
│  ├─ unit/                     test pure functions (shared/, policy, google/links, parser)
│  ├─ integration/              test route Hono dengan D1 lokal
│  ├─ fixtures/                 dataset laporan, fixture JSON Google
│  ├─ helpers/                  createTestActor, seed helper, mock fetch
│  └─ tsconfig.json
├─ docs/                        IT-NOTES.md, metrics.md
├─ .kiro/specs/tpsone-dashboard/   requirements.md, design.md, tasks.md
├─ .kiro/steering/              product.md, tech.md, structure.md
├─ .github/workflows/ci.yml
├─ wrangler.jsonc, vite.config.ts, vitest.config.ts, drizzle.config.ts, biome.json
├─ .dev.vars.example            nama variabel tanpa nilai (.dev.vars di-gitignore)
└─ README.md
```

## Aturan penempatan kode

- **`src/`** hanya berisi kode browser. Jangan mengimpor modul runtime dari `worker/`. Satu-satunya impor dari `worker/` yang diizinkan adalah `import type { AppType }` untuk Hono RPC client.
- **`worker/`** tidak boleh mengimpor dari `src/`.
- **`shared/`** harus agnostik runtime: tanpa DOM, tanpa API khusus Workers (`env`, `D1Database`, `HTMLRewriter`), dan tanpa React. Isinya zod schema, konstanta, tipe, dan pure functions.
- **Routes vs services:** file di `worker/routes/` hanya berisi definisi route, validator zod, dan pemanggilan service. Logika bisnis, policy, query, dan audit ada di `worker/services/`.
- **Policy:** semua keputusan izin lewat `worker/policy.ts`. Jangan menulis pengecekan role ad hoc di route atau komponen. UI membaca flag izin dari `/api/me`.
- **Google:** semua panggilan Gmail dan Calendar lewat `worker/google/`, dan aturan target selalu lewat `scope.ts`.
- **AI:** tools di `worker/ai/tools/` memanggil service atau modul Google yang sudah ada. Tools tidak boleh mengakses DB langsung.
- **Komponen shadcn dan AI Elements** ditambahkan lewat CLI masing-masing ke `src/components/ui/` dan `src/components/ai-elements/`. Kustomisasi dilakukan dengan membungkusnya di `src/components/`.
- **Migrasi:** ubah schema di `worker/db/schema.ts`, jalankan `npm run db:generate`, lalu commit file SQL yang dihasilkan. Jangan mengedit migrasi yang sudah diterapkan ke remote. Buat migrasi baru.
- **Seed** master data dan akun awal ditulis sebagai migrasi SQL, supaya lokal dan remote sama.
- **Dokumentasi** untuk manusia di `docs/`. Konteks untuk agent di `.kiro/steering/`. Spec di `.kiro/specs/`.

## Penamaan

- Nama file: kebab-case (`project-drawer.tsx`, `sales-people.ts`). Komponen React di-export dengan PascalCase.
- Route API: kebab-case jamak di bawah `/api` (`/api/sales-people`, `/api/projects/:id/stages`).
- Tabel dan kolom DB: snake_case jamak (`project_stages.created_at`). Properti TypeScript di Drizzle memakai camelCase yang dipetakan ke kolom snake_case.
- Kunci stage dan enum: snake_case (`close_won`, `demo_solution`). Label tampilan ada di konstanta, bukan di DB.
- Test: `*.test.ts` di `test/unit/` atau `test/integration/`, dengan nama yang mencerminkan modul yang diuji (`test/unit/stages.test.ts`).
- Query key TanStack Query didefinisikan terpusat di `src/lib/query-keys.ts`.
