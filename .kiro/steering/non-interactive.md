---
inclusion: always
---

- Selalu pakai mode non-interaktif, misalnya `npx --yes` dan `npm init -y`.
- Jalankan migrasi lokal hanya lewat `npm run db:migrate:local`.
- Jangan pernah pakai --force. Perintah --remote, deploy, dan git push hanya dijalankan jika user memintanya secara eksplisit, dan tetap melalui persetujuan.
- Kalau command meminta input manual, hentikan, catat prompt-nya, lalu lanjut ke task yang tidak bergantung padanya.
## Perintah shell dan file

Supaya tidak ada prompt izin (permintaan user, 2026-11-05):

- Baca, cari, dan edit file dengan tool file bawaan Kiro (baca file, grep/search, edit/strReplace, tulis file). Jangan memakai PowerShell untuk membaca atau mengedit file: tidak ada `Get-Content -Raw` ke variabel, `Set-Content`, `$t.Replace(...)`, `$d.Substring(...)`/`IndexOf(...)`, atau `[System.IO.File]::...`.
- Shell hanya untuk menjalankan perintah: npm, npx (vitest, biome, tsc, drizzle-kit, wrangler types), dan git lokal. Satu perintah per panggilan. Tanpa variabel (`$x = ...`), tanpa rantai `;` atau `&&`, dan tanpa tambahan `"exit $LASTEXITCODE"`. Pipe ke `Select-Object -Last N` boleh.
- Baca dokumentasi dengan tool web fetch, bukan `Invoke-WebRequest` atau `Invoke-RestMethod`.
- `npx shadcn add` tetap bertanya overwrite untuk file `src/components/ui/*` yang sudah ada, walaupun memakai `--yes`. Jangan jalankan perintah itu. Ambil source komponen dari registry JSON (`https://ui.shadcn.com/r/styles/new-york-v4/<nama>.json` atau `https://elements.ai-sdk.dev/api/registry/<nama>.json`) lewat web fetch, lalu tulis filenya dengan import `cn` dari `@/lib/utils`.
