-- Seed akun awal tim TPS (design.md / product.md).
--
-- Dua personnel awal. `user_id` dibiarkan NULL dan diisi saat login Google
-- pertama (databaseHooks di Task 2.4). ID memakai bentuk tetap yang mudah
-- dibaca. Boolean adalah integer 0/1. Timestamp adalah epoch ms (UTC) tetap
-- supaya migrasi deterministik. `INSERT OR IGNORE` membuat seed aman diulang.
--
-- Rizki Roihan Soeharto: role staff, is_admin = 1 (developer/pengelola app).
-- Rizki Ardiansyah:      role manager, is_admin = 0 (atasan tim TPS).

INSERT OR IGNORE INTO `personnel`
  (`id`, `email`, `full_name`, `short_name`, `title`, `role`, `is_admin`, `active`, `user_id`, `created_at`, `updated_at`)
VALUES
  ('psn_rizki_soeharto', 'rizki.soeharto@berca.co.id', 'Rizki Roihan Soeharto', 'Rizki', NULL, 'staff', 1, 1, NULL, 1735689600000, 1735689600000);
--> statement-breakpoint
INSERT OR IGNORE INTO `personnel`
  (`id`, `email`, `full_name`, `short_name`, `title`, `role`, `is_admin`, `active`, `user_id`, `created_at`, `updated_at`)
VALUES
  ('psn_rizki_ardiansyah', 'rizki.ardiansyah@berca.co.id', 'Rizki Ardiansyah', 'Ardi', NULL, 'manager', 0, 1, NULL, 1735689600000, 1735689600000);
