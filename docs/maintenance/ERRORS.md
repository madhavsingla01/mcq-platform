# Error and acceptance register

Updated 2026-12-05. Owner: QuizFocus maintainers. Keep IDs stable; retain resolved history. OPEN means reproduced/known unfinished behavior, ENVIRONMENT GATE means external acceptance is unavailable. A historical resolved claim is not a fresh regression pass.

## Open and under construction

| ID | Priority | Status | Reproduction / impact | Next action / owner |
| --- | --- | --- | --- | --- |
| ERR-001 | High | OPEN | 2026-12-03 global TypeScript lint reports 199 errors across two files in the current checkout | Marketplace commerce 98 and listing routes 101. Latest `.runtime/strict-migration-lint.json`. Earlier frontend and Analytics results remain dated evidence |
| ERR-002 | High | RESOLVED | Missing question-bank management screen | Protected desktop route/sidebar, validated owner-bound client, all-type/media editor, recovery and revision-bound edits/deletion. Sixteen bank UI/client, 92 Quiz and 15 isolated Gateway checks passed. Broader browser gate is ERR-013 |
| ERR-003 | High | OPEN | Most of 82 discovered model / 337 route operations have no workflow acceptance | Continue resource matrix; never infer PASS from routes/models |
| ERR-004 | High | OPEN | Standalone failure recovery and count reconciliation, other unfenced writers, and independent activity and Analytics delivery remain unverified | Quiz Core edit/delete/bank-copy versus transactional Attempt starts have controlled interleaving, duplicate-start and strict outbox rollback evidence. Challenge publication/delete/update and Attempt progress/finalization have scoped transactional evidence. Follow/block/deletion and cleanup count ordering have scoped evidence under ERR-134. Continue remaining writers, legacy version inventory and deployment/standalone acceptance. Preserve immutable history |
| ERR-005 | High | OPEN | Purchase terms/source IDs are recorded but approved edition attachment and pinned buyer delivery remain unfinished | Marketplace/Quiz/Media source-version phase; do not advertise full immutable purchased content yet |
| ERR-006 | High | ENVIRONMENT GATE | Actual India payment/provider/tax/payout setup, approved OAuth authorization server, real AI/automation client acceptance and email/evidence relays are not configured/verified | Operator will connect payments later. Keep capability gates closed; use approved sandbox credentials and reviewed policy when ready |
| ERR-007 | Medium | OPEN | No measured release-candidate whole-browser FPS/INP/drop-frame suite; JSDOM/static tests cannot establish smoothness | Follow TEST_COMMANDS browser checklist; save trace/device/build/steps and explicit budgets |
| ERR-008 | High | ENVIRONMENT GATE | Docker image execution/production topology, hosted CI, backup/restore and production observability not accepted | Operations: revalidate engine availability, run isolated images and restore rehearsal; earlier Docker engine was unavailable |
| ERR-009 | Medium | OPEN | Desktop build warnings: mixed static/dynamic imageCompressor imports and large entry/vendor chunks | Performance owner: measure routes and split where useful; build currently succeeds |
| ERR-010 | Low | FIXED / VERIFICATION OPEN | Both theme test resolvers used deprecated `module.register()` | The shared `registerHooks()` resolver passed 82 traced design UI tests without DEP0205. The Node local storage experimental warning and React warnings remain. Other UI suites still need separate verification |
| ERR-011 | Medium | RESOLVED | Ten historical relative code targets were broken after TS renames/Social consolidation | Current target links repaired with explicit historical-date notices; maintenance scan reports zero missing relative targets. Old completion claims retain scoped dates, not current approval |
| ERR-012 | Medium | FIXED / VERIFICATION OPEN | Shared-message card and source-library removal UI still need full browser acceptance; compact calendar, inline About, Create and CSS Help were visually verified | UI owner: browser/page matrix; Gateway source-library retention is now verified. Do not send messages or remove real user files just to test |
| ERR-013 | Medium | OPEN | Bank browser acceptance covers live empty/editor/sidebar/media-disclosure layout; mutation workflows have component and isolated API evidence | Complete browser-owned disposable fixtures, keyboard/assistive technology and all-theme acceptance without mutating real user records |

## Resolved in this increment

| ID | Previous behavior | Fix / executed evidence |
| --- | --- | --- |
| ERR-101 | Load runner silently substituted fixture when target failed and always printed clean success, with speculative root causes | Explicit fixture/target mode; local bounded stages, request deadlines, non-2xx/429 and p95 budgets, nonzero failure, JSON reports. Four regression tests prove refusal/unreachable/429/500 behavior; fixture self-check labelled, no capacity claim |
| ERR-102 | Root/workspace docs had scattered competing trackers and a docs pointer loop | Twenty documents moved to archive with relocation manifest/link adjustments; central status/rules/errors/tests/page design. Inventory/checker gates maintained; exact final check in VERIFICATION |
| ERR-103 | Create duplicated sidebar actions and global sidebar brand was unwanted | One CreationNavigation with searchable methods, no duplicate content grid/brand row. Component tests and live local browser verified PDF search |
| ERR-104 | About navigation opened a modal and did not select the profile section | Inline selected About panel; live local browser verified checked About and non-dialog content |
| ERR-105 | Personal CSS editor/guidance crowded Appearance | Upload/save/remove UI, guide/example in Help; three component tests including invalid input and account switching; browser verified guide destination |
| ERR-106 | No way to remove source-library entries while preserving purchases | Owner-only reversible membership endpoint + confirmation/undo; 52 Media service tests and 26 listing-editor tests passed, including retained file/listing/entitlement, cross-owner rejection, failed removal and draft retention |
| ERR-107 | Broader design run failed on token violations and obsolete anchor-only result test | Use existing color/radius tokens; result tests exercise actual per-attempt routes and deny direct sealed review. Final design suite 82 passed; token linter zero violations |
| ERR-108 | Repository theme-linter wrapper depended on an untracked parent-workspace implementation | Canonical linter moved into tracked repository scripts; parent compatibility wrapper delegates inward; local-first test resolution and lint:theme command. Nine linter tests and actual scan passed |
| ERR-109 | Fresh Marketplace workflow stopped at registration: generated test username exceeded the existing 30-character maximum | Bound descriptive fixture prefix and retain unique suffix; Auth limit unchanged. One fixture regression and all four full Marketplace integration workflows passed after rerun |
| ERR-110 | Blank bank prompts/unfinished labels could not recover; removing choices overwrote structured answers; search could restore stale URL state; deletion could clear another draft | Bounded local-recovery schema, preserved structured answers, latest-route debounce and record-specific cache clearing; regressions passed. Answer clearing sends null; restarting a new draft requires confirmation |
| ERR-111 | Integration fixture inserted an email proof already created by registration; media test expected the removed inline upload control | Owner-scoped fixture upsert and current popup workflow; full desktop integration 15 passed, media UI 4 passed; no production security change |
| ERR-112 | Ordinary quiz edit returned 400 for invalid parent metadata after already replacing saved questions | Confirmed through isolated Gateway: question IDs/text changed despite rejected title. Reuse actual parent/question validators before destructive writes; 95 Quiz tests and 17 Gateway checks passed. Standalone storage-failure rollback remains ERR-004 |
| ERR-113 | Ordinary edit rejected written answers without choices and normalized dropdown/multiple-select content into single choice | Reuse existing Manual Builder normalizer for typed non-single-choice questions; retain publication policy, ownership, media checks and marks. Gateway verifies three types, multi-answer selections and totals; prior regression failed before fix |
| ERR-114 | An Attempt could commit with old totals/questions while Quiz replacement committed, or return success during quiz deletion | Real independent service pools reproduced both races. Shared hidden parent write plus transactional Attempt start; combined concurrency/source checks 20 passed, including opposite ordering, duplicate starts, bank copies and ranked limit. Scope excludes standalone/unfenced writers (ERR-004) |
| ERR-115 | Start events were staged without awaiting durable persistence, outside a commit-aware start response | Transactional starts await strict outbox writes and defer delivery to existing worker; injected event failure aborts Attempt/fence/event, then safe retry succeeds. Legacy standalone callers remain best effort; full analytics lifecycle acceptance stays open |

| ERR-116 | Frontend Auth contract fixture could not bundle because its preference mock lacked resetAccountPreferences | Added the existing export to the test mock; complete routing/launch/session/frontend set reran with 25 passed. Auth behavior was not changed |

## Challenge regression fixes — 2026-12-03

| ID | Defect | Verified fix / boundary |
| --- | --- | --- |
| ERR-117 | Challenge metadata saves reset bank-copy question counts and public detail reads preferred the stale embedded list | RESOLVED for this scope: metadata saves retain canonical counts; reads prefer canonical Questions with existing answer concealment and legacy embedded fallback. Original count regression failed before the fix; expanded 29-check suite passed |
| ERR-118 | Challenge publication returned success after required created-event persistence failed; independent record writes could leave partial publication/deletion | RESOLVED on transactional storage: atomic parent/questions/created outbox; injected event/parent-delete failures roll back and retry safely. Concurrent publication yields one code/event. Competitive starts prevent deletion; creator practice snapshots are retained. Standalone recovery remains ERR-004 |

## Auth and Attempt migration verification — 2026-12-03

| ID | Defect | Verified fix |
| --- | --- | --- |
| ERR-119 | The architecture test expected an authenticated Admin denial immediately after registration, before the fixture account could sign in | RESOLVED. The existing isolated account helper activates the reserved configured-email fixture first. The authenticated account receives 403, requests containing only forged headers receive 401, and all 28 security and architecture checks pass |

## Attempt creator compatibility fix — 2026-12-03

| ID | Defect | Verified fix / boundary |
| --- | --- | --- |
| ERR-120 | Nullable creators on legacy guest sources caused Attempt starts to return 500; both submission aliases could save completion then fail while building creator analytics, including retained attempts after source removal | RESOLVED for the named workflows. Strict creator identity narrowing gates creator-scoped events without fabricating an owner or weakening event contracts. Four actual HTTP workflow regressions failed before the change; final 34-check race/source suite passes. Guest session isolation/private access, restart history, both completion aliases/replay, retained snapshots and valid owned completion events are verified. Complete lifecycle outbox atomicity/concurrent finalization remain ERR-004 |

## Attempt authorization migration — 2026-12-03

| ID | Defect | Verified fix |
| --- | --- | --- |
| ERR-121 | Attempt authentication checked suspension on a Mongoose account document whose schema omitted the suspension fields | RESOLVED for protected Attempt routes. The local schema reads the Auth-owned suspension fields. The isolated identity suite confirms that the same current session gets 200 before suspension and 403 through Gateway and direct Attempt after suspension |

## Attempt finalization fixes — 2026-12-03

| ID | Defect | Verified fix / boundary |
| --- | --- | --- |
| ERR-122 | Overlapping submissions could replace a completed result; stale answer/time/progress saves could change finalized answers, and an older submission could resurrect a restarted abandoned Attempt | RESOLVED for the named transactional HTTP handlers: shared authorized Attempt fence and retryable database boundary, terminal-state checks, response after commit. Versioned model saves use optimistic concurrency; explicit restart advances the revision; version conflicts return controlled 409. Controlled failing-before cases now pass across submission aliases and all three progress/answer paths |
| ERR-123 | Completion succeeded after required event persistence failed, leaving completion, quiz totals, activity and events inconsistent | RESOLVED on transactional storage: completion, aggregate/activity and strict deferred outbox staging commit together. Injected ordinary/ranked event failures roll back and retry; concurrent different-attempt completions preserve totals. Final race/source group 41 passed; ranked scores/analytics remain sealed. Standalone multi-record recovery, other writers and untested lifecycle paths remain ERR-004 |

## Attempt tracking migration — 2026-12-03

| ID | Defect | Verified fix |
| --- | --- | --- |
| ERR-124 | Written-answer frequencies could pick up an inherited object property when the response used that name | Accumulate frequencies in a keyed map and serialize the count. The service suite verifies that the written answer `constructor` has a numeric count of one |

## Analytics projection fixes — 2026-12-03

| ID | Defect | Verified fix / boundary |
| --- | --- | --- |
| ERR-125 | Aggregation used 24 forbidden assertions/any and dereferenced untrusted nested answer entries; malformed values could reach coercions, loops and model writes | RESOLVED for the named projection/lint scope. Typed projection DTO schemas validate consumed fields, answer records, numeric finiteness/work bounds and dates before HTTP persistence; projection/replay parses again. Raw ledger/fingerprint data remains unchanged, valid legacy aliases/numeric strings remain supported. Focused lint passes and global errors drop by 24. Executed final service/Gateway evidence is in VERIFICATION.md; this is not complete canonical event adoption or production capacity acceptance |
| ERR-126 | Analytics conversion fixture inserted published listings without the required seller approval, causing public detail 404 | RESOLVED as a fixture defect. Existing disposable approval helper supplies the receipt only in the owned test database; guest denial before approval is asserted. Production approval/visibility rules stay unchanged. Full Analytics group rerun evidence is in VERIFICATION.md |

## Account responsibility matrix — 2026-12-03

| ID | Defect | Status and evidence |
| --- | --- | --- |
| ERR-127 | Anonymizing an account left incoming and outgoing block rows, including block reasons, in the shared identity store | RESOLVED for queued cleanup. The Auth regression covers legacy follow-only tasks, interrupted batches, and unrelated blocks. Gateway verification covers deletion and worker completion |
| ERR-128 | The block list and follow lists could disclose a private account biography through a relationship entry | RESOLVED. Social block reads omit bios. Auth and Social follower/following checks now apply the viewer's policy to each entry and hide blocked and unavailable accounts. Gateway coverage exercises both route families |
| ERR-129 | Desktop privacy settings had no blocked-account list or unblock action outside individual profiles | RESOLVED in the desktop settings panel. Component tests cover list/load failure recovery, pagination after removing the last row, focus, and cancelling old requests when accounts change |

## Challenge package migration — 2026-12-03

| ID | Defect | Status and evidence |
| --- | --- | --- |
| ERR-130 | Arena overview previews included active stored average scores, answer values and option correctness | RESOLVED for Challenge overview. Featured and trending previews use the same contest question redaction as detail and zero scores before deadline. The isolated Gateway suite seeds a stale score and legacy embedded keys and confirms the public preview conceals them |
| ERR-131 | Challenge's shared User schema omitted the suspension fields checked by its authorization middleware | RESOLVED. The identity suite confirms creation succeeds through Gateway and direct Challenge before suspension and receives 403 through both routes afterward with the same current session |

## Media package migration — 2026-12-03

| ID | Defect | Status and evidence |
| --- | --- | --- |
| ERR-132 | Overlapping transfers for one educational upload grant could overwrite or remove the first transfer's file | RESOLVED for concurrent use of an active grant. Both upload paths acquire the same exclusive file reservation. A repeat gets 409 while the first stream completes and retains its original bytes. The fixture verifies the on-disk file and final database state |
| ERR-133 | Node 22 test discovery on Windows treated some directory arguments as module paths and isolated Media tests inherited required values from a local `.env` | RESOLVED for the affected commands. Explicit test paths or patterns discover 53 Media tests and 262 tests across the other changed commands on Node 22. A fresh Media install uses its own fixture configuration |

## Relationship write ordering — 2026-12-03

| ID | Defect | Status and evidence |
| --- | --- | --- |
| ERR-134 | A concurrent follow or block could recreate an edge after a block or account deletion had checked existing relationships. Cleanup could overwrite a neighbor's newer follow count | RESOLVED for tested interleavings. Social owns relationship writes and Auth owns cleanup. Replica-set transactions cover edge changes, follow counts, and lease-protected cleanup. Standalone writes recheck eligibility and remove their late insert. Standalone process interruption, historical backfill, and separate activity or Analytics delivery are open under ERR-004. See [verification](VERIFICATION.md#account-relationship-write-ordering--2026-12-03) |

## Quiz authoring and discovery TypeScript migration — 2026-12-03

| ID | Defect | Status and evidence |
| --- | --- | --- |
| ERR-135 | Quiz media normalization inserted `explanationMedia` when validating a Question Bank entry. The bank contract rejected the Quiz-only field during copy | RESOLVED. The bank still validates caller input strictly and revalidates normalized bank fields through its schema. The bank copy and source-release contention tests passed on the final 41-test run. See [verification](VERIFICATION.md#quiz-authoring-and-discovery-typescript-migration--2026-12-03) |

## Theme and saved-report boundary work — 2026-12-05

| ID | Priority / status | Finding | Evidence / next action |
| --- | --- | --- | --- |
| ERR-136 | Medium / RESOLVED for named cases | Theme history/imports and saved reports relied on casts or unvalidated browser storage; blocked storage getters could escape recovery | Shared Zod Admin theme configuration, validated history entries, own-key/metric narrowing, native browser listener types and real shared-component prop declarations replace 52 frontend lint violations. Actual-source tests verify blocked getters/quota feedback, valid history/replay, malformed records and listener cleanup. Broader browser persistence remains open |
| ERR-137 | Medium / RESOLVED for calculation and component cases | Contrast audit ignored transparency and rounded before deciding AA: alpha 0.1 white returned 21 and raw 4.496170043611544 passed as 4.5 | Alpha-aware sRGB composition, strict supported-color parsing, explicit underlying canvas and unrounded threshold comparisons now run in the actual utility and Admin badges. Unknown colors/backdrops return Not measurable and cannot pass. Ten focused cases and the maintained design suite verify the named defect. Full rendered all-theme/assistive-technology acceptance remains open; see VERIFICATION.md |

## Account matrix recheck and deprecation scan — 2026-12-05

| ID | Defect | Status and evidence |
| --- | --- | --- |
| ERR-138 | Successful session rotation and email confirmation were missing from the account security audit | RESOLVED for explicit and bootstrap refresh and both confirmation routes. Auth coverage checks success counts, replay rejection and restricted fields. Admin coverage checks read permission, expiry and immutability. See [verification](VERIFICATION.md#account-responsibility-matrix-recheck--2026-12-05) |
| ERR-139 | Builder settings treated the Enter key used to confirm composed text as an instruction to save a tag | RESOLVED in the builder. The shared TypeScript hook handles the older Safari event order. The component test covers composing Enter, a closely timed Enter after composition, and an ordinary Enter that adds the tag. Manual browser acceptance remains open |

## Published Quiz TypeScript migration — 2026-12-05

| ID | Defect | Status and evidence |
| --- | --- | --- |
| ERR-140 | Both legacy Quiz challenge creation routes pointed to a manual handler that was no longer imported | RESOLVED. Each alias delegates to the typed manual publisher. The Gateway regression failed with a 500 before the fix and checks published status on both paths. See [verification](VERIFICATION.md#published-quiz-typescript-migration--2026-12-05) |
| ERR-141 | Revision routes recursively followed the Mongoose ObjectId's self-returning `_id` property, causing a 500 for a signed-in owner | RESOLVED for revision history, snapshots and restore using typed document IDs. The Gateway suite verifies ownership and looks up the same quiz by code. See [verification](VERIFICATION.md#published-quiz-typescript-migration--2026-12-05) |
| ERR-142 | The Quiz question endpoint could return answer explanations attached as media before the challenge deadline | RESOLVED in the Quiz question response. The same visibility rule now covers explanation text and media. The Gateway check attaches a real audio explanation and verifies it stays hidden before the deadline |

## Historical resolved defects (retain provenance)

The [original eleven-defect log](../archive/workspace-docs/TEST_READY.md) reports the following fixes. Status: HISTORICAL RESOLVED / RECHECK ON CHANGE. Its former “100% operational” title is not a current release claim.

| ID | Historical defect | Current follow-up |
| --- | --- | --- |
| HIST-01 | Legacy accent colors | Scoped theme/token tests; do not force black/orange into other themes |
| HIST-02 | Sidebar width animation causing layout work | Retain transform/opacity-only motion requirement |
| HIST-03 | Gateway traffic blocked by in-memory Auth limiter | Rate-limit/concurrency suite and proxy trust policy |
| HIST-04 | Internal stack leakage in 500 responses | Security tests and safe logging review |
| HIST-05 | Feedback missing from Admin target schema | Authenticated feedback regression when modifying reports |
| HIST-06 | Missing attempts listing route | Integration route/owner/reveal coverage |
| HIST-07 | Profile update HTTP-method mismatch | Profile contract/component/integration suite |
| HIST-08 | Activity result linked activity ID instead of attempt ID | Activity → result navigation |
| HIST-09 | Guaranteed challenge route 404 | Arena entry/result/standings integration |
| HIST-10 | Local root package symlinks in deployable services | Independent lockfile installs/builds/images |
| HIST-11 | Missing SPA rewrites | Direct-link deployment acceptance |

Additional scoped fixes and actual older results remain in [CRUD findings](../crud-audit/findings.md), [sharing/Marketplace fixes](../sharing-marketplace-fixes.md), [deprecations](../deprecation-remediation.md) and the [source review](SOURCE_REVIEW.md). Do not collapse their stated limitations.
