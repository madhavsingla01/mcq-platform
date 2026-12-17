# Listing duplication and bulk archiving

This increment extends the existing listing manager and lifecycle. It does not copy quizzes, documents, payments, orders, ratings or purchase grants. It does not establish immutable source-content versions; that remains an explicit Phase 4 requirement.

## Duplicate an owned listing

`POST /api/v1/marketplace/listings/:id/duplicate`

- Current authenticated active account, existing origin/cookie-CSRF guards and approved ACTIVE seller authority are required. A role flag, provider profile or another seller's listing cannot grant access.
- Required header: `Idempotency-Key`, a UUID. Required strict JSON body: `{ "expectedVersion": 7 }` using the displayed source version. No caller-supplied owner, publication, payment, approval or copied metadata is accepted.
- The server reuses the current listing fields, source ownership, resource readiness, cover, preview-reference and restriction validators. Source content remains in Quiz/Media. Competitive challenges and unsupported source kinds remain rejected under the existing listing rules.
- The result is a new private `draft` with a new slug and `Copy of …` title. Reference IDs, permitted public metadata, supported price/license fields and previews are copied. Approval, moderation feedback, verification responses, restrictions, purchase-term locks, publication dates, orders, licenses, ratings and sales counts are not copied. Source records and buyer entitlements remain unchanged.
- Existing unsupported subscription-license records return 409 instead of silently changing into permanent single-user licenses. The current editor supports single-user, team and institutional listings; recurring license/settlement semantics are not invented here.
- Response: `{ "success": true, "data": { "listingId": "…", "created": true } }` with 201 for creation, or `created: false` and 200 for a replay. The response is private/no-store and contains only the new resource pointer and creation indicator.

The owner and operation key deterministically identify the copy. Immutable private provenance binds source ID, expected version, request fingerprint and hashed operation key. Concurrent identical requests create at most one listing. Reusing a key for another source/version conflicts. A replay does not overwrite edits, transfer ownership, republish or recreate a deleted copy; deleted copies return 409. Approval is rechecked even for replay. A previously created private copy may be returned after its source changes, without reapplying the original mutation.

New creation admission attempts share a durable per-owner limit of 20 per minute across service replicas. Identical in-flight attempts can consume admission while they race the initial insert; a completed copy replay does not consume another reservation. Counters stay on the existing seller account and do not grant capability or change the account's review revision. Failed validation does not consume admission. A quota or concurrent account-state denial returns 429; refreshed seller capability still determines whether the action can proceed.

The audit receipt commits with creation. An idempotent audit upsert precedes clearing the receipt. The existing Marketplace worker flushes pending duplicate receipts in bounded batches; a storage outage or lost acknowledgment leaves a repairable receipt rather than losing the creation trail. No client retry is required for worker recovery. The API reports an error when immediate audit confirmation fails; retrying the same key confirms the existing copy, not another copy. Internal provenance, counters and pending-receipt flags are omitted from the existing owner/public serializers.

## Bulk archive in the listing manager

`Archive multiple` offers up to 25 published, unrestricted listings on the current server-paginated page (the page currently contains at most 20). Native labelled checkboxes start unselected. The existing popup requires explicit confirmation and explains that past purchases remain available. Cancel performs no request.

Each selected item uses the existing `POST /listings/:id/transition` endpoint with `status: archived` and that item's displayed `expectedVersion`. The original server ownership, restriction, state-machine, session, origin/CSRF, version and audit rules remain authoritative. No bulk endpoint bypasses those rules and no all-or-nothing transaction is claimed.

Requests run sequentially. Each outcome is shown by title, including conflicts or uncertain responses. Failed or ambiguous mutations are not automatically retried; users refresh and review current state before another batch. A 401 stops queued work. These new action clients opt out of automatic authentication-refresh retries. Component unmount/account changes abort the current request and prevent later queued requests or stale UI updates. An aborted HTTP request does not imply a server mutation was rolled back; the next listing refresh supplies authoritative state.

Duplicate buttons also retain the same operation key for a manual retry of an uncertain response. Changing source revision or account starts a new operation. Successful duplication opens its existing owned-edit route and explicitly requires review before submission.

## Verification

- Disposable-database HTTP tests cover normal-user and cross-seller denial, malformed bodies/keys, stale versions, origin/CSRF checks, concurrent identical requests, private access, unchanged source/purchases, reset reputation/approval state, deleted-copy replay, changed ownership, moderation restrictions, seller suspension, concurrent admission limits/window expiry and background audit recovery.
- Mixed quiz/spreadsheet bundles retain their ordered source references and supported team license without copying the source file. A resource that becomes quarantined blocks a new copy; one operation key cannot be reused for another source.
- Component tests cover manual idempotent duplication retry and edit navigation, cancel/unselected batch behavior, per-item versions and partial failure, excluded restricted rows, and account-change cancellation that stops queued archive requests.
- Shared contract tests reject authority/private-field injection, malformed revision/key values and extra response details. The generated API catalog includes the canonical endpoint/request/response.

Verified on 2026-11-24: 127 Marketplace tests, 83 marketplace component tests, 47 shared contract tests and 12 Gateway tests passed. The audit recovery test additionally exercised both pre-write storage failure and a committed write with a lost acknowledgment. Gateway coverage checks that the duplicate path, exact revision body, authentication, CSRF and UUID operation key reach Marketplace unchanged. Desktop strict TypeScript checking, production build, targeted strict lint and whitespace checks passed. The existing production bundle-size warning remains.

After reloading the verified local Marketplace process, health returned 200 and the new duplicate endpoint returned the expected 401 through Gateway for an unauthenticated request. No real seller action was performed. Read-only inventory remained 101 listing records and 25 published records, with zero approved owners; public discovery remained empty under the approval gate. No original record, buyer grant or provider connection was changed.

The original purchase protection currently freezes listing terms and resource IDs; it does not fully freeze mutable quiz content behind those IDs. Immutable Quiz/Media version binding and explicit buyer upgrade policy remain pending, along with public catalog/detail UI routing and the later payments/accounting/reputation/support phases. Real rendered visual checks remain pending after the earlier automatic browser approval usage-limit refusal; isolated component checks do not establish visual/responsive correctness.
