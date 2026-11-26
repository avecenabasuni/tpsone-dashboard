---
inclusion: always
---

- Selalu pakai mode non-interaktif, misalnya `npx --yes` dan `npm init -y`.
- Jangan menjalankan `npm run db:migrate:local`. Perintah itu meminta konfirmasi (Y/n) yang tidak bisa dijawab agent, sehingga menggantung sampai timeout. Migrasi lokal tidak dibutuhkan: Vitest menerapkan migrasi sendiri. Cukup `npm run db:generate` untuk membuat file migrasi, lalu buktikan dengan `npm test -- --reporter=dot --silent`. Jika user butuh database lokal ter-update, tulis di laporan bahwa user perlu menjalankan `npm run db:migrate:local` di terminalnya sendiri.
- Jangan pernah pakai --force. Perintah --remote, deploy, dan git push hanya dijalankan jika user memintanya secara eksplisit, dan tetap melalui persetujuan.
- Kalau command meminta input manual, hentikan, catat prompt-nya, lalu lanjut ke task yang tidak bergantung padanya.
## Perintah shell dan file

Supaya tidak ada prompt izin (permintaan user, 2026-11-05):

- Baca, cari, dan edit file dengan tool file bawaan Kiro (baca file, grep/search, edit/strReplace, tulis file). Jangan memakai PowerShell untuk membaca atau mengedit file: tidak ada `Get-Content -Raw` ke variabel, `Set-Content`, `$t.Replace(...)`, `$d.Substring(...)`/`IndexOf(...)`, atau `[System.IO.File]::...`.
- Shell hanya untuk menjalankan perintah: npm, npx (vitest, biome, tsc, drizzle-kit, wrangler types), dan git lokal. Satu perintah per panggilan. Tanpa variabel (`$x = ...`), tanpa rantai `;` atau `&&`, dan tanpa tambahan `"exit $LASTEXITCODE"`. Pipe ke `Select-Object -Last N` boleh.
- Shell agent dianggap terminal interaktif, jadi perintah yang membuka pager, editor, mode watch, atau pertanyaan akan menggantung sampai timeout:
  - Git: selalu `git --no-pager log ...`, `git --no-pager diff ...`, dan `git --no-pager show ...`. Commit selalu dengan `git commit -m "..."`, merge dengan `--no-edit`. Jangan pernah `git rebase -i`, `git add -p`/`-i`, atau `git commit` tanpa `-m`.
  - Vitest: test per file dengan `npx vitest run <file>`. Test penuh selalu `npm test -- --reporter=dot --silent`, cukup sekali di akhir pekerjaan; reporter default menggambar ulang status test dan output-nya membanjiri terminal sampai macet. `npx vitest` tanpa `run` masuk mode watch.
  - Lint: setelah mengedit file, jalankan `npx biome check --write <file>` untuk file itu saja. `npm run lint` (seluruh project) cukup sekali sebelum commit, jangan diulang setiap edit kecil.
  - drizzle-kit: `npm run db:generate` bertanya "created or renamed?" (pilihan pakai panah) jika schema menghapus kolom/tabel sekaligus menambah yang baru. Jangan rename kolom atau tabel lewat schema. Jika task butuh rename, berhenti dan laporkan; rename dibuat lewat migrasi custom (`npx drizzle-kit generate --custom`) seperti migrasi 0015.
  - Hapus file dengan tool file Kiro, bukan `Remove-Item` (folder berisi file memicu pertanyaan konfirmasi).
- Baca dokumentasi dengan tool web fetch, bukan `Invoke-WebRequest` atau `Invoke-RestMethod`.
- `npx shadcn add` tetap bertanya overwrite untuk file `src/components/ui/*` yang sudah ada, walaupun memakai `--yes`. Jangan jalankan perintah itu. Ambil source komponen dari registry JSON (`https://ui.shadcn.com/r/styles/new-york-v4/<nama>.json` atau `https://elements.ai-sdk.dev/api/registry/<nama>.json`) lewat web fetch, lalu tulis filenya dengan import `cn` dari `@/lib/utils`.
