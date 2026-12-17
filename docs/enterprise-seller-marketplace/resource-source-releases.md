# Media original-file releases

Media now owns immutable original-file release records, authenticated capture/history endpoints, durable recovery receipts and a preservation allowance. The byte-storage primitive seals a separately stored, owner-scoped copy and verifies it before capture completion or replay. These releases are **not yet connected to Marketplace review, purchases or buyer delivery**. Existing resource access is unchanged; Marketplace purchase manifests still truthfully use `live_source_references`.

## Owner API and contracts

| Method and route | Purpose |
| --- | --- |
| `POST /api/v1/media/assets/:id/source-releases` | Capture the owned, ready, sanitized educational original. Body: `{ "schemaVersion": 1, "expectedUpdatedAt": "<exact owner asset status.updatedAt>" }`. Requires UUID `Idempotency-Key`. |
| `GET /api/v1/media/resource-release-captures/:captureId` | Read the owner's durable pending/ready capture, attempts, bounded failure code and completed manifest. |
| `GET /api/v1/media/assets/:id/source-releases/:releaseId` | Read the original owner's immutable manifest history, including after live asset deletion. |
| `GET /api/v1/media/resource-release-storage` | Read the owner's allocated/ready preservation counters and configured allowance. |

The existing `/media` service alias has the same guards. Current first-party sessions are checked against Auth-owned user/session data; suspended, deleted, revoked and guest sessions cannot capture. Cookie writes require CSRF and an allowed origin. Source ownership is checked independently of browser controls; no administrator or seller-status bypass is introduced. Upload/reference credentials are insufficient. Successful metadata responses use private/no-store caching and never contain source paths, storage keys, file access grants or payment credentials. A successful manifest/history response is not a download grant or proof that storage is still available later; byte access must verify the file again.

Success returns HTTP 201 with the capture and completed manifest. After a durable reservation, failures also carry `X-Resource-Capture-Id` for private status lookup; the header is exposed through CORS and the gateway. Reuse the same key to resume/reconcile the same operation. Reusing a key for different input/source is 409. Caller IDs are hashed with the owner and key; keys are not stored in plaintext. Existing owner asset status/library responses now add nullable `updatedAt`; older records missing a timestamp remain readable but cannot invent a version for capture.

Canonical Zod contracts live in `contracts/v1/media-source-release.ts`, with generated endpoint documentation in `contracts/media-source-releases-api.v1.json`. Run `node scripts/sync-media-source-contracts.mjs` after changes; `npm run contracts:test` checks drift. Supported extension/MIME/kind pairs are shared with the existing upload policy: PDF, XLSX, CSV and JSON. No DOCX/XLS/ZIP support was silently added.

## Consistency, quota and recovery

Capture requires transactional **Media-owned** storage; the existing standalone development database is not converted or moved. Unsupported topology returns 503 before reserving release storage. Production startup initializes release/capture/owner-history/recovery indexes. Ordinary uploads and legacy access retain their existing behavior when release capture is unavailable. Production still executes compiled JavaScript.

Preparation snapshots the owner, source ID/timestamp, filename, kind/MIME, exact original checksum and length in a snapshot/majority transaction. A parent asset write conflicts with concurrent state/metadata changes. A deterministic source-edition draft, owner-bound idempotency receipt and preservation reservation commit together; no file copy occurs before that commit. SHA-256 binds every snapshot field and the deterministic release ID. Final source records/receipts reject normal update, replacement, deletion, save mutation and bulk writes; reads validate snapshot integrity. Privileged raw database/storage administration remains outside application-model immutability.

The existing Media worker infrastructure recovers pending captures on startup and every thirty seconds, in batches of five. Cross-replica lease tokens fence completion; byte work is bounded to two operations per process. Failure backoff starts at thirty seconds and is capped at one hour. Matching concurrent keys share one edition/reservation. Finalization atomically writes the immutable record, completes the draft and moves ready counters once. If copying succeeded but the database write/acknowledgment failed, recovery verifies the already-sealed bytes and can finish even after the original source is gone. Corrupt existing sealed bytes are never silently overwritten or substituted with a live file. Historical capture does not approve quarantined content for subsequent publication or delivery.

Every valid capture/replay request is charged to a durable twenty-request owner limit per UTC minute across replicas, including retries. Preservation has a **separate** configured allowance from ordinary upload storage: `MEDIA_RELEASE_MAX_STORAGE_BYTES` (default 1 GiB) and `MEDIA_RELEASE_MAX_COUNT` (default 1,000 distinct editions). Pending and ready editions stay allocated; each edition conservatively reserves its full original size even when identical byte copies deduplicate. These are logical preservation counters, not physical disk usage or financial balances. Failed/abandoned pending reservations are deliberately not freed before safe reconciliation; administrative cancellation, staging/orphan reclamation and a reviewed retention policy remain required before production activation.

All Media replicas performing capture/recovery must use the same private shared storage volume at `MEDIA_STORAGE_PATH`; local paths never cross the service contract. A missing local copy fails closed rather than falling back to the original upload. No existing purchase/license is backfilled or upgraded.

## Verified behavior

- Input references require an ObjectId owner, UUID asset, exact SHA-256 checksum, exact byte count and a bounded caller-configured file limit. These are storage inputs; the caller must independently authorize the owner and validate a ready, sanitized, allowed asset before use.
- The original must be directly inside its registered `<storage>/<asset UUID>` directory. Source files, release directories and sealed files reject directory links/junctions, symbolic links, unexpected paths and non-files. Storage errors exclude physical paths and payload data.
- Files copy through private, exclusively created staging files with bounded buffers, checksum/length validation and before/after source-stat checks. The staged copy is synchronized before an exclusive hard link installs `<storage>/.source-releases/<owner ObjectId>/<SHA-256>` without replacing an existing release.
- Concurrent matching captures reuse the same verified bytes. Existing corruption fails closed and is not silently repaired/overwritten. A later edit/deletion of the original upload does not affect the separate sealed copy.
- Opening a release rechecks its digest and exact length and returns a private read-only handle. The authorized delivery caller must retain current license/takedown checks and close that handle. This is application-level immutability/integrity, not a guarantee against a privileged storage administrator modifying files.
- Completed/failed copies close handles and remove only their own randomly named staging file. A crash can leave staging/orphan files; the new durable record binding/recovery exists, but safe garbage collection is still required. Sealed copies are not automatically deleted as rollback cleanup because another capture may already reference them.

On 2026-11-25, `npm run test:media-source-releases` passed **64 tests with no skips**, combining every existing Media test, eight storage tests and thirteen HTTP/database release checks. `MONGOD_BINARY` points to the installed binary when it is not on PATH. The existing isolated runner starts its own loopback standalone/replica databases and a real Media service, checks health, then supplies temporary database ports. Tests verify exact generated database/directory targets before cleanup and stop only owned children. Existing Media tests now also accept a validated loopback `MEDIA_TEST_MONGO_PORT`, preserving direct local defaults; configured integration runs cannot silently skip unavailable database tests.

Coverage includes sessions/CSRF/origin/scope, cross-owner reads, strict inputs, stale source versions, ready/sanitized/type checks, immutable manifests/receipts, parallel duplicate capture, concurrent different editions at quota limits, logical counters, corrupt counters, repeated-request admission, lease fencing, retry backoff, storage/database failure, recovery without originals, mutation/corruption refusal and standalone refusal. All **51 shared contract** tests and **five gateway** checks passed, including idempotency/recovery-header forwarding. Media strict compilation, generated documentation checking and targeted TypeScript lint passed. No real uploads, application data, provider credentials, money movement or live service configuration changed. This is not evidence of full cross-service licensed delivery or production readiness.

## Required continuation

1. Add reviewed administrative cancellation/reconciliation and safe orphan/staging cleanup while retaining all referenced/licensed bytes; verify restart during every copy/commit/cleanup boundary. Permanently failed reservations currently remain allocated and visible.
2. Validate real shared-storage durability, restore/backup, replica rollout and alerting for deferred captures. No normal local service/database was restarted or migrated for these tests.
3. Capture allowed derived renditions, clips, captions and question accessibility assets with their own exact hashes; the current primitive is scoped to educational original files.
4. Connect exact releases to listing review/purchase manifests, then permission-aware file/preview/spreadsheet/quiz delivery. Preserve takedown, quarantine, revocation and session rules with no fallback to live bytes for newly pinned purchases.
5. Verify quotas, concurrent capture/removal/reprocessing, storage outage/corruption, missing releases, entitlement recovery and cross-service failure/reconciliation behavior.

No provider, payment, seller approval or buyer license state is changed by this groundwork.
