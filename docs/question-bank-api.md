# Question bank API and integrity rules

Question bank routes remain under `/api/v1/quiz/bank`, through the existing Gateway and Quiz authentication middleware. Every record is scoped to its owner; bank ownership alone does not grant access to another user's target quiz.

| Operation | Method/path | Existing response |
|---|---|---|
| List/search/filter | `GET /api/v1/quiz/bank` | `data.items`, `total`, `page`, `limit`, `totalPages` |
| Create | `POST /api/v1/quiz/bank` | 201 with `data`; equivalent ordinary request returns 200, `isDuplicate: true`, existing record |
| Read | `GET /api/v1/quiz/bank/:id` | `data` |
| Edit | `PUT /api/v1/quiz/bank/:id` | `data`, incremented `version` |
| Delete | `DELETE /api/v1/quiz/bank/:id` | Success message; copied quiz snapshots remain intact |
| Save quiz questions | `POST /api/v1/quiz/bank/from-quiz/:quizId` | `data.addedCount`, `duplicateCount`, `totalExamined` for nonempty sources |
| Copy into quiz | `POST /api/v1/quiz/bank/use/:id` with `{targetQuizId}` | 201 with the independent new Question document |

The existing empty-source bulk-save response retains its legacy top-level counts. This compatibility exception is not represented as a new response envelope.

## Runtime validation

Canonical requests are in `contracts/v1/question-bank.ts`. Unknown/privileged fields are rejected. Prompts, explanations, tags, options, JSON answers, media arrays, filters and page sizes are bounded. Option nulls, string booleans, malformed pagination and object target IDs receive 400 rather than being cast or causing runtime errors. Structured answers are limited to JSON primitives/arrays/plain objects, 12 nesting levels, 2,048 visited nodes and 64 KiB; code/written-answer content is not case-folded or whitespace-collapsed for duplicate comparison.

List accepts `search` (200 characters), `category`, `difficulty`, `tag`, `page` (1–100000) and `limit` (1–100). Search escapes regular-expression syntax. Ordering is `createdAt DESC, _id DESC` so equal timestamps have a stable tie-breaker.

Bank questions may be unfinished. Media references are still normalized and owner-verified through the existing Quiz/Media validation service before create/edit/import/copy. This includes historical references when copied. Draft accessibility review is permitted to remain incomplete; copying to a live quiz requires publication-ready media and a supported, answerable scored question. A copied Question must still satisfy its existing persistence schema, including structural option requirements.

## Versions and safe edits

Send the version returned by GET in PUT, for example `{ "version": 3, "explanation": "Revised explanation" }`. A stale expected version returns 409. Every write also compares the loaded version atomically, so overlapping writes cannot silently replace each other. Existing callers may omit the version; this preserves compatibility but does not detect a client that edits an already-stale form after another edit has completed. New clients must supply it. Legacy missing-version records advance to version 2 on their first accepted edit.

Create defaults are explicitly removed from the partial-update schema. Omitting options/media/tags/explanation never clears them. Explicit empty values clear optional fields. A failed media check or stale/conflicting write leaves the previous record intact.

## Duplicate behavior and existing data

The semantic fingerprint includes the prompt, question type, choice/expected-answer semantics, question media and option media. Choice ordering and transient upload/review flags do not create false differences. Distinct written answers or distinct attached assets do not collapse into the same question. Explanations, categories and tags remain outside question-equivalence identity, preserving the existing deduplication purpose.

Old fingerprints are retained and queried using the existing owner/fingerprint index. Candidates are compared using the current semantic algorithm; no destructive rehash or deletion of historical duplicates runs. New ordinary records have `deduplicated: true` and a partial unique owner/fingerprint index named `bank_owner_semantic_unique`. The service waits for model/index initialization before ordinary creates/edits. Concurrent ordinary creates return one created record and duplicate responses referring to that record. Conflicting ordinary edits return 409.

Existing forced-copy behavior remains: body `force: true` or query `force=true` explicitly allows another bank record. Forced and historical entries are outside the new partial unique constraint. They are not silently deleted or converted. Normal creates and bulk quiz imports share one storage service. Bulk imports validate all source questions/media first, then store independent idempotent questions; a storage interruption can leave earlier questions committed, and a retry reuses them. This is not an all-or-none bulk transaction.

## Quiz rules and limitations

Bank copies reuse Quiz Core's attempted-quiz immutability and ten-question challenge limit. They update question count and total marks and allocate independent Question records. Source bank edits/deletion never mutate quiz snapshots. Live copies, draft publication, manual publication and ordinary published-question replacement share the publication policy for supported types, valid choice labels, consistent selections and expected written answers.

Transactional deployments reuse the existing authoring boundary. Standalone simultaneous quiz-copy/start/publication transitions, failure rollback and all derived caches remain separate acceptance work. The desktop management slice below is implemented with component/API acceptance. Whole-browser mutation/accessibility/theme acceptance remains open; mobile stays deferred. See [audit matrix](crud-audit/matrix.md) for exact scope and remaining work.

Since 2026-12-03, Quiz Core replacement/deletion/bank-copy and Attempt starts use the existing hidden parent fence within their transactions. Controlled races verify matching snapshot/order/count/marks, rejection of edits after a winning start, absence of successful starts against deleted quizzes and the ranked ten-question limit. This requires both service versions and transactional Quiz storage; standalone and Challenge-service authoring/publication remain separate gates. Source capture overlapping an edit can return 409 rather than a partial edition; reload the current source timestamp before retrying capture.

Verification uses `contracts/tests/question-bank.test.ts`, Quiz service policy/fingerprint tests, and isolated Gateway/Auth/Quiz/Media/MongoDB cases in `tests/integration/desktop-updates.test.mjs`.

## Desktop management and response boundary (2026-12-01)

Open `/question-bank` from Dashboard > Quiz management. Page-specific sidebar controls create private questions, import from owned quizzes and search/filter. The editor supports fourteen existing types, bounded structured expected answers, question/choice media through the existing Media editor, tags and difficulty. Type changes preserve data; Quiz Core remains responsible for publication, attempts and challenge limits. No forced-duplicate UI or automatic mutation retry.

The existing authenticated Axios transport supplies a 15-second timeout and cancellation. Canonical list/read/create/import/copy/quiz-picker responses are validated and bound to current owner, requested question/page/target. Late responses cannot cross account changes. Bank responses use `Cache-Control: private, no-store`. Legacy empty imports normalize to canonical counts in the client.

DELETE optionally accepts `{ "version": 3 }`; stale owned records return 409, missing/foreign records 404, malformed versions 400. Older callers may omit it; new desktop callers always send it. Clearing an expected answer explicitly sends null because omitted update fields preserve existing values. Deletion does not delete quiz copies or media bytes.

Drafts use best-effort account/tab sessionStorage recovery, including unfinished prompt/label text; server save validation remains strict. Confirmations protect explicit discard/deletion; failures retain edits. Before-unload warnings and internal-link guards complement recovery; browser history changes rely on backup. Invalid numeric tokens are not guaranteed to survive recovery. Local recovery is not server persistence. Unknown copy outcomes require checking the target before retry; imports reuse equivalent saved questions.

Commands: `npm run test:question-bank:ui` for focused behavior; `npm run verify:question-bank` for contracts, bank/media UI, Quiz Core and disposable Gateway integration. See [test setup](maintenance/TEST_COMMANDS.md) and [executed evidence](maintenance/VERIFICATION.md). Sixteen bank, four media, 92 Quiz, 62 contracts and 15 Gateway checks passed. Live browser was read-only; ERR-013 tracks the remaining browser matrix.
