# RADAR project intelligence

PostgreSQL is authoritative. RADAR does not send WhatsApp messages. No real account, gateway, Google grant, or AI endpoint is needed for the synthetic workflow.

## Core processing and WhatsApp controls

Project Intelligence runs on every API start. The Inbox, project timeline, manual activity links, Google review, queue worker and evidence retention remain active when WhatsApp is disabled. Older environment settings for switching off Project Intelligence are ignored.

Google scans retain up to 300 characters of source text for review. Confirmed project imports create operational records with evidence and leave manual project notes intact. Existing historical notes are not replayed. Explicit extraction uses local rules unless an approved AI provider is pinned.

## Pair a dedicated bot in Settings

Docker Compose runs the pinned WAHA Core image without a published port. It defaults to `RADAR_WHATSAPP=managed`. Existing deployments explicitly set to `manual` retain import-only behavior. To opt into managed setup, change that value once and run `docker compose up -d waha api` with the usual RADAR prerequisites. The backend applies migration 0020 on startup. An API running outside Compose still defaults to manual imports.

1. As an administrator, open **Settings → WhatsApp → Hubungkan WhatsApp**. Scan the QR from **Perangkat tertaut → Tautkan perangkat** on the dedicated phone. Do not share the QR.
2. Check the last four digits and select **Aktifkan WhatsApp**. First activation requires review of every proposal. Assisted still requires explicit validation and administrator approval.
3. Add the bot to an approved pilot group. Select the group by name, verify the suggested canonical project, then click **Izinkan grup**. Refresh the list if the group was added later. Membership grants no RADAR permissions.
4. Send a synthetic text update. After the processing interval, check Update Inbox, sender, contributor and evidence. Use **Hubungkan ulang** to recover a failed session. A different number cannot inherit the old approvals.

Compose generates separate API and webhook secrets in the private `wa_keys` volume. The API mounts it read-only. Session credentials persist in `wa_sessions`. Restrict Docker and volume access. No persistent NOWEB message store is enabled. The dedicated gateway receives events for its linked account before RADAR filters them, so keep this number out of unrelated chats. For an opaque LID, a signed matching participant alternate number can link an active personnel record. Otherwise confirm the identity in review. The external gateway LID API described below applies only to externally managed sessions.

**Nonaktifkan** pauses RADAR processing but keeps the device linked. **Putuskan** revokes group approvals and deletes the managed WAHA session. If the gateway is unreachable, local permissions remain revoked. Retry or remove the linked device from the phone. Existing externally managed sessions use the separate `waha` procedure below.

To pause WhatsApp, disable the organization connection. This clears routine grants and pauses capture and queued WhatsApp processing. Existing proposals remain reviewable until their evidence expires. Set `RADAR_WHATSAPP=off` and restart the API to block the integration at the process level. Review saved grants and pending events before re-enabling. Back up PostgreSQL before rollout. Preserve applied migrations and approved business records.

## Contextual processing and operating modes

[Migration 0008](../backend/migrations/0008_contextual_processing.sql) extends the existing PostgreSQL queue, group mappings and proposals. No additional service is required. The operating mode controls the optional group integration. Manual entries and explicit Google extraction keep their reviewed workflows.

| Mode     | Operation                                                                                                                                             |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Disabled | Application default. The process gate or a disabled connection stops group capture and processing. Disabling or disconnecting clears routine grants.  |
| Shadow   | Enabling the connection starts here. Extraction writes only evidence, processing metadata and drafts. A reviewer can still explicitly accept a draft. |
| Assisted | A global administrator must explicitly confirm the mode and grant routines for each mapped group. Unmatched or high-risk claims stay in the Inbox.    |

Capture persists events immediately. Processing uses fixed time boundaries every 20 minutes by default (configurable from 15 to 30). For example, at 10:07 WIB a new event is due at 10:20 with the default interval. A schedule change affects newly captured events. Configuration changes invalidate prior automatic eligibility, including messages already queued. A message captured in Shadow cannot later be published automatically. Disabling during extraction prevents publication. Account, project, group and tenant delimit the conversation.

The worker orders each slice by occurrence time, receipt time and ID. Nearby previously processed messages provide read-only context for new evidence. A late message may complete an earlier fragment. Context alone produces no new proposals. Split labels and short same-speaker follow-ups can cite both messages. The local rules also recognize short statements such as `Saya sudah Demo`, `I completed Demo` and `I am working on Testing`. Context-dependent claims always need review. The pinned model receives batch-local speaker numbers, indices, message text, occurrence times and new/context flags. The deterministic policy checks the live project after extraction and cannot be bypassed by model confidence.

### One organization, approved project groups

Migration 0015 archives the previous team settings, disables the global connection and clears routine grants. Previously active group mappings survive only for enabled teams. The next activation starts in Shadow. Disconnect revokes all groups and forgets sender associations for the current account. Disable pauses the entire organization. The team selector limits group listings, retries, purge and evidence visibility. It does not limit the global switch.

A group has one evidence division and one canonical project. An optional group name or short description suggests a visible project by customer and product. Confirm the destination before import. RADAR does not read an unapproved group to discover its project. A different customer detected in the conversation blocks automation. Check the evidence and reject unrelated updates. Multiple groups may point at the same project.

Active TPS and PS memberships on existing project divisions supply contributor options. A name, short name, email or remembered sender can suggest a person. A reported subject takes precedence over the reporter. Ambiguous matches need a selection. Admins may explicitly remember a verified first-person sender during approval. These bindings persist outside message retention until disconnect. Pasted live transcripts cannot establish gateway identities. No group membership creates project access.

### Cross-team local UAT

1. Use the mock setup below with a synthetic project already shared between TPS and PS. Select both teams as a global admin. Use a TPS member named Local and a PS member with short name Budi.
2. Approve one group for that project. Import distinct synthetic messages from Local with current timestamps, for example `Budi sudah instalasi agent`, `Budi akan verifikasi 2027-01-20`, `Blocker: Waiting for access` and `Funnel: commit`.
3. After the queue runs, check that the sender is Local and the suggested performer is Budi. Approve the completed work. Verify one PS activity under the existing project, an action with a deadline awaiting review, and no automatic funnel change. Raw evidence stays in the source division. A reviewer must be allowed to edit both divisions and the performer.
4. Use a new synthetic sender and `I completed handover`. Choose Budi and explicitly remember the sender. Import `I completed documentation` from the same sender and check the suggestion. A later `Budi dan Local sudah selesai pengujian` should produce separate drafts for each contributor. Replay the same IDs to check idempotency.
5. For a credential-free run use the focused SQLx command below with the filter `contextual::central_cross_team_contributions`. It creates isolated fixtures and advances the queue without waiting for a scheduled interval.

### Local Shadow evaluation

1. Use a disposable development database, synthetic owner with active division membership, test project and local development administrator. Use the mock environment below with the provider pin empty. No gateway, Google grant or external AI account is needed.
2. Open **Update Inbox → WhatsApp**. Enable **TPS dan PS** once. Leave **Tinjau semua** selected and map `123@g.us` to the test project. Keep automatic routines off.
3. Use **Isi contoh simulasi** or paste two synthetic messages from one sender in order, with distinct IDs and occurrence times. For example, use `Blocker:` followed by `Missing cable`. Approve the import. The queue counter increases immediately.
4. After the next processing boundary, refresh **Usulan**. Inspect the draft badge and both chronological citations. Project activity and blocker counts must remain unchanged until a person approves a proposal. Replay the same IDs to verify idempotency.
5. For a no-wait check, the focused test command below creates synthetic users and advances only the queue schedule in isolated SQLx fixtures. Its assertions cover late arrivals, a claim crossing the slice limit, duplicate prevention and mode boundaries.

### Assisted safeguards and correction

Use **Rutinitas otomatis** only with an explicitly verified sender belonging to the current project division owner. Enter one exact approved kind and subject per line, such as `activity | Demo`, `update | Testing` or `blocker | Access`. The supported kinds are `activity`, `update`, `action` and `blocker`. After approving a Shadow draft since activation, select **Rutinitas otomatis**, check the consent box and save the mode. These settings are independent. Without an approved matching routine, processing stays review-only. Sender matching is literal. It does not prove a real sender's identity. Live export imports are restricted to Shadow. Never use real exports for this evaluation.

An automatic entry requires an unchanged active membership and owner, valid admin grants, the current policy revision, independent deterministic parsing and an exact approved routine. Only a single self-contained, initial message from the current Jakarta day, at most one hour old and no later than receipt, can qualify. The automatic actor has only self-scoped project rights. Routine activities inherit the existing default activity type. No automatic changes to commercial fields, ownership, existing commitments, closed projects or resolved work are permitted. Contradictory context, uncertain authors, revisions and ambiguous duplicates are exceptions. Exact repeats of an unchanged automatically recorded routine from the same grant, sender, group and day may attach evidence without another business row.

**Perlu ditinjau** shows outstanding drafts, conflicts and flagged automatic results. **Riwayat otomatis** exposes evidence, policy revision and processing batch. Correct activities through **Aktivitas** and work or automatic progress summaries through the project's **Update** tab. A source withdrawal preserves the committed result. Verify the result, make any correction, then acknowledge reconciliation. Both correction and acknowledgement are audited.

**Ringkasan hari ini** in Project Updates is a live Jakarta-day projection over scoped committed records, resolution history and pending reviews. It counts newly recorded activities and progress, new and resolved blockers, current outstanding actions and up to five nearest open deadlines through the next seven days. No report copies are generated. Edits to existing progress do not count as new progress.

## Temporary AI trial with synthetic chats

From the repository root in PowerShell with Docker running, use [the trial script](../scripts/test-intelligence-ai.ps1). It runs an explicitly selected, normally ignored Rust test. It does not start RADAR, open PostgreSQL, change the provider chain, connect WAHA or use your application environment file.

```powershell
# Local transport simulation, all six conversations, no provider key
.\scripts\test-intelligence-ai.ps1 -Group 0

# One external request using the exact base URL and model ID from your provider
.\scripts\test-intelligence-ai.ps1 -BaseUrl "https://openrouter.ai/api/v1" -Model "YOUR_MODEL_ID" -Group 6
```

Use a Chat Completions model supporting strict JSON Schema. The script appends `/chat/completions`. Check the destination printed on screen before entering a temporary API key at the masked prompt. The key is passed via standard input and used in memory for this run only. The provider receives the extraction prompt, schema, local speaker numbers, synthetic message bodies (including names in the text), timestamps and message indices. Provider billing and retention policies apply. There is no fallback to another provider.

The default group is 6. Groups 1–6 cover access issues, corrected contributors, scheduling and VPN, casual conversation, similar topics, and retractions. Group 0 runs all six separately, up to six billable requests. The [48 synthetic messages](../backend/src/intelligence/dummy_chats.json) are compiled into the test binary. Output shows grounded suggestions and additional evidence. Successful transport does not certify the model's accuracy. Compare the results against the [original UAT](whatsapp-natural-uat.md). In group 6 the retracted report and cancelled upload should be omitted or flagged for review, while the dashboard check should remain valid.

The trial exercises the same model request, prompt, validation and contributor splitting as the application. It does not apply records or evaluate database authorization. Live RADAR still requires an approved provider revision. Local rules remain available with an empty pin. Relative deadlines resolve unambiguous “besok” and “tomorrow” to the next Jakarta date. Other informal dates need review. Retractions received later can flag automatic records for reconciliation while their original messages remain in the bounded conversation context.

## Local run

Use Node 24 and Docker Compose. Use an isolated development database. SQLx applies migrations automatically when the API starts. Keep the secrets in untracked local configuration or inject them from a secret manager.

```powershell
npm ci
$env:RADAR_WHATSAPP = "mock"
$env:RADAR_INTELLIGENCE_PROVIDER = ""
docker compose up -d db api
docker compose logs -f api
# After the server starts, stop following the log and run Vite
npm run dev
```

Open [RADAR locally](http://localhost:5173/google-import). The [existing offline staff fixture](../MIGRATION.md#offline-staff-session) can use manual proposals and project activities. Only a global administrator can configure groups. For a credential-free admin workflow use the router fixture below. It provisions synthetic staff, administrator, project, tenant and Google candidate records, runs the real handlers and worker against PostgreSQL, and requires no changes to your account.

```powershell
docker compose run --rm --no-deps -d --name radar-pi-db -e POSTGRES_DB=radar_pi -e PGDATA=/tmp/pgdata db
# Set RADAR_TEST_DATABASE_URL locally to the disposable radar-pi-db/radar_pi database only.
# Wait for pg_isready to report accepting connections
docker exec radar-pi-db pg_isready -U radar -d radar_pi
docker compose run --rm --no-deps -e DATABASE_URL=$env:RADAR_TEST_DATABASE_URL -e RADAR_WHATSAPP=mock -e RADAR_INTELLIGENCE_PROVIDER= api cargo test --locked -- contextual::
docker compose run --rm --no-deps -e DATABASE_URL=$env:RADAR_TEST_DATABASE_URL -e RADAR_WHATSAPP=off api cargo test --locked controls_and_mock
docker stop radar-pi-db
```

For an interactive rehearsal with an authorized **development admin**, select the teams with a synthetic project. Open **Update Inbox → WhatsApp**, enable the connection, map `123@g.us` to the project, choose the group in the import panel and click **Isi contoh simulasi**. Review the JSON, check permission and submit. After the queue drains, refresh **Usulan**. Review the cited messages, edit a deadline, accept a blocker, then open the project's operational tab. Exercise conflicts by drafting a stage, changing the deal's funnel in another tab and then approving the old proposal. Review the new state and rebase explicitly before approving again. Mock events write real drafts in the selected development database.

An export can contain 1–100 approved messages. Paste only a permitted excerpt. Convert one-line day-first 24-hour WIB text locally, then remove personal or unrelated rows before submitting. The JSON alternative requires a stable id, sender, body and occurred_at in epoch milliseconds.

## Reviewing conflicting updates

Apply [migration 0007](../backend/migrations/0007_review_integrity.sql) after 0006 through the existing SQLx startup workflow. The migration links existing Google events to the original personal candidate and accepted activity evidence to its activity. It retires ambiguous legacy associations, keeps applied results and flags them for reconciliation. Where older projects have funnel history but no precise decision timestamp, the last project write is a conservative initial cutoff. Legacy baselines without customer identity require fresh review. The migration does not consolidate previously duplicated business rows.

- **Google.** The candidate ID stays fixed. Changing the project or target, or skipping a candidate, retires the previous association revision and outstanding drafts. Queue publication and approval lock the candidate. Approval verifies the project, tenant, owner and association. Select **Perlu rekonsiliasi** in the status filter to find already approved results whose evidence changed. Inspect their original project before making any manual adjustment. This flag preserves history and does not undo a transaction.
- **Confirmation.** The batch editor freezes the candidate versions, associations, targets, matches and fields in the confirmation dialog. A stale submission fails for that row. Refresh and review again. Additional extraction submits the candidate version and retains the original scan baseline. A Google conflict uses the structured code `funnel_conflict`. Refresh the baseline against the displayed project revision and confirm the desired value again.
- **Commercial decisions.** Review evidence occurrence, receipt, proposal and approval separately. The server compares the earliest cited occurrence against the most recent customer, stage or funnel decision and checks the monotonic funnel revision. Google dates are interpreted from the start of the Jakarta day. A contradictory historical change requires explicit review even when it arrived today. For Won, Lost or Dropped, select **Izinkan perubahan deal tertutup** before confirming a different status. Standard stage synchronization still applies. Existing manual Funnel operations retain their original business rules.
- **Activity review.** Direct creation, linked and unlinked imports, and Inbox approvals share the same creation service. Linked evidence is persisted separately in `activity_evidence`. Unlinked Google rows retain the existing candidate result ID. Batch import reuses a single activity already linked to the exact event. For possible duplicates, review the original summary and date. Choose **Tautkan bukti** to add evidence or **Konfirmasi sebagai item berbeda** for separate work. Linking an unassigned activity to a project is explicitly labeled. For a linked Google batch conflict, make the decision in **Usulan**, then retry the batch row. In quick-add, use **Catat terpisah** only when the work is distinct.
- **Work items.** An action or blocker keeps its record ID and version across edits and resolution. Previous wording and accepted citations inform duplicate review, even after an assignee or deadline changes. Attaching evidence preserves status. **Buka kembali** reopens one selected resolved record. Creating separate work requires an explicit decision when a match exists. The server rechecks the offered matches and versions. If they changed, refresh the comparison first.
- **Inbox.** Project, source, status and kind filters run in PostgreSQL before pagination. The API accepts `project_id`, `source`, `status`, `kind`, `limit` (1–100), `offset` and `record_offset`. Proposal pages default to 50. Record history uses pages of 50. Open targets, pending counts and last write timestamps are independent of those pages. The activity list retains its existing 200-row limit and appears on the first record page.

### Synthetic corrections

Use mock mode, a disposable database and synthetic text. The first submission defaults to revision zero. Replay identical content with the same ID and revision. For corrections increment the revision. For withdrawals submit the ID, occurrence timestamp, a higher revision and the withdrawn flag.

The response counts accepted, corrected, withdrawn, replayed and stale rows. Corrections and withdrawals use increasing revisions in mock mode. Superseded evidence loses its text. Pending proposals without another valid citation are dismissed. An accepted result remains intact and is flagged. Revised content goes through normal draft extraction and human review. A withdrawal creates no replacement business record.

### Verification still required

The focused tests use synthetic PostgreSQL fixtures and local rules. Before wider use, exercise overlapping reviews, worker restarts, account and team changes, large open-work lists, legacy data with several competing matches, UI flows in a browser and the full parity suite. Text similarity is a deterministic word-overlap heuristic scoped by performer, date and project for activities. It can miss paraphrases or suggest unrelated items. Similarity alone never authorizes merging. Reconciliation is a review flag. Corrections to accepted results remain manual. Security assessment and live integration validation require a separate authorized session.

## Behavior and data

- Migration [0006](../backend/migrations/0006_project_intelligence.sql) reuses the existing activities project FK, audit log, Google candidate tables and shared project ID. It adds project and candidate revisions, private source excerpts, connections, approved mappings, normalized source events, proposals, evidence links and accepted operational records. Migration 0007 performs the scoped backfill described above. Older Google proposals with an unknown funnel baseline require re-review before a different status can be applied.
- Google scans still use the existing OAuth, provider selection, classification and batch editor. A customer with multiple visible open deals requires selection. A linked activity or project commit passes through the proposal service. Project summaries become timeline entries and leave notes intact. Funnel commits require the confirmed flag and the version of each reviewed candidate. **Usulkan update project** explicitly queues further extraction from the title and short excerpt. Personal Google evidence remains accessible only to its owner within project scope. Google source dates have day precision. The integration does not continuously watch mailboxes or calendars.
- The worker leases up to 12 new events per slice using PostgreSQL row locks and `SKIP LOCKED`. It includes up to 24 messages total, with a configurable group context window of 5–120 minutes on either side of the anchor (default 30). Explicit Google extraction retains a 15-minute window. It releases locks during extraction and checks the lease before publishing. Claims expire after 150 seconds. Provider failures retry with backoff and stop after three attempts. Admin retry is available for WhatsApp. A project event has a stable identity and a current revision. Older edits and repeats are ignored. Revocations leave a tombstone. Source changes withdraw pending drafts and flag accepted history without deleting business data.
- With an empty provider pin, local processing recognizes explicit labels such as `Done:`, `Action:`, `Blocker:`, `Resolved:`, `Decision:`, `Update:`, `Stage: poc` and `Funnel: commit`. Questions and some uncertain or historical statements are skipped. This is a conservative development path. For structured context extraction set `RADAR_INTELLIGENCE_PROVIDER` to the exact approved custom `id@updated_at` from the admin provider list, with a working `AI_PROVIDER_SECRET` and the provider active in the RADAR chain. A changed configuration requires a new pin. The extractor offers no mutation tools, sends only text, index, batch-local speaker numbers, time and context flags, and never tries chat fallbacks. It requires a verbatim quote and source index. Assignees and ISO deadlines must occur in the quote. Internal IDs cannot be chosen by the model. Only explicitly authorized routine group claims can pass the separate Assisted policy.
- Scope checks require the selected source tenant and a visible project division. Approval also requires edit authority. A project lock serializes acceptance. Triggers track changes to funnel status and the technical stage set, including date changes and changes subsequently reversed. Inline, Kanban, bulk and assistant actions invalidate outstanding proposals through these same counters. Existing chat stage approvals carry a server-side baseline. A repeated value is a no-op. A stale target requires review. Accepted mutations, source attribution and audit entries commit together. Assisted changes to ownership, deal amount, closing month and deletion are deliberately unavailable. Those remain existing manual operations under RADAR permissions.
- Deduplication checks source identities, current and prior wording and scoped business records. Similar wording can trigger a review even after an owner or deadline changes. Reviewers can edit open work, resolve or reopen it and select an existing item for a proposed resolution. Action owners are descriptive text, never a personnel grant. A manually approved activity is attributed to the reviewer and uses the selected type or the meeting default. Records and project activities drive operational health separately from commercial status. A deliberate division split carries that team's records to its own copy, revokes group mappings and flags pending work.
- The hourly cleanup redacts event text, senders, additional Google excerpts, extraction snapshots and unaccepted draft content after 30 days in batches of 2,000. Admin purge applies immediately to WhatsApp within the selected teams. Accepted business records, audit history, deduplication identifiers, approval metadata and existing Google import history have independent lifetimes. Restrict database and backup access accordingly. Disabling pauses ingestion and processing. Disconnect also revokes group approvals. Neither operation logs the device out of the external gateway.

## Pilot boundary

[Meta's official Groups API](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups) describes Official Business Account eligibility, invite-based groups and an eight-participant limit at review time. Check eligibility and group fit before selecting it. [WAHA Core](https://github.com/devlikeapro/waha) is an unofficial WhatsApp Web gateway, with an Apache-2.0 repository license. Treat its terms, account restriction risk, protocol changes, session compromise, missing events and third-party dependencies as pilot risks. Compose pulls the image by digest. The following manual webhook instructions apply to external gateways.

1. Obtain company, privacy and security approval for the account, group list, members' consent, storage period and any AI data transfer. Use a dedicated company-controlled integration account restricted to the approved groups. Never pair an employee's personal device. Vet and pin the selected WAHA build and engine. Isolate its network, management API and persistent session storage. Disable unnecessary media and logs.
2. For a separately approved pilot only, inject `RADAR_WHATSAPP=waha`, `RADAR_WAHA_ACCOUNT` matching the signed envelope's `me.id`, `RADAR_WAHA_SESSION`, and an independent random `RADAR_WAHA_HMAC` secret of at least 32 bytes. Configure the same secret in [WAHA webhooks](https://waha.devlike.pro/docs/how-to/events/). Recreate the API container. Enable the organization connection and explicitly approve every group again. Mappings are bound to the account and session. Multiple groups may share a project. One group cannot route to multiple deals.
3. Route only signed POSTs to `/api/webhooks/waha` over private TLS. Subscribe to `message`, `message.edited`, `message.revoked` and `session.status`. Preserve raw bytes and SHA-512 HMAC headers. Enforce a gateway allowlist and edge limits. RADAR limits bodies to 128 KiB and the process to 300 requests per minute. Synchronize clocks for the five-minute envelope window. Validate the engine's serialized group IDs, account ID, timestamps, edit/revoke keys and retry behavior before connecting any real group.
4. Monitor last reported gateway state, queue, errors and coverage gaps. Missing notifications cannot prove continuity. Reconcile gaps manually against approved exports. If withdrawing access, disconnect in RADAR, remove the webhook and revoke the linked session in the gateway. Purge evidence separately if required.

## Technology review and backlog

[Apalis](https://github.com/apalis-dev/apalis) and [apalis-postgres](https://github.com/apalis-dev/apalis-postgres/blob/main/Cargo.toml) are MIT licensed and the inspected PostgreSQL adapter uses SQLx 0.9. Reusing source events for leases avoids a second job schema and payload copies. The only new direct Rust dependency is `hmac` 0.12, already in the lockfile. No new frontend runtime or service dependency.

[Evolution API](https://github.com/evolution-foundation/evolution-api/blob/main/LICENSE) has additional license conditions and a larger integration surface. [Baileys](https://github.com/WhiskeySockets/Baileys/blob/master/package.json) declares MIT and would require maintaining a separate WhatsApp Web client. Reference projects informed the evaluation only. [ChatMind](https://github.com/TusharC19/ChatMind) and [CatchUp-Local](https://github.com/ayushshandilya-dev/CatchUp-Local) are MIT examples of task extraction and evidence validation. [LangExtract](https://github.com/google/langextract) provides Python-based grounding under Apache-2.0. [Conversation-to-action](https://github.com/martin-minghetti/conversation-to-action) targets external work tools and no reusable license was confirmed. [Threadline](https://github.com/hudera-ai/threadline/blob/main/LICENSE) demonstrates project tracking under restrictive demo terms. No code from these projects was copied.

Before a pilot or release, schedule a separate review. Context is bounded, so long, interleaved or multilingual discussions can produce incomplete interpretations. Test sender identity guarantees, AI accuracy, missed messages, queue contention and real workload latency separately.

- Verify real gateway delivery, account restrictions, disconnect recovery, malformed or unsupported payloads, duplicate edits, time skew and missed-event reconciliation. The importer has no automatic backfill, attachment processing or multilingual export detection.
- Exercise real Google consent and approved provider outputs. Benchmark Indonesian and English ambiguity, quotes, cross-project references, repeated requests and source-grounded deadlines. Equivalent paraphrases can form separate proposals. Identical text exports within a second can collapse. AI review remains mandatory.
- Run full regression and parity tests, browser and accessibility smoke, shared-deal splits, tenancy and authorization review, concurrent changes, queue crash recovery, retention and restore exercises, load tests and security audit. Measure the cost of returning all open resolution targets and verify distributed rate limits before larger use.
- Decide whether operations need a configurable approval matrix, richer thread grouping or additional adapters. Preserve explicit human approval for sensitive changes.

### WhatsApp sender matching

After migration 0016 an administrator can set one optional WhatsApp number in the existing personnel dialog. Indonesian mobile formats beginning with 08, 628 and +628 resolve to the same unique number. Clear the previous profile before transferring a number. Use the international country code for other countries.

Verified phone senders (including @c.us and @s.whatsapp.net) are matched locally. An opaque @lid uses the optional lookup below or a confirmed binding. A disagreement between the captured identity, confirmed binding and directory requires review. Active project divisions and the reviewer's permissions still constrain suggestions. A sender reporting a colleague does not automatically receive credit.

The AI request uses a batch-local speaker index. Message bodies remain verbatim and may contain contact information typed by participants. The private directory is separate from expiring evidence. Clearing a number does not delete a separately confirmed sender binding.

### Optional LID resolution and deadlines

Migration 0017 adds a private account-scoped LID cache and nullable WIB deadline times. To enable read-only lookup, set `RADAR_WAHA_URL` to the trusted WAHA origin and inject `RADAR_WAHA_API_KEY` through the deployment secret store. Use TLS or an isolated private service network. Never reuse the webhook HMAC secret. No extra configuration is needed for phone-based senders.

In external gateway mode, after the approved group queue leases a verified event, RADAR calls the [WAHA LIDs endpoint](https://waha.devlike.pro/docs/how-to/contacts/) for an unknown LID. Only an exact returned LID with a phone matching an active personnel record can create a derived link. A missing mapping, mismatched LID, network failure or unavailable credentials leaves attribution for review. A changed phone or disconnect invalidates derived links. Confirmed bindings remain independent of derived links.

Explicit clock values on dated action items and blockers are stored as HH:MM in Asia/Jakarta. A date without a precise time remains date-only. Reviewers can set, change or clear the time. Ambiguous times and unsupported time zones require review. An explicit reschedule request with one weekday and a clock is proposed for the next occurrence of that weekday. Same-day and ambiguous requests require review.

For local regression testing, run the Rust tests with a disposable PostgreSQL database and RADAR_WHATSAPP=mock. The whatsapp_lid_and_deadline test uses a loopback stub and checks lookup, review, manual edits, daily deadlines and phone replacement. Live AI extraction is a separate optional trial.
