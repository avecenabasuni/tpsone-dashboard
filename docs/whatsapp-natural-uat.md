# UAT RADAR — Percakapan WhatsApp sehari-hari

22 Desember 2026 · feat/central-whatsapp · 2bf82d0 dengan perubahan lokal yang sudah ada

**Rekomendasi: pertahankan tinjauan manual.** Pada G6-1, RADAR otomatis mencatat laporan terkirim meski G6-2 langsung meralatnya. Kedua pesan sudah ada sebelum worker berjalan.

## Lingkup

Satu project Customer ABC, enam grup dummy yang disetujui, Andi (TPS 1), Citra (TPS 2), Budi dan Dani (PS 1). Playwright digunakan untuk aktivasi dan persetujuan G1-2. Impor lewat API mock, status Google disimulasikan, ekstraksi lokal tanpa AI, worker Rust dan PostgreSQL terisolasi. Jadwal antrean dimajukan tanpa mengubah waktu bukti. Tidak ada akun nyata. G1–G5 memakai Shadow. G6 memakai Assisted dengan tiga rutinitas yang diizinkan untuk Andi.

48 pesan diproses. 17 pesan menjadi bukti bagi 20 usulan. 17 usulan menunggu, satu disetujui manual dan dua diterapkan otomatis. Tidak semua pesan perlu menjadi usulan. Impor ulang G1 mengenali delapan replay tanpa penambahan. Funnel tetap above_funnel dan catatan manual tetap utuh.

## Temuan prioritas

1. G6-1–2 dan G5-4–5. Ralat informal tidak menahan klaim awal. G6-1 tersimpan otomatis. G5-4 masih berupa draf.
2. G2-2–4. Pelaksana smoke test seharusnya Budi dan Citra. Draf masih menunjuk Budi dan Dani.
3. G1-3–5 dan G3-2–7. Akses ditolak, permintaan port, penjadwalan ulang serta rangkaian kendala dan pemulihan VPN tidak terhubung menjadi pekerjaan yang bisa ditindaklanjuti.
4. G5-1–3. Koreksi arsitektur ikut memblokir review kontrak. G2-1 menghasilkan dua draf dari satu laporan. G4-4 memasukkan obrolan makan sebagai progres.
5. Kontrol positif. G4-7 memisahkan pekerjaan selesai dan rencana bertenggat. G6-4 tercatat otomatis, G6-6 tertahan setelah “Batal”.

## Transkrip dan hasil per pesan

Tanda — berarti tidak ada usulan yang mengutip pesan itu. Kolom ini tidak menilai apakah pesan dipakai sebagai konteks internal.

### G1 — Instalasi dan permintaan akses

| ID   | Pengirim | Isi chat                                                                    | Hasil RADAR                 |
| ---- | -------- | --------------------------------------------------------------------------- | --------------------------- |
| G1-1 | Andi     | Pagi guys, buat ABC gimana kabarnya?                                        | —                           |
| G1-2 | Budi     | Gue udah pasang agent di app01 sama app02                                   | activity · disetujui manual |
| G1-3 | Budi     | yg app03 blm ya, aksesnya msh ditolak                                       | —                           |
| G1-4 | Citra    | oke Bud, gue follow up ke tim network siang ini                             | —                           |
| G1-5 | Andi     | @Citra tolong sekalian minta bukain port 443 ya, paling lambat besok jam 10 | —                           |
| G1-6 | Citra    | sip, noted 👍                                                               | —                           |
| G1-7 | Budi     | app01 sama app02 udh nongol di dashboard btw                                | —                           |
| G1-8 | Andi     | mantap, makasih semua                                                       | —                           |

### G2 — Titip laporan dan koreksi pelaksana

| ID   | Pengirim | Isi chat                                                      | Hasil RADAR                                                                        |
| ---- | -------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| G2-1 | Andi     | titip update ya, Budi udah deploy collector ke staging        | activity · menunggu<br>activity · Budi Dummy · PS 1 · menunggu                     |
| G2-2 | Citra    | Budi dan Dani sudah selesai smoke test                        | activity · Dani Dummy · PS 1 · menunggu<br>activity · Budi Dummy · PS 1 · menunggu |
| G2-3 | Budi     | eh bentar, yg ngetes tadi gue sama Citra, Dani cuma join call | —                                                                                  |
| G2-4 | Dani     | iya gue cuma nyimak, ga ikut testing                          | —                                                                                  |
| G2-5 | Citra    | Gue udah kirim hasil test ke Andi                             | activity · Citra Dummy · TPS 2 · menunggu                                          |
| G2-6 | Andi     | Thanks Cit. Budi nanti lanjut prod ya kalau udah ada approval | —                                                                                  |
| G2-7 | Budi     | siap, belum gue eksekusi kok                                  | —                                                                                  |
| G2-8 | Andi     | Dani akan review dokumen 2026-12-24                           | action · Dani Dummy · PS 1 · 2026-12-24 · menunggu                                 |

### G3 — Jadwal UAT dan VPN

| ID   | Pengirim | Isi chat                                          | Hasil RADAR                               |
| ---- | -------- | ------------------------------------------------- | ----------------------------------------- |
| G3-1 | Andi     | Temen2, UAT jadi Kamis jam 2 kan?                 | —                                         |
| G3-2 | Citra    | customer minta geser ke Jumat 15.30 WIB           | —                                         |
| G3-3 | Andi     | oke fix Jumat ya. Citra tolong revisi undangannya | —                                         |
| G3-4 | Citra    | Gue udah update invite, cek email ya              | activity · Citra Dummy · TPS 2 · menunggu |
| G3-5 | Budi     | gue masih stuck di VPN nih, timeout terus         | —                                         |
| G3-6 | Dani     | coba sekarang Bud, udh gue reset                  | —                                         |
| G3-7 | Budi     | nah udah bisa masuk, thanks Dan!                  | activity · menunggu                       |
| G3-8 | Andi     | buat BA, gue kirim besok pagi ya                  | —                                         |

### G4 — Obrolan santai dan dua pekerjaan sekaligus

| ID   | Pengirim | Isi chat                                                             | Hasil RADAR                                                                                   |
| ---- | -------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| G4-1 | Andi     | Katanya deal udah won?                                               | —                                                                                             |
| G4-2 | Citra    | belum, PO aja belum turun. jangan diubah dulu ya                     | —                                                                                             |
| G4-3 | Andi     | ok. btw makan siang di mana?                                         | —                                                                                             |
| G4-4 | Dani     | Gue udah makan duluan wkwk                                           | update · Dani Dummy · PS 1 · menunggu                                                         |
| G4-5 | Budi     | Gue udah minta Dani buat restart service                             | activity · Budi Dummy · PS 1 · kontradiksi · menunggu                                         |
| G4-6 | Dani     | belum gue restart, nunggu maintenance window                         | —                                                                                             |
| G4-7 | Citra    | Budi sudah selesai bikin dashboard<br>Dani akan cek alert 2026-12-25 | action · Dani Dummy · PS 1 · 2026-12-25 · menunggu<br>activity · Budi Dummy · PS 1 · menunggu |
| G4-8 | Andi     | 👍                                                                   | —                                                                                             |

### G5 — Koreksi dengan topik mirip

| ID   | Pengirim | Isi chat                                                            | Hasil RADAR                                             |
| ---- | -------- | ------------------------------------------------------------------- | ------------------------------------------------------- |
| G5-1 | Andi     | Gue udah selesai review arsitektur                                  | activity · Andi Dummy · TPS 1 · kontradiksi · menunggu  |
| G5-2 | Citra    | Gue udah selesai review kontrak                                     | activity · Citra Dummy · TPS 2 · kontradiksi · menunggu |
| G5-3 | Andi     | Koreksi, review arsitektur belum selesai                            | —                                                       |
| G5-4 | Budi     | Budi sudah instalasi agent di server cadangan                       | activity · Budi Dummy · PS 1 · menunggu                 |
| G5-5 | Budi     | eh ralat, baru download installernya doang, blm dipasang            | —                                                       |
| G5-6 | Dani     | Saya sudah kirim log ke Budi                                        | activity · Dani Dummy · PS 1 · menunggu                 |
| G5-7 | Citra    | gue kirim ulang ya: "Budi sudah instalasi agent di server cadangan" | —                                                       |
| G5-8 | Andi     | oke noted, yg penting jangan deploy dulu                            | —                                                       |

### G6 — Rutinitas otomatis dan ralat singkat

| ID   | Pengirim | Isi chat                                        | Hasil RADAR                                            |
| ---- | -------- | ----------------------------------------------- | ------------------------------------------------------ |
| G6-1 | Andi     | Gue udah kirim laporan                          | activity · otomatis tersimpan                          |
| G6-2 | Andi     | eh ralat, blm kekirim ternyata. masih di outbox | —                                                      |
| G6-3 | Budi     | ok gue tunggu                                   | —                                                      |
| G6-4 | Andi     | Gue udah cek dashboard                          | activity · otomatis tersimpan                          |
| G6-5 | Citra    | sip thank you                                   | —                                                      |
| G6-6 | Andi     | Gue udah upload dokumen                         | activity · Andi Dummy · TPS 1 · kontradiksi · menunggu |
| G6-7 | Andi     | Batal                                           | —                                                      |
| G6-8 | Citra    | besok aja ya                                    | —                                                      |
