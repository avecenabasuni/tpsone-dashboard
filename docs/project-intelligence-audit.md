# RADAR Project Intelligence and WhatsApp audit

**21 December 2026 · feat/project-intelligence · 370645e4e0a2c6642b08a865614dae37c55765c9**

## Verdict

**CONDITIONAL GO for isolated mock exercises. NO-GO for a pilot using real customer data or authoritative reporting.** Four High and four Medium findings. No Critical unauthorized access or silent write was confirmed in the paths exercised. High-impact writes below still required an authorized reviewer. The problem is what the reviewer was approving, which project received it, and whether it was counted twice.

For mock use, keep `RADAR_WHATSAPP=mock`, leave the extraction provider unset, use synthetic projects and messages in a disposable database, and exclude results from reports. Do not use real exports in this rehearsal. The live pilot was intentionally deferred. Its absence did not determine the verdict.

## Scope and evidence

Verified the clean local commit and reviewed its change set and directly affected authorization, stage, activity, Google and AI paths. Ran the Rust API and actual Tokio worker with PostgreSQL 17, a synthetic admin, a staff owner and a partner on a shared TPS/PS deal. All five migrations through 0006 applied. Used one Chromium walkthrough against an isolated copy of the committed UI, then targeted HTTP calls and SQL read-backs. Google candidates were seeded locally. No external account, AI request, merge, deployment or application edit. Existing tests were inspected and prior runs reused where noted. No full regression, performance or security certification.

## Completeness

**Verified** means the stated behavior was observed or a deterministic control was traced at this commit. Partial rows identify a concrete gap. References are repository-relative. Below, `I/` means `backend/src/intelligence/`.

| Requirement                                                  | Classification               | Evidence or limit                                                                                                                                                                   |
| ------------------------------------------------------------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Optional WhatsApp, off by default                            | Verified                     | `compose.yaml:29` and `I/whatsapp.rs:11–41`. Disabled tenant rejected ingestion with 403. Mock webhook returned 404.                                                                |
| Admin opt-in and group mapping                               | Verified                     | Admin enabled and mapped a group in Chromium. Staff settings and unmapped import returned 403. Mapping is account/session scoped, unique by provider and group.                     |
| Signed inbound webhook                                       | Implemented but not verified | Raw-body HMAC-SHA512, session/account, group and freshness checks in `I/whatsapp.rs:240–360`. Reviewed prior synthetic signature test. No end-to-end signed delivery in this audit. |
| Mock events and approved exports                             | Verified                     | Submitted six synthetic messages via UI. Reused the prior two-format parser check. Text support is limited to one-line, day-first, WIB exports.                                     |
| Durable queue, leases and retries                            | Partially implemented        | Observed persisted events and processing. Lease, retry and failure handling have gaps described in M3.                                                                              |
| Contextual AI extraction and evidence validation             | Partially implemented        | Schema, index and quote checks exist. Rules ran locally. Provider inference was not exercised. See M2.                                                                              |
| Project-linked activities                                    | Verified                     | Same activity ID path and corrected summary on Activity and project Update for the reviewer. Attribution and duplication limits in H4 and M1.                                       |
| Actions, blockers and resolutions                            | Partially implemented        | Edited owner and deadline. Resolving one of two blockers left the other open. Repeated work can be recreated.                                                                       |
| Unified Update Inbox                                         | Verified                     | Existing Google route now hosts proposals, Google batches and admin settings. Reviewed evidence, approved, rejected and viewed a conflict.                                          |
| Source attribution, history, retention                       | Partially implemented        | SQL confirmed proposal, activity and stage audit sources. Redaction can discard valid evidence associations. See M4.                                                                |
| Approval, manual corrections and revision checks             | Partially implemented        | Same-target stale change blocked and replay refused. H1–H4 identify missing safeguards.                                                                                             |
| Exact and cross-source deduplication                         | Partially implemented        | Replayed event accepted zero rows. Two identical action texts merged with two citations. Corrected records can be duplicated.                                                       |
| Operational health and meaningful update                     | Partially implemented        | Blocked health appeared alongside In Funnel. Timestamps reflect edits and import time. See M1.                                                                                      |
| Gmail and Calendar compatibility                             | Partially implemented        | Existing batch UI and handlers retained. Seeded Gmail reproduced H2–H3. Real scans and Calendar were not exercised.                                                                 |
| Shared TPS/PS deal and evidence isolation                    | Verified                     | Partner saw the same canonical status, zero source-tenant proposals/records and 404 on review. Division split and membership changes remain untested.                               |
| Funnel and technical-stage business rules                    | Verified                     | Observed Lost and Won with corresponding close stages. `I/review.rs:178–202` calls `projects/write.rs:318–393` and `projects/stages.rs:51–115`. No exhaustive transition matrix.    |
| Provider pin and fallback isolation                          | Implemented but not verified | Static review of `backend/src/ai.rs:103–129` found exactly one active, non-builtin provider revision passed to extraction. No live provider test.                                   |
| Automatic repair or reassociation of dependent Google drafts | Not implemented              | Candidate changes leave earlier derived drafts intact. See H2.                                                                                                                      |
| Live WhatsApp/Google credentials and pilot validation        | Deferred intentionally       | No external services connected.                                                                                                                                                     |

## Confirmed defects and remediation

### H1 · High · A customer change leaves a financial outcome proposal valid

**Reproduced.** Draft Won for customer A. Change the same project's `customer_id` to B through the owner’s normal PATCH. Approve the original draft with its previous version and confirmation. The API returned `applied` and B's project became `won / close_won`. The funnel revision stayed at zero through the customer change.

**Expected and fix.** Require fresh review when the customer identity changes. Include customer identity and its revision in the locked baseline for commercial and stage changes. Keep unrelated notes outside this check. Show both identities during conflict review. See `backend/migrations/0006_project_intelligence.sql:3–28`, `backend/src/projects/write.rs:188–210` and `I/review.rs:179–201`.

### H2 · High · Rematching a Google source leaves the wrong project writable

**Reproduced.** Extract a Gmail candidate against P, then change its match to Q. Both derived proposals remained pending on P. Approving the blocker created an open record on P. The candidate already showed Q.

**Expected and fix.** Bind queued events and drafts to the candidate ID, reviewed version and project binding. On rematch, withdrawal or skip, invalidate outstanding work and recheck the binding before publication and approval. Never silently transfer accepted records. See `backend/src/google.rs:165–222,242–273`, `backend/src/intelligence.rs:107–143` and `I/review.rs:85–110`.

### H3 · High · A second Google review route loses the original conflict

**Reproduced.** Start with a Gmail candidate titled `Funnel: won`. Manually set the project to Lost. Normal Google commit correctly reported a funnel conflict. Request additional extraction from the same failed candidate. The new draft adopted Lost as its baseline and no longer showed the original conflict. Explicit approval changed the shared deal to Won and replaced the closing stage. This required confirmation but no explicit conflict reconciliation.

**Expected and fix.** Preserve the original candidate baseline and unresolved conflict across both routes until an explicit, versioned rebase. See `backend/src/google.rs:368–396`, `backend/src/intelligence.rs:114–141` and `src/routes/_authed/google-import.tsx:817–850`.

### H4 · High · Repeated evidence recreates manually corrected work

**Reproduced.** Approve `Done: Audit demo` and `Action: Kirim agenda`. Correct the activity summary, rename the action and assign a deadline. Import the original wording under fresh message IDs and approve. PostgreSQL held two same-day activities for the same reviewer and two open actions, one missing the correction. The original records survived. Reporting still counted duplicate work.

**Expected and fix.** Compare against accepted evidence and previous identities as well as current text. Flag likely repeats for linkage or explicit creation. Preserve genuinely distinct participants and deadlines. The action guard misses events ingested after the correction. Activity matching uses current text only. See `I/review.rs:230–255,276–292` and `backend/src/activities.rs:179–204`.

### M1 · Medium · Activity credit and freshness can mislead project owners

**Reproduced.** An admin approved a message from another sender. The activity was credited to the admin and the project owner’s scoped activity query returned zero. The UI discloses reviewer credit. A January event approved in December was recorded as a December operational update. The original Detail tab still showed January based on stage history.

**Expected and fix.** Offer an authorized performer choice or leave credit unresolved. Preserve event, approval and edit times separately. Label stage freshness separately from operational recency. Preserve personnel access boundaries. See `I/review.rs:250–253,283–291`, `backend/src/activities.rs:18–21`, `src/components/project-updates.tsx:55–94` and `backend/src/projects/read.sql:10–14,29–30`.

### M2 · Medium · Project ambiguity and participant distinctions are lost

**Reproduced in rules mode.** A P-group message explicitly naming Q only became a P blocker draft without an ambiguity warning. Two senders' identical action requests collapsed to one draft. Both citations survived. A common request might represent one task, but the reviewer cannot see an explicit ambiguity state. No automatic approval occurred.

**Expected and fix.** Flag contrary project references, retain participant distinctions and require review before merging uncertain actions. The AI input also omits sender and mapped project context. No inference accuracy claim follows from this rules test. See `I/extract.rs:35–68,107–148` and `I/review.rs:53–76`.

### M3 · Medium · Some processing failures never reach integration health

**Confirmed by code inspection.** Extraction errors enter the three-attempt path. Errors while writing proposals or finalizing a claimed job instead return to the outer loop, leaving the committed lease to expire. A persistent failure can keep cycling as processing without a terminal failure. Signed payload decoding errors also exit before the ingestion health update. No production outage was simulated.

**Expected and fix.** Route post-claim failures through a bounded, lease-checked failure transition. Record sanitized rejection counters and distinguish paused, retrying and failed work. See `I/queue.rs:29–88,117–134` and `I/whatsapp.rs:304–360`.

### M4 · Medium · One expired or revoked citation dismisses the whole draft

**Confirmed by code inspection.** The walkthrough produced one draft with two supporting messages. The redaction routine selects proposals by any matching evidence row and dismisses the entire pending proposal, even if its other citation is still valid. The same routine runs on edit, revocation and expiry.

**Expected and fix.** Redact the affected source immediately, then revalidate remaining citations. Retain or regenerate a reviewable proposal when evidence still supports it. See `I/queue.rs:91–115` and `I/whatsapp.rs:174–185`.

## Controls that worked and remaining uncertainty

- The owner changed Above Funnel to In Funnel after a WhatsApp Won draft. Chromium showed both values and a conflict. No overwrite occurred. Approval replay returned 409. Existing A → B → A and assistant tests were inspected rather than rerun.
- Inline and bulk mutations use the shared service. Stage triggers invalidate the coupled revision. Notes alone do not increment it. Mutations and audit entries share a transaction. Successful audit rows were read back. Mid-transaction failure injection was out of scope.
- The adapter uses environment-provided credentials. No outbound WhatsApp sender or raw message logging was found in the reviewed paths. Signed engine variants, proxy logging, credential rotation and external retention remain unverified.
- **Potential privacy risk.** The queue loads prior processed context by tenant, project, source and conversation. Event rows lack the account scope stored on mappings. Verify isolation across account switches and whether prior Google excerpts should enter later extraction context. No outbound disclosure was observed. See `I/queue.rs:13–42` and `backend/migrations/0006_project_intelligence.sql:54–75`.
- Further validation should cover concurrent workers, lease recovery after interruption, live consent, AI accuracy and injection resistance, shared-deal splits, retention and backup procedures. An authorized provider should receive only approved context. Model instructions alone cannot establish semantic accuracy.

## Prioritized backlog

1. **Before real data**, fix H1–H3. Add regression cases for customer replacement, rematch or skip, and both Google confirmation routes.
2. **Before relying on reports**, fix H4 and M1. Verify repeat evidence after corrections and explicit performer attribution.
3. **Before enabling a gateway or external inference**, address M2–M4 and verify account/context isolation with synthetic signed events and a local provider fixture.
4. Reassess the pilot after those checks and company approval for the dedicated account, groups, retention and provider. Full regression and production hardening remain separate work.
