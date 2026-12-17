# Durable Auth account cleanup

`DELETE /api/v1/auth/me` retains its route, authorization and success envelope. Deactivation, anonymization, credential-version increments, session revocation and a private `deletionCleanup` task are stored in one account-document update. It returns `data.cleanupPending` after attempting one batch; large tasks and interrupted cleanup continue in the Auth process's background worker. Cleanup failure after that committed write does not turn a completed deactivation into an ambiguous 500 response.

On a replica set, the account update commits in a transaction before Auth emits the deletion audit and starts cleanup. It conflicts with Social transactions that write the same account.

## Processing and recovery

1. A worker atomically claims a due task for an already-deleted account with a unique 60-second lease token. Live accounts are never claimed.
2. Auth-owned email verification, verification-proof and password-reset material is erased idempotently.
3. Up to 100 follow and block relationship IDs combined, along with affected follow-counter neighbors, are saved into the task before any edge is removed. Previously queued follow-only batches remain readable.
4. Only those fixed relationship IDs involving the deleted account are removed, covering both directions. Neighbor counts are recomputed from surviving follows, so retries cannot decrement twice or remove unrelated edges.
5. The batch is cleared only by its current lease holder. On replica sets, edge deletion, count repair, and batch completion commit together. A concurrent change to a neighbor retries the transaction from a fresh snapshot. More relationships are handled in later bounded steps. Errors retain the batch, release the lease and persist exponential backoff capped below five minutes. A crashed process's lease expires for another instance.
6. After no relationships remain, a deterministic, idempotent Auth security-audit event is persisted before the task is removed. Failure to persist the audit or clear the task leaves retryable work. Audit retry does not create duplicate completion records.

The worker starts when Auth starts and runs at `AUTH_ACCOUNT_CLEANUP_INTERVAL_MS`, default 5000 ms. The configuration is validated as an integer from 1000 to 60000; Compose exposes the same optional setting. Each poll processes at most 20 task steps, and each relationship batch is bounded. MongoDB is reused; no extra queue service or public worker endpoint is introduced. The production image runs compiled Node code.

Task details are excluded by the User schema's default selection and JSON serialization. Logs contain event names and opaque account IDs, never original identity, recovery records, tokens, database URLs or raw driver errors. Completion events use the existing authentication-audit retention setting/index.

## Scope and remaining acceptance

This workflow removes Auth-owned recovery material and follow and block edges from the shared identity datastore. Existing quiz/comment/attempt/financial history is preserved under its owning service's rules. Media retention, other services' identity snapshots, and earlier already-deleted accounts without tasks are separate audit work. No backfill runs automatically.

On standalone MongoDB, count repair and relationship writes span multiple operations. A live writer rechecks a follow or block after the write and can remove a late edge after deactivation. A process interruption between these operations and broader counter reconciliation still need separate recovery coverage.

## Verification

- `npm --prefix services/auth-service test`: disposable-database failure/restart, retry/backoff, lease, auditing, private-field and 205-relationship batching checks.
- `npm run test:integration:desktop-updates`: isolated Gateway deletion, immediate credential rejection, PII removal, running worker completion, completion audit, neighbor counts and unrelated-edge retention.
- `npm run typecheck`: repository type-checking configurations.

The audit records exact executed results and remaining work in [findings](crud-audit/findings.md) and [matrix](crud-audit/matrix.md).
