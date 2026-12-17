# TypeScript migration checklist

**Status** — In progress. The build and test pipeline checks the converted files in strict mode. Services and apps with a mixed source tree still contain JavaScript that needs migration.

## Audit

The initial source inventory at commit `687da8f` counted 756 JavaScript/JSX files and 15 TypeScript files across the platform. Only AI Integration had a production TypeScript build. The 2026-12-05 inventory counted 586 TypeScript files and 515 JavaScript/JSX files, including tests, scripts and Vite configs.

Run `npm run types:inventory` for the package totals or `npm run types:inventory -- --json` for every path. The inventory reads the current checkout, including newly created and renamed files. It excludes ignored dependencies and build output.

| Package | TypeScript | Remaining JavaScript |
| --- | ---: | ---: |
| Desktop web | 79 | 143 |
| Mobile web | 3 | 30 |
| Shared contracts | 39 | 0 |
| SDK | 2 | 2 |
| Social Core | 1 | 32 |
| API Gateway | 9 | 4 |
| AI Integration | 35 | 3 |
| Analytics | 37 | 5 |
| Attempt | 73 | 0 |
| Auth | 45 | 0 |
| Challenge | 25 | 0 |
| Media | 41 | 0 |
| Admin | 26 | 0 |
| Marketplace | 74 | 23 |
| Message | 16 | 9 |
| Parser | 0 | 73 |
| Quiz | 80 | 39 |
| Social Comments | 0 | 4 |
| Social Feed | 0 | 5 |
| Social Interactions | 0 | 4 |
| Root tests and tooling | 1 | 139 |

## Completed

- [x] Marketplace Service runtime compiles in strict mode without a JavaScript bridge. Listing and entitlement validation still enforce pricing, content reference compatibility, and the prohibition on embedding quiz content. Ownership checks use limited MongoDB projections. The three service test files remain in JavaScript.
- [x] Message Service startup, HTTP auth and CSRF middleware, route and identifier validation, chat budgets and serialization, session checks, Socket.IO input handling, and the Message and Conversation models compile in strict mode. Messaging recognizes existing account suspension flags on the shared user collection. The controller, data access and send/edit/delete business service still use JavaScript.

- [x] Admin Service runtime source compiles in strict mode without a JavaScript bridge. The unit suite also compiles as strict TypeScript. The System Health page validates its API response and displays connection status without database URLs. Admin user details omit stored session refresh credentials.
- [x] Quiz Service boot, database setup, legacy attempt relay, question model, and media validation compile in strict mode. Quiz authoring validates returned Media Service asset metadata before publication and preserves the existing cover storage path.
- [x] Quiz Service routes, JWT and request validation, discovery handlers, shared-collection models, authoring use cases and repositories, and six package test suites compile in strict mode. Existing Quiz and Attempt storage schemas and route aliases are retained. The primary quiz controller, parser, attempt compatibility helpers and remaining tests still use JavaScript.
- [x] Quiz manual authoring, draft lifecycle, publication, mapped-upload reads and import commits compile in strict TypeScript. Both router aliases use the typed manual handler. The shared normalizer, draft write lease, question replacement and Upload model also compile in strict mode, as does the draft lifecycle test suite.
- [x] Published Quiz reads, lists, creation, editing, deletion and cover changes compile in strict TypeScript. Both router aliases use the typed handlers and the existing edit/delete use cases. Revision history resolves IDs through the typed Quiz document, and the legacy challenge aliases delegate to the typed manual publisher.
- [x] Root strict compiler settings, package type checks, CI enforcement, and lint rules for explicit `any`, type assertions, non-null assertions, and TypeScript suppression directives.
- [x] Gateway boot, proxy and WebSocket routing, request context, dependency health, rate limits, security middleware, audit logging, and a converted contract test.
- [x] Auth runtime, all eight service test files, and the administrator CLI compile in strict mode with `allowJs` removed. Account and profile controllers retain the existing routes, session checks, account field validation, and Social and Media service boundaries.
- [x] Social Core follow, unfollow, block, and unblock persistence uses a strict TypeScript module shared by the existing routes. The Social services load the module on Node 22. The remaining Social controllers and models still use JavaScript.
- [x] Attempt runtime, repository interfaces, six use cases and four Jest suites compile in strict mode. Both compiler configurations omit `allowJs`. Attempt's former parser, upload and cache copies had no callers and were removed. The package preserves the compiled use-case paths used by the platform invariant suites.
- [x] Challenge's runtime and tests compile in strict TypeScript. That includes authoring and read controllers, shared-collection models, delegation and sessions, media validation and the event outbox. Both compiler configurations omit `allowJs`.
- [x] Media source and all six test suites compile in strict TypeScript with `allowJs` removed. Typed boundaries cover image and clip processing, account and guest access, educational resources, chat attachments and Marketplace licenses. The educational upload path now claims a file exclusively for its grant, preserving the first writer on overlap.
- [x] AI Integration HTTP dependency responses enter as `unknown` and the identity adapter validates the fields it uses. Existing service-local build and runtime remain in use.
- [x] Both React entry points, desktop Axios and error normalization, media and challenge clients, answer choice and accessible playback components, competition standings, submission calendar, desktop error boundary, and mobile API client and auth store.
- [x] Version 1 Zod contracts for Gateway errors, users and sessions, quiz/challenge summaries, attempts and reveal permissions, standings, media, and submission activity. App consumers parse media responses, standings, calendars, and mobile login/bootstrap responses. Integration tests check actual Gateway responses against the schemas.
- [x] Per-service build and runtime image configuration for Gateway, Auth, Attempt, Challenge, Media, Admin, Quiz, Marketplace, and Message. TypeScript is a development dependency. Each service builds inside its own directory and runs emitted JavaScript. Database schemas, collections, and indexes retain their existing names.

## Remaining migration sequence

- [ ] Finish typing the main Quiz controller’s file-based generation, analytics, leaderboards and remaining attempt compatibility code before completing builder and drag/reorder state. Convert Parser against the existing spreadsheet and PDF fixtures. Preserve attempt snapshot and review compatibility during both migrations.
- [ ] Finish the Message controllers, storage operations, socket event outputs and service tests. Convert the four Social services and the three Marketplace tests. Review cross-service imports and service-local database projections before changing persistence types.
- [ ] Complete both React app trees and convert applicable test and configuration files. Run the existing browser-level workflows for quiz authoring, timed attempts, and accessibility after their owning modules have been converted.
- [ ] Disable transitional `allowJs` in app and mixed-service configs once dependency graphs are converted. Review remaining obsolete service-local modules with no consumers. The Gateway runtime already compiles from TypeScript. Verify full runtime validation coverage and enable type-aware linting for unsafe flows.
- [ ] Repeat fresh lockfile installs, production image builds, and the full end-to-end matrix before marking the migration complete.

## Verification

The 2026-12-05 published Quiz increment passed 98 service tests, 15 Gateway checks, 41 concurrency and source-release checks, 22 compatibility checks, scoped lint and repository type checking. See [published Quiz evidence](maintenance/VERIFICATION.md#published-quiz-typescript-migration--2026-12-05).

Quiz passed 98 package tests on Node 22 and 26, 104 isolated integration checks across transactional authoring, drafts, Analytics and desktop Gateway workflows, and 42 compatibility probes. A clean Node 22 install built the package and loaded all four emitted routers with production dependencies. The repository typecheck passed. See [Quiz verification](maintenance/VERIFICATION.md#quiz-authoring-and-discovery-typescript-migration--2026-12-03).

Media passed all 53 package tests on Node 22 and 26 and 124 isolated checks across media, desktop, security and source-release suites. The clean Node 22 package loaded emitted routes with production dependencies after pruning. Explicit file patterns preserve the test suites on Node 22. See [current verification](maintenance/VERIFICATION.md#2026-12-03--strict-media-package).

Challenge passed its four service tests on Node 20 and 26, 95 isolated Gateway checks, two token-parity checks, and 12 platform invariant tests. A clean Node 20 install loaded the emitted routes after pruning development dependencies. See [current verification](maintenance/VERIFICATION.md#2026-12-03--strict-challenge-package).

The fully typed Attempt package was verified through its emitted test and application entry points. The authoring, security and desktop Gateway suites passed 87 checks. The 12 platform invariants include imports of Attempt's compiled start and submit use cases. See [current verification](maintenance/VERIFICATION.md#2026-12-03--strict-attempt-package) for the clean-install and runtime checks.

The latest Attempt increment passed 23 service tests on Node 22 and 26, 28 isolated security and architecture checks, and 41 isolated authoring, concurrency and source-release checks. The security suite exercised the same current session before and after suspension through Gateway and direct Attempt.

The 2026-12-03 Auth and Attempt increment passed repository type checking, scoped Auth and Attempt lint, 21 Auth tests from fresh lockfile installs, 23 Attempt tests, two session parity tests, and 45 isolated Gateway checks across the security and desktop integration suites. Media database startup now narrows the MongoDB connection before creating audit and download indexes. All 52 Media tests passed, and the repository-wide lint gate fell from 279 to 275 errors. See [current verification](maintenance/VERIFICATION.md) for the executed commands.

The dependency audit flagged older Mongoose lockfile entries in Auth, Attempt, Message, Parser, Quiz, and Social. Those entries now resolve to Mongoose 8.24.9 within the existing version ranges. Zod is pinned to 4.6.7. Parser and Quiz use SheetJS 0.20.3 from the official distribution. Attempt removed SheetJS and Papa Parse with its unused parser copies. The Vite audit exceptions still apply.

The strict projects report zero compiler errors for the TypeScript currently included. The web apps and mixed services deliberately use `allowJs` with `checkJs: false` while their remaining modules are converted. A passing type check therefore applies to the TypeScript portion of those packages.

Run these commands from the platform directory. For production web builds, supply the desktop Vite configuration from its existing environment file or use the values configured in the quality workflow. For isolated integration tests, set `MONGOD_BINARY` if `mongod` is absent from PATH. The media suite uses FFmpeg and FFprobe.

| Command | Coverage |
| --- | --- |
| `npm run test:ci` | Passed 436 tests, strict compilation, type lint, and both production web builds |
| `npm run test:integration` | Isolated MongoDB, the real Gateway and services, 134 end-to-end cases, and 43 lifecycle, messaging, and identity integration tests |
| `npm --prefix services/marketplace-service test` | 98 Marketplace service, domain and authorization tests |
| `npm --prefix services/message-service test` | 6 messaging validation, policy, routes and index tests |
| `node --test tests/adversarial-marketplace-service.test.mjs` | 22 Marketplace boundary tests against emitted JavaScript |
| `npm run test:media` | 13 media, access, review, and import cases against the isolated stack |
| `npm run test:invariants` | 12 attempt, identity, and standings invariants |
| `npm run test:security:production` | 1 isolated test covering origin, cookies, CSRF and refresh behavior in production Auth |
| `npm run test:concurrency` | 5 Gateway and Auth rate-limit checks |
| `npm run security:audit` | Passed with the repository's existing exceptions |
| `docker compose config --quiet` | Compose configuration validated |

Both Vite dev servers served the TypeScript entry point and imported shared contracts. Clean standalone Gateway, Admin, and Quiz installations built from their own lockfiles. The Gateway loaded its emitted code after development dependencies were removed, and the Admin and Quiz entry points passed syntax checks in the same production-only dependency layout. Clean standalone Marketplace and Message installs built from their lockfiles. Their emitted modules loaded with production-only dependencies. Docker image execution and manual browser and screen-reader passes remain unverified. The Docker daemon was unavailable on the development machine.

The isolated end-to-end runner creates its own administrator in the disposable database. When running the runner against an existing test environment, provide a dedicated test account using `QUIZFOCUS_TEST_ADMIN_EMAIL` and `QUIZFOCUS_TEST_ADMIN_PASSWORD`.

## Frontend type enforcement — 2026-12-05

The existing [system listener](../apps/desktop-web/src/design-system/context/systemThemeListener.ts), [contrast utility](../apps/desktop-web/src/design-system/utils/contrast.ts), [Admin theme workspace](../apps/desktop-web/src/pages/Admin/ThemeManager/AdminThemeManager.tsx) and [Studio](../apps/desktop-web/src/pages/Studio/Studio.tsx) now pass the assertion/any lint rules without bypasses. Admin configuration has a [shared Zod schema](../contracts/v1/admin.ts); storage and metric keys are narrowed at runtime. Native shared-component props replace consumer casts, but components/ui/index.jsx remains JavaScript with unchecked implementation internals. This is enforcement progress, not completion of frontend migration. Current contracts/design tests, Node 22 compatibility, builds and remaining lint are recorded in maintenance/VERIFICATION.md. ERR-137 keeps actual contrast correctness open.
