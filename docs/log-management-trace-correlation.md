# Rencana Log Management dan Trace Correlation RADAR

**Status** — Implementasi lokal setelah PR #40. Rollout production masih terpisah.

## Hasil verifikasi 23 Desember 2026

- Receiver loopback memeriksa ID OTLP, data privat sintetis, stream gagal, retry dan isolasi dua job. Suite Rust lulus 161 tes, 2 diabaikan.
- Agent lokal mengirim lima log sintetis untuk `env:radar-smoke version:logs-23a`. MCP menemukan startup, shutdown, dua error pada trace `9708806475365993203` (HTTP 500 dan child SQL), serta error worker pada trace `5940684876194799624`. Span ID cocok dengan hasil APM. ID pada tampilan MCP berbentuk desimal. SDK tetap mengirim ID native OTLP.
- Saat Agent tidak terjangkau, health check tetap HTTP 200 dan muncul peringatan lokal. Setelah koneksi pulih tanpa restart API, MCP menemukan log worker baru dengan versi `logs-recovery-23b`.
- Navigasi UI dua arah, uji tekanan antrean, baseline biaya dan kebijakan retensi production belum diverifikasi. Panduan operasional ada di [OpenTelemetry](opentelemetry.md).

## Tujuan

Ketika request atau job gagal, operator bisa membuka log di Datadog, menemukan trace yang sama, lalu melihat operasi yang gagal dan durasinya. Operator tidak perlu membaca percakapan WhatsApp, email, prompt AI, atau isi query SQL.

**Keputusan utama** — Gunakan OpenTelemetry Logs di Rust dan kirim lewat Datadog Agent yang sudah menerima trace. Aktifkan otomatis saat API berjalan. Jangan menambahkan sakelar aplikasi, collector baru, Docker socket, atau pembacaan seluruh stdout container.

```text
RADAR Rust / Axum
  ├── HTTP, SSE, worker, scheduled jobs
  │     └── event terstruktur + konteks span aktif
  ├── OTLP Logs  ────── /v1/logs   ──┐
  └── OTLP Traces ───── /v1/traces ──┤
                                     ▼
                          datadog-agent:4318
                               ├── Logs Explorer
                               └── APM Trace Explorer
```

## Kondisi awal dan risiko

| Lokasi                                                                                                             | Temuan                                                                                                       | Tindakan                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `backend/src/observability.rs`                                                                                     | Subscriber global hanya menerima diagnostik batch span. HTTP punya jalur selesai biasa, streaming, dan drop. | Pertahankan diagnostik. Kirim event aplikasi melalui logger bertipe dan satukan finalisasi respons.          |
| `backend/src/main.rs`                                                                                              | Error SQL mencetak pesan database. Request ID bisa berasal dari header klien.                                | Hapus pesan mentah. Pertahankan kontrak respons API dan gunakan ID trace untuk pencarian.                    |
| `backend/src/intelligence/queue.rs`, `jobs.rs`, `google/auto.rs`, `mail/outbox.rs`, `backup.rs`, `ai/providers.rs` | Sejumlah kegagalan masih menggunakan `eprintln!`. Beberapa memuat ID atau alasan yang tidak dikontrol.       | Ganti dengan nama event dan kategori error yang sudah ditentukan. Periksa konteks setiap task yang di-spawn. |
| `compose.yaml`, `compose.production.yaml`                                                                          | Agent menerima trace. Log collection masih mati. Production mewarisi definisi Agent.                         | Aktifkan penerimaan OTLP Logs pada Agent bersama dan validasi hasil kedua konfigurasi Compose.               |

## Kontrak log dan privasi

Gunakan satu struktur event yang hanya menerima field yang disetujui. Body berupa pesan statis. Jangan serialisasi request, objek error, respons provider, atau seluruh objek aplikasi. Contoh berikut adalah tampilan JSON untuk pengujian. Payload jaringan menggunakan OTLP HTTP/protobuf.

```json
{
  "resource": {
    "service.name": "radar-backend",
    "deployment.environment.name": "radar-smoke",
    "service.version": "logs-test"
  },
  "severity_text": "ERROR",
  "event_name": "http.request.failed",
  "body": "Request failed",
  "trace_id": "8d53aa8c6dbe46958f8eeb307bd87020",
  "span_id": "a018b450229db7de",
  "attributes": {
    "http.request.method": "POST",
    "http.route": "/api/activities",
    "http.response.status_code": 500,
    "error.type": "internal",
    "duration_ms": 184
  }
}
```

- Isi timestamp, severity number dan severity text sesuai model OpenTelemetry. Gunakan resource yang sama untuk log dan trace.
- Isi `TraceId`, `SpanId` dan trace flags dari konteks span yang valid pada record OTLP. Pertahankan trace ID 128-bit. Jangan memotong ID, membuat ID palsu atau hanya menyisipkannya ke body JSON.
- Untuk startup atau kegagalan sebelum ada span, hilangkan ID korelasi. Jangan gunakan nilai mentah `cf-ray` atau `x-request-id` sebagai atribut log.
- Batasi atribut ke route template, metode, status, durasi, kategori error, nama job, operasi database, kategori provider dan jumlah percobaan. Gunakan nilai terkontrol. Jangan membuat facet atau tag metrik dari ID unik.
- Larang isi WhatsApp, nomor telepon, JID, nama grup, identitas pengguna atau customer, alamat dan isi email, prompt, completion, lampiran, SQL, bind values, URL mentah, header, token, cookie, kredensial, serta pesan error bebas. Terapkan aturan yang sama pada output lokal.
- Batasi akses di Datadog ke operator yang berwenang. Periksa role, index, arsip dan retensi yang berlaku sebelum traffic nyata. Audit log bisnis tetap di database dengan kontrol akses yang sudah ada.

## Event awal dan volume

| Kondisi                                                       | Level dan event                                         | Kebijakan                                                                                      |
| ------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Aplikasi siap atau berhenti                                   | INFO · `service.started`, `service.stopped`             | Sekali per siklus proses                                                                       |
| HTTP 2xx normal, health check sukses, polling kosong          | Tanpa access log                                        | Gunakan APM untuk throughput dan latency                                                       |
| HTTP 4xx karena input atau akses                              | Tanpa error log rutin                                   | Uji bahwa validasi tidak memunculkan error database                                            |
| HTTP 5xx atau body stream gagal                               | ERROR · `http.request.failed` atau `http.stream.failed` | Satu event akhir per request. Bedakan putus koneksi klien dari kegagalan server                |
| SQLx gagal secara teknis                                      | ERROR · `db.operation.failed`                           | Catat pada span SQL dengan kelas error aman. Jangan ulangi pesan yang sama di lapisan lain     |
| Provider timeout atau retry                                   | WARN · `dependency.retry`                               | Batasi frekuensi berdasarkan kategori provider dan error                                       |
| Ekstraksi, Google scan, backup, email atau job gagal permanen | ERROR · `job.failed`                                    | Satu per eksekusi gagal, tanpa ID pesan, penerima, atau isi pekerjaan                          |
| Export gagal atau antrean penuh                               | WARN lokal                                              | Batasi frekuensi dan jumlahkan drop. Jangan kirim kegagalan logger kembali ke logger yang sama |

Satu trace dapat berisi event penyebab dan event hasil request. Keduanya harus memiliki span ID yang sesuai. Mulai tanpa DEBUG atau log sukses per request. Ukur event per menit, byte per hari, volume terindeks dan jumlah drop pada traffic representatif. Tetapkan batas biaya setelah ada baseline. Jangan ubah index atau retensi organisasi dalam pekerjaan ini.

## Urutan implementasi

### 1. Fondasi dan pengujian lokal

- [x] Aktifkan fitur logs pada crate OpenTelemetry yang kompatibel dengan versi terkunci di `backend/Cargo.toml`. Perbarui `Cargo.lock` seminimal mungkin.
- [x] Buat `backend/src/observability/logs.rs` berisi skema event, pemetaan severity, sanitasi dan inisialisasi `SdkLoggerProvider`. Gunakan API log langsung agar event SQLx dan library lain tidak ikut terkirim otomatis.
- [x] Bagikan resource dan origin Agent dengan tracer. Bentuk path `/v1/logs` dan `/v1/traces` secara terpisah. Gunakan batch, antrean terbatas dan timeout. Tidak ada I/O sinkron ke Agent di jalur request.
- [x] Pertahankan satu subscriber global. Tangani kegagalan dan overflow log maupun trace secara lokal tanpa mencetak payload. Saat shutdown, hentikan producer, kirim event terakhir, flush kedua provider dengan batas waktu dan periksa hasilnya.
- [x] Perluas `backend/src/http_tests/telemetry.rs` dengan receiver loopback yang mendekode kedua jenis protobuf. Gunakan database dan data sintetis terisolasi tanpa API key.

### 2. Hubungkan request, worker dan dependency

- [x] Ambil konteks sebelum span diakhiri. Untuk stream, simpan konteks di `TracedBody` dan gunakan satu penanda finalisasi untuk jalur akhir frame, error dan drop. Jangan log setiap chunk.
- [x] Untuk request 4xx, 5xx, SQLx dan provider, buat klasifikasi dari tipe hasil yang diketahui. Hindari pemetaan semua error aplikasi menjadi kegagalan SQL.
- [x] Pertahankan konteks pada task chat. Buat root span per batch worker atau job terjadwal yang benar-benar berjalan. Jangan menahan context guard lintas `.await`. Jangan menghubungkan job tertunda dengan request yang sudah selesai menggunakan ID buatan.
- [x] Ganti seluruh output operasional mentah pada lokasi di tabel kondisi awal. Pertahankan fallback diagnostik lokal dan pisahkan output fixture tes.

### 3. Aktifkan pengiriman ke Datadog

- [x] Setelah uji privasi lokal lolos, set `DD_LOGS_ENABLED=true` dan `DD_OTLP_CONFIG_LOGS_ENABLED=true` pada service Agent di `compose.yaml`. Pertahankan HTTP receiver internal di port 4318, larangan pengumpulan semua container, dan API key hanya pada Agent.
- [x] Validasi Compose development dan production dengan `config --quiet`. Pastikan API tidak menerima secret Datadog dan port receiver tidak dipublikasikan. Verifikasi kombinasi konfigurasi dengan versi Agent yang dipin.
- [ ] Jalankan smoke test dengan `env:radar-smoke`, versi unik, dan integrasi palsu. Cari `service:radar-backend env:radar-smoke status:error` di Logs Explorer. Buka APM dari log dan periksa log terkait dari trace. Bandingkan ID dengan hasil decode lokal dan cek tag host, service, env, version.
- [x] Gunakan MCP untuk membaca ulang log dan trace dengan ID yang sama. Jika salah satunya tidak terlihat, periksa waktu, ingestion, mapping, akses, indexing dan retensi secara terpisah. HTTP 200 dari receiver saja belum membuktikan korelasi.
- [ ] Perbarui `docs/opentelemetry.md` dan panduan deployment dengan contoh query, diagnosis, retensi yang disepakati dan langkah rollback.

## Kriteria penerimaan

| Uji                                                         | Hasil yang wajib terlihat                                                                                  |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Request sukses dan 400                                      | Tidak ada log error palsu atau spam health check                                                           |
| 500 dengan database gagal                                   | Satu event akhir HTTP. Event SQL dan HTTP berbagi trace ID dengan span ID masing-masing                    |
| SSE selesai, gagal, atau terputus                           | Durasi meliputi stream dan finalisasi tidak ganda                                                          |
| Worker retry dan gagal                                      | Korelasi tetap benar setelah perpindahan task. Dua job paralel tidak berbagi trace                         |
| Secret sintetis di header, body, error SQL, email dan pesan | Tidak ditemukan pada payload log, trace, stdout atau stderr yang diperiksa                                 |
| Agent mati, antrean penuh, lalu pulih                       | API tetap melayani request, memori stabil, warning terbatas, event baru kembali terkirim tanpa restart API |
| Shutdown                                                    | Flush selesai dalam grace period atau menghasilkan peringatan lokal yang aman                              |
| Datadog                                                     | Minimal satu request dan satu job dapat ditelusuri dua arah pada data sintetis yang tersedia               |
| Regresi                                                     | Format, Clippy, tes Rust, build release, validasi Compose dan seluruh checks PR lolos                      |

## Rollout dan rollback

Mulai dari receiver lokal, lalu Agent dengan data sintetis, kemudian satu instance production setelah akses, biaya dan kebijakan retensi diverifikasi. Bandingkan P95, CPU, memori dan volume log dengan beban yang sama sebelum dan sesudah perubahan. Perluas rollout setelah korelasi dan privasi lolos.

Jika data sensitif terlihat, hentikan pengiriman log segera, batasi akses ke data terdampak dan ikuti prosedur insiden. Kembalikan konfigurasi Agent dan image API ke versi tracing-only yang kompatibel. Verifikasi APM tetap masuk. Tidak ada migrasi database atau sakelar runtime baru dalam rencana ini.

Di luar scope awal termasuk DBM, RUM, prompt capture, dashboard baru, perubahan routing notifikasi dan auto-remediation.

## Referensi

- [OpenTelemetry Logs Data Model](https://opentelemetry.io/docs/specs/otel/logs/data-model/)
- [Contoh OTLP HTTP Rust dari OpenTelemetry](https://github.com/open-telemetry/opentelemetry-rust/tree/main/opentelemetry-otlp/examples/basic-otlp-http)
- [Datadog Agent OTLP ingestion](https://docs.datadoghq.com/opentelemetry/setup/otlp_ingest_in_the_agent/)
- [Datadog Unified Service Tagging](https://docs.datadoghq.com/getting_started/tagging/unified_service_tagging/)
- [Panduan tracing RADAR saat ini](./opentelemetry.md)
