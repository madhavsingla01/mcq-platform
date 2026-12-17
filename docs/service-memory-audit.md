# Microservice RAM Audit

**Reviewed:** 2026-12-03  
**Scope:** All services listed by the local orchestrator, their development launch scripts, memory caches, file-processing paths, MongoDB setup, and Compose configuration.

## Executive summary

The code review found several credible ways the local development stack can put heavy pressure on a 16 GB laptop. It did **not** prove that the services alone consumed 16 GB: the services were not running during the available process snapshot.

The most important findings are:

1. **The explicit full-stack command starts 15 services at once in development mode.** `npm run services:all` selects the `all` profile; the general launcher now defaults to `core`, and named profiles or `--only` can keep the active set smaller. Eleven full-stack services start TypeScript builds immediately, while npm, nodemon, build processes, and the final service processes overlap. This is the strongest explanation for a sharp startup-time RAM spike when the full stack is used.
2. **The stack can run two independent MongoDB processes.** The main database and analytics database have no explicit cache-size or memory limits in the local launch or Compose configuration. MongoDB's WiredTiger cache grows with workload; it is not proof of an immediate fixed allocation, but two uncapped database processes can compete with the Node services for the same host RAM.
3. **Parser preview artifacts and challenge leaderboards are held in Maps without a maximum size or background expiry.** Their TTLs do not by themselves remove expired, never-read-again entries.
4. **Media image decoding has a significant peak-memory path.** A request reads the whole uploaded image into a Buffer and Sharp may decode up to 40 million pixels. There is no application-level concurrency limit on this image path.
5. **Analytics streams database rows, which is good, but retains per-learner/per-item aggregates in Maps.** Memory therefore grows with the report's selected data range and cardinality.

The practical first response is to run only the services needed for the current task, avoid building every service concurrently, and measure each process before changing limits.

## What was measured, and what was not

At the available Windows snapshot:

- Physical memory visible to Windows: **15.7 GB**; free: **6.25 GB**.
- No `node.exe` service processes were present.
- One `mongod.exe` process was present at approximately **60 MB working set / 190 MB private memory**.

This is a point-in-time snapshot, not a peak measurement. It cannot confirm or refute the user's reported 16 GB use while the full stack is running. It also shows why total system memory must be attributed by process rather than assumed to be all Node services.

## Findings by likely impact

### P0 — Development startup launches the whole stack and overlaps builds

[`start-all-services.js`](../scripts/start-all-services.js) manages 15 application services. It now defaults to the `core` profile; named profiles and `--only` select smaller sets, while `--profile all` explicitly selects the full stack. It invokes `npm run dev` for each selected service. Ten service `dev` scripts run `nodemon` with `npm run build && npm start`; the AI integration service also builds before starting. A full-stack startup can therefore overlap up to **11 TypeScript builds**, in addition to the orchestrator and nested npm/nodemon processes.

**Why it costs RAM:** TypeScript compilation creates temporary compiler state. The compiler processes overlap because the orchestrator does not wait for one service to finish building before launching the next. After the build phase, development watchers and each service runtime remain active.

**Fix:** Use `npm run services:start -- --profile <profile>` for a feature group or `npm run services:start -- --only <service>` for one service. Build needed TypeScript services once and start their runtime scripts without nodemon when hot reload is not needed. Reserve `npm run services:all` for sessions that actually need all services; do not launch the same services separately afterward.

### P0 — Two uncapped MongoDB instances can compete for host RAM

The local analytics helper starts a separate `mongod` on port 27018 when analytics is selected; the regular application database is normally on 27017. Compose also defines both `mongo` and `analytics-mongo`. There is no `wiredTigerCacheSizeGB`, Compose `mem_limit`, or equivalent explicit memory budget in these configurations.

**Why it costs RAM:** MongoDB's WiredTiger cache is workload-driven and can grow substantially. Separate MongoDB processes size their caches independently; if both see the full laptop memory, their combined cache growth can leave insufficient space for Node, the browser, and the IDE.

**Fix:** If analytics is not needed, do not start its service/database. Otherwise set explicit cache budgets for both databases based on a measured whole-stack budget, and set Docker Desktop/Compose memory limits for local containers. Avoid running host MongoDB and a second Compose MongoDB for the same role.

### P1 — Parser service has an unbounded preview-artifact cache

[`cache.service.js`](../services/parser-service/src/services/cache/cache.service.js) stores values in a `Map` with no maximum entry count or byte budget. [`jobs.service.js`](../services/parser-service/src/services/parser/jobs.service.js) caches each safe preview artifact for five minutes. Expired entries are removed on lookup or an explicit `size()` call, not by a timer; unique asset IDs are unlikely to be read again after expiry. `size()` has no production call site in the reviewed path.

**Why it costs RAM:** Each imported asset can leave a potentially large artifact retained past its TTL. A steady stream of distinct imports can accumulate entries for the lifetime of the process.

**Fix:** Add bounded LRU/TTL eviction, preferably with a byte budget as well as an entry limit. Keep preview samples strictly bounded, and do not cache large artifacts if reloading them from the existing storage path is acceptable.

### P1 — Media image decode can have a high concurrent peak

[`clipProcessing.service.ts`](../services/media-service/src/services/clipProcessing.service.ts) reads each image fully into memory, then decodes and transforms it with Sharp. It accepts up to 40 million decoded pixels. A single 40-megapixel RGBA image represents roughly **160 MB for one raw pixel buffer alone**, before decoder/intermediate/output allocations. Multiple simultaneous image requests can multiply that peak. The audio/video clip queue is serial within one process, which is a useful safeguard, but image encoding is performed directly in request handling and does not use that queue.

**Fix:** Gate image decode/encode work with a small bounded concurrency limit, configure Sharp's per-image concurrency for laptop use, and measure actual `rss`/`external`/`arrayBuffers` under representative image uploads. Keep the existing file-size and pixel limits; lowering accepted image limits is a product decision, not a substitute for concurrency control.

### P1 — Challenge leaderboard cache has no size bound or expiry sweep

[`cache.service.ts`](../services/challenge-service/src/services/cache.service.ts) holds leaderboard results in a `Map`. The default TTL is 15 seconds, but expiry is checked only when the same key is read; there is no maximum number of keys or cleanup timer.

**Why it costs RAM:** Expired leaderboard entries for challenges that are no longer requested remain retained. Each entry's size also depends on the number of leaderboard rows.

**Fix:** Add a maximum entry/byte budget and evict expired entries proactively or use the same bounded cache policy as quiz-service.

## Service-by-service review

Risk describes **static potential**, not measured per-service RAM. Every service also inherits the development-launch overhead above.

| Service | Risk | What the review found | Recommended action |
| --- | --- | --- | --- |
| [`api-gateway`](../services/api-gateway/package.json) | Low | No Mongo connection in the gateway runtime path. Health checks keep one small short-lived snapshot; its rate-limit map has a cleanup timer. | Keep as needed; include its watcher/npm processes when comparing dev vs runtime memory. |
| [`auth-service`](../services/auth-service/package.json) | Low–medium | One Mongo pool defaults to 10. Rate-limit entries are periodically cleaned; account/session workers are timers rather than large retained data sets. | Use a smaller local Mongo pool if traffic is low; verify cleanup worker shutdown on stop. |
| [`quiz-service`](../services/quiz-service/package.json) | Low–medium | One Mongo pool defaults to 10. Its process-local cache is bounded to 1,000 entries by default and evicts least-recently-used entries. Large leaderboard results can still cause request/cache peaks. | Keep the entry bound; consider a byte bound if leaderboard payload sizes are large. |
| [`parser-service`](../services/parser-service/package.json) | **High** | Whole-file parsing creates request-scoped objects, while safe preview artifacts enter an unbounded Map cache. Upload middleware uses disk storage and configured file-size limits, which prevents upload buffering but not parse/preview allocations. | Bound cache by entries and bytes; test large PDF/spreadsheet imports one at a time and under concurrency. |
| [`attempt-service`](../services/attempt-service/package.json) | Low–medium | One Mongo pool defaults to 10. Finalization/outbox workers poll on timers. Attempt/statistics handlers create request-scoped Maps based on the submitted quiz/result. | Check peak for unusually large quizzes or reports; no long-lived large cache was identified. |
| [`social-feed-service`](../services/social-feed-service/package.json) | Low–medium | Uses the shared `social-core` app and one Mongo pool (default 10) per service process. Maps found in core are request-scoped aggregation structures; no separate large process cache was identified. | Avoid launching all three social services when only one is required. |
| [`social-interactions-service`](../services/social-interactions-service/package.json) | Low–medium | Same shared app and per-process Mongo pool as Social Feed. No standalone large cache was identified. | Same: run only when the feature under test needs it. |
| [`social-comments-service`](../services/social-comments-service/package.json) | Low–medium | Same shared app and per-process Mongo pool as Social Feed. Comment-tree Maps are request-scoped, not a retained global cache. | Same: run only when needed. |
| [`message-service`](../services/message-service/package.json) | Medium under many live connections | One Mongo pool defaults to 10. Socket.IO retains state for each live socket/user and checks connected sessions every five seconds; payload size is capped at 32 KB. Per-socket state is expected, but memory rises with concurrent connections. | Compare idle memory with a realistic number of open clients; keep disconnect cleanup and socket count visible in diagnostics. |
| [`media-service`](../services/media-service/package.json) | **High peak risk** | Uploads use disk storage and have file-size limits; audio/video jobs process serially. Image processing reads full files and Sharp can decode up to 40 MP without an application-level image concurrency gate. FFmpeg/FFprobe are separate native child processes. | Add a bounded image-processing queue/semaphore; track Node RSS plus FFmpeg/FFprobe process memory separately. |
| [`admin-service`](../services/admin-service/package.json) | Medium | Reuses the main Mongo connection when configured URIs match. If configured differently, it may open three additional connections, each with a pool of 5, in addition to the main pool (default 10). | Keep local URIs identical when possible; reduce local pool sizes after measuring. |
| [`challenge-service`](../services/challenge-service/package.json) | **Medium–high** | One Mongo pool defaults to 10. Leaderboard cache entries expire logically but are not swept or bounded. | Fix the cache bound/expiry behavior; test with many distinct challenge IDs. |
| [`marketplace-service`](../services/marketplace-service/package.json) | Low–medium | One Mongo pool defaults to 10. Request handlers build Maps for joining data; no global high-volume in-memory cache was identified. | Monitor large report/list requests; retain pagination and projection limits. |
| [`ai-integration-service`](../services/ai-integration-service/package.json) | Low–medium | One dedicated integration Mongo connection has a pool of 5. Optional webhook polling runs every three seconds, guarded against overlapping ticks. No large process-local cache was identified. | Start only when authoring/MCP integration is under test; avoid a global compiler run just for it. |
| [`analytics-service`](../services/analytics-service/package.json) | Medium–high | Uses a separate Mongo database. Studio reports stream event rows with an async cursor, but keep per-learner/per-item Maps while aggregating; memory can scale with the selected range and user/content cardinality. | Keep cursor streaming; test short and long report windows. Skip this service and its database during unrelated development. |

### Not counted as a running microservice

There is a `services/social-service` directory, but it has no `package.json` and is not included in the orchestrator's 15-service list. The active social services are `social-feed-service`, `social-interactions-service`, and `social-comments-service`.

## Recommended fixes, in order

1. **Reduce the active set first.** Example: `npm run services:start -- --only message-service`, or use a feature profile such as `core` or `social`. Start any additional dependencies only when the service needs them. Use the existing per-service commands documented in the root README for normal development.
2. **Avoid parallel build spikes.** Build only the required TypeScript services first; then use their `npm start` scripts instead of `npm run dev` when hot reload is not needed. Parser/social services use direct source entrypoints and can likewise be started without nodemon for a non-editing session.
3. **Budget database memory.** Keep one application MongoDB running. Start analytics Mongo only when needed; set an explicit combined WiredTiger cache budget and a Docker Desktop/Compose memory ceiling for local databases.
4. **Fix retained caches.** Give parser previews and challenge leaderboards entry and byte limits with expiry eviction. Quiz's existing bounded LRU is a good pattern to reuse.
5. **Bound native media work.** Limit concurrent Sharp image decodes; monitor FFmpeg/FFprobe separately because Node heap limits do not constrain their native memory.
6. **Tune connection pools only after measurement.** Most service Mongo pools default to 10; Admin and Media can have additional pools when URIs differ. Lower per-service local values (for example 2–5) if observed connection/socket overhead merits it. Pools create connections as needed; their maximum is not a preallocated RAM reservation.
7. **Use Node heap caps only as guardrails.** `--max-old-space-size` limits part of the JavaScript heap, not native buffers, Sharp, FFmpeg, MongoDB, or all RSS. A low global cap can make TypeScript builds fail; apply per-process values only after measuring.

## How to verify which service is responsible

Measure one stage at a time with the same workload and wait for each stage to settle:

1. Record total/free memory with no services running.
2. Start the primary MongoDB alone; record its private bytes and working set.
3. Start one service in **runtime mode** and record its full process tree; repeat service by service.
4. Repeat for **development mode** to expose npm/nodemon/compiler overhead.
5. Start only the needed combination, then compare idle and representative workload peaks (especially import, image upload, chat connections, and long analytics reports).
6. Finally compare with the full stack only if a full-stack local session is genuinely required.

Useful Windows process snapshot:

```powershell
Get-Process node,mongod -ErrorAction SilentlyContinue |
  Select-Object Id,ProcessName,
    @{Name='WorkingSetMB';Expression={[math]::Round($_.WorkingSet64/1MB,0)}},
    @{Name='PrivateMB';Expression={[math]::Round($_.PrivateMemorySize64/1MB,0)}} |
  Sort-Object PrivateMB -Descending
```

In MongoDB, compare WiredTiger cache use and maximum:

```javascript
const c = db.serverStatus().wiredTiger.cache;
({ used: c["bytes currently in the cache"], maximum: c["maximum bytes configured"] })
```

For Node services, temporarily record `process.memoryUsage()` (`rss`, `heapUsed`, `external`, `arrayBuffers`) and `v8.getHeapStatistics()`. This distinguishes a growing JS cache from Sharp/file buffers and process overhead. Do not infer a leak from one RSS reading: allocators may keep memory reserved after a request finishes.

## Bottom line

The first things to address are **how many development services are launched at once**, **the two MongoDB memory budgets**, and the **unbounded parser/challenge caches**. Media image concurrency is the main per-request native-memory risk. A process-by-process run with the steps above is needed to identify which of these explains the reported peak on this laptop.
