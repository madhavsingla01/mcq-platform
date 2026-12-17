# Seller registration: implementation and operations

The platform operating country is **India**, as confirmed by the user. This does not establish the merchant-of-record model, payment-provider eligibility, tax treatment, seller-country coverage or legal agreement. Live payments remain disabled. Do not approve sample owners or convert old creator/payment profiles into approved seller accounts automatically.

## Implemented APIs

The existing Gateway forwards `/api/v1/marketplace` to Marketplace. All routes below are relative to that prefix. They reuse current account/session validation; cookie-authenticated mutations additionally require matching CSRF token and an allowed origin. Responses are private/no-store. Request/response schemas live in `contracts/v1/seller.ts`.

| Method and path | Authority / behavior |
| --- | --- |
| GET `/seller/registration-availability` | Authenticated active user; `{ available: boolean }` reports whether a valid regional policy is configured, without returning legal configuration or granting submission eligibility |
| GET `/seller/registration-policy` | Authenticated active user; versioned configured policy, otherwise 503 |
| GET `/seller/application` | Own application or null; never creates a seller |
| PUT `/seller/application` | Own editable partial draft; strict `{expectedVersion, fields}`; unique slug, encrypted legal/contact snapshot; 20 saves/minute |
| GET `/seller/application/requirements` | Own server-evaluated completeness, email, recent-auth, provider, policy and agreement requirements |
| POST `/seller/application/submit` | Own draft/action-required state; current version/policy/agreement and explicit `agreementAccepted: true`; immutable snapshot |
| POST `/seller/application/withdraw` | Own eligible non-final application, current version; retains previous submissions |
| POST `/seller/application/restart` | Own rejected/withdrawn application, current version; returns to draft without erasing feedback/history |
| POST `/seller/application/appeal` | Own current rejected application; `{expectedVersion, reason}`; atomically records appeal and reopens review |
| GET `/seller/account` | Own seller account/status or null; no provider credentials |
| GET `/seller/verification/connections` | Current user; known provider connection availability, environment and supported verification kinds |
| GET `/seller/verification` | Own safe verification status/expiry, never provider account/evidence references |
| POST `/seller/verification/sessions` | Current user and CSRF/origin guard; strict `{expectedVersion, provider, kind}` plus `Idempotency-Key`; validates own saved application/version; currently 503 until a provider is connected |
| POST `/webhooks/seller-verification/:provider` | Raw JSON provider callback boundary, 256 KiB limit; currently 503 with no evidence mutation until an official signature/retrieval adapter is installed; unknown provider 404 |
| GET `/review/seller-applications?state=SUBMITTED&page=1` | Current `manage_users` authority; 25 safe queue entries/page, no legal/contact payload |
| GET `/review/seller-applications/:id` | Current `manage_users`; audit persisted before private detail disclosure |
| POST `/review/seller-applications/:id` | Current `manage_users`; expected version, reason and decision; actionable missing fields on ACTION_REQUIRED |
| GET `/review/seller-applications/:id/account` | Current `manage_users`; audited account-status read |
| POST `/review/seller-applications/:id/account` | Current `manage_users`; `{expectedVersion, state, reason}`; independent actor, allowed transition and evidence checks |

Wrong authority returns 403; stale/conflicting state returns 409; missing verification returns 422; absent policy/encryption/proof configuration fails closed. Invalid/extra body fields return 400. Applicant routes derive ownership from the session, never a supplied user ID. Application and account versions are independent.

Web interfaces: `/marketplace/seller/register` and `/admin/seller-applications`. A submitted snapshot cannot be edited in place. Rejection can be challenged through an appeal or revised as a new submission. An open appeal must be decided by someone other than its rejecting reviewer. Its resolution stays attached to the original submission and history.

Account transitions: ACTIVE → RESTRICTED/SUSPENDED/CLOSED; RESTRICTED → ACTIVE/SUSPENDED/CLOSED; SUSPENDED → ACTIVE/RESTRICTED/CLOSED; CLOSED has no outgoing transition here. Reactivation requires the same valid approval receipt and current verification; it cannot be achieved by replaying application approval. No transition deletes old buyer purchases/licenses or activates payouts.

**Seller gate rollout:** existing listing/catalog/new-sale routes now require a receipt-bound approved ACTIVE SellerAccount and retain prior organization verification, account privacy and legacy suspension rules. See [Seller Center operations](seller-center-operations.md) for deployment order, non-destructive inventory and remaining in-flight checkout limitations. No old creator or provider profile is automatically approved.

## Configuration and deployment gates

1. Marketplace: configure `SELLER_PII_KEY_ID` and `SELLER_PII_KEYS` through secret storage. The key map contains base64-encoded 32-byte AES keys. No default key exists. Retain old key IDs while records still reference them. Back up keys separately from encrypted data and prove restoration before deployment.
2. Configure `SELLER_REGISTRATION_POLICY` with reviewed policy/agreement versions, an HTTPS agreement URL and explicitly supported countries/types/requirements/currencies. An empty countries list allows no submission. Do not infer tax rules from a seller's nationality or an example. No India policy or seller agreement has been fabricated.
3. Auth: configure `AUTH_EMAIL_DELIVERY_URL` as a trusted HTTPS relay and `AUTH_EMAIL_DELIVERY_KEY` (at least 32 bytes). The relay accepts `template: verify-account-email`, destination account email, six-digit code and expiry; `Idempotency-Key` is the challenge ID. Restrict relay access and logs. Redirects are refused; timeouts/failures do not claim successful delivery.
4. Auth and Marketplace: share a dedicated `AUTH_MARKETPLACE_PROOF_KEY` through secret storage, separate from user-session keys. Marketplace's configured `AUTH_SERVICE_URL` must identify the existing Auth origin. Do not route Auth `/internal` endpoints publicly. The service proof binds issuer, audience, method, exact path, target user, scope and a short lifetime.
5. Marketplace and Social Feed: retain the existing independent `MARKETPLACE_NOTIFICATION_SIGNING_KEY` and configured `SOCIAL_FEED_SERVICE_URL`. Deploy the shared contracts and Social consumer support for `marketplace.seller.v1` before enabling the new Marketplace producer. Existing moderation/commerce events stay compatible.
6. Provider verification: a browser redirect, a typed reference or the existence of a payout profile is not evidence. An approved provider adapter must create/update verified country/environment/user-bound `SellerVerification` references using authenticated callbacks or authoritative retrieval. That connector and real sandbox verification are pending. No raw KYC documents, tax IDs or bank account numbers belong in seller forms or inbox events.
7. Run non-destructive legacy-seller inventory and mandatory seller-gate migration checks before enabling new publication/sale enforcement. Retain old purchase delivery/history. No automatic approval backfill.

The local development helper `node scripts/configure-seller-development.mjs` previews whether encryption configuration is needed. `--apply` creates a key only for an unconfigured development/loopback setup; it retains valid existing keys and refuses half-configured keys. It writes only the ignored Marketplace environment file. It never grants approval or configures legal/payment policy.

## Provider endpoints prepared for later connection

The registration page reads registration availability before mounting submission checks. Missing regional policy is a normal setup state: saved drafts remain readable/editable and the page explains why review submission is unavailable. The strict policy and submission endpoints still reject missing configuration; the availability response never substitutes for their validation. Reload the saved draft after operators configure the reviewed policy to refresh availability. A configured policy may still exclude a seller's country/type or require verification; existing submission checks remain authoritative.

Seller Center and storefront editor first check the current account's seller capabilities. Applicants receive registration guidance without requesting approval-only reports/store data. Permission lookup failures do not mount private forms. Approved restricted accounts retain their existing read-only access; all mutation authorization remains enforced by the service.

For reported `502` errors, check Gateway `/api/v1/readyz` and the affected service health before retrying. A reachable login endpoint returns validation errors for malformed input, rather than a Gateway failure. Do not retry login mutations automatically or relax seller approval to address an availability failure.

The user requested endpoints now and will connect a provider later. No payment provider has been selected or activated. Both supported provider IDs (`stripe`, `razorpay`) currently report `connected: false`; hosted-session and callback boundaries deliberately return 503. These are guarded endpoint shells, not working KYC/bank integrations. The existing Stripe test-commerce routes remain separate and unchanged.

The future trusted adapter port is `services/marketplace-service/src/services/seller-verification-provider.port.ts`. Connection handlers are isolated in `seller-verification-connections.service.ts` and the raw webhook router. Canonical public session/status/availability/acknowledgment contracts are in `contracts/v1/seller.ts`.

Before replacing the unconfigured gate, implement and prove:

- Approved country/type/kind/environment capability checks, recent authentication and verified account email before creating hosted sessions. Derive all owner/application IDs from the current session and current saved version. Do not accept caller-defined return URLs, account IDs or proof/status fields.
- Durable owner/operation/key idempotency and request fingerprinting for hosted sessions; concurrent/lost-response retries use one provider operation. Store session URLs/tokens privately with bounded expiry. Use only configured HTTPS provider origins and application-owned return/refresh routes.
- Official provider signature/timestamp validation over exact raw bytes, unique provider/environment/event inbox, payload fingerprint checks and authoritative account/evidence retrieval. A callback signature alone must not let arbitrary provider account metadata bind another seller.
- Local session/account/country/kind/owner correlation; monotonic observations and replay/out-of-order handling; durable recovery if evidence projection fails. Restrictions must invalidate stale verification before any new grant can be used.
- Current provider evidence references only; no raw identity/tax/bank details. Separate seller approval, payment eligibility and actual payouts. Callback success must never approve a QuizFocus application.
- Provider sandbox timeout, malformed response, invalid signature, duplicate event, concurrent session, country mismatch and stale restriction tests. Then update connection availability and enable only the qualified capability combination.

The unconfigured session endpoint validates an idempotency-key's format but performs no operation and persists no session. It does not claim durable session idempotency until the above adapter workflow exists. Callback success is likewise unavailable until those checks are implemented. The safe GET status endpoint is functional now and derives EXPIRED from stored validity.

## Durable state, audit and notification delivery

Application snapshot/history/appeal/state and the pending notification receipt commit in one document. Account state/history/reason and its receipt likewise commit in one account document. Encrypted reasons are bound to the correct owner and aggregate ID. Client input cannot mutate receipt, audit or provider-evidence fields.

Approval saves a durable application decision before inserting its receipt-linked account. A failed account insert leaves no active capability. Only an identical authorized retry can recover missing activation after fresh evidence checks; it never updates an existing suspended account. This is repairable single-document sequencing, not a claim of multi-document financial transactions. Future accounting requires the replica-set transaction strategy in architecture.md.

The existing worker polls embedded seller receipts, validates ownership/type, creates an event-ID audit and idempotent outbox record, then removes the receipt only after matching durable staging. Queue outages leave the receipt. Lost staging acknowledgments retry the same ID. Social accepts only independently signed, body-bound, scoped service messages, deduplicates the event fingerprint, and retains read state on replay. Network delivery is at least once; the inbox effect is deduplicated. Notifications contain only aggregate identifiers, revision and operational state. Private reasons are viewed through authenticated registration/review APIs.

Monitor pending receipt age, queue retry/dead-letter counts and private-read audit failures. A deferred receipt is not delivered. A notification does not itself grant seller or payment capability. Alerting/operations views and account-enforcement appeals remain pending.

## Verification evidence

- 124 Marketplace tests pass, including applicant isolation, CSRF, current authority, encryption/tampering, unique slug and version races, immutable submissions, independent decisions/appeals, activation storage failure, reactivation evidence, closure, purchase retention, notification outage/lost-ack recovery and safe unconfigured provider endpoint behavior.
- 43 shared contract tests pass; generated Marketplace API documentation matches runtime contracts. Twelve Gateway tests pass, including exact raw callback-byte preservation and forwarding of authorization, cookies, CSRF, idempotency and request-ID headers on the new routes.
- Five Social regression tests pass. Seller delivery is also tested through the real Social HTTP consumer with isolated databases, invalid signatures, duplicate/conflicting events and private-field injection.
- Desktop strict type check, Marketplace compilation and desktop production build pass. Existing frontend bundle-size warning remains. Auth's six tests passed in the preceding stage; Auth was unchanged here.
- Read-only live browser checks verified registration navigation, unconfigured-email explanation and authenticated empty Admin seller queue. No actual applicant was submitted, terms accepted, seller approved, email sent or payment performed. Populated appeal/account-control browser tests, full keyboard/responsive coverage, real email/provider sandbox evidence and production security/load tests remain outstanding.
