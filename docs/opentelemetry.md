# RADAR backend tracing and logs

The Rust API and the intelligence worker always emit OpenTelemetry traces and selected structured logs. All three Compose stacks start a local Datadog Agent alongside the API. The SDK exports OTLP/HTTP protobuf to the Agent on the internal Docker network. Only the Agent receives the Datadog API key. It forwards telemetry to the configured Datadog site.

## Standalone VM

For `compose.vm.yaml`, put `DD_API_KEY` directly in the private `.env.production` file (mode 600). Only the Agent receives it. Docker inspection and resolved Compose output expose it. Follow the [VM guide](docker-vm.md) for startup and use the VM start command after key rotation. The file-based instructions below apply to development and external PostgreSQL installations.

## Provision once per host (development and external PostgreSQL)

- Use a dedicated Datadog API key for the target organization. Provision a single-line file outside the checkout using the host's secret manager. Only the operator and the container runtime should be able to read it. Never put the key itself in Compose, the project environment file, a shell command, a build argument or an image.
- Development defaults to the file at `~/.config/radar/secrets/datadog-api-key`. Set `DD_API_KEY_FILE` to an absolute host path to override it. Production requires that path explicitly. The Agent resolves `ENC[datadog_api_key]` through the Docker secrets backend. Standalone Compose uses a file mount, so protect the source file at rest.
- Set `DD_SITE` for the target organization (default `datadoghq.com`, US1). Use a stable and unique `DD_HOSTNAME` on each production host. A development Compose project defaults to its project name followed by `-host`.
- The Agent collects host telemetry, APM data and OTLP application logs. It has no Docker socket mount, host filesystem mount, container log collection or published OTLP port. Do not expose port 4318 externally. The local OTLP link uses plain HTTP on the same host.
- The service is `radar-backend`. Development uses `development` and version `local`. Production uses `production` and the deployed release identifier. Use a simple release tag or commit ID without commas. Keep secrets and personal data out of all resource attributes.

## Run

Development uses the normal application command, `docker compose up -d api`. Compose brings up the database and Agent as dependencies. An old `OTEL_SDK_DISABLED` or sampler variable does not switch tracing off. All spans are sampled by the application. Datadog ingestion, indexing and retention policies still apply. Review usage before increasing traffic.

For an existing external PostgreSQL service and reverse proxy use `compose.production.yaml` independently. It builds the release Dockerfile and binds the API to loopback. Supply `DATABASE_URL`, `RADAR_ORIGIN`, `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `RADAR_VERSION`, `DD_HOSTNAME` and `DD_API_KEY_FILE` through the deployment environment. For an empty database also set `RADAR_INITIAL_ADMIN`. Retain the application's existing integration credentials and WhatsApp settings. The production API runs migrations on startup. Verify backups and the database target before rollout. For a new standalone VM see the [VM guide](docker-vm.md).

```sh
docker compose -p radar-prod -f compose.production.yaml config --quiet
docker compose -p radar-prod -f compose.production.yaml up -d --build api
docker compose -p radar-prod -f compose.production.yaml ps
```

An installation outside Compose needs an Agent on the same host. The binary defaults to `http://127.0.0.1:4318`. The `OTEL_EXPORTER_OTLP_ENDPOINT` value must be an HTTP origin without a path or credentials. The application adds `/v1/traces` and `/v1/logs`. Enable `DD_LOGS_ENABLED=true` and `DD_OTLP_CONFIG_LOGS_ENABLED=true` on that Agent. Supply `OTEL_RESOURCE_ATTRIBUTES` with `deployment.environment.name` and `service.version` outside Compose.

## Verify delivery and recover

1. Check the Agent status locally with `docker compose exec -T datadog-agent agent status` using the same project and file options as startup. Look for a valid API key, running APM Agent and running OTLP collector. Do not publish raw status output.
2. Request `/api/health`, then use a normal authenticated activity-list request. Search APM for `service:radar-backend env:production` or the matching development environment. Verify host, release, route, status and parent-child IDs in a trace. API availability alone does not prove delivery. Check recent live data when retention filters omit an indexed trace.
3. Invalid exporter configuration fails application initialization. An unavailable receiver does not block requests. The SDK exports in bounded batches with a three-second export timeout. Failed exports produce a sanitized warning at most once per minute. Queue overflow and unsuccessful shutdown also produce warnings. Lost batches are not replayed. Check Agent DNS, the local receiver, host resources, secrets and outbound access. Once restored, new traces and logs flow without an API restart.
4. For file-based key rotation, provision the replacement file and recreate the Agent with `docker compose up -d --force-recreate datadog-agent` using the deployment's project and file options. Verify delivery before revoking the previous key. Roll back application changes by redeploying the previous compatible release and matching manifest. No schema change is needed for tracing.

## Coverage and privacy

- Server spans include route templates, method, status and response-body lifetime, including SSE. A 5xx or body-stream error marks a server failure. Public ingress starts fresh traces and ignores untrusted parent headers. Async context follows chat tasks. No tracing headers are forwarded to providers.
- Internal spans cover activity creation, connection acquisition, WhatsApp ingestion, project matching, job processing, extraction, chat turns, AI response reading and persistence. Queue jobs start independent traces after a successful lease. Empty polls do not create spans.
- Named SQLx spans cover session, membership, personnel, activity reads, transaction boundaries on create and audit inserts. Validation errors do not count as SQL failures. Other SQLx calls are not automatically traced.
- Outbound HTTP spans cover Google, WAHA and AI provider calls through response headers. AI response reading has a separate span. Application span attributes exclude raw URLs, headers, bodies, SQL text, bind values, message content and provider error strings. Structured application logs carry native trace and span IDs when a span is active.
- Development tests use synthetic data and a loopback OTLP receiver. To run without an Agent or Datadog key, use a disposable Compose project and start only its database.

```sh
docker compose -p radar-test up -d --wait db
docker compose -p radar-test run --rm --no-deps api cargo test --locked local_otlp
docker compose -p radar-test down
```

## Log management and trace correlation

- The API exports a fixed set of events through the SDK batch processor. It does not forward stdout, arbitrary tracing fields, SQL messages, provider responses, secrets or request bodies. Keep the Agent isolated on the application network.
- Expect INFO at startup and graceful shutdown. Successful requests, normal 4xx responses and empty polls have no access log. A failed response produces one ERROR at body completion, stream failure or drop. A technical failure in an instrumented SQL operation can produce a separate ERROR on its own child span.
- Worker failures use job names from code. Dependency warnings are limited to one per dependency and error category per minute per process. Exporter diagnostics stay on stderr to avoid feedback loops.
- In a disposable stack, use a unique release with `deployment.environment.name=radar-smoke`. Cause an instrumented lookup to fail with synthetic input. Search Logs Explorer for `service:radar-backend env:radar-smoke status:error`. Compare the request and database events with the server and child spans in APM. Check both navigation directions, service, environment, version and host. Lifecycle events have no trace. Sampling, retention and indexing can affect visibility.
- Before production rollout, check access, indexed volume and cost, queue drops, and latency under representative load. If sensitive data appears, restrict access and roll back both API and Agent configuration to the tracing-only release. No database change is required.
- Run `cargo test --locked local_otlp` in the backend with an isolated PostgreSQL test database. The test decodes both protobuf signals on loopback without a Datadog key.

## References

- [OpenTelemetry logs data model](https://opentelemetry.io/docs/specs/otel/logs/data-model/)

- [OpenTelemetry Rust exporters](https://opentelemetry.io/docs/languages/rust/exporters/)
- [HTTP span conventions](https://opentelemetry.io/docs/specs/semconv/http/http-spans/)
- [Database span conventions](https://opentelemetry.io/docs/specs/semconv/db/database-spans/)
- [Datadog Agent OTLP ingestion](https://docs.datadoghq.com/opentelemetry/setup/otlp_ingest_in_the_agent/)
- [Datadog Docker secrets](https://docs.datadoghq.com/agent/configuration/secrets-management/)
- [Datadog unified service tagging](https://docs.datadoghq.com/getting_started/tagging/unified_service_tagging/)
