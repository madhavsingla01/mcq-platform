# Profile and account boundaries

## Existing routes and compatibility

Auth remains the owner of account/profile writes. Gateway routes are unchanged:

| Operation | Route | Behavior |
|---|---|---|
| Own profile | `GET /api/v1/auth/me` | Requires a current authenticated session |
| Edit profile/preferences | `PATCH /api/v1/auth/me` (existing PUT alias retained) | Strict partial profile contract; updates only permitted fields |
| Select avatar/banner | `POST /api/v1/auth/me/avatar`, `POST /api/v1/auth/me/banner` | Body `{imageUrl}`; selects an existing sanitized upload owned by this account for this exact purpose |
| Clear images | PATCH with `avatar: ""` or `banner: ""`; existing `DELETE /api/v1/auth/me/banner` | Clears the profile reference; does not delete historical Media assets |
| Delete account | `DELETE /api/v1/auth/me` | Deactivates/anonymizes, revokes sessions, then cleans follow and block records and Auth-owned recovery records |
| Member search | `GET /api/v1/users/search`, existing `/api/v1/auth/users/search` | Bounded query/page/limit/sort; excludes deleted, inactive and suspended accounts |
| Public profile and lists | `GET /api/v1/users/:username`, `/quizzes`, `/followers`, `/following` | Existing Auth routes retain their response/query behavior; authenticated non-owner access is checked by Social's relationship policy |
| Follow/unfollow | `POST` / `DELETE /api/v1/users/:username/follow` | Existing aliases delegate to the Social owner; same block rules and activity/event behavior as native Social routes |
| Block/unblock and list blocks | `POST` / `DELETE /api/v1/social/users/:identifier/block`, `GET /api/v1/social/blocks` | Block entries are owner-only and omit bios. Desktop Privacy & Security uses the same endpoints |

Contracts: `contracts/v1/profile.ts`. Existing response envelopes are preserved. Unknown profile keys, malformed nested data, invalid/future birth dates, contradictory privacy flags and non-HTTP(S)/credential-bearing social links return 400. Empty optional profile fields can be cleared. Usernames remain immutable; changing email/password retains existing password-confirmation and session rules. Unchanged legacy image strings can be resubmitted; replacing one requires a verified Media reference.

## Auth-to-Media image validation

Upload through the existing Media image upload route using multipart field `image` and purpose `profile-avatar` or `profile-banner`. Auth passes the current user's token to `POST /api/v1/media/profile-images/validate-reference`. This is an authenticated validation endpoint, not a service credential or bypass. Media alone reads its persistence model, verifying asset ID, owner, purpose, image kind, sanitized flag, ready status and absence of deletion. Missing/foreign/unready assets receive the same not-found response.

Auth uses only the configured `MEDIA_SERVICE_URL` origin. No caller-provided origin/path is fetched. Redirects and credentials in the origin are prohibited; calls time out after five seconds and responses are bounded to 4 KiB and runtime-validated. The returned owner, asset, purpose and canonical URL must all match. Failures do not persist the new reference. Validation/unavailable references return 400, expired sessions 401, mismatched upstream responses 502, and unavailable/misconfigured Media 503.

## Deployment

Set `MEDIA_SERVICE_URL` to the trusted Media service origin in production. Existing Compose sets `http://media-service:5007`; the local service launcher supplies the configured port. Local development has a loopback fallback. Production has no fallback and fails closed if configuration is missing.

Set `SOCIAL_FEED_SERVICE_URL` to the trusted Social Feed origin (`http://social-feed-service:5010` in Compose). Deploy the shared contracts and Social Feed's protected `GET /api/v1/social/users/:username/access` route before the updated Auth service. Auth forwards the same single session credential it authenticated, as a Bearer token, and never forwards cookies, caller-selected URLs or identity headers. The response binds the authenticated actor and target IDs. Redirects are forbidden, calls time out after five seconds, and responses are capped at 64 KiB and runtime-validated. Follow responses are reduced to the public profile contract. Missing/unavailable policy service fails closed with 503; inconsistent responses return 502. Existing downstream authorization denials retain their status.

Social owns reciprocal block checks. A historical follow edge never grants private access while a block exists. Unfollow responses hide private details after access is lost. New follow/profile access rejects deleted, inactive and suspended targets. Unfollow and unblock cleanup remains available by target ID. On replica sets, follow and block changes and their follow counts commit together. The standalone path rechecks the participants and compensates for a rejected late insert. Activity and Analytics delivery still run separately from the relationship transaction. See the [account CRUD matrix](account-crud-matrix.md).

Auth and Social follower and following lists also apply privacy to each listed account. They omit blocked and unavailable accounts from the page and clear private bios unless the viewer has access. Pagination totals describe the underlying follow edges, so filtered pages may contain fewer entries. Personalized lists use `Cache-Control: private, no-store`.

Build the Auth image from the repository root:

```sh
docker build -f services/auth-service/Dockerfile -t quizfocus-auth .
```

Contracts and Auth compile in the build stage. The final image contains compiled output, contract/runtime dependencies and pruned production dependencies; it starts Node directly. Compose uses the root build context. Native build/type checks and Compose configuration validation passed. An actual container build/run remains unverified because the Docker engine was not running in the verification environment.

## UI behavior and remaining limits

Profile settings retain entered values after failed autosave and expose Retry saving profile. No automatic failure loop is used. Switching accounts clears the local form/password state, and late account-write responses from a prior session are rejected, including reauthentication into the same account.

Account deactivation/anonymization atomically records a private cleanup task and rejects duplicate deletion attempts. The response includes `data.cleanupPending`; Auth immediately attempts one bounded batch and its background worker resumes queued work on startup and at the configured interval. Recovery records and fixed relationship batches can be retried after interruption without repeating counter decrements. Completion is audited before removing the task. See [account-cleanup.md](account-cleanup.md).

Deletion remains PARTIAL pending concurrent follow/unfollow acceptance, cross-service retention and remaining UI coverage. It is not a complete cross-service erasure workflow; quizzes, comments, immutable attempts and financial history retain existing ownership/retention semantics. Existing already-deleted accounts without a task are not silently migrated by this change.

Executed evidence and exact scope: [CRUD matrix](crud-audit/matrix.md), [findings](crud-audit/findings.md).
