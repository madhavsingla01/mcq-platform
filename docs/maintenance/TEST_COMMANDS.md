# Test commands

Run from `mcq-platform` (PowerShell: `npm.cmd` can replace `npm`). Node 22 and installed package dependencies are required. Commands exist; existence is not proof they currently pass. See [actual runs](VERIFICATION.md) and [open errors](ERRORS.md).

## Choose a test group

| Purpose | Command | What it establishes |
| --- | --- | --- |
| Smoke | `npm run verify:smoke` | Contracts plus Gateway runtime checks |
| Runtime contracts / SDK | `npm run verify:contracts` | Zod response/request contracts and typed SDK behavior |
| Analytics / Studio | `npm run verify:analytics` | Contracts, projection validation, Analytics service tests and isolated ingestion/replay/Studio/Gateway reports; requires MongoDB/media tools |
| Component behavior | `npm run verify:ui` | Navigation/themes, Marketplace and media JSDOM checks |
| Smoothness guardrails | `npm run verify:smoothness` | Scoped theme/navigation/component rules; **not FPS, INP or real browser smoothness** |
| Concurrency / load management | `npm run verify:concurrency` | Gateway/Auth rate-limit tests; not all domain races |
| Failure recovery | `npm run verify:recovery` | Disposable remote/draft/desktop integrations: retry, revocation, idempotency and cleanup |
| Security | `npm run verify:security` | Identity, production cookie/CSRF boundaries and dependency audit |
| Marketplace | `npm run verify:marketplace` | Seller/buyer UI, service tests and isolated test-payment/moderation/social flows |
| Question bank | `npm run verify:question-bank` | Contracts, bank client/editor/recovery, media controls, Quiz Core and isolated desktop Gateway workflow |
| Quiz authoring | `npm run verify:authoring` | Contracts, Quiz/Attempt/Challenge service tests, Gateway compatibility, transactional publication/start/submission/progress isolation, timer/secrecy invariants and injected rollback |
| AI / MCP / integrations | `npm run verify:ai` | Service/SDK, MCP, remote OAuth/webhook and draft integration |

Preview any grouped run without executing it: `npm run verify:ai -- --plan`. List all plans: `node scripts/test-groups.mjs --list`. Plans are not test evidence. Grouped runs execute sequentially, stop on failure and save command/exit/duration summaries under `.runtime/test-results/`. Console output contains details; reports do not store credentials.

## HTTP load, stress and soak

These GET-only tests require an **explicit local disposable target**. Start `npm run verify:serve` in a separate terminal and read its Gateway address (also written to `.runtime/verification.json`). Keep that terminal running; it owns its temporary services/database. Do not target your working development database or live public systems. Stop the serving runner with Ctrl+C when finished.

```powershell
# Use the actual temporary Gateway port printed by verify:serve.
npm run test:load -- --target=http://127.0.0.1:PORT/api/v1/health
npm run test:stress -- --target=http://127.0.0.1:PORT/api/v1/health
npm run test:soak -- --target=http://127.0.0.1:PORT/api/v1/health

# Custom bounded stages and explicit acceptance budgets (milliseconds / percent)
npm run test:load -- --target=http://127.0.0.1:PORT/api/v1/health --stages=5,25,50 --duration=10 --max-p95=1500 --max-error-rate=1

# Harness-only self-check: never evidence of QuizFocus capacity
npm run test:load:harness
npm run test:load:regression
```

Replace PORT with a number. Alternatively set `QUIZFOCUS_PERFORMANCE_TARGET` in the shell. No target → failure, unreachable/non-2xx probe → failure, **no silent mock substitution**. Allowed: 1–10 stages, 1–500 concurrent workers, .05–60 seconds per stage. Stress defaults to 10/50/100/250/500 workers for 5 seconds each; soak repeats 25 workers for three 60-second stages. This is a short local soak, not a long production endurance test.

Every stage reports counts, HTTP status distribution, 429s, error rate, RPS and approximate integer-millisecond p50/p95/p99. Non-2xx including 429 count against the availability budget. Rate-limit correctness belongs in the concurrency/security suites. Failure budgets produce a nonzero exit. JSON artifacts identify fixture-only vs local-target. A health endpoint does not measure authenticated authoring, database contention, upload capacity or integrity. Do not infer a bottleneck cause from latency alone.

## Browser smoothness and accessibility acceptance

No automated whole-browser FPS/INP suite currently certifies this project. Keep this gate OPEN until a measured browser trace exists. Use the browser on the release candidate: dashboard sidebar resize/collapse, search open/close, themes, inline profile sections, message attachments and listing editor. Test each built-in theme, keyboard operation, reduced motion and narrow/wide layouts. Save a trace showing frame timing/long tasks, interaction latency, dropped frames/layout shifts, exact browser/device/build and steps. Use transform/opacity, <=300 ms transitions and existing easings. A static rule or passing component test cannot close this gate.

## Individual checks and release gates

```powershell
npm run typecheck
npm run lint:types
npm run lint:theme
npm run contracts:test
npm run test:unit
npm run test:services
npm run test:sdk
npm run test:design-ui
npm run test:marketplace:ui
npm run test:media:ui
npm run test:invariants
npm run test:integration
npm run test:integration:desktop-updates
npm run test:integration:analytics
npm run test:integration:drafts
npm run test:integration:mcp
npm run test:integration:remote
npm run test:integration:marketplace
npm run test:integration:marketplace:moderation
npm run test:integration:marketplace:social
npm run test:quiz-source-releases
npm run test:authoring:concurrency
npm run test:media-source-releases
npm run test:listing-source-preparations
npm run test:media
npm run desktop:build
npm run mobile:build
npm run security:audit
npm run test:ci
npm run audit:crud
npm run types:inventory
npm run maintenance:update
npm run maintenance:check
```

Service-local targeting: `npm --prefix services/marketplace-service test`, `npm --prefix services/auth-service test`, `npm --prefix services/message-service test`, `npm --prefix services/media-service test`. Check the owning package script before adding flags; Jest and Node test-runner flags differ. Legacy files containing “stress” may only test simulations or source invariants; their filenames are not capacity evidence.

## Integration prerequisites

`MONGOD_BINARY` points to mongod when absent from PATH. Media suites require `MEDIA_FFMPEG_PATH`, `MEDIA_FFPROBE_PATH`, and real `CLAMSCAN_PATH` plus current signatures via `CLAMSCAN_DATABASE_PATH`. Paths must refer to installed executables/files, not copied sample placeholders. The verification runner provisions isolated databases/ports and cleans only its children. Docker image execution needs a running Docker engine. Provider stubs/test payment fixtures never establish real India payments, tax, payouts, external OAuth or actual AI client compatibility.

Question-bank UI only: `npm run test:question-bank:ui`. Included in `verify:ui` and `test:ci`; full named group needs the same isolated stack tools as desktop integration. Mobile stays deferred.

`npm run test:integration:drafts` launches a focused fixture with Gateway, Auth, Quiz, Challenge, Parser, Media and AI Integration. It checks their own readiness endpoints and exercises both integration drafts and direct Quiz Core import commits.

`npm run test:security:production` runs Gateway and Auth against one disposable MongoDB instance. Auth runs in production mode to exercise cookie attributes, origin checks, CSRF, session rotation, revocation and refresh limits.

`npm run test:authoring:concurrency` runs the isolated transactional Quiz/Challenge/Attempt interleavings, publication/deletion rollback, competitive/practice rules, creatorless/session compatibility, overlapping submission/progress/restart guards, completion/event rollback, shared totals and source-release compatibility (MongoDB required). It is distinct from Gateway/Auth rate-limit tests and HTTP throughput/stress; it does not measure application capacity.

Theme/Studio boundary checks: `node --test --test-concurrency=1 tests/theme-type-boundaries.test.mjs tests/analytics-studio-ui.test.mjs`. Theme boundary cases are also in `npm run test:design-ui`, reached through `verify:ui` and the quality workflow; Studio cases remain in `test:unit`. The new tests load actual production modules, rather than relying on the older theme helper's copied schema/history implementation. Runtime/browser FPS, complete CSS color semantics and multi-key storage atomicity are not established by these component checks.


Contrast regression targeting uses the same actual-source boundary file: `node --test tests/theme-type-boundaries.test.mjs`. It covers raw 4.5/3 threshold boundaries, translucent foreground/background composition, accepted personal-theme color forms, invalid/unresolved input, all built-in preset token audits and the Admin failure badges. Included in `test:design-ui`; it measures token math and JSDOM behavior, not rendered-page contrast or browser frame timing.
