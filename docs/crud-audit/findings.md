# CRUD audit findings and work remaining

## Scope and evidence

The requested application-wide CRUD acceptance audit is not complete. The generated matrix discovers 82 model source files across services/shared packages and 330 explicit routes from the actual checkout and leaves untested operations UNVERIFIED. It does not infer permissions, database persistence or correctness from a route name. Dynamic routers and frontend actions need further inventory, and each resource must be traced through Gateway, authorization, validation, storage, responses and refresh behavior. Scoped workflow evidence now survives regeneration through `evidence.json`; it never silently upgrades an entire model.

## Confirmed issues addressed in this change

- Secondary sidebar: Dashboard included unrelated Marketplace shortcuts; removed. Pages with no declared controls inherited Create/Explore/Library shortcuts; replaced with page-owned controls or no secondary panel. Marketplace and creation routes retain only their respective domain navigation. Existing scope isolation prevents controls from a previous route/account appearing in another page.
- Results: added in-page overview, review, timeline and performance navigation plus an attempt summary. Sealed contest scores remain sealed and review navigation is absent when review is not permitted. Unsupported history/saved-question features are not presented as working controls.
- Personal appearance: added upload/edit/save/remove for bounded theme-token CSS through existing account preference writes. Shared validation runs at the client and Auth boundary. CSS cannot create network requests, selectors or arbitrary layout overrides; it is converted into Theme Manager color values. Existing preference persistence, per-account cache and failed-write retry are reused.

These changes do not establish a PASS for the entire Users, Attempts or Marketplace module.

## Verification for this increment

| Module | Resource | Create | Read | Update | Delete | UI | API | Tests |
|---|---|---|---|---|---|---|---|---|
| Auth/settings | Personal theme preference | PASS (save) | PASS (own account) | PASS (validated replacement) | PASS (clear override) | PASS | PASS | PASS |

This row covers only the new personal-theme preference and its documented clear operation, not arbitrary account CRUD. Evidence: `tests/personal-theme-ui.test.mjs`, `contracts/tests/personal-theme.test.ts`, and the personal-CSS subtest of `tests/integration/desktop-updates.test.mjs`.

- Shared-contract suite: 54 passed, including valid/invalid/oversized personal CSS.
- Combined design/theme/sidebar/UI suite: 73 passed, including three personal-CSS checks and two result-sidebar checks. New checks are included in the design CI command.
- Isolated Gateway/HTTP/MongoDB desktop integration suite: 10 passed, including save/read/remove persistence, invalid-input rejection, unauthenticated rejection and independent user preferences. Existing chat/media/draft/profile/autosave checks also passed. The runner used the installed MongoDB binary and repository-configured FFmpeg/FFprobe tools and removed its temporary database stack.
- Desktop type checking, Auth build, focused typed-source lint and production website build passed. Existing build dependency/chunk warnings remain.
- Live visual checks: Dashboard shows only Library/Visibility/Sort, Results shows only this attempt's sections/summary, and Appearance displays the upload/editor controls. The prior sidebar collapse preference was restored. No personal stylesheet was saved to the real user account during verification.
- All other CRUD matrix entries remain UNVERIFIED until their domain-specific execution evidence is recorded.

## Account/profile acceptance increment (2026-11-30)

Confirmed and fixed:

- Profile writes accepted malformed nested values and image strings through paths that bypassed dedicated image checks. Shared strict contracts now validate permitted fields, dates, social-link protocols/credentials, search parameters and privacy consistency. Optional fields can be cleared and age zero is preserved. Invalid URL syntax returns a validation error instead of throwing from a URL parser.
- Auth delegates changed profile-image references to Media's authenticated fixed-origin endpoint. Media verifies the signed-in owner, exact profile purpose, sanitized/ready/nondeleted status and canonical image URL. Auth binds the bounded response to the requested owner, asset, purpose and URL, with a timeout and no redirects. Existing unchanged legacy references remain compatible.
- Profile/preferences/image writes now recheck the active account/token version at persistence. Search excludes deleted, inactive and suspended accounts, bounds input and has an ID tie-breaker. Public profile resolution excludes those accounts too.
- Account deletion now atomically claims deactivation and anonymization before cleanup, clears profile PII and sessions, invalidates credential versions, removes Auth-owned recovery/proof records and rejects replay. Existing historical quizzes/comments/attempts and financial records are preserved. Follow-counter decrements cannot become negative.
- Profile autosave retains failed drafts with an explicit retry. Account changes remount the form, clearing passwords, links and drafts; stale async UI completions are ignored. Queued account writes also reject late responses after session changes, including signing back into the same account. Image updates merge only their changed field into current account state.
- Password-recovery submit text uses the shared foreground token so the new recovery screen passes theme checks.
- Auth's container definition used a service-only context that could not resolve its local shared-contract dependency. It now uses the repository-root multi-stage contract build pattern, with pruned production dependencies. Compose configuration validation passed; an actual image build/run remains UNVERIFIED because the Docker engine was unavailable. Configuration and route behavior are documented in [profile-account-api.md](../profile-account-api.md).

Verification:

- Isolated Gateway/Auth/Media/MongoDB desktop integration: 12 tests passed, including profile ownership/validation/persistence/clearing, independent users, deletion PII removal, public hiding and replay. Remaining existing desktop workflow cases also passed.
- Shared contract suite: 57 passed, including malformed website syntax and strict profile/search/image boundaries.
- Auth build and service tests: 10 passed, covering recovery expiry/replay/address-version binding, password-change revocation, preferences reset, email proofs and downstream image verification failures.
- Combined sidebar/theme/profile interface suite: 76 passed. New profile cases cover failed-save retention/retry, no automatic retry loop, account-switch draft/password/link isolation, and late response rejection after same-account reauthentication.
- Repository type checks, production desktop build and focused TypeScript lint passed. Existing bundling, React Router and test-environment warnings remain.

At this increment, deletion cleanup recovery was still incomplete; the later durable-cleanup increment below addresses that gap. Derived/cross-service counters and retention paths still have not been fully accepted. Same-field concurrent profile edits have no verified revision/ETag contract. Tests above do not establish complete account CRUD acceptance or complete UI coverage. Production uses Auth's trusted `MEDIA_SERVICE_URL`; the existing Compose environment and local launcher configure the Media origin. A missing/invalid production origin fails closed (503).

## Question-bank copy acceptance increment (2026-11-30)

The bank-to-quiz copy endpoint wrote questions directly without applying the attempted-quiz immutability or challenge question-limit rules used by normal editing. It also incremented question count without updating total marks. Question-count/attempt constraints now live in a small shared domain policy used by normal replacement and bank copying. Copying reads actual stored question count before writing, rejects an attempted target or an eleventh challenge question with 409, and updates question count and marks together inside the existing authoring boundary.

Verification: all 13 Quiz service unit suites (84 tests) passed, plus Quiz type checking and focused lint. The isolated API subtest exercised bank ownership, copy-on-use persistence, independent copied text after bank edit/delete, updated counts/marks, attempted-quiz rejection and challenge limit rejection. The final complete desktop integration group passed all 13 tests, using independent fixture accounts. Earlier assertions that counted an account's private quizzes were kept exact; the new bank fixtures were separated rather than weakening those checks.

This was scoped copy acceptance only. The later record-validation increment below adds payload/media, semantic duplicate and revision evidence. Standalone simultaneous quiz authoring/failure recovery and the management UI remain incomplete.

## Question-bank record acceptance increment (2026-11-30)

Confirmed and fixed:

- Bank create/edit accepted malformed/null options, arbitrary owner/media fields and malformed pagination. Shared strict contracts now bound all supported fields and JSON answers; request bodies are `unknown` until parsed. Listing has a stable ID tie-breaker. Partial-update defaults cannot clear omitted options/media/tags/explanations.
- Media was saved/copied without ownership checks. Create/edit/quiz-import/copy reuse Quiz Core's Media validation. Copy rechecks historical assets, bank version and the target's draft state after validation. Foreign media is rejected before writes.
- Version was previously only an incrementing number. Edits now compare the loaded version atomically and optionally enforce the caller's expected version, returning 409 on stale/conflicting writes. The optional expected-version input preserves the existing API; new clients must supply it.
- The old fingerprint ignored expected written answers and all media. Semantic fingerprints now include answers and media while retaining choice-order equivalence and ignoring transient upload/review flags. Legacy hash lookups compare candidate semantics rather than silently discarding distinct records. Ordinary creates share a partial unique index per owner/fingerprint; six concurrent requests were verified to produce one record. Explicit forced copies and historical records remain intact. Ordinary edits reject equivalent-record conflicts.
- Normal creates and quiz-to-bank imports now share one storage service. Source questions/media are validated before bulk writes; storage interruptions remain per-question progress with safe duplicate-aware retry, not an all-or-none bulk transaction.
- Incomplete/unsupported bank content could bypass publication rules when copied into a live quiz. A shared scored-question policy is now used by manual publication, draft publication, published replacement and live bank copies. It checks supported types, nonempty written answers, distinct valid choice labels, single/multiple selection rules and agreement between explicit answers and marked options. Incomplete bank entries remain editable and structurally valid unfinished questions can stay in drafts.

Verification: shared contracts 59 passed; Quiz service 14 unit suites/89 tests passed; isolated desktop Gateway/Auth/Quiz/Media/MongoDB integration 15 tests passed, including normal/invalid/cross-owner CRUD, retained partial fields, media checks, stale/concurrent versions, old hashes, ordinary concurrent creates, forced-copy compatibility, equal-timestamp pagination, source-copy retries, live-copy rejection and draft publication restrictions. Repository type checks and focused TypeScript lint passed. The separate integration-draft suite passed all 12 tests, including OAuth MCP media authoring, signed delegation, import formats, account budgets and webhook retry auditing.

Historical 2026-11-30 UI gap: superseded by the desktop management increment below. JSON resource upload is still a distinct feature. Standalone concurrent copy/start/publication rollback, bulk failure recovery and remaining response/management UI behavior are not represented as fully accepted. See [question-bank-api.md](../question-bank-api.md) for routes, compatibility and index behavior.

## Durable account-cleanup increment (2026-12-01)

Account deactivation now records a private Auth-owned cleanup task in the same atomic account write as anonymization and session revocation. Auth attempts one bounded batch immediately and its startup/periodic worker resumes pending work. Fixed edge/neighbor IDs are persisted before relationship removal; retries reconstruct counts from surviving relationships rather than decrementing twice. Recovery/proof removal is idempotent, batches are capped at 100 relationships, worker claims have expiring leases, and stale claims cannot clear a newer task. Retries retain the batch and use bounded backoff. Completion audit events are stored idempotently before task removal, so a failed completion write neither loses the audit nor creates duplicate completion records. Private task data is excluded from normal reads and JSON responses.

Verification: Auth build/service tests 16 passed, including failure after edge removal, failure after counter repair, restart through a new store instance, backoff, lease exclusion/fencing, completion-audit retry, private fields and a 205-edge fixture processed in 100/100/5 batches. The complete isolated desktop integration suite passed all 15 tests; its deletion case verifies the running Auth background worker finishes queued work, stores the audit, removes only the deleted account's edges, repairs neighboring counts and retains unrelated relationships. Repository type checks and focused typed-source lint passed. All fixtures use disposable databases/accounts.

Still PARTIAL: counter projections under unrelated simultaneous follow/unfollow operations, late in-flight follow requests, cross-service retention, earlier deleted accounts without tasks and remaining deletion UI paths need acceptance. This is a durable Auth-owned cleanup workflow, not a claim of atomic erasure of every service's data. Operational configuration and guarantees are in [account-cleanup.md](../account-cleanup.md).

## Profile relationship policy increment (2026-12-01)

Auth's existing profile follow/unfollow aliases wrote relationships independently of Social's block policy, activity and event path. They now delegate to the Social owner using the same single authenticated credential. A protected, actor/target-bound access-policy response lets Auth retain its existing filtered quiz-list behavior while sharing reciprocal block and private-profile rules. Historical blocked follow edges cannot grant private details. Unfollow responses clear private bio/links when access is lost. Unavailable targets reject new profile access/follows; ID-based unfollow/unblock remains possible for existing relationships. The fixed-origin client rejects redirects, bounds time/body size, validates responses and fails closed on unavailable or inconsistent policy replies. Deployment and compatibility are documented in [profile-account-api.md](../profile-account-api.md).

Executed verification: the isolated security/lifecycle group passed all 28 tests, including both follow aliases, direct Auth access, reciprocal blocks, historical stale edges, unavailable accounts and private unfollow responses. The complete desktop API group passed all 15 tests, preserving public/private list separation and earlier profile/media/theme/deletion behavior. Shared contracts passed 61 tests; Auth build and service tests passed 19. Session/routing/launch checks passed 12 tests, followed by all six launcher cases including the new Auth-to-Social port/explicit-origin case. Full repository type checking and focused lint for changed typed sources passed.

The broad `lint:types` command failed with 288 errors outside this relationship-policy change, including assertion/non-null/explicit-any violations in theme, Marketplace and Media files. The whole-project enforcement gate is not accepted. Sequential relationship checks do not establish simultaneous follow/block/deletion correctness, counter linearizability, activity/outbox atomicity, all discovery surfaces or relationship UI acceptance; these remain PARTIAL/UNVERIFIED in the matrix.

## Marketplace authoring and licensed-access increment (2026-12-01)

Confirmed and fixed:

- Listing price parsing coerced `null`, booleans and arrays into valid zero/nonzero amounts. An executed API assertion reproduced `201` for a null-price listing. Create and edit now reject these input types with 400; invalid edits leave the saved price and revision unchanged. Existing number/numeric-string handling is retained.
- Access code erased model types through `Model<any>` and untyped entitlement arguments. Access projections now derive their shape from the listing model, entitlement queries retain model-inferred results and order model reuse preserves its inferred schema. Unknown/query-shaped identities return no entitlement before storage access. Model instances and plain projections share one expiry policy; malformed, empty, boolean and numeric expiry values cannot grant access.
- Free claims use the validated purchase snapshot's canonical first content reference and do not report success if the persisted grant cannot be reread. Existing concurrent unique-grant behavior, immutable terms, revoked/expired grant handling and safe retry remain intact.
- Two older startup/shutdown tests inherited the ordinary development database during the initial suite run. They now explicitly configure generated disposable databases before loading service configuration and guard their cleanup names. Both were rerun against those isolated databases; no business records were deleted from the ordinary database. Test startup initializes indexes, so the first run is not described as completely isolated.
- Marketplace integration setup predated mandatory seller approval. It now seeds schema-validated, independent receipt-bound approvals only on the runner's actual temporary MongoDB host, using the same short-lived test encryption key as the service. Negative fixture tests reject ordinary databases, mismatched hosts, default MongoDB ports, missing runner opt-in, non-test mode and self-review. This is a prerequisite fixture, not proof of the complete registration workflow. Approval enforcement is unchanged.
- Library dropdown tests exposed an invalid `NaN` maximum height when computed padding/border values were empty. The shared dropdown now ignores nonnumeric measurements; the regression test supplies actual content geometry and verifies a finite visible height before choosing a filter. Existing trigger tethering, overflow behavior, keyboard semantics and theme styles are preserved.

Executed verification: the final Marketplace build/service suite passed all 132 tests, including concurrent edits, review races, frozen purchase terms, archive/claim conflict, deletion retention, payment/dispute/refund races, failure recovery and the new malformed-price/expiry/fixture cases. All four full-stack Marketplace integration cases passed after the final policy/price changes, with no skips; malformed create prices were also rejected through the real Gateway. The full Marketplace component suite passed 89 tests; after the dropdown fix, the focused Library and theme suite passed all 80 tests. Desktop type checking, production build, shared navigation/token checks and focused lint for changed typed models/access policy passed. Build/router/test-environment warnings remain. The broad typed-source lint gate still fails with 279 errors in eight other theme, analytics, Marketplace route and Media files; this is not whole-project strictness acceptance.

| UI/workflow | Gateway API (under `/api/v1/marketplace`) | Owning persistence and verified behavior |
|---|---|---|
| List Product / owned listing editor | `POST /listings`, `PATCH /listings/:id` | `marketplace.routes.ts` → listing model; validated owned references, private draft, expected-version conflict, no protected-term edit after acquisition |
| My Listings/status pages | `GET /creator/listings`, `GET /creator/listings/:id` | Owning seller filter, explicit status/page, stable ordering and current revision; existing component requests match API tests |
| Submit/archive/restore/delete | `POST /listings/:id/transition`, `DELETE /listings/:id` | State/version rules and review revision/audit; only eligible unpublished unlicensed draft deletion, retaining source Quiz/Media and purchased history |
| Library / open licensed content | `POST /listings/:id/claim`, `GET /entitlements`, `GET /listings/:id/access`, `GET /listings/:id/purchase-versions/:versionId` | Access/purchase-version services → unique owner/listing entitlement and immutable snapshot; downstream Quiz/Media authorization rechecks expiry, revocation and takedown |
| Checkout/refund/reconciliation | `POST /orders`, `POST /checkout`, verified provider callbacks and authorized order transitions | `commerce.routes.ts` → order, entitlement, durable notices and audit; test-mode provider evidence and replay/refund/dispute checks; never grant from return-URL parameters alone |

UI sources: `apps/desktop-web/src/pages/marketplace/MarketplaceManagePage.jsx`, `MarketplaceLibraryPage.jsx`, `ListingDetailsPage.jsx` and existing shared filters/dialogs/ShareModal. Tests cover confirmation, stale revisions, partial failure, account switching, protected-content clearing and retry. These component/API paths are verified independently; complete rendered browser/refresh/viewport acceptance remains pending.

Cross-service evidence includes the disposable Gateway/Auth/Quiz/Attempt/Media/Parser/Marketplace/Admin/Social stack using installed ClamAV and official signature files, actual PDF/CSV/Excel/JSON processing, malformed/malware denial, approval/review, private source protection, duplicate grants, archive/restore, immutable purchase terms, protected delivery, takedown/reinstatement, scoped moderation, complaints/appeals, notifications and sandbox payment/refund replay. Component tests use mocked HTTP and do not prove complete browser, responsive or refresh acceptance. Payment-provider production readiness, complete canonical listing inputs, remaining route type escapes, exhaustive concurrency/recovery windows and broader seller/UI acceptance remain incomplete. Scoped rows are retained in the [matrix](matrix.md).

## Sidebar route audit

| Route family | Secondary controls |
|---|---|
| Dashboard | Own quizzes/drafts/bookmarks, current visibility and sorting; no Marketplace links |
| Explore/quizzes | Explore feed selection |
| Studio | Existing report sections and report period |
| Settings | Existing setting categories |
| Notifications | Existing notification filters |
| Profiles | Profile tabs; visibility for owned quiz lists; activity filters in Activity |
| Competition arena | Contest status, topic and difficulty |
| Contest standings | No unrelated fallback; the standings page retains its own actions |
| Results | This attempt's permitted sections and sealed-aware summary |
| Quiz settings | Existing configuration section navigation |
| Marketplace catalog/library/manage | Domain navigation plus their declared filters/statuses |
| Seller registration | Registration steps and Marketplace navigation |
| Seller Center/store | Seller workspace navigation; approval checked before private forms mount |
| Create/import | Creation methods; no unrelated Explore/Library fallback |
| Player/builders/mapping/messages/admin | Existing dedicated panels; no extra generic panel |
| Guide and routes without page controls | No empty secondary sidebar |

Source audit covers route families, aliases and redirects in AppRouter. Automated checks cover scope isolation and selected page workflows; this is not a claim of browser verification of every route.

## Domain exceptions to preserve during the remaining audit

- Completed attempts and scoring evidence: immutable; only documented attempt transitions may mutate them.
- Orders, payments, ledger/audit records and purchase terms: retain history; use authorized refund/cancel/restriction workflows rather than arbitrary edit/delete.
- Submitted seller applications: frozen submission snapshots; versioned withdrawal, revision, independent review and appeal instead of client-written approval/deletion.
- Seller restrictions: owning-account reads may remain available; sales and mutations require current permission. Do not revoke historical buyer records merely because the seller is restricted.
- Published competitions: honor existing authoring/deadline/concealment rules; no generic CRUD adapter may bypass them.
- Provider verification/payouts: endpoint shells are not completed integrations. Keep unavailable until verified provider evidence is connected.

## Next acceptance work

1. Finish Auth/account acceptance: derived follow-counter concurrency, late follow/delete races, profile revision behavior and remaining profile/recovery/session UI paths. Sequential cross-route follow/block permissions, scoped field/image, personal appearance and durable Auth-cleanup recovery checks have passed.
2. Desktop Question Bank management/contracts now have a verified slice. Finish its browser matrix and Quiz/Question/Draft/Challenge/Attempt acceptance, including races, publication and relationship-safe deletion.
3. Trace social comments/replies/bookmarks, messaging/conversation deletion semantics and notifications with multi-account tests.
4. Finish Marketplace canonical input/typing and browser/responsive acceptance. Scoped listing lifecycle, buyer delivery, immutable-term, moderation and sandbox payment evidence is recorded above; do not infer live provider readiness or full seller registration acceptance.
5. Inventory missing finance/review/support domains separately; do not fabricate functioning CRUD for modules still pending in the enterprise marketplace checklist.
6. Trace analytics saved configuration/reports/filters, admin RBAC and media retention/recovery, then run the full compatibility suite.

## Desktop question-bank acceptance increment (2026-12-01)

Protected `/question-bank` and Dashboard entry reuse Auth/Gateway/Quiz/Media. Owner/ID/page/target response validation, revision-bound edits/deletion, confirmations, account-change cancellation, duplicate-aware import, uncertain-copy retry and tab recovery have 16 focused checks. Existing media popup replacement/retry has four passing checks. Full isolated desktop Gateway suite: 15 passed, including malformed/stale/foreign deletes, no-store, actual canonical responses, independent quiz copies, attempted-target rejection and challenge limit. Quiz service: 92 passed; contracts: 62 passed. Initial fixture failures/fixes and final gates are in maintenance/VERIFICATION.md.

Live browser inspected empty/editor/sidebar/media-disclosure without saving/deleting real records. Browser mutation/accessibility/all-theme acceptance, standalone authoring races and bulk failure recovery stay open. Mobile is deferred. Other resource rows do not gain PASS from this increment.

## Ordinary quiz-edit validation increment (2026-12-01)

Actual Gateway regressions established that invalid parent metadata could return 400 after changing saved question IDs/text, and typed written/dropdown/multiple-select replacements were rejected or converted by the single-choice normalizer. The UpdateQuizUseCase now prevalidates the full prospective parent and question records through existing repository/model validators before any delete. Typed non-single-choice replacements reuse Manual Builder normalization; publication and attempt restrictions stay in Quiz Core. An omitted visibility field no longer creates an isPublic=false patch.

Executed: 95 Quiz service tests and 17 isolated desktop Gateway checks passed after both new regression cases failed against the old implementation. Scope is input-validation recovery and type preservation, not full Quiz CRUD acceptance. Multi-record storage failure on standalone MongoDB, simultaneous start/edit/delete and stale metadata changes remain separate work. The existing transactional boundary remains responsible for database rollback. See maintenance/VERIFICATION.md for source-release compatibility and injected rollback evidence as it is executed.

## Transactional Quiz/Attempt interleavings (2026-12-03)

Two independently connected service pools reproduced old Attempt totals during winning Quiz replacement and a successful start racing Quiz deletion. Quiz Core replacement/delete/bank-copy now fences the existing parent before dependent reads; Attempt starts fence that same parent inside their own snapshot/majority transaction. Attempt snapshot/answers/totals and strict start/participation outbox staging commit before the HTTP response. No internal persistence model is shared between runtime services.

Combined race/source suite: 20 passed. Covers both winning orderings, duplicate starts, event-write rollback/retry, bank-copy ordering/totals, private/draft claim gates, ranked limits and retained source manifests. Quiz unit 95, Attempt unit 23, full desktop Gateway 17 and routing/session/frontend compatibility 25 passed. Evidence is in maintenance/VERIFICATION.md. Existing global lint remains 279 errors. This does not establish standalone atomicity, Challenge-service mutation coordination, production rollout, browser acceptance or full resource CRUD.

## Transactional Challenge coordination (2026-12-03)

Challenge-owned publication/update/delete now participate in the parent fence through a third independent service connection. Two regression cases failed before the fix: metadata saves overwrote canonical bank-copy counts, and created-event storage failure still returned publication success. On transactional storage, publication and its required outbox row commit together; failed deletion restores both parent and question rows. Canonical detail reads retain concealment/owner/deadline policy and legacy embedded fallback. Competitive participation blocks deletion; creator practice remains excluded while its immutable snapshot survives deletion.

Expanded race/source group: 29 passed; Challenge unit: four passed; full Gateway draft group: 12 passed; all configured type checks and focused new-boundary lint passed. Global lint still has 275 errors in seven existing files. PASS rows remain scoped to named cases; standalone crash/partial-write recovery, other writers, all lifecycle events, browser acceptance and coordinated production rollout remain open. No schema relaxation, data conversion or design/navigation change was made. See maintenance/VERIFICATION.md and ERR-117/118.

## Creatorless Attempt lifecycle compatibility (2026-12-03)

Four real HTTP workflows failed on null/undefined creator conversion: public starts/restarts, both completion aliases, guest-session submission/results, and finishing retained snapshots after source removal. A strict TypeScript creator identity resolver now gates creator-scoped events without changing event schemas or assigning the participant as source owner. Existing authorization, guest-session binding, snapshot grading, private-source denial and explicit restart history remain intact. Owned completions still produce a canonical creator event, with one event after normal replay through either alias.

Final race/source suite 34, Attempt unit 23, desktop Gateway 17 and all configured type checks passed. Current global lint remains 275 errors/seven existing files. ERR-120 records this fix; complete lifecycle outbox/aggregate atomicity, simultaneous finalization, standalone recovery and browser acceptance remain open. No visual/navigation or persistence schema change was introduced.

## Attempt finalization/progress coordination (2026-12-03)

Four new controlled workflow groups reproduced overwritten completions, stale saves after finalization, successful completion despite failed required event persistence, and resurrection after restart. Answer/time/progress and both submission aliases now fence the authorized Attempt in the existing retryable database boundary; terminal checks re-run after conflicts, required events are awaited/deferred, and HTTP success follows commit. On transactional storage, Attempt changes, Quiz aggregate, local activity/counter writes and required outbox rows commit together. Optimistic versioned model saves and restart version increments protect stale nontransactional scalar saves; conflicts map to 409.

Final controlled race/source suite 41, Attempt unit 23, Gateway 17 and invariant 12 checks passed; all configured type checks and focused TypeScript lint passed. Global lint remains 275 errors/seven existing files. Ranked events roll back together and results stay sealed; different-attempt completions preserve the shared total. This closes only named cases under ERR-122/123; standalone multi-record recovery, other writers/legacy versions, remaining lifecycle events, browser, load and coordinated production rollout remain open. No page-layout, route, scoring, timer or database topology change.

## Typed Analytics projection boundary (2026-12-03)

Analytics aggregation no longer uses its 24 unsafe assertions/any/non-null overrides. Known consumed fields use projection-specific runtime DTOs before HTTP persistence and again on projection/replay. Malformed answer entries, type-coercion traps, invalid dates and unbounded projection work fail without event/receipt/counter writes. Repaired legacy delivery and exact replay retain one projection; numeric strings and aliases retain their raw ledger payload/fingerprint. A live 1,001-question case verifies that the source-release cap was not imposed on ordinary quizzes.

The first broad pipeline run revealed an outdated conversion fixture with no seller approval; public 404 was correct. It now uses the existing disposable receipt fixture and asserts guest denial before approval. No production approval rule changed. Detailed group results are in maintenance/VERIFICATION.md. Global lint is down from 275 to 251 errors in six existing frontend/Marketplace files. Full canonical adoption, unknown ledger extensions/retention, historical invalid-event review, financial reconciliation, browser/load and production acceptance remain open.

## Account responsibility matrix coverage (2026-12-03)

The [account CRUD matrix](../account-crud-matrix.md) records the existing implementation and route ownership for all eleven requested resources. The Auth deletion worker now removes both incoming and outgoing block edges alongside follow edges. Follower and following entries apply the listed account's visibility to the viewer. The owner-only block list drops bios and the desktop privacy panel provides paginated view and unblock actions. See [verification](../maintenance/VERIFICATION.md) for the exact checks.

On replica sets, Social commits edge changes and follow counts together, and Auth commits each cleanup batch together with count repair. The standalone path rechecks eligibility and can compensate for a late insert during a block or deletion. See [relationship verification](../maintenance/VERIFICATION.md#account-relationship-write-ordering--2026-12-03) for the tested interleavings and remaining recovery scope.

The 2026-12-05 recheck added Auth audit events for successful session rotation and email confirmation. Both confirmation entry points record the successful consumption of a proof. Replayed confirmation produces no extra success record. The Admin API retains its permission and expiry checks. The [verification log](../maintenance/VERIFICATION.md#account-responsibility-matrix-recheck--2026-12-05) records the covered API paths and retention checks.

## Frontend theme/Studio boundaries (2026-12-05)

Removed 52 unsafe frontend assertions/casts across system-theme listener, contrast parser, Admin theme workspace and Studio. Runtime Admin configuration validation is shared through Zod; browser history and saved-report records are narrowed after parsing. Actual-source tests cover valid history, malformed records, quota feedback, blocked getters and modern/legacy subscription cleanup. Shared JSX components now declare their real props instead of being cast at the consumer, while their internal strict migration stays open.

Current lint has 199 Marketplace errors. Existing routes, themes/palettes, layouts and permissions remain unchanged. This is a bounded local UI/contract slice: no real browser preferences, server publication or production data was changed. The contrast diagnostic separately reproduced ignored alpha and rounded AA acceptance; ERR-137 stays OPEN. Multi-key browser persistence, complete CSS semantics, rendered accessibility/performance and all-page acceptance remain open. See maintenance/VERIFICATION.md for current Node 22/26, build and test evidence.


Theme contrast follow-up (2026-12-05): strict token calculation and Admin component regression cases resolve ERR-137 without a resource CRUD, permission, route or persistence change. Transparent foregrounds are composited; translucent backgrounds require a known opaque canvas; invalid/unresolved input cannot pass. Full rendered-page accessibility and the remaining theme persistence/publication gates remain open.

## Published Quiz TypeScript migration (2026-12-05)

Both Quiz router aliases use strict TypeScript for published reads and mutations. The Gateway suite checks creation, symbolic lookup, private access, catalog listing, versioned editing, cover changes, revision history and deletion. Legacy challenge aliases use the typed publisher, and question responses suppress answer explanation media before the deadline. See [executed verification](../maintenance/VERIFICATION.md#published-quiz-typescript-migration--2026-12-05).
