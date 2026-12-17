# Quiz Core source releases

This increment stores the actual ordered question/answer payload and quiz execution settings in Quiz Core. It does **not** yet attach releases to Marketplace moderation/purchases or change buyer/Attempt delivery. Marketplace purchase manifests still say `live_source_references`. Attached media still refers to live assets, explicitly labelled `live_media_references`; no frozen-byte claim is made.

## Owner API

The existing gateway forwards these routes to Quiz Core:

| Method and route | Purpose |
| --- | --- |
| `POST /api/v1/quiz/:id/source-releases` | Capture the current non-draft, non-competition quiz, using `{ "schemaVersion": 1, "expectedUpdatedAt": "<exact quiz updatedAt ISO timestamp>" }`. |
| `GET /api/v1/quiz/:id/source-releases/:releaseId` | Read the original owner's checksum-verified manifest, including after the live quiz is deleted. |

Both require a current first-party session and the exact owner. Existing Auth suspension/deletion/session-version checks and cookie CSRF protection apply. Integration tokens scoped to private draft operations cannot capture/read releases. Administrators do not get an owner bypass. Missing/cross-owner records return 404; stale, in-progress, draft, competitive or unsupported sources return 409; over-size/deep data returns 413; twenty new captures per quiz per minute returns 429; unsupported transactional storage or corrupt stored records fails closed. Responses use `Cache-Control: private, no-store` and expose only manifest identifiers, hashes, timestamps, count and media-binding status, never answers or file URLs.

Canonical runtime contracts live in `contracts/v1/quiz-source-release.ts`; the generated endpoint description is `contracts/quiz-source-releases-api.v1.json`. Regenerate after contract changes using `node scripts/sync-quiz-source-contracts.mjs`. Contract tests reject stale generated documentation.

## Storage and consistent authoring

Quiz Core owns `QuizSourceRelease` records. They contain the full ordered questions, stable question/option identities, grading data, explanations, grids, bounded JSON settings/media metadata and execution settings. They exclude unrelated author metadata and private upload processing information. SHA-256 over canonical JSON binds owner, source ID, exact source timestamp and content. The first 24 hex characters form a deterministic ObjectId; a matching stored record is verified against the full hash before reuse. Empty JSON objects are retained to keep persistence and hashing consistent. Normal model saves, query/document deletion, replacement, updates and bulk writes cannot mutate releases. Direct database administration remains outside application-model guarantees; reads verify stored integrity.

Capture requires a writable replica set or sharded transactional deployment. Snapshot/majority transactions include a real parent quiz write before ordered question reads and release insertion. Concurrent authoring conflicts/retries rather than yielding a partial replacement. Existing repository interfaces remain, with Mongoose's transaction session propagated through AsyncLocalStorage. Update/delete use cases and question-bank copies perform sequential database work in that same boundary; external social/cache effects stay outside the transaction. Failed replacements roll back question deletion and metadata. Replacement question counts are persisted from the actual replacement, fixing a verified stale-count bug. Active draft-write claims reject capture while a draft edit is in progress.

### Attempt-start coordination (2026-12-03)

Quiz Core replacement/delete/bank-copy and Attempt start share the existing hidden parent fence, using each service's own model/connection. On transactional Quiz storage, a start cannot commit an older question set while replacement/deletion wins. A winning start prevents later replacement/deletion through the existing attempt guards. Snapshot, totals, initial answers and required start outbox rows commit together; HTTP success follows commit, and the existing worker delivers committed events. Normal duplicate starts recover the active Attempt; explicit forceNew remains a restart, not an idempotency key.

Source capture during replacement may return a complete old edition or 409 after retry, depending on commit ordering. It must never return an empty/mixed edition. Clients receiving 409 must reload the exact source timestamp before a new capture; retained releases remain readable and immutable.

Deploy the updated Quiz, Challenge and Attempt instances together against approved transactional **Quiz Core** storage. Mixed old/new writers, standalone failure recovery and other unfenced writers are not covered by this coordination claim. Do not enable this by repointing services at Analytics storage. No automatic replica conversion, backfill or history deletion. Coordinated code rollback must retain attempts, outbox rows and hidden fence fields.

```mermaid
flowchart LR
  Q[Authorized Quiz Core edit / delete / bank copy] --> F[(Existing Quiz parent fence)]
  A[Authorized Attempt start] --> F
  F --> T[Transactional dependent reads and writes]
  T --> C[Commit]
  C --> R[HTTP success]
  C --> O[Outbox worker delivery]
```

This diagram describes the transactional path. Standalone compatibility remains limited; it is not an atomicity guarantee. Controlled interleaving tests use independent Quiz/Challenge/Attempt connection pools and disposable databases, not production load measurements. Run `npm run test:authoring:concurrency` for the combined race and source-release suite.

Challenge publication/update/delete now join that fence using their own model and connection. Publication prevalidates parent and canonical Questions before claiming/writing; media validation stays outside retries. On transactional storage, publication and required created-event persistence commit atomically, concurrent replay returns the same published Challenge, and deletion rolls back both parent/questions on failure. Existing competitive participation prevents deletion; creator-only practice does not, and its immutable Attempt snapshot remains. Metadata saves preserve bank-copy counts; detail reads prefer canonical Questions with the original reveal policy and an embedded-only legacy fallback. This does not add a Challenge source-release product or permit editing started competitive questions.

Attempt answer/time/progress and both submission aliases additionally fence the authorized Attempt itself. On transactional Quiz storage, finalization, Quiz totals, local activity/counter writes and required completion/ranked-submission outbox rows commit together; a losing save reloads terminal state and cannot reopen it. HTTP success follows commit. Versioned Attempt model saves reject stale scalar writes outside a transaction too, and explicit restart advances the version. That optimistic check does not make standalone multi-record writes atomic. Other lifecycle writers, old writer versions and legacy missing-version records still need their rollout/inventory gates; preserve all stored history and optional fences during code rollback.

The existing standalone development database remains unchanged: ordinary authoring retains its previous behavior, and release capture returns 503 rather than pretending the snapshot is reliable. Do not repoint Quiz Core at the Analytics database to enable releases. Production operators must provision/approve transactional **Quiz Core** storage and migrate it through their normal database process. There is no automatic conversion, application-data move or legacy-version backfill.

The implementation follows [Mongoose transaction/session guidance](https://mongoosejs.com/docs/transactions.html) and [MongoDB transaction deployment requirements](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/). Database operations inside these boundaries run sequentially; there are no external payment/social effects to replay during transaction retries.

Payloads are bounded to 1,000 questions, four MiB, twenty nesting levels and 100,000 JSON nodes. Source BSON size is checked before loading question documents. Existing Question model validators are reused; unsupported/invalid records require builder review. Validation responses/log messages do not include offending answers.

Quiz Core's local User projection now includes Auth-owned suspension fields, fixing the pre-existing suspension check's missing data without changing ownership of account state.

## Verification

- `npm run test:quiz-source-releases`: builds canonical contracts and Quiz Core, then uses the existing isolated stack runner to start its own standalone/replica databases and Quiz service on temporary loopback ports. Set `MONGOD_BINARY` to the installed MongoDB binary when it is not on PATH. It checks the real service health and runs HTTP/database tests in randomly named disposable databases, without requiring or changing development database processes. Cleanup stops only owned children and validates its exact temporary directory before removal; test database drops additionally check their exact generated name and loopback connection.
- Direct `node --test tests/quiz-source-releases.test.mjs` is available when local standalone port 27017 and a `quizfocusAnalytics` replica on 27018 are already running. Optional `QUIZ_RELEASE_TEST_REPLICA_PORT` and `QUIZ_RELEASE_TEST_STANDALONE_PORT` are validated port numbers only; this mode never initializes/changes their existing replica configuration or application data.
- The existing isolated stack runner supplies its own temporary database ports and includes this suite in default integration/CI runs. The tests never consume a production URI.
- Covered: sessions, suspended users, cross-owner access, CSRF, malformed/stale input, concurrent replay, safe manifests, rollback, paused concurrent replacement, concurrent bank ordering/counts, limits, mutation prevention, corrupted storage, retained history and standalone refusal.
- Existing Quiz Core authoring/draft/scoring/access regression suite, canonical contract tests, gateway forwarding tests, strict build and targeted TypeScript lint are required alongside these tests.

## Remaining to finish purchased source protection

1. Media-owned immutable file/derived-rendition releases and retention, including question accessibility assets.
2. Exact release manifests for listing submission/moderation; editing creates a new reviewed edition.
3. Purchase/license bindings to those reviewed release manifests, preserving old reference-bound records truthfully.
4. Quiz/Attempt/Media delivery from the licensed edition, with existing concealment/scoring/timer rules and explicit takedown policy; missing new releases must never fall back to live content.
5. Buyer upgrade policy, source-removal/access audits, migration inventory, cross-service recovery tests and rendered seller/buyer review.

Provider adapters, financial ledger, payouts, reviews and the remaining enterprise phases retain their original scope. Prepared provider endpoints remain disconnected until the operator connects an approved provider; this release work creates no payment or seller-approval authority.

Verification recorded on 2026-11-25: ten isolated source-release checks, all 83 existing Quiz Core tests, 49 canonical contract tests and five gateway checks passed. Quiz strict compilation and targeted lint passed. Production Docker packaging now carries the shared contracts and compiled JavaScript only, but the local Docker engine was unavailable for a container build. No production deployment or normal local-service restart was performed.
