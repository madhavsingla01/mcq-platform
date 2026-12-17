# QuizFocus deprecation remediation

## Verification on 5 December 2026

- The legacy scan checked 978 files. The builder tag input now preserves IME confirmation, including the older Safari event order, through the shared TypeScript hook. Parser sorts the array already produced by filtering, and its existing content fingerprint stays identical.
- The repeat scan has one remaining match. The SDK retains its deadline timer to keep Node alive until a stalled token provider settles or times out. The five SDK tests passed, including the stalled provider regression. A scan of 21 npm lockfiles found zero deprecated entries.
- The [verification log](maintenance/VERIFICATION.md#account-responsibility-matrix-recheck--2026-12-05) records the traced Auth, Admin, Parser, Gateway and component checks. Raw scan output is in `.runtime/account-crud-legacy-scan-final.json`.

## Verification on 3 December 2026

- The traced theme tests found two calls to deprecated `module.register()`. Both now use the shared [source resolver](../tests/register-source-resolver.mjs) and Node's synchronous `registerHooks()`. All 82 design UI tests passed with zero Node deprecation warnings. Node still emitted an experimental warning about local storage. [Node module hooks](https://nodejs.org/api/module.html#customization-hooks)
- The new legacy scan found two Quiz Service cases of copying arrays before sorting. Both now use `toSorted()` on Node 22, and all 95 Quiz Service tests passed, including answer validation and fingerprint checks. The repeat scan reports one SDK timeout match. The timer keeps a Node process alive until the deadline when a custom token provider or fetcher has no pending I/O. All five SDK tests passed.
- The traced Auth service suite, session and rate-limit checks, and the isolated production Gateway test passed without Node deprecation warnings. Full test and image coverage remains open in the [verification log](maintenance/VERIFICATION.md).
- The [account CRUD verification](maintenance/VERIFICATION.md#account-crud-matrix--2026-12-03) repeated tracing for Auth, Admin, Social Core, the isolated Gateway suites, desktop tests and build, and the SDK. These runs emitted zero deprecation warnings. The updated legacy scan checked 952 files and matched the same SDK timer. The SDK test confirms that the deadline fires when a token provider stalls.
- The [relationship update](maintenance/VERIFICATION.md#account-relationship-write-ordering--2026-12-03) refreshed the legacy scan over 959 files and found zero deprecated entries in checked-in npm lockfiles. The SDK deadline remains the sole legacy-scan match. This timer keeps Node alive long enough to resolve or reject a stalled custom provider.

## Implementation status on 30 November 2026

- Gateway now uses `http-proxy-middleware@4.2.2` and its Dockerfile uses Node 22. Desktop Tailwind is on 4.3.5. Traced Gateway HTTP and Socket.IO requests and both web builds completed without the original Node deprecation warnings. Eleven focused Gateway, Social, and launcher tests passed on Node 22.23.5. An isolated Windows launcher run started a fresh npm child without `DEP0190`.
- The remaining deprecated npm packages were upgraded or removed. Jest 30.5.2 still resolved deprecated `glob@10` through Babel's coverage dependency, so the four Jest packages override that specific dependency to `test-exclude@8.0.0`. The lockfile scan finds zero deprecated entries.
- The refreshed web scan reported 38 matches. It now reports only the SDK timer. The timer keeps Node running long enough to time out an injected token provider or fetcher with no I/O, and the SDK test covers that behavior. Local DOM checks covered both theme bootstraps, the tag input's IME handling, and the desktop sorting fallback.
- Type checking, the unit, contract, and SDK suites, and the Media and Marketplace UI suites passed. The service test command stopped at a Social Feed assertion that expects an older route list without the block and report endpoints. Gateway, Quiz, Parser, Attempt, and Social Core passed before that assertion, and all 51 Media service tests passed separately. Repository-wide lint reported 290 errors.
- Existing processes occupied the configured gateway and auth ports. The Docker daemon was unavailable, so the Docker images and a fresh full stack startup remain unverified.

## Original audit on 23 November 2026

Commands ran on Windows with Node v26.13.1, npm 11.20.0, and `modern-web-guidance` 1.0.1. Paths in the commands are relative to `mcq-platform`.

## 1. Node runtime warnings

### DEP0060 in API Gateway proxying

**Reproduced.** `node --trace-deprecation --test tests/social-split-http.test.mjs tests/social-domain-routing.test.mjs` passed all five tests and traced the warning to `http-proxy/lib/http-proxy/index.js:50`, called by `http-proxy-middleware` during a Social route request. The gateway resolves `http-proxy-middleware@3.0.7` to `http-proxy@1.18.1`, which calls `util._extend`. See the [gateway proxy setup](../services/api-gateway/src/server.ts#L137) and [Node DEP0060](https://nodejs.org/api/deprecations.html#dep0060-util_extend).

1. Move the gateway build and runtime images from Node 20 to at least Node 22.15.0 in its [Dockerfile](../services/api-gateway/Dockerfile). Use the same supported Node line for the gateway in local development and CI. `http-proxy-middleware@4.2.2` declares `^22.15.0 || ^24.0.0 || >=26.0.0` and uses `httpxy`.
2. Upgrade `http-proxy-middleware` to `4.2.2` in the gateway manifest and regenerate its lockfile. Check the resolved dependencies with `npm.cmd --prefix services/api-gateway ls http-proxy http-proxy-middleware httpxy --all`. Review `makeProxy` and the explicit WebSocket upgrade handler against the v4 API. [Upstream v4 documentation](https://github.com/chimurai/http-proxy-middleware)
3. Run the gateway build, gateway tests, and the Social proxy trace above. Verify the upstream path, streamed request bodies, headers and cookies, timeout responses, and `/socket.io` upgrade routing. Exercise a real proxied request to confirm `DEP0060` is gone.

### DEP0205 in desktop builds

**Reproduced.** The desktop `vite build` passed and traced deprecated `module.register()` to `@tailwindcss/node@4.2.4`, loaded by `@tailwindcss/vite@4.2.4`. The mobile build passed with no Node deprecation warning. Both apps also returned HTTP 200 without a warning in isolated Vite HTTP proxy smoke tests.

Upgrade the desktop dev dependencies `tailwindcss` and `@tailwindcss/vite` together to a compatible 4.3.x release. The fix shipped in 4.3.1, and 4.3.5 declares Vite 5.4 support. Confirm `npm.cmd --prefix apps/desktop-web ls @tailwindcss/node` resolves to the matching release. Re-run the traced build, start the desktop dev server, and check generated styles on an existing Tailwind screen. [Tailwind 4.3.1 release notes](https://github.com/tailwindlabs/tailwindcss/releases/tag/v4.3.1) · [Node DEP0205](https://nodejs.org/api/deprecations.html#dep0205-moduleregister)

### DEP0190 in older Windows startup logs

**Historical.** The service restart logs show `DEP0190` for spawning a child with both an argument array and `shell: true`. The current [launcher](../scripts/start-all-services.js#L55) calls `spawn(process.execPath, [npmCli, 'run', 'dev'], …)` with the default shell-free behavior. The launcher configuration tests passed. A traced `--reuse-running` invocation reused 14 services and exited at the occupied gateway port, so fresh child startup through the current launcher remains to be verified. [Node DEP0190](https://nodejs.org/api/deprecations.html#dep0190-passing-args-to-nodechild_process-execfilespawn-with-shell-option)

Run the clean-start trace below when the configured ports are free. If the warning returns, repair the first caller in the stack. For application-owned launches, invoke an executable directly with an argument array. For npm on Windows, follow the existing `process.execPath` plus `npm-cli.js` pattern. Pass the trace flag through `NODE_OPTIONS` for npm scripts and their children. The unsupported npm config warning from passing the flag to npm is a separate diagnostic. [Node CLI flag](https://nodejs.org/api/cli.html#--trace-deprecation)

## 2. npm package deprecations

Seven lockfiles contain 17 entries with an npm `deprecated` field. Node tracing covers warnings emitted by executed code. Use the lockfiles to verify package deprecations after each update.

| Locked entries | Remediation and verification |
| --- | --- |
| `multer@1.4.5-lts.2` in `services/media-service` and `services/parser-service` (2) | Upgrade the direct dependency in both packages to a maintained 2.x release. The registry reported `2.5.0` during the audit. Keep type declarations aligned where used. Test single-file upload, size and type rejection, malformed multipart handling, and cleanup for the disk-storage paths. [Multer releases](https://github.com/expressjs/multer/releases) |
| `uuid@9.0.1` in `services/parser-service` (1) | Remove the unused direct dependency with `npm.cmd --prefix services/parser-service uninstall uuid`. The parser's [UUID helper](../services/parser-service/src/utils/generateId.js#L6) already calls `randomUUID()` and the source search found no `uuid` imports. Re-run the parser suite and check the lockfile. |
| `eslint@9.39.1` at the repo root (1) | Upgrade ESLint to v10 with a `typescript-eslint` version whose peer range includes v10, such as `8.73.0`. ESLint 10 requires Node `^20.19.0 || ^22.13.0 || >=24`, so use a current Node 22 patch for CI. Compare `lint:types` with the baseline of 243 existing lint errors and verify it loads the intended flat config. [ESLint v10 migration](https://eslint.org/docs/latest/use/migrate-to-10.0.0) |
| `whatwg-encoding@3.1.1` via `jsdom@26.1.0` and `html-encoding-sniffer` in `apps/desktop-web` (1) | Upgrade the desktop `jsdom` dev dependency to at least `27.4.0`, which uses an `html-encoding-sniffer` release backed by `@exodus/bytes` and supports Node 22.12 or later in the Node 22 line. Run `test:media:ui` and `test:marketplace:ui` and confirm `npm.cmd --prefix apps/desktop-web ls whatwg-encoding --all` lists no installed copy. [jsdom releases](https://github.com/jsdom/jsdom/releases) |
| `glob@10.5.0`, nested `glob@7.2.3`, and `inflight@1.0.6` in `packages/social-core`, `services/attempt-service`, `services/parser-service`, and `services/quiz-service` (12) | Upgrade the four Jest dev dependencies from `30.3.0` to `30.5.2` and regenerate each lockfile. Registry metadata shows the Jest packages now depend on `glob@^13.0.6`, and their Babel coverage chain goes through `babel-plugin-istanbul@^8.0.0` and `test-exclude@^7.0.1`. Re-run each suite with its existing ESM command. Check `npm.cmd --prefix <package> ls glob inflight test-exclude --all` and confirm the flagged versions are gone. [Jest releases](https://github.com/jestjs/jest/releases) · [Jest coverage dependency issue](https://github.com/jestjs/jest/issues/15777) |

## 3. Legacy web and JavaScript scan

`legacy-scan` reported 35 locations across 52 deterministic rules and 38 guides, about 20% of the guidance catalog. The rows below account for all 35. Compatibility determines which code changes are ready to make.

| Finding | Locations | Fix and verification |
| --- | --- | --- |
| Sign-in autofill (1) | [Mobile login](../apps/mobile-web/src/pages/Auth/Login.jsx#L131) | Set `autoComplete="current-password"` on the password and `autoComplete="username"` on the email used to sign in. Give both inputs stable `id` and `name` values and link the labels via `htmlFor`. Verify saved credentials fill on mobile and the form still submits the controlled values. |
| Scrollbar styling (2) | [Settings menu scrollbar and thumb](../apps/desktop-web/src/components/ui/SettingsMenu/SettingsMenu.css#L327) | Add `scrollbar-width: thin` and `scrollbar-color` to `.settings-menu-body`. Pick theme colors with a visible thumb against the track or background. Wrap the existing WebKit rules in `@supports not (scrollbar-color: auto)` and reset `scrollbar-width: auto` inside that block so older Safari can use the fallback. Verify both themes, keyboard scrolling, and overlay scrollbar visibility. |
| IME confirmation (3) | [HashtagInput](../apps/desktop-web/src/components/ui/HashtagInput.jsx#L47), [Manual Builder](../apps/desktop-web/src/pages/Create/ManualBuilder.jsx#L2212), [Mapping](../apps/desktop-web/src/pages/Mapping/Mapping.jsx#L662) | Check `e.nativeEvent.isComposing` before tag actions or `preventDefault()`. For older Safari's event ordering, record the native `compositionend` event timestamp in a ref and skip Enter when its timestamp is within 50 ms of that event. This avoids introducing deprecated `keyCode`. In `HashtagInput`, guard the comma and Backspace branches during composition too. Verify that Enter confirms a Japanese, Chinese, or Korean composition, then a deliberate Enter adds exactly one tag. |
| Native switch markup (1) | [Settings switch](../apps/desktop-web/src/pages/Settings/components/SettingsSection.jsx#L108) | Add the native `switch` attribute. React 18 can emit it using `{...{ switch: '' }}`. The checkbox already supplies checked state, a label, and an accessible `role="switch"`, and CSS draws the visible track and focus ring. Retain that role and UI as the fallback where native switch support is absent. Test Space, focus, visible state, and the announced label and on/off state in Safari and Chromium or Firefox. |
| Copying sort (14) | [Dashboard drafts](../apps/desktop-web/src/pages/Dashboard/Dashboard.jsx#L228), [Studio catalog](../apps/desktop-web/src/pages/Studio/Studio.tsx#L455), [Social contacts and frequent connections](../packages/social-core/src/controllers/social.controller.js#L1563), [Attempt analytics, five sorts](../services/attempt-service/src/services/quiz/attemptTracking.service.ts), [Quiz analytics, five sorts](../services/quiz-service/src/services/quiz/attemptTracking.service.js#L972) | The three server files operate on dense arrays and can use `toSorted(compare)` on their Node 20 or 22 runtime. Preserve all comparators, slices, and ordering for ties, and check that callers' arrays stay intact. For the two desktop sites, keep the existing copy-and-sort until the browser floor supports `toSorted()` or a tested fallback is in place. Studio also needs ES2023 array typings because its TypeScript lib is ES2022. Changing the TypeScript lib alone supplies types only. |
| Error chaining (9) | Attempt service's unused CSV, Excel and JSON copies were subsequently removed. Parser service [CSV](../services/parser-service/src/services/parser/csvParser.js#L75), [Excel](../services/parser-service/src/services/parser/excelParser.js#L106), [JSON](../services/parser-service/src/services/parser/jsonParser.js#L202). Quiz service [CSV](../services/quiz-service/src/services/parser/csvParser.js#L57), [Excel](../services/quiz-service/src/services/parser/excelParser.js#L66), [JSON](../services/quiz-service/src/services/parser/jsonParser.js#L80). | Pass `{ cause: error }` as the second `new Error()` argument in each parser catch block. Keep the existing message text for API and job consumers. Verify invalid files still return the expected public error and the underlying cause stays available to server-side callers. |
| Deferred promise (3) | Attempt's unused file-hash lock was subsequently removed. [Parser lock](../services/parser-service/src/services/upload/fileHash.service.js#L90), [Quiz lock](../services/quiz-service/src/services/upload/fileHash.service.js#L90) | `Promise.withResolvers()` is available on the parser's Node 22 image. Destructure `const { promise: lockPromise, resolve: resolveLock, reject: rejectLock } = Promise.withResolvers()`. Keep registration before any `await`, and preserve resolution, rejection, and map cleanup. At the time of the scan Quiz used Node 20, so the replacement depended on a runtime upgrade. Test concurrent uploads and retry after a failed generation. |
| Manual timeout (2) | [API Gateway health monitor](../services/api-gateway/src/runtime.ts#L55), [SDK request deadline](../packages/sdk/src/index.ts#L154) | Gateway is a timeout-only candidate with `AbortSignal.timeout(timeoutMs)`. Verify health response-body deadlines and `unreachable` results, and account for the built-in timer being unref'ed and having no explicit clear operation. The SDK already combines caller and timer signals, checks which signal fired, and clears the timer after success or failure. Keep that implementation as a deliberate scanner exception. Any later migration must preserve `ABORTED` and `TIMEOUT`, caller cancellation during auth and retries, and the total request deadline. [Node AbortSignal API](https://nodejs.org/api/globals.html#static-method-abortsignaltimeoutdelay) |

## 4. Re-run verification

Use PowerShell from `mcq-platform`. Direct commands pass `--trace-deprecation` to Node. `NODE_OPTIONS` carries it into child Node processes, including those started by the tests and npm scripts.

```powershell
npx.cmd -y modern-web-guidance@latest legacy-scan . --json

$previousNodeOptions = $env:NODE_OPTIONS
$env:NODE_OPTIONS = "$previousNodeOptions --trace-deprecation".Trim()
try {
    npm.cmd run gateway:build
    node --trace-deprecation --test tests/social-split-http.test.mjs tests/social-domain-routing.test.mjs
    npm.cmd run test:unit
    npm.cmd run test:services
    npm.cmd run test:media:ui
    npm.cmd run test:marketplace:ui
    npm.cmd run desktop:build
    npm.cmd run mobile:build
} finally {
    $env:NODE_OPTIONS = $previousNodeOptions
}
```

For a fresh startup trace, use a separate PowerShell terminal with the development ports free. Start the command below, make a request through the gateway to exercise proxying, then use Ctrl+C to stop the launcher.

```powershell
$previousNodeOptions = $env:NODE_OPTIONS
$env:NODE_OPTIONS = "$previousNodeOptions --trace-deprecation".Trim()
try {
    npm.cmd run services:all
} finally {
    $env:NODE_OPTIONS = $previousNodeOptions
}
```

Check the remaining lockfile metadata with `rg -n '"deprecated":' -g 'package-lock.json' .` after regenerating affected lockfiles. Run the trace on the deployed Node version as well as the newer audit runtime. Compare scanner output against the documented compatibility fallbacks and deferred upgrades.

The audit's full unit run passed 59 tests and skipped one. The service test command completed successfully with 431 passing tests and an Analytics ingestion suite marked skipped. It reproduced `DEP0060` on the AI and Analytics gateway routes. The Media and Marketplace UI suites passed all 49 tests, and both Vite production builds passed. `npm.cmd run test:ci` reached `lint:types` and stopped at 243 existing errors, so later CI stages did not run through that command. Live stack startup and interactive browser checks remain follow-up verification for the remediation work.
