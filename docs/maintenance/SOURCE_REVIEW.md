# Source review and unfinished-work ledger

Generated from full document contents. Historical unchecked tasks and old completion claims may be superseded. Keep them for traceability; reconcile into PROJECT_STATUS.md and ERRORS.md after inspecting code and running tests. No phase is closed by this extraction.

## [AGENTS.md](../../AGENTS.md)

instructions (retained); 12 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [README.md](../../README.md)

entry point/package documentation; 368 lines read.

- L168: The [TypeScript migration checklist](docs/typescript-migration.md) tracks strict compiler coverage and the remaining JavaScript. Run `npm run typecheck`, `npm run lint:types`, and `npm run contracts:test` from this directory. Both web apps use the repo's `contracts` directory at build time. The Gateway, Auth, Attempt, Challenge, Media, Admin, Quiz, and AI Integration services build inside their own directories and run the emitted JavaScript from `dist`.
- L238: Configure the gateway with `MEDIA_SERVICE_URL` and the media service with `MONGO_URI`, `JWT_SECRET`, `MEDIA_STORAGE_PATH`, and `MEDIA_MAX_FILE_SIZE`. URL validation checks HTTPS and supported image URL syntax; it does not fetch or re-host remote URLs. Audio and video processing are not implemented.
- L280: See the [current security and risk register](docs/enterprise-upgrade/05-security-and-risk-register.md) for verified coverage and remaining work.
- L326: - **Bug Fixes:** Resolved React ErrorBoundary crashes caused by stale references (`sharedSessionShareCode`, `handlePageChange`) and fixed missing CSRF `xsrfHeaderName` token attachments in Axios.

## [contracts/README.md](../../contracts/README.md)

entry point/package documentation; 8 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/README.md](../README.md)

entry point/package documentation; 31 lines read.

- L7: | [Project status and phase control](maintenance/PROJECT_STATUS.md) | Verified slices, construction, future scope, phase exit gates |
- L9: | [Maintenance rules](maintenance/RULES.md) | Rules for future changes, phase control and verification |

## [docs/account-cleanup.md](../account-cleanup.md)

reference or current plan; 33 lines read.

- L20: ## Scope and remaining acceptance
- L32: The audit records exact executed results and remaining work in [findings](crud-audit/findings.md) and [matrix](crud-audit/matrix.md).

## [docs/account-crud-matrix.md](../account-crud-matrix.md)

reference or current plan; 28 lines read.

- L15: | Block relationship | `POST /social/users/:identifier/block` | Owner-only `GET /social/blocks` and desktop **Settings → Privacy & Security → Blocked accounts** | N/A | `DELETE /social/users/:identifier/block`. Account deletion cleans incoming and outgoing blocks |
- L21: Auth and Social share the identity datastore for relationship storage. The existing cleanup worker deletes fixed batches of at most 100 follow and block records involving the deleted account. Relationship lists preserve their existing pagination envelopes. A page may contain fewer rows when a participant is blocked, suspended, inactive, or deleted.

## [docs/adr/ADR-006-marketplace-architecture.md](../adr/ADR-006-marketplace-architecture.md)

reference or current plan; 86 lines read.

- L15: Permitting unverified sellers to monetize quizzes they do not author, or trusting client-asserted payment receipts to grant quiz access, creates financial fraud, unauthorized monetization, and content piracy vulnerabilities.
- L40: - Exclusive owner of marketplace listings, catalog metadata (title, description, summary, tags, ratings, review counts, preview question counts), pricing models (free, one-time purchase, subscription), commercial licenses, learner entitlements, and future order/checkout lifecycles.
- L66: ### 3. Versioned Future Contracts

## [docs/archive/platform-root/AI_SERVICES_USER_GUIDE.md](../archive/platform-root/AI_SERVICES_USER_GUIDE.md)

historical reference; 348 lines read.

- L325: | `validate_draft` | `id` | Runs Quiz/Challenge Core publication rules and reports readiness or missing requirements without publishing. |

## [docs/archive/platform-root/PROJECT.md](../archive/platform-root/PROJECT.md)

historical reference; 94 lines read.

- L32: | F3 | Microservices Security Hardening | Add missing auth on `admin-service/reports/submit`, configure `process.on('unhandledRejection')` and `uncaughtException` across all 10 services, sanitize 500 error messages to prevent leakage, and eliminate hardcoded static JWT secrets. | M2 | survey_backend |
- L33: | F4 | Performance Bottleneck Remediation | Refactor `social-service` `getExplore` from full in-memory array loading/scoring to MongoDB aggregation pipeline with index-backed pagination. Fix missing DB indexes and unbounded queries. | M2 | survey_backend |
- L38: | F9 | Fix Render Container Builds & Port Binding | Remove `"mcq-platform-root": "file:../.."` dependency from `message-service`, `parser-service`, and `social-service`. Bind services to `0.0.0.0` and dynamic `PORT`. Fix `media-service` missing env crash and `quiz-service` unused env crash. | M4 | survey_devops |

## [docs/archive/platform-root/PROJECT_TRACKER.md](../archive/platform-root/PROJECT_TRACKER.md)

historical reference; 5 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/archive/platform-root/TEST_INFRA.md](../archive/platform-root/TEST_INFRA.md)

historical reference; 175 lines read.

- L129: - **F1**: Empty tokens fallback, extreme spacing values, missing font family fallback, malformed CSS variable names, zero radius squircle handling.
- L130: - **F2**: Unknown theme string fallback to 'black', case-insensitive theme names ('BLACK', 'Light'), theme definition with missing token properties, contrasting text when primary is white vs black, high contrast in inverted OS mode.
- L132: - **F4**: Corrupted/malformed JSON in localStorage, localStorage throwing DOMException (Safari private mode / quota exceeded), missing `head` element edge case, missing `data-theme` attribute fallback, multiple inline scripts defense.
- L139: - **F11**: Corrupted JSON file uploaded to theme manager import, JSON import with missing required tokens, extreme color values (transparent, alpha channel), reset to default when unsaved modifications exist, rollback when no previous versions exist.

## [docs/archive/workspace-docs/PROGRESS.md](../archive/workspace-docs/PROGRESS.md)

historical reference; 57 lines read.

- L3: This file records concrete setup, documentation, and verification progress. Keep entries short and dated so future work can be traced without digging through terminal history.
- L9: - Documented the local MongoDB port as `27018` instead of the blocked/default `27017`.

## [docs/archive/workspace-docs/PROJECT_TRACKER.md](../archive/workspace-docs/PROJECT_TRACKER.md)

historical reference; 110 lines read.

- L66: | **CP-15** | **Dedicated Challenge Microservice (`challenge-service` :5009)** | ✅ **Completed** | Completely separated standard asynchronous quizzes from competitive timed challenges. Scaffolded and deployed dedicated `challenge-service` on port 5009 with strict contest invariants ($\le 10$ questions, required duration and future deadline, strict timer mode), tie-breaking ranking engine (dense rank, score DESC, total time ASC), 15-second localized leaderboard memory cache, answer quarantine until contest conclusion, shared `questions` collection synchronization for seamless `attempt-service` compatibility, API Gateway proxying (`/api/v1/challenges`), runner orchestrator integration, and direct desktop/mobile web client routing. |

## [docs/archive/workspace-docs/SECURITY_AND_LOGIC.md](../archive/workspace-docs/SECURITY_AND_LOGIC.md)

historical reference; 99 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/archive/workspace-docs/TEST_READY.md](../archive/workspace-docs/TEST_READY.md)

historical reference; 142 lines read.

- L96: 5. **F5: `targetType: 'feedback'` Missing from Admin Moderation Schema** — `[RESOLVED]`
- L123: 11. **F11: Missing `vercel.json` SPA Rewrites Configuration** — `[RESOLVED]`

## [docs/archive/workspace-docs/guides/ADMIN_GUIDE.md](../archive/workspace-docs/guides/ADMIN_GUIDE.md)

historical reference; 87 lines read.

- L47: - **KPI Metrics:** Registered accounts, active challenges running, pending reports requiring review, and overall service status.
- L65: - Once restricted, the quiz is excluded from Explore feeds, search results, and challenge arenas while remaining accessible to its author for inspection.

## [docs/archive/workspace-docs/mcq-extractor/README.md](../archive/workspace-docs/mcq-extractor/README.md)

historical reference; 118 lines read.

- L13: 2. **Complete Column Preservation**: Retains all 23 metadata and question columns for future refining:

## [docs/archive/workspace-docs/plans/CHALLENGES_ARCHITECTURE_AND_ROADMAP.md](../archive/workspace-docs/plans/CHALLENGES_ARCHITECTURE_AND_ROADMAP.md)

historical reference; 295 lines read.

- L33: | **Deadline (`deadlineAt`)** | None | **Mandatory Future Timestamp** | Defines the exact cutoff point when the arena closes. |
- L84: - Dedicated `/create/challenge` UI with mandatory duration and future deadline pickers.
- L90: - Rejects second attempt creation attempts (`forceNew: true` blocked on challenges).
- L138: *Action:* Validates $\le 10$ questions, required future deadline, generates `!QZ-XXXXXX`, saves to `quizzes` collection and shared `questions` collection.

## [docs/archive/workspace-docs/plans/QUIZFOCUS_CURRENT_ROADMAP.md](../archive/workspace-docs/plans/QUIZFOCUS_CURRENT_ROADMAP.md)

historical reference; 109 lines read.

- L21: - Attempt and Quiz Service read guards treat invite-only, restricted, and draft challenges as private. Challenge question validation rejects missing or invalid correct-answer indexes instead of silently marking a fallback option.
- L22: - Legacy challenge writes remain in Quiz/Attempt Service, private invitations/approvals are not implemented, and deadline finalization is not backed by a durable worker.
- L32: 4. Verify gateway health reports the service accurately and that service startup fails clearly when required configuration is missing.
- L62: 4. Materialize a deterministic leaderboard only after finalization completes; keep results quarantined while work is pending or failed.
- L93: 5. Add startup validation for missing, malformed, unsafe, or contradictory values; never fall back to known credentials.

## [docs/archive/workspace-docs/plans/admin_panel_plan.md](../archive/workspace-docs/plans/admin_panel_plan.md)

historical reference; 187 lines read.

- L44: Admin login ke baad ye first screen hogi. Iska purpose har user ki activity detail mein dikhana nahi, balki platform ki current condition aur pending work quickly samajhna hai.
- L49: - Pending reports (Need moderation)
- L111: - Moderation queue statuses: `pending`, `in_review`, `action_taken`, `dismissed`, `appealed`, `closed`.

## [docs/archive/workspace-docs/plans/messaging_upgrade_plan.md](../archive/workspace-docs/plans/messaging_upgrade_plan.md)

historical reference; 349 lines read.

- L43: 6. **No Reactions, Quotes, or Editing**: Missing standard modern messaging ergonomics.
- L44: 7. **Mobile Web Missing**: Mobile learners cannot access chat while studying on phones.

## [docs/archive/workspace-docs/plans/mobile_redesign_report.md](../archive/workspace-docs/plans/mobile_redesign_report.md)

historical reference; 46 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/archive/workspace-docs/plans/quiz_id_symbol_search_plan.md](../archive/workspace-docs/plans/quiz_id_symbol_search_plan.md)

historical reference; 130 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/archive/workspace-root/TEST_READY.md](../archive/workspace-root/TEST_READY.md)

historical reference; 46 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/crud-audit/findings.md](../crud-audit/findings.md)

reference or current plan; 219 lines read.

- L1: # CRUD audit findings and work remaining
- L5: The requested application-wide CRUD acceptance audit is not complete. The generated matrix discovers 82 model source files across services/shared packages and 330 explicit routes from the actual checkout and leaves untested operations UNVERIFIED. It does not infer permissions, database persistence or correctness from a route name. Dynamic routers and frontend actions need further inventory, and each resource must be traced through Gateway, authorization, validation, storage, responses and refresh behavior. Scoped workflow evidence now survives regeneration through `evidence.json`; it never silently upgrades an entire model.
- L28: - All other CRUD matrix entries remain UNVERIFIED until their domain-specific execution evidence is recorded.
- L40: - Auth's container definition used a service-only context that could not resolve its local shared-contract dependency. It now uses the repository-root multi-stage contract build pattern, with pruned production dependencies. Compose configuration validation passed; an actual image build/run remains UNVERIFIED because the Docker engine was unavailable. Configuration and route behavior are documented in [profile-account-api.md](../profile-account-api.md).
- L44: - Isolated Gateway/Auth/Media/MongoDB desktop integration: 12 tests passed, including profile ownership/validation/persistence/clearing, independent users, deletion PII removal, public hiding and replay. Remaining existing desktop workflow cases also passed.
- L50: At this increment, deletion cleanup recovery was still incomplete; the later durable-cleanup increment below addresses that gap. Derived/cross-service counters and retention paths still have not been fully accepted. Same-field concurrent profile edits have no verified revision/ETag contract. Tests above do not establish complete account CRUD acceptance or complete UI coverage. Production uses Auth's trusted `MEDIA_SERVICE_URL`; the existing Compose environment and local launcher configure the Media origin. A missing/invalid production origin fails closed (503).
- L73: Historical 2026-11-30 UI gap: superseded by the desktop management increment below. JSON resource upload is still a distinct feature. Standalone concurrent copy/start/publication rollback, bulk failure recovery and remaining response/management UI behavior are not represented as fully accepted. See [question-bank-api.md](../question-bank-api.md) for routes, compatibility and index behavior.
- L77: Account deactivation now records a private Auth-owned cleanup task in the same atomic account write as anonymization and session revocation. Auth attempts one bounded batch immediately and its startup/periodic worker resumes pending work. Fixed edge/neighbor IDs are persisted before relationship removal; retries reconstruct counts from surviving relationships rather than decrementing twice. Recovery/proof removal is idempotent, batches are capped at 100 relationships, worker claims have expiring leases, and stale claims cannot clear a newer task. Retries retain the batch and use bounded backoff. Completion audit events are stored idempotently before task removal, so a failed completion write neither loses the audit nor creates duplicate completion records. Private task data is excluded from normal reads and JSON responses.
- L81: Still PARTIAL: counter projections under unrelated simultaneous follow/unfollow operations, late in-flight follow requests, cross-service retention, earlier deleted accounts without tasks and remaining deletion UI paths need acceptance. This is a durable Auth-owned cleanup workflow, not a claim of atomic erasure of every service's data. Operational configuration and guarantees are in [account-cleanup.md](../account-cleanup.md).
- L85: Auth's existing profile follow/unfollow aliases wrote relationships independently of Social's block policy, activity and event path. They now delegate to the Social owner using the same single authenticated credential. A protected, actor/target-bound access-policy response lets Auth retain its existing filtered quiz-list behavior while sharing reciprocal block and private-profile rules. Historical blocked follow edges cannot grant private details. Unfollow responses clear private bio/links when access is lost. Unavailable targets reject new profile access/follows; ID-based unfollow/unblock remains possible for existing relationships. The fixed-origin client rejects redirects, bounds time/body size, validates responses and fails closed on unavailable or inconsistent policy replies. Deployment and compatibility are documented in [profile-account-api.md](../profile-account-api.md).
- L89: The broad `lint:types` command failed with 288 errors outside this relationship-policy change, including assertion/non-null/explicit-any violations in theme, Marketplace and Media files. The whole-project enforcement gate is not accepted. Sequential relationship checks do not establish simultaneous follow/block/deletion correctness, counter linearizability, activity/outbox atomicity, all discovery surfaces or relationship UI acceptance; these remain PARTIAL/UNVERIFIED in the matrix.
- L99: - Marketplace integration setup predated mandatory seller approval. It now seeds schema-validated, independent receipt-bound approvals only on the runner's actual temporary MongoDB host, using the same short-lived test encryption key as the service. Negative fixture tests reject ordinary databases, mismatched hosts, default MongoDB ports, missing runner opt-in, non-test mode and self-review. This is a prerequisite fixture, not proof of the complete registration workflow. Approval enforcement is unchanged.
- L112: UI sources: `apps/desktop-web/src/pages/marketplace/MarketplaceManagePage.jsx`, `MarketplaceLibraryPage.jsx`, `ListingDetailsPage.jsx` and existing shared filters/dialogs/ShareModal. Tests cover confirmation, stale revisions, partial failure, account switching, protected-content clearing and retry. These component/API paths are verified independently; complete rendered browser/refresh/viewport acceptance remains pending.
- L114: Cross-service evidence includes the disposable Gateway/Auth/Quiz/Attempt/Media/Parser/Marketplace/Admin/Social stack using installed ClamAV and official signature files, actual PDF/CSV/Excel/JSON processing, malformed/malware denial, approval/review, private source protection, duplicate grants, archive/restore, immutable purchase terms, protected delivery, takedown/reinstatement, scoped moderation, complaints/appeals, notifications and sandbox payment/refund replay. Component tests use mocked HTTP and do not prove complete browser, responsive or refresh acceptance. Payment-provider production readiness, complete canonical listing inputs, remaining route type escapes, exhaustive concurrency/recovery windows and broader seller/UI acceptance remain incomplete. Scoped rows are retained in the [matrix](matrix.md).
- L139: ## Domain exceptions to preserve during the remaining audit
- L150: 1. Finish Auth/account acceptance: derived follow-counter concurrency, late follow/delete races, profile revision behavior and remaining profile/recovery/session UI paths. Sequential cross-route follow/block permissions, scoped field/image, personal appearance and durable Auth-cleanup recovery checks have passed.
- L154: 5. Inventory missing finance/review/support domains separately; do not fabricate functioning CRUD for modules still pending in the enterprise marketplace checklist.
- L161: Live browser inspected empty/editor/sidebar/media-disclosure without saving/deleting real records. Browser mutation/accessibility/all-theme acceptance, standalone authoring races and bulk failure recovery stay open. Mobile is deferred. Other resource rows do not gain PASS from this increment.
- L189: Four new controlled workflow groups reproduced overwritten completions, stale saves after finalization, successful completion despite failed required event persistence, and resurrection after restart. Answer/time/progress and both submission aliases now fence the authorized Attempt in the existing retryable database boundary; terminal checks re-run after conflicts, required events are awaited/deferred, and HTTP success follows commit. On transactional storage, Attempt changes, Quiz aggregate, local activity/counter writes and required outbox rows commit together. Optimistic versioned model saves and restart version increments protect stale nontransactional scalar saves; conflicts map to 409.
- L191: Final controlled race/source suite 41, Attempt unit 23, Gateway 17 and invariant 12 checks passed; all configured type checks and focused TypeScript lint passed. Global lint remains 275 errors/seven existing files. Ranked events roll back together and results stay sealed; different-attempt completions preserve the shared total. This closes only named cases under ERR-122/123; standalone multi-record recovery, other writers/legacy versions, remaining lifecycle events, browser, load and coordinated production rollout remain open. No page-layout, route, scoring, timer or database topology change.
- L203: On replica sets, Social commits edge changes and follow counts together, and Auth commits each cleanup batch together with count repair. The standalone path rechecks eligibility and can compensate for a late insert during a block or deletion. See [relationship verification](../maintenance/VERIFICATION.md#account-relationship-write-ordering--2026-12-03) for the tested interleavings and remaining recovery scope.
- L209: Removed 52 unsafe frontend assertions/casts across system-theme listener, contrast parser, Admin theme workspace and Studio. Runtime Admin configuration validation is shared through Zod; browser history and saved-report records are narrowed after parsing. Actual-source tests cover valid history, malformed records, quota feedback, blocked getters and modern/legacy subscription cleanup. Shared JSX components now declare their real props instead of being cast at the consumer, while their internal strict migration stays open.
- L214: Theme contrast follow-up (2026-12-05): strict token calculation and Admin component regression cases resolve ERR-137 without a resource CRUD, permission, route or persistence change. Transparent foregrounds are composited; translucent backgrounds require a known opaque canvas; invalid/unresolved input cannot pass. Full rendered-page accessibility and the remaining theme persistence/publication gates remain open.

## [docs/crud-audit/matrix.md](../crud-audit/matrix.md)

reference or current plan; 311 lines read.

- L3: Generated by `node scripts/audit-resource-crud.mjs`. This is a source-discovered inventory, **not an end-to-end acceptance report**. No operation is marked PASS merely because a model or route exists. See [findings](findings.md) for verified changes, domain exceptions and remaining work.
- L15: | Auth | Account deletion and anonymization | N/A | N/A | N/A | PARTIAL | UNVERIFIED | PARTIAL | PASS |
- L16: | Auth/Admin | Account security audit events | PASS | PASS | N/A | PARTIAL | UNVERIFIED | PASS | PASS |
- L17: | Auth/Social Feed | Profile relationship policy and route aliases | PASS | PASS | N/A | PASS | UNVERIFIED | PARTIAL | PASS |
- L23: | Quiz Core | Ordinary quiz-edit input recovery | N/A | PASS | PASS | N/A | UNVERIFIED | PASS | PASS |
- L24: | Quiz Core | Published quiz routes and revisions | PASS | PASS | PASS | PASS | UNVERIFIED | PASS | PASS |
- L25: | Quiz Core / Attempt | Transactional authoring and attempt starts | PASS | PASS | PASS | PASS | UNVERIFIED | PASS | PASS |
- L26: | Challenge / Quiz Core / Attempt | Transactional Challenge publication and deletion | PASS | PASS | PASS | PASS | UNVERIFIED | PASS | PASS |
- L27: | Attempt / Analytics | Creatorless attempt lifecycle compatibility | PASS | PASS | PASS | N/A | UNVERIFIED | PASS | PASS |
- L28: | Attempt / Quiz / local activity / Analytics | Transactional Attempt progress and finalization | N/A | PASS | PASS | N/A | UNVERIFIED | PASS | PASS |
- L29: | Analytics / Studio | Typed projection ingestion boundary | PASS | PASS | N/A | N/A | UNVERIFIED | PASS | PASS |
- L60: - Cross-service retention, old already-deleted accounts without cleanup tasks, and remaining deletion UI coverage remain unverified
- L78: - Follow/unfollow aliases delegate to Social instead of duplicating domain writes; blocked historical edges cannot grant private-profile details
- L80: - Process interruption between standalone writes, historical counter drift, and atomic activity or Analytics delivery remain unverified
- L104: - Component UI checks cover protected content removal, retry, pagination and account isolation with mocked HTTP; complete browser/responsive acceptance remains unverified
- L124: - UI PASS is scoped to 16 client/component checks and read-only live empty/editor/sidebar inspection; browser CRUD/keyboard/all-theme acceptance remains ERR-013. Mobile is deferred.
- L137: - Real Gateway/Auth/Media/Parser/Marketplace integration and direct Media HTTP/Mongo prove owner binding, replay/restore and continuing licensed access; JSDOM proves confirmation/undo/failure; full browser workflow remains unverified
- L138: - List remains bounded to existing 100-record resource-library limit; persistent removed-entry browse/restore screen is not implemented
- L198: - A nontransactional versioned model save is checked; legacy missing versions and other direct/unfenced writers require separate inventory and acceptance
- L225: | social-core | [Activity](../../packages/social-core/src/models/Activity.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L226: | social-core | [Attempt](../../packages/social-core/src/models/Attempt.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L227: | social-core | [Block](../../packages/social-core/src/models/Block.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L228: | social-core | [Conversation](../../packages/social-core/src/models/Conversation.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L229: | social-core | [Follow](../../packages/social-core/src/models/Follow.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L230: | social-core | [Message](../../packages/social-core/src/models/Message.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L231: | social-core | [Notification](../../packages/social-core/src/models/Notification.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L232: | social-core | [Quiz](../../packages/social-core/src/models/Quiz.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L233: | social-core | [QuizComment](../../packages/social-core/src/models/QuizComment.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L234: | social-core | [QuizInteraction](../../packages/social-core/src/models/QuizInteraction.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L235: | social-core | [QuizShare](../../packages/social-core/src/models/QuizShare.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L236: | social-core | [Report](../../packages/social-core/src/models/Report.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L237: | social-core | [User](../../packages/social-core/src/models/User.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L238: | admin-service | [AdminAuditLog](../../services/admin-service/src/models/AdminAuditLog.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L239: | admin-service | [AdminMembership](../../services/admin-service/src/models/AdminMembership.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L240: | admin-service | [AdminRole](../../services/admin-service/src/models/AdminRole.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L241: | admin-service | [ModerationReport](../../services/admin-service/src/models/ModerationReport.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L242: | analytics-service | [AnalyticsEvent](../../services/analytics-service/src/models/AnalyticsEvent.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L243: | analytics-service | [DailyAudienceMetric](../../services/analytics-service/src/models/DailyAudienceMetric.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L244: | analytics-service | [DailyChallengeMetric](../../services/analytics-service/src/models/DailyChallengeMetric.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L245: | analytics-service | [DailyCreatorMetric](../../services/analytics-service/src/models/DailyCreatorMetric.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L246: | analytics-service | [DailyMarketplaceMetric](../../services/analytics-service/src/models/DailyMarketplaceMetric.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L247: | analytics-service | [DailyQuizMetric](../../services/analytics-service/src/models/DailyQuizMetric.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L248: | analytics-service | [ProcessedEvent](../../services/analytics-service/src/models/ProcessedEvent.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L249: | analytics-service | [index](../../services/analytics-service/src/models/index.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L250: | attempt-service | [Activity](../../services/attempt-service/src/models/Activity.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L251: | attempt-service | [Attempt](../../services/attempt-service/src/models/Attempt.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L252: | attempt-service | [Conversation](../../services/attempt-service/src/models/Conversation.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L253: | attempt-service | [Follow](../../services/attempt-service/src/models/Follow.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L254: | attempt-service | [Message](../../services/attempt-service/src/models/Message.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L255: | attempt-service | [Notification](../../services/attempt-service/src/models/Notification.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L256: | attempt-service | [Question](../../services/attempt-service/src/models/Question.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L257: | attempt-service | [Quiz](../../services/attempt-service/src/models/Quiz.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L258: | attempt-service | [QuizComment](../../services/attempt-service/src/models/QuizComment.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L259: | attempt-service | [QuizInteraction](../../services/attempt-service/src/models/QuizInteraction.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L260: | attempt-service | [QuizShare](../../services/attempt-service/src/models/QuizShare.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L261: | attempt-service | [Upload](../../services/attempt-service/src/models/Upload.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L262: | attempt-service | [User](../../services/attempt-service/src/models/User.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L263: | auth-service | [Follow](../../services/auth-service/src/models/Follow.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L264: | auth-service | [Quiz](../../services/auth-service/src/models/Quiz.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L265: | auth-service | [User](../../services/auth-service/src/models/User.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L266: | challenge-service | [Attempt](../../services/challenge-service/src/models/Attempt.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L267: | challenge-service | [Challenge](../../services/challenge-service/src/models/Challenge.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L268: | challenge-service | [Question](../../services/challenge-service/src/models/Question.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L269: | challenge-service | [User](../../services/challenge-service/src/models/User.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L270: | marketplace-service | [MarketplaceEntitlement](../../services/marketplace-service/src/models/MarketplaceEntitlement.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L271: | marketplace-service | [MarketplaceListing](../../services/marketplace-service/src/models/MarketplaceListing.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L272: | marketplace-service | [MarketplaceListingRevision](../../services/marketplace-service/src/models/MarketplaceListingRevision.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L273: | marketplace-service | [MarketplaceOrder](../../services/marketplace-service/src/models/MarketplaceOrder.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L274: | marketplace-service | [MarketplacePurchaseVersion](../../services/marketplace-service/src/models/MarketplacePurchaseVersion.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L275: | marketplace-service | [MarketplaceSourcePreparation](../../services/marketplace-service/src/models/MarketplaceSourcePreparation.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L276: | marketplace-service | [MarketplaceVisit](../../services/marketplace-service/src/models/MarketplaceVisit.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L277: | marketplace-service | [SellerAccount](../../services/marketplace-service/src/models/SellerAccount.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L278: | marketplace-service | [SellerApplication](../../services/marketplace-service/src/models/SellerApplication.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L279: | marketplace-service | [SellerProfile](../../services/marketplace-service/src/models/SellerProfile.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L280: | marketplace-service | [SellerStore](../../services/marketplace-service/src/models/SellerStore.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L281: | marketplace-service | [SellerVerification](../../services/marketplace-service/src/models/SellerVerification.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L282: | marketplace-service | [commerce-delivery](../../services/marketplace-service/src/models/commerce-delivery.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L283: | marketplace-service | [content-reference](../../services/marketplace-service/src/models/content-reference.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L284: | marketplace-service | [index](../../services/marketplace-service/src/models/index.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L285: | marketplace-service | [moderation-delivery](../../services/marketplace-service/src/models/moderation-delivery.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L286: | marketplace-service | [seller-event.schema](../../services/marketplace-service/src/models/seller-event.schema.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L287: | media-service | [MediaAsset](../../services/media-service/src/models/MediaAsset.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L288: | media-service | [MediaReleaseCapture](../../services/media-service/src/models/MediaReleaseCapture.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L289: | media-service | [MediaSourceRelease](../../services/media-service/src/models/MediaSourceRelease.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L290: | message-service | [Conversation](../../services/message-service/src/models/Conversation.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L291: | message-service | [Follow](../../services/message-service/src/models/Follow.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L292: | message-service | [Message](../../services/message-service/src/models/Message.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L293: | message-service | [Quiz](../../services/message-service/src/models/Quiz.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L294: | message-service | [QuizComment](../../services/message-service/src/models/QuizComment.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L295: | message-service | [QuizShare](../../services/message-service/src/models/QuizShare.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L296: | message-service | [User](../../services/message-service/src/models/User.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L297: | parser-service | [ImportJob](../../services/parser-service/src/models/ImportJob.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L298: | parser-service | [ImportRow](../../services/parser-service/src/models/ImportRow.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L299: | parser-service | [MappingTemplate](../../services/parser-service/src/models/MappingTemplate.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L300: | parser-service | [Quiz](../../services/parser-service/src/models/Quiz.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L301: | parser-service | [Upload](../../services/parser-service/src/models/Upload.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L302: | parser-service | [User](../../services/parser-service/src/models/User.model.js) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L303: | quiz-service | [Attempt](../../services/quiz-service/src/models/Attempt.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L304: | quiz-service | [Question](../../services/quiz-service/src/models/Question.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L305: | quiz-service | [QuestionBank](../../services/quiz-service/src/models/QuestionBank.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L306: | quiz-service | [Quiz](../../services/quiz-service/src/models/Quiz.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L307: | quiz-service | [QuizRevision](../../services/quiz-service/src/models/QuizRevision.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L308: | quiz-service | [QuizSourceRelease](../../services/quiz-service/src/models/QuizSourceRelease.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L309: | quiz-service | [Upload](../../services/quiz-service/src/models/Upload.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |
- L310: | quiz-service | [User](../../services/quiz-service/src/models/User.model.ts) | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED | UNVERIFIED |

## [docs/crud-audit/resource-standard.md](../crud-audit/resource-standard.md)

reference or current plan; 12 lines read.

- L7: Use the existing Theme Manager, forms, dialogs, filters, notifications and error conventions. Show loading, empty, failure and pending-save states; preserve drafts on recoverable errors and do not report server persistence before acknowledgment. Hide unavailable actions while preserving independent server authorization.
- L9: Acceptance evidence must include successful persistence after refresh, missing/invalid/conflicting input, unauthorized and cross-owner access, duplicate/concurrent requests, network failure and safe retry, pagination and domain-specific restrictions. Mark PASS only after execution; use PARTIAL, FAIL, MISSING, N/A or UNVERIFIED with precise evidence. Retain source paths, test commands/results and remaining risks in the matrix.
- L11: Database-backed tests must set their explicitly disposable connection before importing configuration or starting services. Never inherit a normal development/production database from `.env`, including in startup/shutdown tests. Verify the connected database name before fixture writes and cleanup; delete only the database generated by that test or the temporary server owned by the integration runner. Fixtures representing prior approval must be schema-validated, receipt-bound and restricted to those disposable databases. They do not establish acceptance of the approval workflow itself. Configure actual scanner dependencies for upload acceptance tests; never replace a missing scan with a successful result.

## [docs/deprecation-remediation.md](../deprecation-remediation.md)

reference or current plan; 116 lines read.

- L6: - The repeat scan has one remaining match. The SDK retains its deadline timer to keep Node alive until a stalled token provider settles or times out. The five SDK tests passed, including the stalled provider regression. A scan of 21 npm lockfiles found zero deprecated entries.
- L12: - The new legacy scan found two Quiz Service cases of copying arrays before sorting. Both now use `toSorted()` on Node 22, and all 95 Quiz Service tests passed, including answer validation and fingerprint checks. The repeat scan reports one SDK timeout match. The timer keeps a Node process alive until the deadline when a custom token provider or fetcher has no pending I/O. All five SDK tests passed.
- L20: - The remaining deprecated npm packages were upgraded or removed. Jest 30.5.2 still resolved deprecated `glob@10` through Babel's coverage dependency, so the four Jest packages override that specific dependency to `test-exclude@8.0.0`. The lockfile scan finds zero deprecated entries.
- L23: - Existing processes occupied the configured gateway and auth ports. The Docker daemon was unavailable, so the Docker images and a fresh full stack startup remain unverified.
- L75: | Deferred promise (3) | Attempt's unused file-hash lock was subsequently removed. [Parser lock](../services/parser-service/src/services/upload/fileHash.service.js#L90), [Quiz lock](../services/quiz-service/src/services/upload/fileHash.service.js#L90) | `Promise.withResolvers()` is available on the parser's Node 22 image. Destructure `const { promise: lockPromise, resolve: resolveLock, reject: rejectLock } = Promise.withResolvers()`. Keep registration before any `await`, and preserve resolution, rejection, and map cleanup. At the time of the scan Quiz used Node 20, so the replacement depended on a runtime upgrade. Test concurrent uploads and retry after a failed generation. |
- L113: Check the remaining lockfile metadata with `rg -n '"deprecated":' -g 'package-lock.json' .` after regenerating affected lockfiles. Run the trace on the deployed Node version as well as the newer audit runtime. Compare scanner output against the documented compatibility fallbacks and deferred upgrades.

## [docs/desktop-components.md](../desktop-components.md)

reference or current plan; 8 lines read.

- L3: Use `SmallPopup` when an action needs a short decision or a compact form. Set an accessible title and add a description when the consequences need explanation. Keep the primary action at the end of the action row. For a destructive action, identify what will be deleted, place initial focus on Cancel and use the destructive styling for the confirmation. The dialog keeps keyboard focus inside while open and returns focus when dismissed. Escape dismisses an idle dialog. An action in progress keeps the dialog open until it finishes.

## [docs/dual-sidebar-workspace.md](../dual-sidebar-workspace.md)

reference or current plan; 84 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-seller-marketplace/architecture.md](../enterprise-seller-marketplace/architecture.md)

reference or current plan; 134 lines read.

- L11: | Seller | `SellerProfile.model.ts` has creator/organization, pending/verified/suspended state and Stripe reference | Individual users can create listings with no profile; organization verification is not complete seller registration; no application, agreement, store, appeals or independent seller account |
- L22: | Frontend | Catalog, details, listing editor/status routes, library, admin moderation, theme manager and workspace sidebar | Dedicated Become a Seller, registration/status, Seller Center, stores, finance, reputation and support interfaces missing |
- L49: 5. Submission validates server policy, risk/recent-auth checks, agreement version and missing requirements. Store immutable submission snapshot, policy version, evidence references and durable event. DRAFT -> SUBMITTED -> UNDER_REVIEW; incomplete or risk failures -> ACTION_REQUIRED with field/reason codes.
- L51: 7. Approved Seller Center exposes store/listing/orders. Payout eligibility can remain pending/restricted even when free listings are permitted. Provider-created account alone grants nothing.
- L58: 3. Durable idempotency binds actor, operation, key and request fingerprint. Reusing a key with another body returns 409. Reserve immutable order terms and create provider intent with the same stable operation key. Provider timeout produces pending reconciliation, never a second uncorrelated payment.
- L63: 8. Refunds reserve remaining refundable item amounts under concurrency and use stable provider keys. Apply the policy's entitlement effect explicitly per item; partial bundle refunds require declared allocation policy. Reverse commissions/taxes/transfers where permitted; retain negative seller payables and unresolved recovery cases. Chargebacks and disputes cannot be overwritten by stale paid callbacks.
- L72: | SellerApplication | Marketplace: unique userId, explicit state, seller type/country, encrypted private payload, store reservation, policy/agreement versions, submission snapshots, missing requirements, decision/appeal history, version |
- L127: Production payment activation stays disabled pending provider-backed sandbox evidence, regional eligibility and legal/accounting review. Missing credentials block provider verification, not local onboarding, authorization, UI or accounting implementation. No new bank account, provider agreement or live transaction is authorized by this code work.

## [docs/enterprise-seller-marketplace/diagrams.md](../enterprise-seller-marketplace/diagrams.md)

reference or current plan; 283 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-seller-marketplace/listing-actions.md](../enterprise-seller-marketplace/listing-actions.md)

reference or current plan; 44 lines read.

- L20: The audit receipt commits with creation. An idempotent audit upsert precedes clearing the receipt. The existing Marketplace worker flushes pending duplicate receipts in bounded batches; a storage outage or lost acknowledgment leaves a repairable receipt rather than losing the creation trail. No client retry is required for worker recovery. The API reports an error when immediate audit confirmation fails; retrying the same key confirms the existing copy, not another copy. Internal provenance, counters and pending-receipt flags are omitted from the existing owner/public serializers.
- L43: The original purchase protection currently freezes listing terms and resource IDs; it does not fully freeze mutable quiz content behind those IDs. Immutable Quiz/Media version binding and explicit buyer upgrade policy remain pending, along with public catalog/detail UI routing and the later payments/accounting/reputation/support phases. Real rendered visual checks remain pending after the earlier automatic browser approval usage-limit refusal; isolated component checks do not establish visual/responsive correctness.

## [docs/enterprise-seller-marketplace/progress.md](../enterprise-seller-marketplace/progress.md)

reference or current plan; 113 lines read.

- L3: This checklist tracks the full [requirements](requirements.md). A planned contract or local provider stub is not a completed feature. Keep unverified external gates explicit.
- L7: | 1 Audit and architecture | Delivered | Source audit, proposed service ownership, full seller/payment workflows, all named data models, API/event design and security/compliance decisions in architecture.md; twelve target diagrams in diagrams.md. Existing features and remaining implementation are distinguished. |
- L8: | 2 Seller registration | In progress | Encrypted resumable drafts, email proof, country rules, immutable submissions, independent review, application appeals, account restriction/reactivation, durable inbox notifications and applicant/admin screens implemented. Provider-hosted evidence ingestion, enforcement appeals, audit views, deployment configuration and complete browser coverage remain. |
- L9: | 3 Seller Center | Implemented, visual verification pending | Dedicated workspace, versioned store editor, public storefront, owner-scoped overview and capability-aware actions. Test activity is separated by currency; net/payout/review balances remain unavailable until their backing modules exist. |
- L10: | 4 Listing management | In progress | Receipt-bound approved-active gates cover creation, edit, submission, moderation publication, discovery, new claims/orders/checkout and public marketing images. Private duplication, confirmed per-item bulk archive, immutable purchase terms, private Quiz capture and durable Media original-file capture/recovery implemented; existing bundles/history retained. Approved edition attachment, derived media/retention operations, pinned delivery, buyer upgrade/takedown policy, public browsing UI and in-flight checkout enforcement remain. |
- L11: | 5 Orders/payments | Pending extension | Existing test checkout retained; provider interface, cart/items, immutable snapshots, versioned commissions, double-entry journal, partial refunds and capture/delivery recovery |
- L12: | 6 Payout operations | Pending | Hosted onboarding reuse, separate transfer/bank payout records, duplicate prevention, negative balances and provider reconciliation/exports |
- L13: | 7 Ratings/reputation | Pending | Separate verified-purchase product/seller reviews, response/moderation/appeal, anti-farming and sample-aware ranking |
- L14: | 8 Buyer protection | Pending extension | Existing content complaints/refunds/disputes retained; support tickets/evidence/deadlines, item entitlement policy and escalations |
- L15: | 9 Admin/analytics | Pending extension | Seller queue, finance permission split, account health thresholds/appeals, risk signals and reconciled reports |
- L16: | 10 Production readiness | Pending | All nineteen scenarios, security/load/failure/concurrency tests, provider sandbox, migration/monitoring, responsive/accessibility checks and release gates |
- L26: - [ ] Cross-seller reads/writes/payouts/reviews/support are denied independently of UI.
- L27: - [ ] Duplicate payment callbacks and simultaneous purchases/refunds remain idempotent.
- L28: - [ ] Delayed webhook and paid-but-entitlement-failed recovery create exactly one license effect.
- L29: - [ ] Provider downtime and disabled payout account cannot manufacture successful money movement.
- L30: - [ ] Refund after transfer, partial bundle/multi-seller refund and negative balance reconciliation preserve balanced books.
- L31: - [ ] Duplicate payout requests cannot reserve or pay the same allocation twice.
- L32: - [ ] Self-reviews, ineligible/refunded/fraudulent purchases and coordinated rating attempts are controlled.
- L33: - [ ] Removed product and seller ban preserve purchase history, required delivery/refund policy and audit.
- L34: - [ ] Admin permission misuse/self-approval, stale review and replay are rejected.
- L35: - [ ] Large seller/catalog/buyer loads meet measured latency/error/concurrency limits.
- L42: - [x] Seller Center/store mounting now waits for current approval capabilities; applicants and failed permission checks do not request approval-only data. Restricted approved sellers retain existing read access, with mutations still blocked server-side.
- L43: - [x] Added private authenticated registration availability contract/endpoint. Missing/malformed regional policy reports unavailable without failing draft reads or triggering submission-check requests; strict policy/submission gates remain unchanged.
- L47: - [ ] Configure reviewed regional policy/agreement and provider integrations through the existing deployment process; these remain external setup gates rather than invented approval evidence.
- L58: - Admin routes: bounded application queue, audited private detail reads, reasoned decisions. Current `manage_users` authority is refreshed through existing Admin infrastructure; self-approval is rejected. Application approval is durable before account activation, and matching retries can recover missing activation without modifying an existing suspended account.
- L68: ## Remaining within registration
- L70: - [ ] Configure or connect a real approved email delivery relay without exposing codes or addresses in logs.
- L71: - [ ] Connect provider-hosted identity/tax/bank evidence to the reference model with verified callbacks/retrieval and environment/country isolation.
- L73: - [ ] Add account-enforcement appeals, policy/audit history views and operational alerting for deferred/failed delivery.
- L74: - [ ] Provide reviewed India policy/agreement configuration; preserve unsupported country/provider combinations as unavailable.
- L75: - [ ] Verify registration and review through the real service stack and responsive/keyboard browser checks; validate recovery and concurrent reviewer scenarios.
- L80: Implemented endpoints, routes, state rules, read-only inventory, regression results and remaining gates are recorded in [Seller Center operations](seller-center-operations.md). The existing local inventory contains 101 listings, 25 published records and two owners with no approved seller accounts. New public discovery is intentionally unavailable for those owners until legitimate approval; all stored listing states and purchase history remain intact.
- L82: Private Seller Center/report/form state is discarded on account changes, including pending upload callbacks. Store writes require the current revision; logo/banner references must be ready sanitized images owned by the seller, and featured products must be their published unrestricted listings. Public responses exclude legal, provider and approval-receipt details. Media consults Marketplace for live publication, privacy and seller authority rather than treating a published database record as sufficient permission.
- L84: Rendered visual review remains pending: automatic approval review stopped the isolated preview browser action because its usage limit was reached. No alternate browser method was used. Isolated component tests cover form saves, restricted controls, account changes, currency separation and accessible semantics; they do not replace rendered browser/responsive checks.
- L94: **Still incomplete:** connecting Quiz/Media source releases to approved Marketplace editions and pinned delivery. The purchase manifest explicitly remains `live_source_references`; it is not evidence that buyers receive frozen questions or bytes. Private Quiz capture is described below. Follow the required continuation in purchase-versions.md before marking Phase 4/source versioning complete. Payments/accounting and all other remaining phases retain their full scope.
- L100: Verified on 2026-11-25: ten isolated Quiz release checks, 83 existing Quiz Core tests, 49 shared-contract tests and five gateway checks passed; Quiz strict build, generated API drift checking and targeted TypeScript lint passed. The isolated runner starts and removes its own database processes and checks actual Quiz service health; no normal development services/database configuration were restarted or changed. The local Docker engine was unavailable, so the updated production packaging has not been container-build verified here. Previously deferred rendered UI checks remain deferred.
- L108: The continuation in [resource source releases](resource-source-releases.md) adds immutable Media-owned original-file records, current-owner capture/history/status/storage APIs, canonical Zod/generated REST contracts, a shared upload/release format policy, durable owner admission and preservation allocation, fenced completion and background failure recovery. Prepared file copies never independently authorize access/publication. Retries and concurrent keys share one allocation; recovery can complete an already-sealed original after source deletion. Pending failures remain allocated until safe administrative reconciliation/cleanup is implemented.
- L112: **Still required:** cancellation/orphan reclamation and reviewed retention operations, production shared-storage verification, derived clips/captions/question assets, exact listing moderation/purchase bindings, licensed Quiz/Attempt/Media delivery, takedown/upgrade rules and remaining enterprise phases. Private original-file capture is not completion of Phase 4 or immutable buyer delivery.

## [docs/enterprise-seller-marketplace/purchase-versions.md](../enterprise-seller-marketplace/purchase-versions.md)

reference or current plan; 62 lines read.

- L1: # Recorded purchase terms and the remaining source-version boundary
- L3: This increment records immutable purchase **terms and source IDs**. It does not finish immutable quiz/file source releases. The canonical manifest deliberately says `sourceBinding: live_source_references`; callers must not treat that as a frozen question set or byte version. Phase 4 remains in progress.
- L23: - Revoked, refunded or expired history can still authorize **metadata history**, not content access. Pending/cancelled order terms remain the buyer's own recorded intent, not evidence of successful payment.
- L24: - Cross-listing/unowned/missing resources return 404; corrupt/missing bound records fail closed. Responses are private/no-store and validated by canonical Zod contracts.
- L33: Old records with **both** binding fields absent/null retain the existing legacy rules. Partial or malformed bindings are not silently treated as legacy. The current Media source selector still follows the existing listing source IDs; those IDs cannot be changed through the current purchased-listing editor. Selecting older source editions after future controlled source replacement remains part of the next source-release work.
- L47: On 2026-11-24: 128 Marketplace tests, 85 marketplace component tests, 48 shared contract tests and 43 Media tests passed. Targeted paid-commerce/recovery tests additionally proved that a listing flag change before a verified callback cannot alter the quoted grant, and version-storage failure produces no free grant. The migration/inventory and purchase-version tests passed after adding the history index. Desktop strict checking, production build, targeted strict lint and whitespace checks passed. Existing bundle-size and isolated virtual-layout warnings remain; rendered visual/responsive review is still pending after the earlier automatic browser approval usage-limit refusal.
- L58: 4. Quiz/Attempt/Media delivery must resolve the purchaser's pinned release, preserve answer concealment/quiz/challenge rules and reject missing/mismatched new releases without a live-source fallback. Attempt snapshots alone are insufficient for a buyer who has not started an attempt.

## [docs/enterprise-seller-marketplace/quiz-source-releases.md](../enterprise-seller-marketplace/quiz-source-releases.md)

reference or current plan; 75 lines read.

- L14: Both require a current first-party session and the exact owner. Existing Auth suspension/deletion/session-version checks and cookie CSRF protection apply. Integration tokens scoped to private draft operations cannot capture/read releases. Administrators do not get an owner bypass. Missing/cross-owner records return 404; stale, in-progress, draft, competitive or unsupported sources return 409; over-size/deep data returns 413; twenty new captures per quiz per minute returns 429; unsupported transactional storage or corrupt stored records fails closed. Responses use `Cache-Control: private, no-store` and expose only manifest identifiers, hashes, timestamps, count and media-binding status, never answers or file URLs.
- L22: Capture requires a writable replica set or sharded transactional deployment. Snapshot/majority transactions include a real parent quiz write before ordered question reads and release insertion. Concurrent authoring conflicts/retries rather than yielding a partial replacement. Existing repository interfaces remain, with Mongoose's transaction session propagated through AsyncLocalStorage. Update/delete use cases and question-bank copies perform sequential database work in that same boundary; external social/cache effects stay outside the transaction. Failed replacements roll back question deletion and metadata. Replacement question counts are persisted from the actual replacement, fixing a verified stale-count bug. Active draft-write claims reject capture while a draft edit is in progress.
- L46: Attempt answer/time/progress and both submission aliases additionally fence the authorized Attempt itself. On transactional Quiz storage, finalization, Quiz totals, local activity/counter writes and required completion/ranked-submission outbox rows commit together; a losing save reloads terminal state and cannot reopen it. HTTP success follows commit. Versioned Attempt model saves reject stale scalar writes outside a transaction too, and explicit restart advances the version. That optimistic check does not make standalone multi-record writes atomic. Other lifecycle writers, old writer versions and legacy missing-version records still need their rollout/inventory gates; preserve all stored history and optional fences during code rollback.
- L54: Quiz Core's local User projection now includes Auth-owned suspension fields, fixing the pre-existing suspension check's missing data without changing ownership of account state.
- L64: ## Remaining to finish purchased source protection
- L69: 4. Quiz/Attempt/Media delivery from the licensed edition, with existing concealment/scoring/timer rules and explicit takedown policy; missing new releases must never fall back to live content.
- L72: Provider adapters, financial ledger, payouts, reviews and the remaining enterprise phases retain their original scope. Prepared provider endpoints remain disconnected until the operator connects an approved provider; this release work creates no payment or seller-approval authority.

## [docs/enterprise-seller-marketplace/registration-operations.md](../enterprise-seller-marketplace/registration-operations.md)

reference or current plan; 91 lines read.

- L27: | POST `/review/seller-applications/:id` | Current `manage_users`; expected version, reason and decision; actionable missing fields on ACTION_REQUIRED |
- L31: Wrong authority returns 403; stale/conflicting state returns 409; missing verification returns 422; absent policy/encryption/proof configuration fails closed. Invalid/extra body fields return 400. Applicant routes derive ownership from the session, never a supplied user ID. Application and account versions are independent.
- L37: **Seller gate rollout:** existing listing/catalog/new-sale routes now require a receipt-bound approved ACTIVE SellerAccount and retain prior organization verification, account privacy and legacy suspension rules. See [Seller Center operations](seller-center-operations.md) for deployment order, non-destructive inventory and remaining in-flight checkout limitations. No old creator or provider profile is automatically approved.
- L46: 6. Provider verification: a browser redirect, a typed reference or the existence of a payout profile is not evidence. An approved provider adapter must create/update verified country/environment/user-bound `SellerVerification` references using authenticated callbacks or authoritative retrieval. That connector and real sandbox verification are pending. No raw KYC documents, tax IDs or bank account numbers belong in seller forms or inbox events.
- L53: The registration page reads registration availability before mounting submission checks. Missing regional policy is a normal setup state: saved drafts remain readable/editable and the page explains why review submission is unavailable. The strict policy and submission endpoints still reject missing configuration; the availability response never substitutes for their validation. Reload the saved draft after operators configure the reviewed policy to refresh availability. A configured policy may still exclude a seller's country/type or require verification; existing submission checks remain authoritative.
- L61: The future trusted adapter port is `services/marketplace-service/src/services/seller-verification-provider.port.ts`. Connection handlers are isolated in `seller-verification-connections.service.ts` and the raw webhook router. Canonical public session/status/availability/acknowledgment contracts are in `contracts/v1/seller.ts`.
- L76: Application snapshot/history/appeal/state and the pending notification receipt commit in one document. Account state/history/reason and its receipt likewise commit in one account document. Encrypted reasons are bound to the correct owner and aggregate ID. Client input cannot mutate receipt, audit or provider-evidence fields.
- L78: Approval saves a durable application decision before inserting its receipt-linked account. A failed account insert leaves no active capability. Only an identical authorized retry can recover missing activation after fresh evidence checks; it never updates an existing suspended account. This is repairable single-document sequencing, not a claim of multi-document financial transactions. Future accounting requires the replica-set transaction strategy in architecture.md.
- L82: Monitor pending receipt age, queue retry/dead-letter counts and private-read audit failures. A deferred receipt is not delivered. A notification does not itself grant seller or payment capability. Alerting/operations views and account-enforcement appeals remain pending.

## [docs/enterprise-seller-marketplace/requirements.md](../enterprise-seller-marketplace/requirements.md)

reference or current plan; 547 lines read.

- L61: - Track application status, missing information, decisions, and reasons.
- L81: - Total sales, revenue, net earnings, pending payouts.
- L509: - Report completed changes, risks, and remaining tasks.

## [docs/enterprise-seller-marketplace/resource-source-releases.md](../enterprise-seller-marketplace/resource-source-releases.md)

reference or current plan; 54 lines read.

- L10: | `GET /api/v1/media/resource-release-captures/:captureId` | Read the owner's durable pending/ready capture, attempts, bounded failure code and completed manifest. |
- L16: Success returns HTTP 201 with the capture and completed manifest. After a durable reservation, failures also carry `X-Resource-Capture-Id` for private status lookup; the header is exposed through CORS and the gateway. Reuse the same key to resume/reconcile the same operation. Reusing a key for different input/source is 409. Caller IDs are hashed with the owner and key; keys are not stored in plaintext. Existing owner asset status/library responses now add nullable `updatedAt`; older records missing a timestamp remain readable but cannot invent a version for capture.
- L26: The existing Media worker infrastructure recovers pending captures on startup and every thirty seconds, in batches of five. Cross-replica lease tokens fence completion; byte work is bounded to two operations per process. Failure backoff starts at thirty seconds and is capped at one hour. Matching concurrent keys share one edition/reservation. Finalization atomically writes the immutable record, completes the draft and moves ready counters once. If copying succeeded but the database write/acknowledgment failed, recovery verifies the already-sealed bytes and can finish even after the original source is gone. Corrupt existing sealed bytes are never silently overwritten or substituted with a live file. Historical capture does not approve quarantined content for subsequent publication or delivery.
- L28: Every valid capture/replay request is charged to a durable twenty-request owner limit per UTC minute across replicas, including retries. Preservation has a **separate** configured allowance from ordinary upload storage: `MEDIA_RELEASE_MAX_STORAGE_BYTES` (default 1 GiB) and `MEDIA_RELEASE_MAX_COUNT` (default 1,000 distinct editions). Pending and ready editions stay allocated; each edition conservatively reserves its full original size even when identical byte copies deduplicate. These are logical preservation counters, not physical disk usage or financial balances. Failed/abandoned pending reservations are deliberately not freed before safe reconciliation; administrative cancellation, staging/orphan reclamation and a reviewed retention policy remain required before production activation.
- L30: All Media replicas performing capture/recovery must use the same private shared storage volume at `MEDIA_STORAGE_PATH`; local paths never cross the service contract. A missing local copy fails closed rather than falling back to the original upload. No existing purchase/license is backfilled or upgraded.
- L48: 2. Validate real shared-storage durability, restore/backup, replica rollout and alerting for deferred captures. No normal local service/database was restarted or migrated for these tests.
- L51: 5. Verify quotas, concurrent capture/removal/reprocessing, storage outage/corruption, missing releases, entitlement recovery and cross-service failure/reconciliation behavior.

## [docs/enterprise-seller-marketplace/seller-center-operations.md](../enterprise-seller-marketplace/seller-center-operations.md)

reference or current plan; 83 lines read.

- L16: The reserved store slug comes from the approved application. Editing public branding never changes legal identity, verification, approval or payment eligibility. Store publication is explicit and defaults to false. Private workspace children unmount when the authenticated account changes; pending reads/uploads/saves are cancelled and stale results cannot populate another account's form.
- L34: Private responses use `private, no-store`; public authority-dependent responses use `no-store`. Store writes use optimistic concurrency and unique owner/slug indexes. Invalid fields return 400, ownership/capability violations 403, hidden public resources 404, stale/competing revisions 409 and missing publication policies 422. Public DTOs omit legal/contact-application fields, encrypted reasons, reviewer identity, provider references and approval receipts. Public support email is deliberately entered as public store content.
- L50: The overview reuses existing earnings and conversion business logic. Orders are owner-scoped, report periods are explicit, and sales/full refunds remain grouped by currency. Figures describe sandbox activity. Net earnings and pending payouts are `null` with `ledger_pending`; ratings remain `null` with `verified_reviews_pending`. They are not displayed as zero, available funds, bank balances or earned reviews. An organization's incomplete verification and legacy restrictions also disable the dashboard's listing action.
- L64: ## Verification and remaining work
- L78: Rendered browser/responsive checks remain pending because automatic approval review stopped the isolated browser preview action at its usage limit. No alternative browser surface was used to bypass it. Component tests and production builds are additional evidence, not a substitute for visual review or provider sandbox tests.
- L82: Still pending: public catalog/detail UI routing (their APIs and new store page are public; the existing catalog/detail pages still use the protected application layout), immutable listing/content versions and controlled upgrades, in-flight checkout restriction policy, provider adapters and verification ingestion, cart/items, versioned commissions and balanced accounting, transfers/payout reconciliation, verified reviews/reputation, support/account-health/finance administration, production security/load/failure evidence and the remaining checklist in [progress](progress.md).

## [docs/enterprise-upgrade/01-current-state-audit.md](../enterprise-upgrade/01-current-state-audit.md)

reference or current plan; 58 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/02-messaging-inventory.md](../enterprise-upgrade/02-messaging-inventory.md)

reference or current plan; 46 lines read.

- L14: | Content references | Public and unlisted quiz/comment previews and validated HTTP(S) or relative URLs. Existing schema can store media metadata | Private, restricted and draft previews are blocked. Media and challenge authorization remain with their source domains |
- L39: If confirmation fails, the desktop composer restores its draft and retries with the same key for the same payload. Mobile reconciles the same key during its active session. UI pending state is separate from a persisted message. Client keys are deduplication hints, while the server determines the sender from authentication. Delivery events can arrive before HTTP returns and merge with the confirmed row. Reconnect rejoins and reloads recent history. Missed older edits during disconnection and durable event replay remain follow-up work.
- L45: The message insert and preview update are separate MongoDB operations. On partial failure after a successful insert, the stored row remains authoritative and is returned to the sender. The inbox looks up the actual last visible message. The conversation activity sort can lag and a socket notification can be missed. A future repair worker or durable outbox should handle this explicitly. `npm run db:check` reports index metadata and duplicate direct-pair counts without printing message content or modifying records.

## [docs/enterprise-upgrade/03-messaging-v2-architecture.md](../enterprise-upgrade/03-messaging-v2-architecture.md)

reference or current plan; 25 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/04-api-contracts.md](../enterprise-upgrade/04-api-contracts.md)

reference or current plan; 47 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/05-security-and-risk-register.md](../enterprise-upgrade/05-security-and-risk-register.md)

reference or current plan; 25 lines read.

- L5: | Severity | Component | Evidence and root cause | Resolution or remaining action |
- L18: | Medium | Auth | Single refresh token per user, all-device logout semantics, duplicated auth middleware | Password revocation and chat session checks verified. Dedicated session model, rotation/reuse detection and MFA remain deferred |
- L20: | Medium | Social, Admin and media | Several shared write/read projections, local image files, and unverified privilege/audit edge cases | Extend object-level policy coverage and scope service credentials. Move durable assets only after testing legacy access paths |
- L24: Message text renders as React text. HTTP input limits are 32 KiB for the message service, with a 2,000-character text limit and ObjectId validation. Validated receipt data is distinct from internal read state. Logs in the changed request paths use request ID, operation, status, timing or error category. Other services still require a systematic logging audit. Platform-wide ASVS coverage, physical-device WCAG behavior, cross-origin production cookies, load targets and outage behavior are unverified.

## [docs/enterprise-upgrade/06-migration-roadmap.md](../enterprise-upgrade/06-migration-roadmap.md)

reference or current plan; 39 lines read.

- L11: | PostgreSQL through Supabase Free | Useful relational constraints, but a different query model and an application-wide migration. The free plan includes 500 MB per project | Consider for a future domain with a measured need for relational storage |

## [docs/enterprise-upgrade/07-step-01-verification-report.md](../enterprise-upgrade/07-step-01-verification-report.md)

reference or current plan; 69 lines read.

- L44: | [Message controller](../../services/message-service/src/controllers/message.controller.js), [domain operations](../../services/message-service/src/services/messaging.service.js), [policy](../../services/message-service/src/services/messagePolicy.ts), [socket handler](../../services/message-service/src/socket/socketHandler.ts) | Separate REST and socket implementations could diverge. Both now use the same authorization and mutation rules | Existing routes and events retained. Real gateway/DB/socket tests cover cross-user privacy, spoofed senders, missing auth, invalid input and revocation |
- L46: | [Share UI](../../apps/desktop-web/src/components/social/ShareModal.jsx), [Social adapter](../../packages/social-core/src/controllers/social.controller.js) | Demo contacts and fallback recipient selection are replaced by real contacts and explicit denial | Legacy response tested for success, blocked recipient, missing recipient and restricted preview |
- L68: The remaining gaps include production ingress and cookie behavior, long-running socket recovery under network faults, injected post-write database faults, replica load, backup/restore, full WCAG conformance, and the challenge concurrency/quarantine matrix. These checks are release work. See [risk register](05-security-and-risk-register.md) and [Step 02 prerequisites](06-migration-roadmap.md).

## [docs/enterprise-upgrade/10-service-boundaries.md](../enterprise-upgrade/10-service-boundaries.md)

reference or current plan; 112 lines read.

- L3: Reviewed November 8, 2026 in the existing dirty `main` checkout based on `70e285e`. Step 01 evidence exists in [01](01-current-state-audit.md), [05](05-security-and-risk-register.md), [06](06-migration-roadmap.md) and [07](07-step-01-verification-report.md). Its Step 02 handoff focused on messaging. The new user brief supersedes that sequencing with application architecture work. Staging backups, capacity measurements and production rollout prerequisites remain unverified. Implementation and tests use disposable local data.
- L103: | Admin raw collection access; local caches; process-local presence | Shared mutation and consistency assumptions | Explicit exceptions and future contracts in [13](13-service-communication.md) and [14](14-database-ownership.md) |

## [docs/enterprise-upgrade/11-domain-ownership.md](../enterprise-upgrade/11-domain-ownership.md)

reference or current plan; 28 lines read.

- L12: | Social Feed/Profile | Feed/explore, profiles, follows, activity, notifications and notification read state | Subject ownership, profile privacy, public content policy | MongoDB errors fail the request | Deployed in `social-feed-service`; implementation and persistence remain shared with legacy Social pending extraction |
- L19: | Admin | RBAC, report workflow, moderation/audit and health dashboard | Persisted account role or AdminMembership/AdminRole permission, backend permission middleware on privileged operations | Required DB unavailable means failure. Health requests have deadlines | Own privileged audit records and moderation intent. Cross-domain raw writes remain controlled exceptions pending owner APIs |
- L23: Attempt owns challenge attempt validity, submission transitions and finalization decisions. Challenge owns the definition and deadline. Its leaderboard is a read projection and cannot accept submissions. Attempt's worker currently writes the derived `challengeStatus = ended` field on the existing quiz record as a compatibility exception. It must not change author-defined deadlines or question content. Legacy challenge authoring URLs in Quiz remain supported pending Step 07 consolidation.
- L25: Synchronous privacy decisions require fresh authoritative metadata. Derived counts, activity, search tags and notifications may become eventually consistent through versioned owner events, but permissions must not fail open. Schema copies need explicit policy fields. The missing moderation field repaired in Step 02 demonstrates why a shared database alone does not guarantee equivalent policy.

## [docs/enterprise-upgrade/12-api-gateway-architecture.md](../enterprise-upgrade/12-api-gateway-architecture.md)

reference or current plan; 79 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/13-service-communication.md](../enterprise-upgrade/13-service-communication.md)

reference or current plan; 116 lines read.

- L104: ## Consistency and future events

## [docs/enterprise-upgrade/14-database-ownership.md](../enterprise-upgrade/14-database-ownership.md)

reference or current plan; 53 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/15-shared-packages.md](../enterprise-upgrade/15-shared-packages.md)

reference or current plan; 17 lines read.

- L14: No workspace manager, DI container, generic repository, shared Mongo connection, broker or extra framework was added. Moving a file above the existing per-service Docker context would require a packaging change. Avoid that deployment cost solely to share a few lines. A future package needs versioned exports, compatibility tests, a lockfile/install strategy and container build verification before adoption.

## [docs/enterprise-upgrade/16-frontend-api-integration.md](../enterprise-upgrade/16-frontend-api-integration.md)

reference or current plan; 21 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/17-migration-and-compatibility.md](../enterprise-upgrade/17-migration-and-compatibility.md)

reference or current plan; 39 lines read.

- L24: ## Remaining work by program step
- L38: Step 02 completes the chosen bounded implementation slice and records the remaining architecture debt. It does not establish production readiness or complete every future migration.

## [docs/enterprise-upgrade/18-step-02-report.md](../enterprise-upgrade/18-step-02-report.md)

reference or current plan; 91 lines read.

- L3: November 8, 2026. Architecture work was completed in the existing checkout without deployment or production data migration. The subsequent accessible multimedia request is a separate feature in progress. This report records the Step 02 baseline before that feature.
- L7: Attempt Service now owns routed attempt mutations and scheduled expiry. Quiz keeps compatible URLs through an authenticated, bounded HTTP relay. Gateway failures have safe additive codes/correlation, including 504 timeouts. Desktop progress sync uses the correct progress endpoint. Email-only Admin privilege bootstrap is removed. A real moderation regression exposed and repaired missing restriction fields/filters and policy-bypassing caches.
- L15: The completed [service matrix](10-service-boundaries.md), [operational contracts](11-domain-ownership.md) and [collection matrix](14-database-ownership.md) distinguish owners, current writers/readers and remaining exceptions. Notifications are a Social module, questions belong to Quiz, and embedded timers are not independently deployed workers.
- L31: | Attempt/Social `models/Quiz.model.js`, Quiz `controllers/quiz.controller.js`, `controllers/search.controller.js`, Social `services/social/activity.service.js`, `controllers/profile.controller.js` | Missing restriction projections/filters and warm-cache bypass → current policy reads/filters | Real Admin restriction after successful detail/tag reads denies detail/attempt and removes affected discovery results |
- L34: No new service, broker, database engine or runtime package was added. Unmounted legacy attempt functions remain in Quiz pending safe removal, and cross-domain derived writes remain documented.
- L46: Confirmed fixes cover Admin email privilege bootstrap, missing moderation projection/filters and detail-cache bypass. The gateway does not trust browser user/role headers. Receiving services verify original credentials and resource ownership. Relay URL traversal/absolute request targets cannot redirect credentials.
- L62: | Browser/accessibility/production | Not executed | Incomplete | No new visual or screen-reader pass. Production cookies, network faults, worker replicas, backup restore remain unverified |
- L64: Intermediate runs found a source-location assertion that assumed a gateway error string stayed in `server.js`; it was replaced by an executable failure-classification assertion. The moderation test then exposed the missing Attempt restriction field. A fixture initially performed all-session logout before later using the same account token; test ordering was corrected. WS header sanitization initially spread an IncomingMessage whose headers are not enumerable; explicit header forwarding repaired the regression. The final full integration run passed after these corrections. Quiz lifecycle testing includes answering a real question and verifying its score.
- L70: ## K. Deferred work and acceptance limits
- L72: The bounded implementation is complete and tested. Full production acceptance remains incomplete for browser/mobile visual validation, physical assistive technology, container image builds, runtime/dependency remediation, backup restoration, production auth/ingress and replica-safe finalization. [Deferred work](17-migration-and-compatibility.md) maps schema ownership to Step 04, legacy quiz cleanup/imports to 06, challenge races to 07, social aliases to 08, messaging to 09, events to 10/18, media to 13, observability/performance to 16/17 and deployment/security to 19/22. These are not marked as finished by this report.
- L86: - Test wrong signature, expired token, missing/versionless token after revocation, CSRF mismatch, forged gateway headers, direct-service access and WebSocket reconnect/room delivery after restriction.

## [docs/enterprise-upgrade/19-architecture-decisions.md](../enterprise-upgrade/19-architecture-decisions.md)

reference or current plan; 93 lines read.

- L13: **Consequences** Nested legacy paths add an HTTP hop and fail if Attempt is unavailable. No local fallback is permitted. Old Quiz attempt functions remain unmounted code pending Step 06 removal. Attempt still has cross-domain derived writes and multiple lifecycle entry points. Replica fencing and stale-save race safety are not implied by single service ownership.
- L63: **Migration** Owner API/event parity first, then credential narrowing and deployment separation only when justified. Version any future shared package and test local/container packaging.
- L85: 5. Versioned future contracts: HTTP endpoints governed by `contracts/marketplace-api.v1.json` (`/api/v1/marketplace/*`); asynchronous events governed by `contracts/marketplace-events.v1.json` (`marketplace.*.v1`).

## [docs/enterprise-upgrade/20-accessible-media-worklog.md](../enterprise-upgrade/20-accessible-media-worklog.md)

reference or current plan; 106 lines read.

- L33: | `DELETE /media/clips/:id` | Owner-only removal of an unreferenced asset. `pending=true` checks active references when cancelling a replacement. A save in progress or retained reference returns 409. |
- L37: | `POST /quiz/media-validation` | Creator `questions` array and optional `draft` boolean. Runs the shared publish policy. Missing alternatives return 422 with `errors[]` entries containing `path` and `message`. Challenge Service uses this contract. |

## [docs/enterprise-upgrade/21-identity-architecture.md](../enterprise-upgrade/21-identity-architecture.md)

reference or current plan; 31 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/22-authentication-and-sessions.md](../enterprise-upgrade/22-authentication-and-sessions.md)

reference or current plan; 56 lines read.

- L41: New accounts begin in `pending_verification`. Auth sends a verification code through the configured relay and issues only a short-lived, HTTP-only `registrationToken` scoped to the registration verification routes; it is not an access or refresh token and is not accepted by other services. `GET /api/v1/auth/verification-status`, `POST /api/v1/auth/resend-verification`, and `POST /api/v1/auth/verify-email` use that restricted cookie. Successful verification activates the account and exchanges the registration token for a normal session. Password login to a pending account issues only the restricted registration token so users can recover after a refresh or on another device. Expired codes do not delete pending users. Existing accounts and seller email verification continue to use their current session-bound routes.

## [docs/enterprise-upgrade/23-authorization-policy-matrix.md](../enterprise-upgrade/23-authorization-policy-matrix.md)

reference or current plan; 25 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/24-resource-privacy-rules.md](../enterprise-upgrade/24-resource-privacy-rules.md)

reference or current plan; 10 lines read.

- L7: Message previews re-evaluate quiz visibility and comment availability. Invite-only quizzes and challenges in a draft or publishing state cannot be shared through those previews. Notification ownership is independent of access to its referenced content. The list redacts current private or missing quiz details and removed comments. Mark-read returns only the notification identifier and read timestamp. Comment reactions recheck quiz access, and reply notification targets must belong to the referenced thread.

## [docs/enterprise-upgrade/25-service-trust-boundaries.md](../enterprise-upgrade/25-service-trust-boundaries.md)

reference or current plan; 15 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/26-security-threat-model.md](../enterprise-upgrade/26-security-threat-model.md)

reference or current plan; 21 lines read.

- L5: | Severity | Threat and evidence | Implemented control | Remaining risk |

## [docs/enterprise-upgrade/27-security-test-matrix.md](../enterprise-upgrade/27-security-test-matrix.md)

reference or current plan; 19 lines read.

- L9: | `npm run test:security:production` | 1 passed | Production Auth behind the local gateway. Verifies allowed and blocked origins, CORS preflight, Secure and HttpOnly attributes, CSRF rejection, cookie expiry and refresh rate limits at HTTP level |
- L18: Run `npm run test:security` for the focused identity and architecture suites. They cover login by username, cookie attributes and invalid origins, legacy refresh migration, concurrent replay, invalid algorithms and claims, revoked access across five services, passive socket revocation, missing CSRF values, sealed quiz and attempt routes, and current privacy on notification list and mark-read. Separate regression coverage exercises unauthorized thread joins, message mutation, cached discovery restriction, import ownership and the normal quiz lifecycle. Exact route and assertion details are in `tests/integration/identity-security.test.mjs`, `platform-architecture.test.mjs`, `chat-settings.test.mjs` and `accessible-media.test.mjs`.

## [docs/enterprise-upgrade/28-security-migration-plan.md](../enterprise-upgrade/28-security-migration-plan.md)

reference or current plan; 13 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/29-step-03-report.md](../enterprise-upgrade/29-step-03-report.md)

reference or current plan; 33 lines read.

- L22: The [verification matrix](27-security-test-matrix.md) records the passing commands and coverage boundaries. The [threat model](26-security-threat-model.md) rates remaining issues by risk. No production data migration or role updates were run. Step 04 stays at the handoff below.
- L28: 1. Reconcile the duplicated User, Quiz/Challenge, Question and Attempt schemas. Confirm compatible defaults for missing versions and deadlines, authoritative role fields, unique competition attempts, and ownership across legacy aliases.

## [docs/enterprise-upgrade/30-testing-architecture-and-quality-gates.md](../enterprise-upgrade/30-testing-architecture-and-quality-gates.md)

reference or current plan; 95 lines read.

- L39: The isolated `npm run test:integration` pass covered 134 legacy runner checks and 40 Node integration tests. It uses real HTTP services and MongoDB plus generated accounts and test-owned records. The legacy runner includes static and API-style checks; it is not a browser-journey suite. The real challenge API integration verifies answer/result quarantine, creator practice exclusion, deadline finalization, repeat finalization, concurrent starts resolving to one persisted ranked attempt, and idempotent repeat submission. Challenge domain/use-case tests also cover question limits, timer/deadline validation, immutability and ranking. Server-time expiry and score/time tie-breaking have unit coverage; a real multi-process/concurrent leaderboard finalization stress test remains unverified.
- L43: | Domain | Real or production-code coverage | Remaining gap |
- L49: | Messaging | Real HTTP/socket send, retrieval/persistence, membership and settings contracts in `tests/integration/chat-settings.test.mjs` | Browser reconnect and multi-replica delivery are unverified. |
- L57: The final integration Node test process reported 13.4 seconds for its 40 tests; full workflow runtime was not measured. Hosted timing and bottlenecks remain unverified.
- L90: The Step 06 implementation and measured verification are recorded in [the Step 06 report](32-step-06-report.md). Remaining debt includes duplicate Quiz/Question model copies across services, no browser automation, no database-backed reusable question bank, and no multi-process duplicate-generation stress test.

## [docs/enterprise-upgrade/31-step-05-report.md](../enterprise-upgrade/31-step-05-report.md)

reference or current plan; 39 lines read.

- L3: **Status: implemented and locally verified; hosted GitHub Actions run remains unverified.**
- L8: - Added or aligned test scripts for Gateway, Attempt, Parser, Quiz, Social and Media. Added the missing Jest development dependency and lockfile entries for Attempt, Parser and Social.
- L14: - Added [the testing and quality-gate inventory](30-testing-architecture-and-quality-gates.md) with coverage limits, CI behavior and the remaining advisory register.
- L30: ## Remaining work and Step 06 handoff

## [docs/enterprise-upgrade/32-step-06-report.md](../enterprise-upgrade/32-step-06-report.md)

reference or current plan; 49 lines read.

- L18: - Column mapping rejects missing answer mappings, unknown headers, non-array/insufficient option mappings, and reuse of the same column for multiple fields. The Mapping screen provides an immediate answer-column validation message; the API remains authoritative.
- L37: ## Remaining risks and deferred scope
- L42: - Malicious archive/zip-bomb cases, browser-level creator journeys, and a multi-replica import stress test remain unverified. CSV, JSON, and XLSX imports have isolated API lifecycle coverage; legacy XLS is not independently covered.

## [docs/enterprise-upgrade/33-redundancy-audit.md](../enterprise-upgrade/33-redundancy-audit.md)

reference or current plan; 122 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/33-step-06-comprehensive-report.md](../enterprise-upgrade/33-step-06-comprehensive-report.md)

reference or current plan; 144 lines read.

- L115: - **Smart Column Mapping**: Automatically suggests question text, options (A, B, C, D), and answers. Flags missing answer columns and rejects multi-field column re-use.

## [docs/enterprise-upgrade/34-full-project-audit.md](../enterprise-upgrade/34-full-project-audit.md)

reference or current plan; 123 lines read.

- L15: The dependency audit reports five package-level high findings which are currently allowed by dated exceptions: Vite in both clients and SheetJS (`xlsx`) in Attempt, Parser, and Quiz. The Social split is currently a routing/deployment split over shared source and shared MongoDB, rather than independent code or data ownership. Existing reports also document duplicated security/business logic, missing restore rehearsals, and meaningful automated UI/operational test gaps.
- L27: **Impact:** clean CI can fail on missing dependencies, and advisories in these deployable services can go undetected.
- L68: **Evidence:** The existing [`05-security-and-risk-register.md`](05-security-and-risk-register.md) documents that backup restoration and retention are unverified, media remains filesystem-backed, and Messaging uses process-local Socket.IO state, counters, and last-seen data without persisted replay.

## [docs/enterprise-upgrade/35-step-07-challenge-engine-report.md](../enterprise-upgrade/35-step-07-challenge-engine-report.md)

reference or current plan; 139 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/enterprise-upgrade/36-step-08-social-platform-report.md](../enterprise-upgrade/36-step-08-social-platform-report.md)

reference or current plan; 190 lines read.

- L16: - **Bidirectional Blocking & Moderation Reporting**: Complete reciprocal severance of follow relationships, mutual exclusion in algorithmic feed queries, and 403 profile protection when blocked.
- L66: `Block.model.js` defines a compound unique index on `{ blocker: 1, blocked: 1 }` and a secondary query index on `{ blocked: 1, blocker: 1 }`.
- L70: Follow creation is strictly forbidden if `isBlockedBetween(follower, following)` is true, returning `403 Forbidden: Cannot follow a blocked user`.
- L72: `getBlockedUserIds(viewerId)` aggregates all blocked and blocker IDs. Feed queries inject `{ uploader: { $nin: blockedIds } }` into `$and` conditions, ensuring complete mutual invisibility in feed and explore streams.
- L74: When User A is blocked by User B, `getProfile` returns `403 Forbidden: This profile is unavailable` (`isBlockedBy: true`), shielding profile details, activity logs, and hosted content.
- L92: Comment and reply creation verifies that the author is not blocked by the quiz uploader or by the parent comment author.

## [docs/maintenance/ERRORS.md](ERRORS.md)

reference or current plan; 165 lines read.

- L10: | ERR-002 | High | RESOLVED | Missing question-bank management screen | Protected desktop route/sidebar, validated owner-bound client, all-type/media editor, recovery and revision-bound edits/deletion. Sixteen bank UI/client, 92 Quiz and 15 isolated Gateway checks passed. Broader browser gate is ERR-013 |
- L12: | ERR-004 | High | OPEN | Standalone failure recovery and count reconciliation, other unfenced writers, and independent activity and Analytics delivery remain unverified | Quiz Core edit/delete/bank-copy versus transactional Attempt starts have controlled interleaving, duplicate-start and strict outbox rollback evidence. Challenge publication/delete/update and Attempt progress/finalization have scoped transactional evidence. Follow/block/deletion and cleanup count ordering have scoped evidence under ERR-134. Continue remaining writers, legacy version inventory and deployment/standalone acceptance. Preserve immutable history |
- L19: | ERR-011 | Medium | RESOLVED | Ten historical relative code targets were broken after TS renames/Social consolidation | Current target links repaired with explicit historical-date notices; maintenance scan reports zero missing relative targets. Old completion claims retain scoped dates, not current approval |
- L75: | ERR-123 | Completion succeeded after required event persistence failed, leaving completion, quiz totals, activity and events inconsistent | RESOLVED on transactional storage: completion, aggregate/activity and strict deferred outbox staging commit together. Injected ordinary/ranked event failures roll back and retry; concurrent different-attempt completions preserve totals. Final race/source group 41 passed; ranked scores/analytics remain sealed. Standalone multi-record recovery, other writers and untested lifecycle paths remain ERR-004 |
- L95: | ERR-128 | The block list and follow lists could disclose a private account biography through a relationship entry | RESOLVED. Social block reads omit bios. Auth and Social follower/following checks now apply the viewer's policy to each entry and hide blocked and unavailable accounts. Gateway coverage exercises both route families |
- L96: | ERR-129 | Desktop privacy settings had no blocked-account list or unblock action outside individual profiles | RESOLVED in the desktop settings panel. Component tests cover list/load failure recovery, pagination after removing the last row, focus, and cancelling old requests when accounts change |
- L128: | ERR-136 | Medium / RESOLVED for named cases | Theme history/imports and saved reports relied on casts or unvalidated browser storage; blocked storage getters could escape recovery | Shared Zod Admin theme configuration, validated history entries, own-key/metric narrowing, native browser listener types and real shared-component prop declarations replace 52 frontend lint violations. Actual-source tests verify blocked getters/quota feedback, valid history/replay, malformed records and listener cleanup. Broader browser persistence remains open |
- L135: | ERR-138 | Successful session rotation and email confirmation were missing from the account security audit | RESOLVED for explicit and bootstrap refresh and both confirmation routes. Auth coverage checks success counts, replay rejection and restricted fields. Admin coverage checks read permission, expiry and immutability. See [verification](VERIFICATION.md#account-responsibility-matrix-recheck--2026-12-05) |
- L154: | HIST-03 | Gateway traffic blocked by in-memory Auth limiter | Rate-limit/concurrency suite and proxy trust policy |
- L156: | HIST-05 | Feedback missing from Admin target schema | Authenticated feedback regression when modifying reports |
- L157: | HIST-06 | Missing attempts listing route | Integration route/owner/reveal coverage |
- L162: | HIST-11 | Missing SPA rewrites | Direct-link deployment acceptance |

## [docs/maintenance/PAGE_DESIGN.md](PAGE_DESIGN.md)

reference or current plan; 70 lines read.

- L7: The app sidebar owns primary destinations and account actions. It must not repeat the QuizFocus brand row requested for removal. Both sidebars retain independent collapse/resize controls. The secondary sidebar contains only controls relevant to the current page; no universal fallback or Marketplace links on Dashboard. Page content occupies the remaining width, with min-width:0 and correct offsets. Black/orange is the default theme only; all other themes use semantic tokens. Portals share the same theme/session context. No duplicate action grids when the sidebar already owns navigation.
- L32: | `/settings/privacy` | Visibility, discoverability, messaging privacy, blocked accounts, sessions | Auth/Social; owner-scoped block list and unblocking, existing session revocation/policy | List loading/errors/retry, focus recovery after unblocking; relationship/delete races remain open |
- L49: | Login/register/verification/recovery | Session bootstrap and existing verification/recovery workflow | Auth, approved relay/proof; redirects validated | No credential leakage; pending/unavailable relay behavior truthful; no real passwords changed during tests |
- L56: The question-bank management page is deliberately recorded as IN PROGRESS in PROJECT_STATUS.md until routing and executed UI evidence exist. Do not list it as a finished route based on its component files alone.
- L62: Attempt mutation coordination (2026-12-03) changes no player, result, Dashboard, history or standings layout/routes. Autosave and submission keep existing timer/grading/locked-answer/session/license rules. A saved terminal Attempt is not reopened by an old progress/submission request; replay returns its finalized result and active ranked results stay sealed. Version conflicts are controlled 409 responses. Backend interleaving tests do not establish the remaining browser accessibility/motion acceptance.

## [docs/maintenance/PROJECT_STATUS.md](PROJECT_STATUS.md)

reference or current plan; 159 lines read.

- L5: Statuses: VERIFIED SLICE, IN PROGRESS, IMPLEMENTED / ACCEPTANCE OPEN, PLANNED, EXTERNAL GATE, HISTORICAL / RECHECK. Whole programs stay open until every exit gate passes. File counts do not imply completion percentages.
- L10: 2. **CRUD-02 — VERIFIED SLICE:** protected desktop question-bank page, owner-bound runtime client, fourteen-type/media editor, recovery, conflicts and confirmations. Executed evidence is in VERIFICATION.md; full browser mutation/accessibility/theme acceptance remains open, mobile stays deferred.
- L11: 3. **CRUD-03 — IN PROGRESS:** continue the unverified resource matrix; prioritize authoring, attempts, messaging and Marketplace while preserving immutable history/business rules.
- L19: | TS-02 | Backend/frontend/tests | 2026-12-05 inventory counted 586 TS and 515 JS files including tests and tooling. Media, Challenge, Attempt, Auth and Admin compile their source and tests in strict mode. Quiz draft/import handlers, published reads and mutations, work with revision IDs, discovery and seven test suites compile in strict TypeScript | IN PROGRESS. Finish Quiz generation, analytics, leaderboard and legacy attempt code, then Parser and the remaining [migration sequence](../typescript-migration.md) |
- L20: | TS-03 | Enforcement/release | test:ci and production build commands | IN PROGRESS; full lint currently failing; fresh matrix, image execution and hosted CI acceptance |
- L28: | AI-08 | Hardening/deployment | Unit/security/isolated integration suites | IN PROGRESS; distributed load/recovery and production configuration/client acceptance |
- L29: | STUDIO-01 | Analytics phases 1–3 | Contracts/service, outboxes/dedupe, transactional projections/replay/reconciliation | IN PROGRESS; eligibility/retention, audience/commerce histories and container acceptance |
- L30: | STUDIO-02 | Analytics phases 4–6 | Creator reports, retention, search insights, cohorts and test revenue | IN PROGRESS; browser acceptance, referrals/demographic/notification segments and production ledger |
- L33: | SELLER-02 | Phase 2 registration | Encrypted drafts/proofs/review/appeals/notifications | IN PROGRESS; real relay/provider evidence, enforcement appeals, India policy, audit views/browser acceptance |
- L35: | SELLER-04 | Phase 4 listings/source versions | Authoring/moderation/duplicate/archive, purchase terms, private source capture | IN PROGRESS; approved edition attachment, pinned buyer delivery, derived media/retention, upgrades/takedowns/in-flight checkout |
- L36: | SELLER-05 | Phase 5 orders/payments | Test checkout/payment/refund fixtures | IN PROGRESS; user will connect provider later; cart/items/journal/partial refunds/capture-delivery recovery |
- L39: | SELLER-08 | Phase 8 protection | Existing complaints/refunds/disputes | IN PROGRESS; support evidence/deadlines, item policy/escalations |
- L40: | SELLER-09 | Phase 9 admin/analytics | Initial queue/reports | IN PROGRESS; finance authority split, risk/health thresholds and reconciled reports |
- L43: | CORE-02 | Steps 04–06 / models, quality, imports | Partial typed models, quality scripts, import/duplicate checks, dual-sidebar builder & universal import slice | IN PROGRESS; Phase 02.03 builder & 02.04 parser/import UI verified in JSDOM/Jest/Node; model ownership/credential isolation & real-browser acceptance open |
- L44: | CORE-03 | Step 07 / challenge phases 1–8 | Routed ownership, deadline/rank/privacy tests | IN PROGRESS; reconcile legacy roadmap, concurrent start/publish/finalize, private invitations/approvals and rollout |
- L45: | CORE-04 | Step 08 social | Feed/Interactions/Comments split, shared policy, sequential relationship tests | IN PROGRESS; follow/block/delete races, counters/outbox atomicity/frontend acceptance |
- L46: | CHAT-01 | Messaging V2 / Step 09/24 handoff / chat phases 1–7 | Messages/replies/reactions/edit/media/forward/share/thread controls | IN PROGRESS; audit group/membership UI, search/push/moderation, replica coordination; old plan is not accepted wholesale |
- L47: | SEARCH-01 | Quiz-code search phases 1–4 | Historical plan retained | HISTORICAL / RECHECK; actual route/contracts/desktop acceptance; mobile deferred unless requested |
- L49: | CRUD-01 | System-wide resource audit | 82 models / 337 explicit routes discovered; scoped evidence retained | IN PROGRESS; unexecuted rows stay UNVERIFIED |
- L50: | OPS-01 | Deployment/maintenance | Environment examples/Compose/security/test scripts | IN PROGRESS; Docker execution, restore rehearsal, monitoring and hosted CI |
- L59: ## Future scope and sources
- L71: Remaining: ERR-013 browser mutation/keyboard/theme matrix, standalone copy/start/publication races and bulk interruption recovery. Mobile stays deferred. Local recovery is best effort, tab/account scoped; browser history changes rely on recovery. Invalid numeric tokens are local editor state, not guaranteed restored server values. Never portray recovery as a saved question.
- L87: Executed regression evidence: both original races failed before the change, then the combined concurrency/source-release group passed 20 checks. Quiz Core 95 and Attempt 23 unit checks passed; full Gateway desktop compatibility passed 17. Pending/current compilation and lint evidence is recorded in VERIFICATION.md. No visual layout change; page responsibilities and attempt rules stay in PAGE_DESIGN.md.
- L105: Remaining: atomic completion/aggregate/activity/outbox consistency, simultaneous answer/finalize/restart handling, standalone failure/crash recovery, other writers, production rollout and browser acceptance. Page layouts and navigation remain unchanged. Rollback is code-only with a coordinated compatible service build; retain all attempts, snapshots and event rows.
- L115: Remaining: standalone crash/partial-write recovery, legacy version-key inventory, unfenced/other lifecycle writers, full event families, request cancellation/retry budgets, browser acceptance, mixed-version rollout and actual load/stress/production acceptance. CRUD-03, CORE-03 and the full TypeScript migration remain open. Deploy/rollback all relevant Attempt writers together; retain snapshots, outbox records, hidden fences and versions. Page designs and routes are unchanged.
- L129: The [account CRUD matrix](../account-crud-matrix.md) maps all eleven identity resources to their existing entry points. The Auth deletion worker removes both kinds of relationship edges in bounded, resumable batches. Auth and Social apply per-entry privacy on follower and following reads, and Social's own block list omits biographies. Desktop Privacy & Security adds the blocked-account list and unblock action.
- L133: Standalone multi-write interruption recovery, historical deletion backfill, other services' retention, and manual browser acceptance remain open. Rollback uses compatible Auth, Social and desktop code. Pending cleanup records can retain their extra optional block IDs. No migration or production cleanup was run.
- L145: The pending theme/Studio increment is verified against the current checkout. System-theme listeners use native MediaQueryList types while retaining modern change subscriptions and the legacy add/remove fallback. Color parsing removes non-null assertions without changing its existing opaque-color behavior. Shared Button/Badge/Input/ProgressBar prop declarations replace the Admin consumer casts; the shared JSX implementation is not thereby fully migrated or strictly checked.
- L147: Admin JSON import/export now uses the shared versioned Zod configuration schema. Existing preset/default behavior remains, malformed token bags are rejected, and saved history is validated rather than trusted after JSON parsing. Blocked storage getters fail safely and quota failure gets controlled feedback. Studio saved reports narrow actual metric names and retain valid entries while rejecting malformed ones. Routes, palettes, layouts, permission checks and normal save/report behavior are preserved. New actual-source tests are included in test:design-ui, already invoked by the quality workflow.

## [docs/maintenance/ROUTE_INVENTORY.md](ROUTE_INVENTORY.md)

reference or current plan; 81 lines read.

- L7: | `/login` | [apps/desktop-web/src/routes/AppRouter.jsx:124](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L8: | `/verify-email` | [apps/desktop-web/src/routes/AppRouter.jsx:131](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L9: | `/password-recovery` | [apps/desktop-web/src/routes/AppRouter.jsx:132](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L10: | `/register` | [apps/desktop-web/src/routes/AppRouter.jsx:134](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L11: | `/` | [apps/desktop-web/src/routes/AppRouter.jsx:143](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L12: | `/marketplace/stores/:slug` | [apps/desktop-web/src/routes/AppRouter.jsx:144](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L13: | `/explore` | [apps/desktop-web/src/routes/AppRouter.jsx:154](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L14: | `/quizzes` | [apps/desktop-web/src/routes/AppRouter.jsx:155](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L15: | `/marketplace` | [apps/desktop-web/src/routes/AppRouter.jsx:158](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L16: | `/marketplace/:listingId` | [apps/desktop-web/src/routes/AppRouter.jsx:159](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L17: | `/marketplace/library` | [apps/desktop-web/src/routes/AppRouter.jsx:160](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L18: | `/marketplace/seller/register` | [apps/desktop-web/src/routes/AppRouter.jsx:161](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L19: | `/marketplace/seller` | [apps/desktop-web/src/routes/AppRouter.jsx:162](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L20: | `/marketplace/seller/store` | [apps/desktop-web/src/routes/AppRouter.jsx:163](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L21: | `/marketplace/manage/new` | [apps/desktop-web/src/routes/AppRouter.jsx:165](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L22: | `/marketplace/manage/:listingId/edit` | [apps/desktop-web/src/routes/AppRouter.jsx:166](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L23: | `/guide` | [apps/desktop-web/src/routes/AppRouter.jsx:167](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L24: | `/how-it-works` | [apps/desktop-web/src/routes/AppRouter.jsx:168](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L25: | `/create` | [apps/desktop-web/src/routes/AppRouter.jsx:171](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L26: | `/create/upload` | [apps/desktop-web/src/routes/AppRouter.jsx:172](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L27: | `/create/import-pdf` | [apps/desktop-web/src/routes/AppRouter.jsx:173](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L28: | `/create/manual` | [apps/desktop-web/src/routes/AppRouter.jsx:174](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L29: | `/create/quiz` | [apps/desktop-web/src/routes/AppRouter.jsx:175](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L30: | `/create/challenge` | [apps/desktop-web/src/routes/AppRouter.jsx:176](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L31: | `/upload` | [apps/desktop-web/src/routes/AppRouter.jsx:177](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L32: | `/mapping/:uploadId` | [apps/desktop-web/src/routes/AppRouter.jsx:179](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L33: | `/result/:attemptId` | [apps/desktop-web/src/routes/AppRouter.jsx:180](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L34: | `/result/:attemptId/performance` | [apps/desktop-web/src/routes/AppRouter.jsx:181](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L35: | `/result/:attemptId/timeline` | [apps/desktop-web/src/routes/AppRouter.jsx:182](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L36: | `/result/:attemptId/review` | [apps/desktop-web/src/routes/AppRouter.jsx:183](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L37: | `/quiz/:quizId/settings` | [apps/desktop-web/src/routes/AppRouter.jsx:184](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L38: | `/quizzes/:quizId/settings` | [apps/desktop-web/src/routes/AppRouter.jsx:185](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L39: | `/quiz/:quizId/edit` | [apps/desktop-web/src/routes/AppRouter.jsx:186](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L40: | `/quizzes/:quizId/edit` | [apps/desktop-web/src/routes/AppRouter.jsx:187](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L41: | `/quiz/:quizId` | [apps/desktop-web/src/routes/AppRouter.jsx:190](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L42: | `/dashboard` | [apps/desktop-web/src/routes/AppRouter.jsx:193](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L43: | `/question-bank` | [apps/desktop-web/src/routes/AppRouter.jsx:194](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L44: | `/my-quizzes` | [apps/desktop-web/src/routes/AppRouter.jsx:195](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L45: | `/studio` | [apps/desktop-web/src/routes/AppRouter.jsx:196](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L46: | `/analytics` | [apps/desktop-web/src/routes/AppRouter.jsx:197](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L47: | `/attempts` | [apps/desktop-web/src/routes/AppRouter.jsx:198](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L48: | `/challenges` | [apps/desktop-web/src/routes/AppRouter.jsx:201](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L49: | `/challenges/:quizId` | [apps/desktop-web/src/routes/AppRouter.jsx:202](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L50: | `/challenges/:quizId/standings` | [apps/desktop-web/src/routes/AppRouter.jsx:203](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L51: | `/challenges/:quizId/leaderboard` | [apps/desktop-web/src/routes/AppRouter.jsx:204](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L52: | `/challenge/:quizId` | [apps/desktop-web/src/routes/AppRouter.jsx:205](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L53: | `/challenge/:quizId/standings` | [apps/desktop-web/src/routes/AppRouter.jsx:206](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L54: | `/challenge/:quizId/leaderboard` | [apps/desktop-web/src/routes/AppRouter.jsx:207](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L55: | `/challenge` | [apps/desktop-web/src/routes/AppRouter.jsx:208](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L56: | `/competitions` | [apps/desktop-web/src/routes/AppRouter.jsx:209](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L57: | `/competitions/:quizId` | [apps/desktop-web/src/routes/AppRouter.jsx:210](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L58: | `/competitions/:quizId/standings` | [apps/desktop-web/src/routes/AppRouter.jsx:211](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L59: | `/competitions/:quizId/leaderboard` | [apps/desktop-web/src/routes/AppRouter.jsx:212](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L60: | `/competition/:quizId` | [apps/desktop-web/src/routes/AppRouter.jsx:213](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L61: | `/competition/:quizId/standings` | [apps/desktop-web/src/routes/AppRouter.jsx:214](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L62: | `/competition/:quizId/leaderboard` | [apps/desktop-web/src/routes/AppRouter.jsx:215](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L63: | `/settings` | [apps/desktop-web/src/routes/AppRouter.jsx:218](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L64: | `/settings/:tab` | [apps/desktop-web/src/routes/AppRouter.jsx:219](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L65: | `/notifications` | [apps/desktop-web/src/routes/AppRouter.jsx:222](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L66: | `/messages` | [apps/desktop-web/src/routes/AppRouter.jsx:225](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L67: | `/messages/:conversationId` | [apps/desktop-web/src/routes/AppRouter.jsx:226](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L68: | `/profile/:profileId` | [apps/desktop-web/src/routes/AppRouter.jsx:229](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L69: | `/users/:profileId` | [apps/desktop-web/src/routes/AppRouter.jsx:230](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L70: | `/:profileId` | [apps/desktop-web/src/routes/AppRouter.jsx:231](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L71: | `/admin` | [apps/desktop-web/src/routes/AppRouter.jsx:236](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L72: | `/users` | [apps/desktop-web/src/routes/AppRouter.jsx:244](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L73: | `/content` | [apps/desktop-web/src/routes/AppRouter.jsx:245](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L74: | `/marketplace` | [apps/desktop-web/src/routes/AppRouter.jsx:246](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L75: | `/seller-applications` | [apps/desktop-web/src/routes/AppRouter.jsx:247](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L76: | `/reports` | [apps/desktop-web/src/routes/AppRouter.jsx:248](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L77: | `/audit-logs` | [apps/desktop-web/src/routes/AppRouter.jsx:249](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L78: | `/theme-manager` | [apps/desktop-web/src/routes/AppRouter.jsx:250](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L79: | `/system` | [apps/desktop-web/src/routes/AppRouter.jsx:251](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |
- L80: | `/*` | [apps/desktop-web/src/routes/AppRouter.jsx:255](../../apps/desktop-web/src/routes/AppRouter.jsx) | UNVERIFIED unless a named workflow is recorded in VERIFICATION.md |

## [docs/maintenance/RULES.md](RULES.md)

reference or current plan; 15 lines read.

- L5: 3. Each phase needs an outcome, affected modules, security/business invariants, acceptance checks, evidence, remaining gaps and rollback plan. Move IN PROGRESS → IMPLEMENTED / ACCEPTANCE OPEN → VERIFIED SLICE only with executed evidence. External setup stays EXTERNAL GATE. A program closes only when all required gates pass on the same release candidate.
- L10: 8. Record defects in ERRORS.md with stable ID, priority, reproduction/impact, status, owner, fix/next step and evidence. Allowed states: OPEN, IN PROGRESS, FIXED / VERIFICATION OPEN, RESOLVED, ENVIRONMENT GATE. Resolve only with executed regression evidence; retain/reopen history.
- L11: 9. UI uses theme tokens, shared accessible controls and page-specific sidebars. Avoid duplicate navigation/unrelated shortcuts. Preserve loading/empty/error/pending-save/retry/focus/responsive behavior. Personal CSS stays validated color tokens.

## [docs/maintenance/TEST_COMMANDS.md](TEST_COMMANDS.md)

reference or current plan; 106 lines read.

- L94: Question-bank UI only: `npm run test:question-bank:ui`. Included in `verify:ui` and `test:ci`; full named group needs the same isolated stack tools as desktop integration. Mobile stays deferred.

## [docs/maintenance/VERIFICATION.md](VERIFICATION.md)

reference or current plan; 489 lines read.

- L115: | `npm run typecheck` and scoped Auth/Attempt ESLint | Passed | Auth compiles runtime and tests with `allowJs` removed. Remaining mixed packages still have unchecked JavaScript |
- L118: | Disposable administrator CLI smoke test | Passed | A fixture account was promoted by username, promotion by email remained idempotent, an unrelated user retained their role, and a missing account returned exit code 1 |
- L138: | `npm run test:sdk` and `npx -y modern-web-guidance@latest legacy-scan . --json` | 5 SDK tests passed, repeat scan found one match | SDK watchdog stays referenced so a custom provider or fetcher with no pending I/O can still time out. The static scan covers a subset of the guidance catalog |
- L171: | `npm run maintenance:update`; `npm run maintenance:check` | Passed: 100 source docs, 33 phase IDs, zero missing relative targets | Route and document inventories synchronized; current hub links and named commands resolve; does not certify implementation |
- L172: | `npm run audit:crud` | 82 models / 337 explicit routes inventoried | Scoped source-library membership row added; unexecuted rows remain UNVERIFIED |
- L179: ## Remaining verification gates
- L181: Browser shared-card/removal acceptance remains broader than component coverage. Actual FPS/INP traces, distributed load/stress/long soak, remote AI clients/providers, production images/hosted CI and the full CRUD matrix remain OPEN. Do not treat listed future commands as already executed.
- L185: Environment: same Windows checkout, Node/npm and installed MongoDB 9 with repository FFmpeg/FFprobe/ClamAV tools. Integration used a fresh isolated local database/ports, disposable accounts and actual Gateway/Auth/Quiz/Media services. The runner cleaned up its own temporary stack. No real messages, legal approvals, payment providers or user bank records were changed. Mobile design remains deferred.
- L205: Final maintenance gates for this increment: `audit:crud` retained 82 models / 337 explicit routes; `types:inventory` reports 365 TS / 676 JS including tests/tooling; `maintenance:update` and `maintenance:check` passed with 100 source Markdown documents, 72 literal desktop routes, 33 phase IDs and zero missing relative targets. Inventory signals are not implementation statuses.
- L226: `npm run verify:authoring` now builds/tests contracts, then runs the three authoring suites sequentially and stops on failure. Its constituent commands above were executed separately; a plan listing alone is not evidence of a grouped run. New CRUD evidence is scoped to ordinary quiz-edit input recovery, with UI UNVERIFIED and create/delete N/A.
- L273: Final maintenance checks for this increment: `maintenance:update` and `maintenance:check` passed (100 documents, 72 literal routes, 33 phase IDs, zero missing relative targets). `git diff --check` passed. Documentation extraction remains a review aid and does not close unfinished phases.
- L293: Final checks for the creatorless increment: whitespace passed; maintenance update/check passed with 100 documents, 72 literal routes, 33 phase IDs and zero missing relative targets. Generated document/CRUD inventories were refreshed; unfinished phases remain open.
- L302: | Same command after first change | 38 passed | New authorized Attempt fence/retryable callback, terminal guards, versioned saves, response after commit and strict deferred completion events. `.runtime/attempt-finalization-after.log` |
- L313: On transactional Quiz storage, finalization, aggregate, local activity/counter and required completion/ranked outbox writes share the transaction. Retry reloads terminal state; HTTP success follows commit. Explicit restart advances the existing version, and optimistic concurrency rejects a stale versioned document save outside a transaction. That last test uses a normal unwrapped model save against the test replica; it does not establish full standalone HTTP/crash recovery. Standalone cross-record events remain best effort. No fake creator, event-schema relaxation, grading/timer/reveal change, new route or visual redesign. ERR-122/123 close only these named cases; other writers/lifecycle events, legacy missing versions, request budgets, browser/load/production rollout remain open under ERR-004 and related gates.
- L315: Final maintenance checks for this increment: whitespace passed; update/check passed with 100 documents, 72 literal routes, 33 phase IDs and zero missing relative targets. Current generated inventories were refreshed; no unfinished phase was marked complete.
- L331: | `npm run lint:types -- --format json --output-file .runtime/analytics-projection-lint.json` | FAILED: 251 errors in six existing files | Down from 275; aggregation's 24 violations removed. Remaining: systemThemeListener 5, contrast 15, AdminThemeManager 27, Studio 5, Marketplace commerce 98/listing routes 101. Full release lint/CI remain open |
- L336: Final maintenance checks for this increment passed: whitespace; refreshed document/route/CRUD inventory; maintenance update/check across 100 documents, 72 literal routes and 33 phase IDs, with zero missing relative targets. Unfinished programs remain open.
- L398: The main Quiz controller, import parsers, remaining attempt helpers and unmigrated tests keep the Quiz package in a mixed source configuration. The checks exercised existing storage names, route aliases, permission checks and immutable release records within the stated fixture scopes.
- L412: File-based generation, published quiz mutations and reads, legacy attempt helpers, Parser and the remaining Quiz tests still contain JavaScript. Rollback should restore the former controller and routes together while keeping existing MongoDB documents and revisions.
- L426: | `npx modern-web-guidance@latest legacy-scan . --json` | 978 files, 1 match | The SDK retains its deadline timer so a pending request can time out even when Node has no other work. `.runtime/account-crud-legacy-scan-final.json` |
- L439: | Previously completed focused theme/Studio run and contracts, re-read from their logs | Nine and 64 passed | Historical pending results confirmed from `.runtime/theme-type-boundaries-final.log` and `.runtime/theme-type-contracts.log`; fresh current runs below supersede them |
- L467: | `git diff --check`; `npm run maintenance:update`; `npm run maintenance:check` | Passed | 102 Markdown documents, 74 literal routes, 33 phase IDs and zero missing relative targets. `.runtime/theme-contrast-whitespace.log`, `.runtime/theme-contrast-maintenance-update.log`, `.runtime/theme-contrast-maintenance-check.log` |
- L486: The baseline Gateway run reproduced the missing challenge publisher. An expanded run reproduced the revision history stack overflow caused by a Mongoose ObjectId's self-returning `_id`. Both regressions passed after the fixes. See `.runtime/quiz-published-ts-before.log` and `.runtime/quiz-published-ts-drafts.log` for the failing runs. No Node deprecation warning appeared in the captured output.

## [docs/marketplace-creator-routes.md](../marketplace-creator-routes.md)

reference or current plan; 52 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/marketplace-flow-status.md](../marketplace-flow-status.md)

reference or current plan; 172 lines read.

- L11: | Flow | Status | Evidence and remaining work |
- L16: | 4. Buyer discovery and access | Complete locally; deployment checks pending | Buyer journey, protected workbook/PDF/JSON/quiz opening, runtime contracts, acquisition races, library persistence, and server-verified payment recovery pass. Actual Stripe settlement and container execution remain unverified; unavailable payments stay unavailable. |
- L30: | Remaining blockers | None for navigation. |
- L46: | Remaining blockers | None for creation. ClamAV 1.4.6 and official main/daily/bytecode signatures are configured locally. Paid provider checkout and the Admin Control Center interface are covered by their later flows. |
- L57: | Issues fixed | The editor previously resent unchanged price/content/license fields and blocked otherwise valid edits to licensed listings. It now sends only changed fields. Version tokens reject stale edits and actions with 409; simultaneous writes use the existing Mongoose optimistic lock. Revision snapshots retain contents, license, preview and presentation details. Saving the lifecycle state before its snapshot avoids orphan revisions; retry or administrator review repairs interrupted snapshot writes. Audit writes use deterministic IDs so replay does not duplicate transitions. |
- L63: | Remaining blockers | None for this flow. Payment-provider production readiness and administrative takedowns are verified in later flows. |
- L70: Audit findings: discovery/details/limited previews/free claims, entitlement-protected files and quizzes, order verification, signed Stripe sandbox webhooks, refund/dispute handling, and library routes already exist. The existing commerce tests use a local Stripe HTTP test fixture, not real Stripe settlement. A missing payment configuration remains explicitly unavailable. A production payment deployment has not been verified.
- L88: | Remaining dependencies | Actual Stripe settlement and production credentials remain operator-dependent. Current Stripe protocol tests use the existing local HTTP fixture, not real settlement; absent Stripe configuration stays unavailable. Docker engine is stopped on this machine: container images have not been built or run. Container definitions now include compiled shared contracts and retain the existing storage volume. These are deployment verification items, not simulated successes. |
- L89: | Flow status | Complete for the implemented buyer flow and locally verified sandbox protocol. Production payment/container deployment remains unverified. |
- L97: | Listing review | Implemented for the submitted-revision journey. `/admin/marketplace` offers pending listings with metadata/public samples, versioned approve/reject/request-verification, notes, errors and refresh. Request-verification returns the listing to its existing private draft state; the creator opens the private notification, supplies a bounded private response and resubmits. Reviewers see that response; public responses never contain it. |
- L99: | Reports and appeals | Implemented in the existing Admin `ModerationReport` collection. Signed-in users report an accessible listing; current ownership is rechecked for every creator appeal. Open duplicates reuse a case; atomic per-account hourly reservations bound new reports/direct appeals. Reviewers investigate, dismiss or record a verified Marketplace restriction. One pending appeal per case and bounded retained history prevent overwrite. Acceptance requires actual reinstatement; report permission never grants restriction authority. Direct administrative restrictions are appealable even without a community complaint. Creator responses exclude reporter/reviewer identity and internal history. |
- L102: | Audit and notifications | Implemented. Listing/profile decisions use atomic pending receipts, deterministic Marketplace audits and the existing outbox. Case history appends in the same save as each case/appeal transition. The Control Center audit page selects platform, Marketplace listing/organization or case history sources, with private bounded responses and view_audit_logs authorization. No audit database is duplicated. Case outcomes persist a retryable notice before handoff; Marketplace requires a matching persisted Admin notice proof for new event IDs, including global admins. Existing queued IDs replay safely; conflicting bodies fail. Social delivery preserves read state and hides reviewer identity. |
- L108: | Authorization tests | 104 Marketplace tests and four Admin tests pass with zero skips. They cover scope separation, bad authority responses, stale/concurrent decisions, source/commerce retention, missing or mismatched case proofs even for global admins, failed notification acknowledgement recovery, and 20 simultaneous quota requests permitting exactly ten. Real-service journeys verify current roles/sessions, private DTOs, complaint deduplication, investigation, takedown, rejected/reopened/accepted appeals, direct restriction appeals and normalized audit sources. |
- L110: | Contracts/configuration | 35 shared contract tests and generated-schema drift checks pass. Selected TypeScript lint, 22 architecture/client/Gateway regressions, eight launcher/Social layout checks and Compose validation pass. Admin and Marketplace use fixed service origins and existing current sessions for delegated requests; no sessions are stored in case/outbox documents. The independent notification signing key remains limited to Marketplace and Social Feed. Admin's Docker build now includes compiled shared contracts; container execution and actual Stripe settlement remain unverified. |
- L113: The final real-scanner creator/buyer, scoped moderation and case/appeal journeys passed together on 23 November 2026 (three tests, zero skips), including the persisted-notice-proof hardening. An earlier run passed moderation but stopped on MALWARE_SCAN_UNAVAILABLE for a malformed-file fixture; upload access correctly remained blocked. Direct ClamAV scanning of that harmless fixture completed in 11.02 seconds with exit 0. After stopping the owned browser-test preview, the complete repeat passed with no scanner bypass, weakened assertion or production timeout change. The local Media suite previously passed 38 tests, including in-flight takedown during parsing. A command initially run from the repository root failed to load Media's service-local environment; rerunning from its documented service directory passed.
- L119: Flow 5 is complete for the supported local application flow. Manual organizational verification remains an operator decision. Real Stripe settlement and container deployment are still unverified dependencies from Flow 4; no provider or infrastructure success is simulated. Continue with Flow 6 and the final cross-flow verification.
- L123: Desktop sharing and Marketplace corrective verification on 23 November 2026 is recorded in [sharing-marketplace-fixes.md](sharing-marketplace-fixes.md): 64 UI tests, 110 backend tests, desktop build/type check and a real-service social journey pass. This also fixes refund/dispute races and recovery after interrupted license storage. The earlier final scanner-backed run in `.runtime/marketplace-flow6-full-integration-final.log` passed all four journeys with zero skips. The user's latest instruction excludes further mobile work; no new mobile implementation or verification was performed for these corrections. Production settlement/container verification remains explicitly unverified.
- L129: | Commerce | Verified order transitions atomically append buyer and seller receipts in the existing order document. Payment, full refund, dispute, dispute resolution and reversal use server/provider-verified state, never browser flags. Concurrent and replayed payment/refund callbacks stage one event per recipient per transition. Current notifications explicitly describe sandbox orders. Actual Stripe settlement is unverified. |
- L144: | Remaining deployment checks | Actual Stripe settlement and container execution remain unverified external deployment items. No provider success is simulated in application code; missing checkout configuration is explicitly unavailable. The user's latest instruction excludes further mobile work. |
- L160: | Flow 4: free claims, verified checkout/orders, refunds and library | Real buyer/social journeys verify claim deduplication and signed provider-protocol payment/refund verification. Client flags and shared URLs grant no access. The 110-test backend suite includes six real-Mongo dispute/fulfillment regressions; replay cannot restore refunded, expired or administratively revoked licenses. Missing checkout configuration is explicitly unavailable. |

## [docs/marketplace-phases-4-6.md](../marketplace-phases-4-6.md)

reference or current plan; 73 lines read.

- L9: Install ClamAV with current signatures on the parser host and ensure `clamscan` is on `PATH`, or set `CLAMSCAN_PATH` in `services/parser-service/.env`. The Docker parser image installs ClamAV and updates signatures before starting. A missing or failed scanner leaves an asset in `failed`, never `ready`. For separate deployments, mount the media asset storage read-only into the parser and set `MEDIA_EDUCATIONAL_STORAGE_PATH` to the same absolute storage root used by the media service. The local default is `../media-service/media-storage` from the parser service directory.
- L23: Review decisions persist an event receipt atomically with listing/profile state. The existing worker repairs deterministic revision/audit records, enqueues the event and clears the receipt only after durable handoff. Delivery uses a short-lived service token bound to issuer, audience, scope and body hash, rejects redirects and requires a bounded successful acknowledgement. Event IDs and payload fingerprints prevent duplicate or conflicting notifications; lost acknowledgements do not reset read status. Creator notifications hide reviewer identity and use fixed owned-listing links. A missing/invalid key or unavailable receiver leaves delivery pending; it never fabricates successful delivery. Keep the key, tokens, private evidence and event bodies out of application logs.
- L48: The Marketplace Control Center's Complaints and appeals queue requires manage_reports. Investigation/dismissal and recording a real restriction require a case version and decision notes. Listing restrictions remain a distinct restrict_content action. A creator opens the owned listing from a private notification or My Listings, reads completed moderation cases and submits a private appeal. Every read/write rechecks ownership through Marketplace; reporter/reviewer identities and internal case history are excluded from creator responses. Only one appeal may be pending per case, with up to ten retained appeals. A direct administrative restriction can create an appeal case without a community report. Appeal acceptance checks that an authorized reviewer already reinstated the listing; rejecting an appeal checks the restriction still exists. Neither reporting nor an appeal grants content access.
- L50: Case state and append-only history commit together using the report's optimistic version. Resolution/appeal outcomes also persist a notice ID and payload. Admin hands that receipt to Marketplace using the current caller's session, never a stored credential. Marketplace verifies the persisted pending notice at the fixed Admin notice-proof endpoint before staging a new event ID. A manage_reports flag alone cannot invent case notifications. Existing queued IDs acknowledge identical retries and reject conflicting payloads. If handoff fails, the saved case explicitly shows notificationPending and offers Retry creator notification even after it leaves the active status filter. The existing Marketplace worker handles delivery after handoff. Reviewers must retry any remaining Admin handoff receipts after an outage; the UI does not claim delivery succeeded.

## [docs/marketplace-phases-7-9.md](../marketplace-phases-7-9.md)

reference or current plan; 36 lines read.

- L7: Published listing details return bounded content metadata and previews. PDF preview pages show generic text unless the creator enters up to three public page excerpts for a referenced PDF; excerpts are limited and reviewed with the listing. Spreadsheet samples omit answer and grading columns; MCQ samples include at most three questions without answers or explanations. The responsive viewer supports page navigation and zoom with native buttons, status text, and a semantic table for sheets. Authorized viewers can open a source PDF through a short-lived media grant, and MCQ links open the existing quiz runner. The browser displays free claim, active, revoked, expired, pending payment, and paid checkout states.
- L29: The payment adapter is isolated in `services/marketplace-service/src/services/stripe.adapter.ts`; commerce routes own orders, webhooks, and financial audit records. A five-minute recovery task rechecks older open test sessions with Stripe and repairs paid or expired orders. It also retrieves pending refunds. If a refund response was lost before its ID was saved, recovery lists refunds for the PaymentIntent and matches the persisted order and attempt metadata before retrying the same idempotent request. A `charge.refunded` event alone does not revoke access while the provider refund is pending; the service checks provider-confirmed successful refund amounts. A failed refund restores the completed order without revoking access. An admin-only reconciliation endpoint can inspect one order. The current financial reports show completed sales by currency and the latest 100 order records; they are not accounting exports. Refund API behavior follows Stripe's [refund object](https://docs.stripe.com/api/refunds/object), [retrieve](https://docs.stripe.com/api/refunds/retrieve), and [list](https://docs.stripe.com/api/refunds/list) contracts.
- L35: The project currently has no Stripe test credentials or Connect test account, so provider-backed verification is blocked. Before a production release, configure provider-approved live payments separately, complete legal and tax review, test real sandbox checkout/webhooks/refunds/payouts, add operational alerts and reconciliation monitoring, and run the complete marketplace end-to-end and accessibility checks in the deployment environment. Keep the live-key rejection until those gates pass.

## [docs/marketplace-sample-library.md](../marketplace-sample-library.md)

reference or current plan; 56 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/marketplace-system-design.md](../marketplace-system-design.md)

reference or current plan; 66 lines read.

- L3: Status: Implementation in progress. Phases 1–9 have local code and tests; provider-backed sandbox verification and phases 10–12 remain open. This document describes observed repository behavior, not a production approval.
- L45: 4. Refund and dispute events adjust order and entitlement state. A refund affects only the entitlement linked to its order, and paid event replay cannot undo a deliberate revocation. Duplicate events use unique IDs and conditional transitions. A five-minute recovery task queries older open sessions and pending refunds, including refunds whose creation response was lost; an admin can reconcile an individual order. Buyer receipts and seller financial summaries are authenticated.
- L51: Entitlements can be active, expired, or revoked. License flags separately control viewing, downloading, and reuse. A listing's content, price, currency, and license cannot be changed after an entitlement exists. Paid order states include pending, processing, open checkout, completed, failed, cancelled, refund pending, refunded, disputed, and chargeback. Financial values are stored as integer minor units and grouped by currency.

## [docs/navigation-theme-refresh.md](../navigation-theme-refresh.md)

reference or current plan; 32 lines read.

- L15: | Theme transition defect | Browser contrast checks reproduced old pale text remaining temporarily on newly light surfaces because of legacy color transitions. Palette changes now suppress those transitions for two frames, while preserving transform/opacity interactions. Rapid switches cancel an older pending release. Form state is retained, and System follows actual OS preference changes. |

## [docs/personal-theme-css.md](../personal-theme-css.md)

reference or current plan; 17 lines read.

- L3: Open Settings → Appearance & Accessibility → Your theme CSS. Upload a `.css` file (maximum 32 KB). Loading does not apply changes; Save CSS applies supported color overrides and queues the existing account preference save. Cancel discards the unsaved upload. Remove personal CSS restores the selected base theme. Detailed examples and restrictions live in Settings → Help & About → Upload your own theme. The preferences status reports pending/failed saves and offers retry; local account caching is not proof of server acknowledgment.
- L16: Persistence reuses authenticated PATCH `/api/v1/auth/me` with `{ preferences: { personalThemeCss } }`. GET `/api/v1/auth/me` returns the current account's saved preference. An empty string removes the overrides. Auth performs the same shared runtime validation as the browser. Existing session, ownership and CSRF checks remain in force. Pending file reads are invalidated when the account changes.

## [docs/profile-account-api.md](../profile-account-api.md)

reference or current plan; 54 lines read.

- L19: Contracts: `contracts/v1/profile.ts`. Existing response envelopes are preserved. Unknown profile keys, malformed nested data, invalid/future birth dates, contradictory privacy flags and non-HTTP(S)/credential-bearing social links return 400. Empty optional profile fields can be cleared. Usernames remain immutable; changing email/password retains existing password-confirmation and session rules. Unchanged legacy image strings can be resubmitted; replacing one requires a verified Media reference.
- L23: Upload through the existing Media image upload route using multipart field `image` and purpose `profile-avatar` or `profile-banner`. Auth passes the current user's token to `POST /api/v1/media/profile-images/validate-reference`. This is an authenticated validation endpoint, not a service credential or bypass. Media alone reads its persistence model, verifying asset ID, owner, purpose, image kind, sanitized flag, ready status and absence of deletion. Missing/foreign/unready assets receive the same not-found response.
- L29: Set `MEDIA_SERVICE_URL` to the trusted Media service origin in production. Existing Compose sets `http://media-service:5007`; the local service launcher supplies the configured port. Local development has a loopback fallback. Production has no fallback and fails closed if configuration is missing.
- L31: Set `SOCIAL_FEED_SERVICE_URL` to the trusted Social Feed origin (`http://social-feed-service:5010` in Compose). Deploy the shared contracts and Social Feed's protected `GET /api/v1/social/users/:username/access` route before the updated Auth service. Auth forwards the same single session credential it authenticated, as a Bearer token, and never forwards cookies, caller-selected URLs or identity headers. The response binds the authenticated actor and target IDs. Redirects are forbidden, calls time out after five seconds, and responses are capped at 64 KiB and runtime-validated. Follow responses are reduced to the public profile contract. Missing/unavailable policy service fails closed with 503; inconsistent responses return 502. Existing downstream authorization denials retain their status.
- L35: Auth and Social follower and following lists also apply privacy to each listed account. They omit blocked and unavailable accounts from the page and clear private bios unless the viewer has access. Pagination totals describe the underlying follow edges, so filtered pages may contain fewer entries. Personalized lists use `Cache-Control: private, no-store`.
- L43: Contracts and Auth compile in the build stage. The final image contains compiled output, contract/runtime dependencies and pruned production dependencies; it starts Node directly. Compose uses the root build context. Native build/type checks and Compose configuration validation passed. An actual container build/run remains unverified because the Docker engine was not running in the verification environment.
- L45: ## UI behavior and remaining limits
- L51: Deletion remains PARTIAL pending concurrent follow/unfollow acceptance, cross-service retention and remaining UI coverage. It is not a complete cross-service erasure workflow; quizzes, comments, immutable attempts and financial history retain existing ownership/retention semantics. Existing already-deleted accounts without a task are not silently migrated by this change.

## [docs/question-bank-api.md](../question-bank-api.md)

reference or current plan; 60 lines read.

- L27: Send the version returned by GET in PUT, for example `{ "version": 3, "explanation": "Revised explanation" }`. A stale expected version returns 409. Every write also compares the loaded version atomically, so overlapping writes cannot silently replace each other. Existing callers may omit the version; this preserves compatibility but does not detect a client that edits an already-stale form after another edit has completed. New clients must supply it. Legacy missing-version records advance to version 2 on their first accepted edit.
- L43: Transactional deployments reuse the existing authoring boundary. Standalone simultaneous quiz-copy/start/publication transitions, failure rollback and all derived caches remain separate acceptance work. The desktop management slice below is implemented with component/API acceptance. Whole-browser mutation/accessibility/theme acceptance remains open; mobile stays deferred. See [audit matrix](crud-audit/matrix.md) for exact scope and remaining work.
- L55: DELETE optionally accepts `{ "version": 3 }`; stale owned records return 409, missing/foreign records 404, malformed versions 400. Older callers may omit it; new desktop callers always send it. Clearing an expected answer explicitly sends null because omitted update fields preserve existing values. Deletion does not delete quiz copies or media bytes.
- L59: Commands: `npm run test:question-bank:ui` for focused behavior; `npm run verify:question-bank` for contracts, bank/media UI, Quiz Core and disposable Gateway integration. See [test setup](maintenance/TEST_COMMANDS.md) and [executed evidence](maintenance/VERIFICATION.md). Sixteen bank, four media, 92 Quiz, 62 contracts and 15 Gateway checks passed. Live browser was read-only; ERR-013 tracks the remaining browser matrix.

## [docs/quizfocus-studio-status.md](../quizfocus-studio-status.md)

reference or current plan; 124 lines read.

- L3: | Roadmap phase | In the repository | Remaining |
- L26: This automatic startup applies only to the exact default development connection. Production and custom connections remain operator-managed. Alternatively, start `docker compose up -d analytics-mongo` or point `ANALYTICS_MONGO_URI` at an existing transactional database. An incompatible server already occupying port 27018 is reported without changing it. A missing MongoDB executable produces a startup error with setup instructions instead of launching Analytics against an unavailable database.
- L34: After building the Analytics service, set `ANALYTICS_RECONCILE_MONGO_URI` to a read-only connection and run `npm --prefix services/analytics-service run reconcile`. The command reports missing events, missing receipts, differing metadata, and legacy receipts. It exits with status 2 for inconsistencies and status 1 if the check cannot run. It leaves data intact. Legacy records with missing counterparts require reconciliation before replay. A matching receipt alone cannot prove that all of its legacy metrics were written.
- L46: | `ANALYTICS_BACKFILL_COMPARE_URI` | Optional read-only Analytics connection. Compares quiz and creator counts by UTC day and shows missing and extra projection rows. |
- L51: Events use stored start, restart, and completion timestamps. Each event counts on its own UTC day. The backfill includes guest and practice activity in quiz counts and excludes practice from ranked challenge counts. It omits learner identities and answer content. Sealed quiz results and ranked challenge submissions contribute counts only. Missing timestamps, missing quizzes, and malformed records are reported. Older abandoned attempts without a recorded restart timestamp cannot be dated. Challenge publication timing, question-level activity, audience history, and commerce remain outside this reconstruction. Run against a read-only snapshot or during a quiet period if the source uses standalone MongoDB. Compare the reported source digest between the dry run and write run to detect source changes.
- L57: The reported “Downstream service unavailable” state followed an unavailable local Analytics dependency. The local replica and service are healthy again. Startup now includes the dedicated database, and temporary 502/503/504 failures show a readable explanation with **Try again** while retaining the selected filters. Local producer credentials were also missing: separate random credentials are now configured in the ignored Analytics `.env` and passed through the existing launcher to Attempt, Challenge, Marketplace, Quiz, and Social. Only those six services were restarted to apply the configuration. Credentials are not included in source control or logs. Report data continues to require a valid active session and the canonical response schema; unavailable or malformed data is never replaced with demo metrics.
- L69: Device values are `desktop`, `phone`, `tablet`, and `unknown`. Audience values are `signed-in`, `guest`, and `unknown`. Both filters default to `all`. Device categories are estimates from the browser request that produced each attempt event. A learner may start on one device and complete on another. Analytics records the category only. Live events with a verified user ID count as signed-in, and live events with an explicit null user ID count as guest. A missing classification, including in reconstructed records, is unclassified. Filtered comparisons and CSV exports cover attempts. Impressions and Explore opens are outside the segmented CSV because those events lack matching device and audience information.
- L73: Traffic-source values are `explore`, `search`, `unattributed`, and `all` (default). A recorded Explore open or signed-in public quiz search result open can generate a signed, viewer- and quiz-bound attribution grant for 10 minutes. The search grant uses the result IDs. Raw search terms stay outside attribution. Desktop sends the grant when starting a quiz from that navigation. Attempt validates it and records only the source, which follows the attempt through completion. Missing or invalid grants, other entry paths, and older attempts count as unattributed. Explore reports show impressions, card opens, and the duration of timed completions tied to supported navigation. Each stage uses its own event date. Starts and completions are attempt counts, and multiple attempts can follow a card open. Search and unattributed exports omit Explore counts.
- L81: Question retention is available in Engagement for an individual regular quiz. The authenticated API is `GET /api/v1/analytics/studio/retention?contentId=...&from=YYYY-MM-DD&to=YYYY-MM-DD`. It accepts the same `device`, `audience`, `follower`, and `source` filters as the Studio report. Analytics forwards the session to `ATTEMPT_SERVICE_URL`. Attempt verifies quiz ownership and returns only aggregate counts from stored progress timestamps. The device filter uses the recorded start device. Older attempts with no stored device belong to the unclassified cohort. Attempts belong to the period when they started. Completion and question activity count only up to the selected UTC end date, or the present time for a period ending today. Each position uses the number of attempts that included it, in their displayed order. Studio compares with the same quiz by default. Creators can select another quiz they own for the comparison period. Both sides use the same segmentation filters and compare by displayed position. The last recorded position in unsubmitted attempts can include learners still in progress. A missing timeline or unsynced offline progress cannot establish which questions a learner reached.
- L87: Quiz answer accuracy in Overview, Advanced, and the daily CSV uses correct answers divided by graded answers in recorded regular quiz completions. Daily rows use completion dates and respect the report filters. The question difficulty table in Engagement uses the quiz's start cohort and counts finalized grades through the reporting cutoff. It groups by saved question so shuffled presentations keep their grades together, and lists questions by lowest correct-answer rate first. Both reports exclude skipped answers and missing grades. They return aggregate counts and the question table includes short excerpts from the creator's prompts. Learner answers, identities, and challenge grades stay outside these reports. A selection with zero graded answers has no accuracy percentage.
- L93: Until the actual challenge deadline, Studio returns participation counts only. After it, the owner sees aggregate score and duration distributions, late submissions, and the share of selected joins who submitted by the deadline. Score and duration statistics apply to the selected submission dates and use only submissions with recorded values. Final results link to the existing official standings, which apply their own access and identity rules. A missing deadline keeps results sealed. Studio never returns individual ranked attempts or answers. The detail uses date filters for the whole challenge.
- L99: Marketplace conversion uses `GET /api/v1/analytics/studio/conversion?from=YYYY-MM-DD&to=YYYY-MM-DD` and the same UTC range rules. Published listing details count one visit per authenticated non-owner and listing per day. Guests, prefetch requests, and owner visits are excluded. Desktop previews count when the limited-preview heading enters the viewport and the visit was served preview content. Visit records use a listing-specific pseudonym and expire after 400 days. Marketplace links a new claim or order to the latest eligible visit at creation. A free claim or verified Stripe sandbox payment within seven days of that visit counts once toward conversion, on the visit date. Pending checkouts and visits outside the attribution window do not convert. Later refunds are shown in earnings and leave the original conversion intact. Daily and total rows span all the signed-in seller's tracked listings. The listing table shows up to 25 by visit count. Reports contain aggregate counts and seller-owned listing labels without buyer identities or payment reference data. Preexisting activity without visit links stays outside conversion.
- L113: Creator-scoped Attempt events still require the canonical creator ObjectId. Legacy guest-source quizzes may have no uploader, and retained Attempts may outlive a removed source. Starts/restarts and both submission aliases now omit creator-scoped events when the source has no valid creator; they do not invent ownership or publish malformed events. Snapshot scoring and participant/guest-session access remain unchanged. Owned completion/replay retains one canonical event per tested alias. The historical rebuild already skips malformed/missing quiz/creator rows. This is compatibility evidence, not acceptance of complete lifecycle event atomicity, simultaneous finalization or production ledger recovery; see maintenance/VERIFICATION.md.
- L117: Attempt submission aliases now await required completion/ranked-submission outbox persistence in the same retryable transaction as finalization, Quiz totals and local activity writes. The existing worker delivers committed rows. Controlled tests cover duplicate submissions, stale progress/restart conflicts, rollback of either required ranked event, and shared totals for different attempts. Active ranked responses remain sealed. This is scoped producer evidence, not complete event-family/standalone/production reconciliation acceptance; older duplicate or missing records are retained for the existing reconciliation process.

## [docs/service-memory-audit.md](../service-memory-audit.md)

reference or current plan; 139 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [docs/sharing-marketplace-fixes.md](../sharing-marketplace-fixes.md)

reference or current plan; 29 lines read.

- L10: | Optional preview outages hid a valid license. | Temporary preview failure preserves verified access and offers retry; authentication, permission or missing-resource failures still clear access. Preview/recommendation loading no longer blocks available content. |
- L11: | Listing service outages were mislabeled as missing listings. | Only HTTP 404 is presented as not found. Other failures retain an explicit error and retry control. |
- L14: | Interrupted license storage after verified payment could leave a completed order without access until another callback. | Verified completion atomically marks pending fulfillment on the existing order. Indexed, bounded reconciliation retries those records through the existing provider verification and grant logic. The marker clears after grant/state cleanup succeeds; unmarked historical orders are never inferred as grants. Sale count and payment audit occur on the winning completion before license storage. |
- L28: Fulfillment recovery is intentionally restricted to explicitly marked verified completions. Legacy completed orders with missing licenses require existing buyer/admin reconciliation. Financial counters/audits remain separate writes under the existing architecture; this change does not claim transactions across those documents.

## [docs/social-service-consolidation.md](../social-service-consolidation.md)

reference or current plan; 30 lines read.

- L11: The gateway's copied Mongoose models and generic utilities were also removed after a source and test import search found no callers. The Parser service's copied quiz generation, attempt tracking, scoring, and timer tree was removed; its active parsing and upload code remains. Cross-service copies that are still imported by their owners were left in place pending behavioral parity tests.
- L13: A route-rooted import walk found three unreferenced Social core modules (old rate limiting, security, and cache helpers), which were removed. The split service manifests now depend only on their direct Express router import; the shared package owns the controller and middleware dependencies. A cross-service session-token parity test covers signed identities, hostile claims, token versions, and revoked or expired sessions before any future extraction of that live security policy.
- L15: The same runtime import walk and a repository-wide caller search found another 65 unused copied source files in Auth, Messaging, Parser, Attempt, and Quiz. They were removed without touching those services' live routes, service-owned projections, or tests that import a module directly. Exact duplicate source groups across `services/*/src` fell from 64 to 47. Remaining groups include live session validation, parsing and scoring helpers, and intentional local database projections; byte equality alone is not evidence that those owners can be merged safely.
- L21: On 2026-11-18, the repository typecheck, `npm run test:services`, both web builds, and `docker compose config --quiet` passed. After adding the live HTTP routing test, `npm run test:unit` passed 58 tests with one local MongoDB lifecycle test skipped; the Social core and three split service tests passed separately. Live Compose and disposable-stack checks were unavailable because the Docker engine was not running and `mongod` was not on PATH. Automatic approval review rejected recursive removal of the retired service's remaining ignored `node_modules` directory; the tracked service implementation and runtime wiring are removed.
- L23: The full `npm run test:services` suite passed again after correcting the root README and project inventory. Those documents now point to ports 5010–5012 and the actual `social:feed:dev`, `social:interactions:dev`, and `social:comments:dev` commands. The remaining local `services/social-service` directory contains only ignored `node_modules` and empty directories; no source files or tracked runtime entry remain.

## [docs/typescript-migration.md](../typescript-migration.md)

reference or current plan; 108 lines read.

- L3: **Status** — In progress. The build and test pipeline checks the converted files in strict mode. Services and apps with a mixed source tree still contain JavaScript that needs migration.
- L11: | Package | TypeScript | Remaining JavaScript |
- L42: - [x] Quiz Service routes, JWT and request validation, discovery handlers, shared-collection models, authoring use cases and repositories, and six package test suites compile in strict mode. Existing Quiz and Attempt storage schemas and route aliases are retained. The primary quiz controller, parser, attempt compatibility helpers and remaining tests still use JavaScript.
- L48: - [x] Social Core follow, unfollow, block, and unblock persistence uses a strict TypeScript module shared by the existing routes. The Social services load the module on Node 22. The remaining Social controllers and models still use JavaScript.
- L57: ## Remaining migration sequence
- L59: - [ ] Finish typing the main Quiz controller’s file-based generation, analytics, leaderboards and remaining attempt compatibility code before completing builder and drag/reorder state. Convert Parser against the existing spreadsheet and PDF fixtures. Preserve attempt snapshot and review compatibility during both migrations.
- L60: - [ ] Finish the Message controllers, storage operations, socket event outputs and service tests. Convert the four Social services and the three Marketplace tests. Review cross-service imports and service-local database projections before changing persistence types.
- L61: - [ ] Complete both React app trees and convert applicable test and configuration files. Run the existing browser-level workflows for quiz authoring, timed attempts, and accessibility after their owning modules have been converted.
- L62: - [ ] Disable transitional `allowJs` in app and mixed-service configs once dependency graphs are converted. Review remaining obsolete service-local modules with no consumers. The Gateway runtime already compiles from TypeScript. Verify full runtime validation coverage and enable type-aware linting for unsafe flows.
- L63: - [ ] Repeat fresh lockfile installs, production image builds, and the full end-to-end matrix before marking the migration complete.
- L83: The strict projects report zero compiler errors for the TypeScript currently included. The web apps and mixed services deliberately use `allowJs` with `checkJs: false` while their remaining modules are converted. A passing type check therefore applies to the TypeScript portion of those packages.
- L101: Both Vite dev servers served the TypeScript entry point and imported shared contracts. Clean standalone Gateway, Admin, and Quiz installations built from their own lockfiles. The Gateway loaded its emitted code after development dependencies were removed, and the Admin and Quiz entry points passed syntax checks in the same production-only dependency layout. Clean standalone Marketplace and Message installs built from their lockfiles. Their emitted modules loaded with production-only dependencies. Docker image execution and manual browser and screen-reader passes remain unverified. The Docker daemon was unavailable on the development machine.
- L107: The existing [system listener](../apps/desktop-web/src/design-system/context/systemThemeListener.ts), [contrast utility](../apps/desktop-web/src/design-system/utils/contrast.ts), [Admin theme workspace](../apps/desktop-web/src/pages/Admin/ThemeManager/AdminThemeManager.tsx) and [Studio](../apps/desktop-web/src/pages/Studio/Studio.tsx) now pass the assertion/any lint rules without bypasses. Admin configuration has a [shared Zod schema](../contracts/v1/admin.ts); storage and metric keys are narrowed at runtime. Native shared-component props replace consumer casts, but components/ui/index.jsx remains JavaScript with unchecked implementation internals. This is enforcement progress, not completion of frontend migration. Current contracts/design tests, Node 22 compatibility, builds and remaining lint are recorded in maintenance/VERIFICATION.md. ERR-137 keeps actual contrast correctness open.

## [packages/sdk/README.md](../../packages/sdk/README.md)

entry point/package documentation; 34 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [services/ai-integration-service/README.md](../../services/ai-integration-service/README.md)

entry point/package documentation; 90 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [services/ai-integration-service/USER_GUIDE.md](../../services/ai-integration-service/USER_GUIDE.md)

reference or current plan; 7 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [services/ai-integration-service/remote-integrations.md](../../services/ai-integration-service/remote-integrations.md)

reference or current plan; 51 lines read.

No explicit unfinished-work markers. This is not proof of completion.

## [tests/fixtures/media/README.md](../../tests/fixtures/media/README.md)

entry point/package documentation; 11 lines read.

No explicit unfinished-work markers. This is not proof of completion.
