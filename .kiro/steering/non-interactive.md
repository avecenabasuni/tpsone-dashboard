---
inclusion: always
---

- Selalu pakai mode non-interaktif, misalnya `npx --yes` dan `npm init -y`.
- Jalankan migrasi lokal hanya lewat `npm run db:migrate:local`.
- Jangan pernah pakai --force. Perintah --remote, deploy, dan git push hanya dijalankan jika user memintanya secara eksplisit, dan tetap melalui persetujuan.
- Kalau command meminta input manual, hentikan, catat prompt-nya, lalu lanjut ke task yang tidak bergantung padanya.