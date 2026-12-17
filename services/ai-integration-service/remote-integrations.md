# QuizFocus remote integrations

## Remote MCP

Expose the Gateway over HTTPS. Set `MCP_PUBLIC_ORIGIN` to that canonical origin. The MCP resource is that origin followed by `/api/v1/ai/mcp`. Its metadata is published at `/.well-known/oauth-protected-resource/api/v1/ai/mcp` and advertised in the authentication challenge. [MCP authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)

Configure an external authorization server that supports OAuth authorization code flow with PKCE S256, resource indicators, revocation, and authorization server discovery. Deployments should require user consent for `quizfocus:read` and `quizfocus:write`. Read covers listing, retrieval and validation. Write covers creating private drafts and appending questions. Configure the account binding through an administrator-controlled `quizfocus_user_id` claim. Its value must be the QuizFocus account ObjectId. A user-editable profile field is unsuitable for this mapping.

Set `MCP_OAUTH_ISSUER`, `MCP_OAUTH_INTROSPECTION_URL`, `MCP_OAUTH_INTROSPECTION_CLIENT_ID` and `MCP_OAUTH_INTROSPECTION_CLIENT_SECRET`. The introspection response must include `active`, `iss`, `aud`, `exp`, `scope` and `quizfocus_user_id`. The audience must include the exact MCP resource URI. Revoking a credential at the authorization server affects the next request. Share a separate random `INTEGRATION_DELEGATION_SECRET` of at least 32 bytes only among AI Integration, Quiz Core and Challenge Service. The original OAuth access token goes only to the configured introspection endpoint. Core receives an expiring request-bound credential for an allowlist of private authoring operations and still checks the local account and ownership.

- In ChatGPT, create an MCP connection using the public URL. Configure the authorization server for the registration method and exact redirect URI shown for that connection. If using the stable callback, enable issuer identification and return the matching issuer in callbacks. [ChatGPT OAuth requirements](https://developers.openai.com/plugins/build/auth)
- In Claude, add a custom remote connector with the same URL. Configure published client identity, automatic registration, or a preregistered client according to the authorization server. Claude documents the callback for preregistered clients. [Claude custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
- In Cursor, use the public URL as a remote MCP entry in `mcp.json`. Add its static OAuth configuration if using a preregistered client. Register the specific desktop or web callback for the intended surface. [Cursor MCP configuration](https://cursor.com/docs/mcp)

For OAuth draft tools that reference uploaded media, configure a separate random `MEDIA_REFERENCE_DELEGATION_SECRET` of at least 32 bytes in Quiz Core and Media Service. The credential is scoped to reference validation, expires in 20 seconds and binds the requested asset IDs. Media Service checks the active account and asset ownership. Upload media through the existing Media API or Manual Builder before referencing its IDs in MCP.

These clients require a deployed HTTPS Gateway and a configured authorization server. Automated tests exercise discovery, tool execution, scope enforcement, audience validation and revocation with a fixture. Real hosted-client sign-in and issuer-specific setup require deployment verification.

## Webhooks

Set `INTEGRATION_WEBHOOK_ORIGINS` to approved HTTPS receiver origins and `INTEGRATION_WEBHOOK_SECRET` to a separate random secret of at least 32 bytes. The service encrypts destination URLs at rest. Rotate by provisioning a new secret and recreating the subscriptions so receivers receive new signing credentials.

Use the QuizFocus bearer token to POST `{"url":"https://example.com/inbound","events":["draft.created","draft.updated","import.completed","import.failed"]}` to `/api/v1/ai/webhooks`. Save the returned signing secret. List subscriptions with GET, disable with DELETE `/api/v1/ai/webhooks/{id}`, and inspect retries with GET `/api/v1/ai/webhooks/{id}/deliveries`. Use the inbound webhook URL from n8n, Zapier or Make as the destination after adding its origin to the allowlist. A receiver that cannot verify the raw body and headers needs an intermediary verifier.

`import.failed` reports a stable error code for a definitively rejected import that reached authoring. Retrying the same input with the same key produces one event within the retention window. Authentication failures, malformed request bodies and uncertain upstream outcomes do not generate this event.

Each request contains `Webhook-Id`, `Webhook-Timestamp`, and `Webhook-Signature`. Verify the timestamp is within five minutes, compute HMAC-SHA256 over `id.timestamp.rawBody` using the subscription secret, and compare to the hex value following `v1=` in constant time. Deduplicate by delivery ID before applying side effects. Respond with a 2xx only after accepting responsibility for processing. The worker retries network errors, 408, 429 and 5xx up to six total attempts. The same delivery ID survives retries. Audit records omit destination secrets and expire after 30 days. Delivery is at least once. Events are scoped to writes through the integration API and its MCP tools.

The replay result and its webhook event are stored atomically in AI Integration. If the service stops after Quiz Core commits but before the replay result is stored, the same key returns an unknown outcome for the replay retention period. Check the draft in Manual Builder before retrying an unknown write with a new key.

## Imports and generation

Use `POST /api/v1/ai/imports` with a QuizFocus bearer token and an `Idempotency-Key`. For canonical JSON, send `{"format":"quizfocus.quiz.v1","draft":{...}}` with the existing draft fields and at least one question. Media references must already belong to the caller and pass existing Quiz Core validation. For CSV and Excel, use QuizFocus upload, parse and map first, then send `{"format":"mapped-upload","uploadId":"...","title":"..."}`. The integration reuses the mapped question reader in Quiz Core. For a text PDF, open the desktop PDF import screen, review the extracted questions, and select **Copy import JSON**. Send that JSON to the integration import endpoint. PDF extraction runs in the desktop app. The endpoint accepts the exported JSON.

Use `POST /api/v1/ai/generation` with `{"title":"Practice quiz","topic":"Prime numbers","count":5}`. Configure `INTEGRATION_GENERATION_URL` and `INTEGRATION_GENERATION_TOKEN` for a trusted HTTPS provider. It receives the request plus `schema: "quizfocus.mcq-generation.v1"` and returns `{"questions":[{"prompt":"...","choices":["...","..."],"correctIndex":0,"explanation":"..."}]}`. The authoring service checks count, format, answer indexes and duplicates before saving the draft. `INTEGRATION_GENERATION_DAILY_LIMIT` defaults to 10 provider attempts per account. You can retry preparation failures with the original idempotency key. Each new provider attempt counts toward the limit. Retries of a completed request reuse the saved response. Open the resulting draft in Manual Builder to review its content before publishing.

## Verification

Run `npm --prefix services/ai-integration-service test`, `npm run test:integration:drafts`, `npm run test:integration:mcp` and `npm run test:integration:desktop-updates`. The integration suites use disposable MongoDB and the local Gateway. The receiver failure test injects delivery outcomes and verifies durable retry state.

Run `npm run test:integration:remote` with MongoDB and OpenSSL available on `PATH`. Set `MONGOD_BINARY` or `OPENSSL_BINARY` for an alternate install. This suite generates a temporary loopback certificate, starts two production-configured AI Integration processes against disposable MongoDB, and exercises the real Gateway. It checks OAuth discovery, authorization-code exchange with PKCE, token revocation, generation recovery and quotas, shared request limits, idempotency under contention, and signed HTTPS requests to a local receiver. The production webhook policy continues to reject loopback and private destinations. The signed transport test supplies a loopback address directly to the transport.

Configure the same `DRAFT_READS_PER_MINUTE` and `DRAFT_WRITES_PER_MINUTE` on each AI Integration instance sharing the same database. The integration service enforces account budgets across instances in fixed one-minute windows. The Gateway's pre-authentication IP limit applies per process. Use the service's `/api/v1/readyz` to check MongoDB connectivity and `/api/v1/livez` for process liveness.

For staging acceptance, use disposable accounts, receivers, and quiz material.

1. Connect each intended MCP client, grant read access, and confirm it can list the account's drafts. Grant write access and create a private test draft. Revoke the credential at the authorization server and verify the next tool call fails.
2. Register a staging webhook subscription. Create, update, and import a private draft. Confirm the receiver verifies the timestamp and signature and the delivery audit shows the expected events. Make a staging receiver return a temporary error and verify a retry uses the same delivery ID.
3. Generate one quiz using the configured provider. Verify the saved draft opens in Manual Builder with the expected choice and remains private.
4. Run load and recovery checks against the deployed replicas and database. Compare observed account limits with the configured limits and verify replay after a transient provider failure.
