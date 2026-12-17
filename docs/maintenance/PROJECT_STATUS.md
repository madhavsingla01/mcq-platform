# Project status and phase control

Reconciled 2026-12-01; maintained through 2026-12-05 using the complete Markdown inventory and current source/test scripts. Owner: QuizFocus maintainers. This is the current tracker. A green historical report is evidence only for its named scope and date.

Statuses: VERIFIED SLICE, IN PROGRESS, IMPLEMENTED / ACCEPTANCE OPEN, PLANNED, EXTERNAL GATE, HISTORICAL / RECHECK. Whole programs stay open until every exit gate passes. File counts do not imply completion percentages.

## Current execution order

1. **MAINT-01 — VERIFIED SLICE:** central docs/rules/errors/page design, targeted command groups, route/document drift checks and latest feedback component/service checks are delivered. Browser acceptance remains scoped in VERIFICATION.md; actual FPS/distributed production validation stays open.
2. **CRUD-02 — VERIFIED SLICE:** protected desktop question-bank page, owner-bound runtime client, fourteen-type/media editor, recovery, conflicts and confirmations. Executed evidence is in VERIFICATION.md; full browser mutation/accessibility/theme acceptance remains open, mobile stays deferred.
3. **CRUD-03 — IN PROGRESS:** continue the unverified resource matrix; prioritize authoring, attempts, messaging and Marketplace while preserving immutable history/business rules.
4. Resolve lint defects and source-version delivery gaps before production acceptance. External payments/OAuth/email/provider setup remains gated.

## Workstreams and unfinished phases

| ID | Original phase/program | Observed implementation | Status / next gate |
| --- | --- | --- | --- |
| TS-01 | Foundation/contracts | Strict configs, Zod, per-package checks, CI | VERIFIED SLICE; mixed JS graphs are not fully checked |
| TS-02 | Backend/frontend/tests | 2026-12-05 inventory counted 586 TS and 515 JS files including tests and tooling. Media, Challenge, Attempt, Auth and Admin compile their source and tests in strict mode. Quiz draft/import handlers, published reads and mutations, work with revision IDs, discovery and seven test suites compile in strict TypeScript | IN PROGRESS. Finish Quiz generation, analytics, leaderboard and legacy attempt code, then Parser and the remaining [migration sequence](../typescript-migration.md) |
| TS-03 | Enforcement/release | test:ci and production build commands | IN PROGRESS; full lint currently failing; fresh matrix, image execution and hosted CI acceptance |
| AI-01 | Service foundation | Clean Architecture TS service/Gateway/Auth/health/client | IMPLEMENTED / ACCEPTANCE OPEN; repeat release-candidate checks |
| AI-02 | Draft REST | Core reuse, private defaults, Zod/owner/scopes/idempotency/OpenAPI | IMPLEMENTED / ACCEPTANCE OPEN; isolated draft suite |
| AI-03 | MCP | Official SDK, Streamable HTTP, discovery/scoped tools | IMPLEMENTED / ACCEPTANCE OPEN; repeat verify:ai |
| AI-04 | SDK | Typed client, pagination, cancellation/timeouts/errors/retries | IMPLEMENTED / ACCEPTANCE OPEN; SDK tests and package/release check |
| AI-05 | Remote OAuth clients | Metadata/introspection/scopes/revocation implemented | EXTERNAL GATE; approved authorization server and actual ChatGPT/Claude/Cursor acceptance |
| AI-06 | Webhooks/automation | Signed durable delivery/retries/audit/approved origins | IMPLEMENTED / ACCEPTANCE OPEN; real receivers, SSRF/recovery/load and n8n/Zapier/Make acceptance |
| AI-07 | Import/generation | JSON/mapped imports, provider-neutral MCQ/usage limits | EXTERNAL GATE; configured provider, invalid output/duplicate/quota acceptance; drafts remain private |
| AI-08 | Hardening/deployment | Unit/security/isolated integration suites | IN PROGRESS; distributed load/recovery and production configuration/client acceptance |
| STUDIO-01 | Analytics phases 1–3 | Contracts/service, outboxes/dedupe, transactional projections/replay/reconciliation | IN PROGRESS; eligibility/retention, audience/commerce histories and container acceptance |
| STUDIO-02 | Analytics phases 4–6 | Creator reports, retention, search insights, cohorts and test revenue | IN PROGRESS; browser acceptance, referrals/demographic/notification segments and production ledger |
| STUDIO-03 | Analytics phase 7 | Basic ingestion/replay coverage | PLANNED; recovery/load, retention enforcement, rate limits and reconciliation alerts |
| SELLER-01 | Marketplace phase 1 | Requirements/architecture/diagrams | VERIFIED SLICE; design is not implementation |
| SELLER-02 | Phase 2 registration | Encrypted drafts/proofs/review/appeals/notifications | IN PROGRESS; real relay/provider evidence, enforcement appeals, India policy, audit views/browser acceptance |
| SELLER-03 | Phase 3 Seller Center | Versioned store editor/public storefront/capability gates | IMPLEMENTED / ACCEPTANCE OPEN; visual/keyboard acceptance and backed finance |
| SELLER-04 | Phase 4 listings/source versions | Authoring/moderation/duplicate/archive, purchase terms, private source capture | IN PROGRESS; approved edition attachment, pinned buyer delivery, derived media/retention, upgrades/takedowns/in-flight checkout |
| SELLER-05 | Phase 5 orders/payments | Test checkout/payment/refund fixtures | IN PROGRESS; user will connect provider later; cart/items/journal/partial refunds/capture-delivery recovery |
| SELLER-06 | Phase 6 payouts | Test onboarding references | PLANNED; transfers vs bank payouts, reconciliation/exports/negative balances/idempotency |
| SELLER-07 | Phase 7 reputation | Legacy counters are not the required review system | PLANNED; verified-purchase seller/product reviews, moderation/appeals/anti-farming |
| SELLER-08 | Phase 8 protection | Existing complaints/refunds/disputes | IN PROGRESS; support evidence/deadlines, item policy/escalations |
| SELLER-09 | Phase 9 admin/analytics | Initial queue/reports | IN PROGRESS; finance authority split, risk/health thresholds and reconciled reports |
| SELLER-10 | Phase 10 readiness (older Marketplace plan uses 10–12) | Local service/UI/test-provider checks | PLANNED; all scenarios, real sandbox, migrations/monitoring/release gates |
| CORE-01 | Enterprise Steps 01–03 | Dated architecture/identity/privacy implementation reports | HISTORICAL / RECHECK; current compatibility/boundary/deployment acceptance |
| CORE-02 | Steps 04–06 / models, quality, imports | Partial typed models, quality scripts, import/duplicate checks, dual-sidebar builder & universal import slice | IN PROGRESS; Phase 02.03 builder & 02.04 parser/import UI verified in JSDOM/Jest/Node; model ownership/credential isolation & real-browser acceptance open |
| CORE-03 | Step 07 / challenge phases 1–8 | Routed ownership, deadline/rank/privacy tests | IN PROGRESS; reconcile legacy roadmap, concurrent start/publish/finalize, private invitations/approvals and rollout |
| CORE-04 | Step 08 social | Feed/Interactions/Comments split, shared policy, sequential relationship tests | IN PROGRESS; follow/block/delete races, counters/outbox atomicity/frontend acceptance |
| CHAT-01 | Messaging V2 / Step 09/24 handoff / chat phases 1–7 | Messages/replies/reactions/edit/media/forward/share/thread controls | IN PROGRESS; audit group/membership UI, search/push/moderation, replica coordination; old plan is not accepted wholesale |
| SEARCH-01 | Quiz-code search phases 1–4 | Historical plan retained | HISTORICAL / RECHECK; actual route/contracts/desktop acceptance; mobile deferred unless requested |
| THEME-01 | Theme/nav F1–F14 / CP-01–CP-15 | Theme manager/tokens/persistence/scoped sidebar/personal CSS with scoped suites | VERIFIED SLICE; ERR-137 calculation/component cases fixed; browser/global publishing and current release gates remain open |
| CRUD-01 | System-wide resource audit | 82 models / 337 explicit routes discovered; scoped evidence retained | IN PROGRESS; unexecuted rows stay UNVERIFIED |
| OPS-01 | Deployment/maintenance | Environment examples/Compose/security/test scripts | IN PROGRESS; Docker execution, restore rehearsal, monitoring and hosted CI |

## Retained verified slices

- Profile fields/images and personal CSS have contract/component/isolated integration evidence including failure retry and account isolation; not all Settings functions are accepted.
- Account anonymization/session revocation has bounded durable cleanup/lease fencing/retry/audit evidence; cross-service retention and concurrent relationships remain open.
- Bank API and desktop management have bounded validation, owner checks, dedupe, revision-bound edit/delete, copy/publication, recovery and account isolation evidence. Full browser mutation/theme/accessibility acceptance and cross-route concurrency remain open.
- Marketplace listing authoring, source retention/licensed access and verified test-payment/refund/replay have scoped evidence. Real payouts/providers remain unconnected.

## Future scope and sources

Preserve user decisions: India marketplace; existing PDF/XLSX/CSV/JSON/quiz/bundle formats; payment endpoints for later provider hookup; no unsolicited mobile redesign. Larger group chat, crop/filter editing, demographic analytics, subscriptions, distributed coordination and new formats require bounded phases/acceptance criteria.

Detailed sources: [TypeScript](../typescript-migration.md), [AI](../../services/ai-integration-service/README.md), [Studio](../quizfocus-studio-status.md), [Seller phases](../enterprise-seller-marketplace/progress.md), [CRUD](../crud-audit/findings.md), [all historical phase headings/open signals](SOURCE_REVIEW.md), [every document](DOCUMENT_INDEX.md). Reconcile each historical signal before closing its owning workstream.

## CRUD-02 delivery boundary

Outcome: protected `/question-bank`, reached from Dashboard > Quiz management. Its sidebar owns creation, quiz import and local filters; the editor reuses Media and Quiz Core authoring rules. No second backend, persistence model or authentication store. Saved copies and attempted quiz snapshots remain independent. New client edits/deletes send revisions; conflicts never silently overwrite a local draft. All fourteen existing bank types are editable; scored publication stays controlled by Quiz Core.

Verification: 16 bank client/UI, 4 media UI, 62 contracts, 92 Quiz service and 15 isolated Gateway checks passed. Live browser confirmed empty list/sidebar/new editor/media disclosure without creating/deleting real data. Whole-repository lint still has 279 errors. This is a verified slice, not full-project acceptance.

Remaining: ERR-013 browser mutation/keyboard/theme matrix, standalone copy/start/publication races and bulk interruption recovery. Mobile stays deferred. Local recovery is best effort, tab/account scoped; browser history changes rely on recovery. Invalid numeric tokens are local editor state, not guaranteed restored server values. Never portray recovery as a saved question.

Rollback: remove new UI route/library entry if necessary; APIs/records remain compatible. Optional versioned deletion accepts older callers without a version. Do not drop bank data or deduplication indexes.

## CRUD-03 authoring validation increment

Ordinary quiz edits now validate the complete prospective Quiz and replacement Questions with their existing persistence schemas before deleting saved questions. Typed written/dropdown/multiple-select edits reuse the Manual Builder normalizer and retain Quiz Core's existing publication/media/attempt/challenge rules. New validation service is strict TypeScript; existing use-case/repository architecture and API aliases are retained. Partial use-case metadata updates no longer manufacture a visibility change.

Confirmed regressions: rejected overlong quiz titles had already changed stored question IDs/text; written questions without options returned 400 and multiple-select/dropdown semantics were lost by the single-choice normalizer. Both failed against the old isolated stack and pass after the fix. Quiz service: 95 tests passed; full Gateway desktop group: 17 passed; transactional/standalone source-release group: 11 passed, including injected rollback and parallel bank copies. Detailed evidence is in VERIFICATION.md.

This does not close CRUD-03. Standalone multi-record database-failure recovery, concurrent copy/start/publication/delete, optimistic metadata conflicts, broader browser acceptance and other resources remain open. Preserve the current transaction boundary; preflight validation is not a substitute for transactional storage. Roll back only this increment's preflight/normalizer hooks if required; no data migration, schema relaxation or record deletion is part of rollback.

## CRUD-03 transactional start coordination — 2026-12-03

Quiz Core update/delete/bank-copy operations and Attempt starts now perform a real write to the existing hidden Quiz parent fence before reading dependent records. Each service keeps its own models and connection pool. On transactional storage, conflicts retry against committed state: an edit winning first supplies the complete new snapshot, an attempt winning first prevents replacement/deletion, and a deleted quiz cannot produce a successful start. Attempt creation/recovery/restart and strict started/participation outbox staging share the transaction; HTTP success follows commit. The existing outbox worker publishes committed rows. Ordinary concurrent starts recover one active attempt; forceNew retains explicit restart behavior.

Executed regression evidence: both original races failed before the change, then the combined concurrency/source-release group passed 20 checks. Quiz Core 95 and Attempt 23 unit checks passed; full Gateway desktop compatibility passed 17. Pending/current compilation and lint evidence is recorded in VERIFICATION.md. No visual layout change; page responsibilities and attempt rules stay in PAGE_DESIGN.md.

Scope remains partial: standalone recovery/coordination, Challenge-service editing/publication and other unfenced writers, request cancellation budgets, full production deployment and all-route CRUD acceptance remain open. Rollout must upgrade all relevant Quiz/Attempt instances together on approved transactional Quiz storage. No automatic data move or replica-set conversion. Rollback also requires coordinated service versions; hidden fence fields can remain, and attempts/outbox/history must never be deleted to roll back code.

## CRUD-03 Challenge coordination — 2026-12-03

Challenge publication, metadata updates and deletion now use the same parent fence through the Challenge service's own model/connection. On transactional Quiz storage, draft publication, canonical question replacement and the required created-event row commit together. Failed publication/deletion rolls back; concurrent publication recovers one Challenge/code/event; successful responses follow commit. External media checks remain outside retryable database work. Existing draft owner/version/lease checks, competitive participation deletion protection and creator practice exception remain intact.

Two failures were reproduced before the change: a metadata save reset the canonical question count after bank-copy, and a failed event insert still returned successful publication. Metadata-only saves now retain canonical counts; Challenge reads prefer existing shared Questions, conceal answers until the current reveal policy permits them, and retain an embedded-only legacy fallback. No page layout or navigation changed.

The expanded real HTTP/three-independent-pool race/source suite passed 29 checks; Challenge unit suite passed four. Full Gateway draft, compilation and maintenance results are recorded in VERIFICATION.md. These results do not close CRUD-03 or CORE-03: standalone crash/failure coordination, other writers, complete lifecycle outboxes, optimistic metadata conflicts, browser and coordinated production rollout remain open. Deploy/rollback Quiz, Challenge and Attempt writers together; retain attempts, outbox rows and hidden fences. No database move or replica conversion was performed.

## CRUD-03 Attempt creator compatibility — 2026-12-03

A verified nullable-creator failure is fixed for starts, explicit restarts and both submission aliases. Legacy guest-created sources can have no uploader; retained Attempts can outlive their Quiz. The existing attempt snapshot, access/session rules, scoring and replay behavior remain authoritative. A small strict TypeScript identity boundary now supplies a valid creator for creator-scoped events or omits those events where no creator exists. No fake creator ID, nullable event-schema relaxation, new persistence model or history rewrite was introduced. Owned sources continue emitting canonical completion events once on normal replay.

Four failing-before HTTP workflow cases now pass. Expanded race/source group: 34; Attempt unit: 23; full desktop Gateway compatibility: 17. All configured type checks pass, while the current global lint report still has 275 errors in seven existing files. Current source/test/tool inventory is 428 TS / 623 JS, including other ongoing Attempt migrations; it is not a completion percentage. Details and artifacts are in VERIFICATION.md.

Remaining: atomic completion/aggregate/activity/outbox consistency, simultaneous answer/finalize/restart handling, standalone failure/crash recovery, other writers, production rollout and browser acceptance. Page layouts and navigation remain unchanged. Rollback is code-only with a coordinated compatible service build; retain all attempts, snapshots and event rows.

## CRUD-03 Attempt mutation/finalization coordination — 2026-12-03

Both submission aliases and answer/time/progress saves now reuse the existing retryable database boundary with an authorized Attempt parent fence. The callbacks reload after conflicts, enforce terminal states and return payloads; HTTP responses follow commit. Required creator-scoped completion and ranked-submission events are awaited and delivered by the existing worker after commit. Completion, quiz totals, local social activity/counter writes and outbox rows share the transaction. Owned/creatorless and guest/session behavior from the preceding increment remains compatible.

Versioned Attempt document saves now use Mongoose optimistic concurrency. Explicit restart increments the version as it abandons the old attempt; stale nontransactional document saves fail rather than overwriting completion. Version conflicts return 409. This is not a standalone multi-record atomicity guarantee. Hidden optional fences and existing version keys remain; no user records, history, event rows or database topology were migrated/deleted.

Four new workflow groups failed before the change. Expanded controlled race/source group passed 41, Attempt unit passed 23, desktop Gateway passed 17 and challenge/security/scoring invariant group passed 12. All configured type checks and focused new/changed TypeScript lint passed; global lint remains 275 existing errors/seven files. The latest inventory is 444 TS / 611 JS including other ongoing Attempt migration work, not a completion percentage. See VERIFICATION.md for commands, artifacts and scope.

Remaining: standalone crash/partial-write recovery, legacy version-key inventory, unfenced/other lifecycle writers, full event families, request cancellation/retry budgets, browser acceptance, mixed-version rollout and actual load/stress/production acceptance. CRUD-03, CORE-03 and the full TypeScript migration remain open. Deploy/rollback all relevant Attempt writers together; retain snapshots, outbox records, hidden fences and versions. Page designs and routes are unchanged.

## STUDIO-01 / TS-03 projection boundary — 2026-12-03

Analytics aggregation now consumes runtime-validated projection DTOs instead of unsafe assertions, any answer entries and non-null assertions. The HTTP envelope validates consumed fields before storage; projection/replay rechecks the same DTOs. Valid legacy numeric strings/aliases remain accepted, and raw event data/fingerprints remain unchanged. Canonical event contracts, producer permissions, projection calculations, date/ownership/reveal policy and Studio layouts/routes remain unchanged. New grouped command: `npm run verify:analytics`.

An initial full isolated run passed the new malformed-input/repaired-replay cases but stopped one Marketplace conversion test at a correctly denied public listing: its fixture lacked seller approval. The existing disposable approval helper now supplies a test receipt, with guest denial asserted before approval. No real approval, provider, policy acceptance or production data was changed. Latest executions and final compatibility checks are recorded in VERIFICATION.md.

This does not close STUDIO-01, STUDIO-03 or TS-03. Optional legacy projection fields and unknown ledger extensions remain compatible; complete canonical event adoption, eligibility/retention, historical invalid-event review, all event families, currency/ledger reconciliation, actual capacity, browser and production acceptance remain open. Projection work is bounded independently of the 1,000-question source-release limit; the live-quiz path retains a tested 1,001-question case. Rollback only compatible code versions; do not rewrite/delete raw events or receipts. No database topology or visual design change.

Final projection-boundary evidence: the actual `verify:analytics` group passed 62 contract, 38 service and 34 isolated integration checks after the 1,001-question compatibility case was added. Root type checking passed; global lint is now 251 errors/six files. This is a verified projection slice within the still-open Studio/migration/release programs, not whole-project completion.

## CRUD-03 account responsibility matrix — 2026-12-03

The [account CRUD matrix](../account-crud-matrix.md) maps all eleven identity resources to their existing entry points. The Auth deletion worker removes both kinds of relationship edges in bounded, resumable batches. Auth and Social apply per-entry privacy on follower and following reads, and Social's own block list omits biographies. Desktop Privacy & Security adds the blocked-account list and unblock action.

Social relationship mutations now serialize with each other and with account deletion on replica sets. The Auth worker also commits edge deletion, neighbor count repair, and batch completion together on replica sets. Standalone MongoDB retains bounded, resumable cleanup and rechecks newly created relationships before returning. The [verification log](VERIFICATION.md) records the exercised paths.

Standalone multi-write interruption recovery, historical deletion backfill, other services' retention, and manual browser acceptance remain open. Rollback uses compatible Auth, Social and desktop code. Pending cleanup records can retain their extra optional block IDs. No migration or production cleanup was run.

## Phase 02.03 & Phase 02.04 Clean Dual-Sidebar Quiz Builder and Universal File Import — 2026-12-05

The dual-sidebar Manual Quiz Builder (`/create/quiz`, `/quiz/:id/edit`) and Universal File Import workflow (`/create/upload`, `/mapping/:uploadId`) reuse the shared `WorkspaceSidebarProvider` portal, central editor state, `QuizRevision` optimistic concurrency (`409 VERSION_CONFLICT` resolution), `BuilderQuestionBankPanel` copy-on-insert isolation, `react-window` virtualized hierarchical navigator, independent explanation media (`explanationMedia`), isolated `ParticipantPreviewModal`, and `MappingTemplate` / chunked `ImportJob` + `ImportRow` staging with 3-level owner-scoped duplicate detection and idempotent private-draft commit.

Animation and mobile-touch compliance follow `.agents/AGENTS.md` (custom easing tokens, composited `transform`/`opacity` progress indicators in Upload/Mapping/Preview instead of layout-property transitions, `:active { transform: scale(0.97) }`, and pointer-gated hover rules). Contracts (`contracts/v1/import-pipeline.ts`), `parser-service`, `quiz-service`, `attempt-service`, `@quizfocus/sdk`, `desktop-web` TypeScript build, theme/navigation CSS linters, and JSDOM UI/accessibility tests pass; real-browser FPS profiling, live backend-to-desktop integration in a running cluster, and unrelated Marketplace lint (`ERR-001`) / [error register](ERRORS.md) gates remain open. Rollback is additive via client component/CSS revert and optional staging/mapping collections; no database migration was run. The [verification log](VERIFICATION.md) records the exercised checks.

The 2026-12-05 recheck found a working entry point for each of the eleven resources. Auth now records successfully rotated sessions and both email confirmation flows. Admin can filter email verification and account cleanup in the desktop audit page. Existing permission and TTL behavior was rechecked. See [executed recheck](VERIFICATION.md#account-responsibility-matrix-recheck--2026-12-05).

## THEME-01 / TS-03 frontend boundary verification — 2026-12-05

The pending theme/Studio increment is verified against the current checkout. System-theme listeners use native MediaQueryList types while retaining modern change subscriptions and the legacy add/remove fallback. Color parsing removes non-null assertions without changing its existing opaque-color behavior. Shared Button/Badge/Input/ProgressBar prop declarations replace the Admin consumer casts; the shared JSX implementation is not thereby fully migrated or strictly checked.

Admin JSON import/export now uses the shared versioned Zod configuration schema. Existing preset/default behavior remains, malformed token bags are rejected, and saved history is validated rather than trusted after JSON parsing. Blocked storage getters fail safely and quota failure gets controlled feedback. Studio saved reports narrow actual metric names and retain valid entries while rejecting malformed ones. Routes, palettes, layouts, permission checks and normal save/report behavior are preserved. New actual-source tests are included in test:design-ui, already invoked by the quality workflow.

Fresh evidence includes 65 contracts and nine focused checks on Node 22, 89 design checks on both Node 22 and Node 26, root type checking, focused lint and desktop production build. Global lint remains 199 errors in the two Marketplace route files. VERIFICATION.md records exact runs and limitations. This is a type/runtime-boundary slice, not global theme/accessibility acceptance: ERR-137 confirms an existing alpha/rounded contrast defect. Multi-key/multi-tab browser storage, complete CSS value semantics, account/server-wide publication and rendered accessibility/motion remain open. Admin overrides/history remain browser-local; no server-wide deployment or normal-user CSS permission is added.

Rollback is compatible code only; preserve saved browser keys/configuration and shared route/data contracts. No user preferences were changed in a real browser, no server stack was started for these frontend checks, and no palette/layout redesign was performed.


## THEME-01 contrast calculation follow-up — 2026-12-05

ERR-137 is resolved for supported-color calculation and named component cases. The existing Admin contrast utility now handles hex alpha, RGB/RGBA (including percentages and modern slash syntax), HSL/HSLA and transparent; it composites foregrounds over their measured background and requires an explicit opaque canvas for translucent backgrounds. Unsupported/unresolved colors or an unknown canvas cannot receive a passing result. AA/AAA comparisons use the raw ratio; rounding is presentation only. The legacy RGB-only accessor remains compatible, while the audit path uses the strict alpha-aware parser.

No preset colors, layout, navigation, publication permissions or business rules changed. This does not certify complete CSS Color syntax, arbitrary overlays/images/ancestor opacity or a rendered page. Real-browser all-theme/keyboard/assistive-technology/motion acceptance, browser persistence atomicity and server-wide publication remain open. Verification evidence follows in VERIFICATION.md; previous ERR-137 open observations remain dated history.
