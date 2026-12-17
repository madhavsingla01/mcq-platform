# 1.4 CRUD responsibility matrix

The route paths below are relative to `/api/v1`. Auth owns identity and credentials. Media owns uploaded assets, Social owns relationship changes, and Admin provides permission-gated access to audit records.

| Resource | Create | Read | Update | Delete |
| --- | --- | --- | --- | --- |
| User account | `POST /auth/register` | `GET /auth/me` for the signed-in account | `PATCH /auth/me` for allowed fields. `PUT` remains an alias | `DELETE /auth/me` deactivates and anonymizes, revokes credentials, and queues cleanup |
| User profile | Initialized during registration | Own account via `/auth/me`, member profile via `/users/:username` under visibility and block rules | `PATCH /auth/me` for editable fields | Individual optional fields can be cleared. Full profile removal uses account deletion |
| Profile picture | Upload to `POST /media/images` with purpose `profile-avatar`, then select via `POST /auth/me/avatar` | Returned as `avatar` on applicable profile reads | Select a replacement owned, sanitized avatar | Set `avatar` to an empty string using `PATCH /auth/me` |
| Banner | Upload with purpose `profile-banner`, then select via `POST /auth/me/banner` | Returned as `banner` on applicable profile reads | Select a replacement owned, sanitized banner | `DELETE /auth/me/banner` or clear `banner` in the profile patch |
| Preferences | Defaults initialize with the account | Owner reads via `GET /auth/me` | Validated preference fields via `PATCH /auth/me` | `DELETE /auth/me/preferences` resets the owner’s defaults |
| Session | `POST /auth/login` | Owner lists devices via `GET /auth/me/sessions` | `POST /auth/refresh` rotates credentials | Logout or password-confirmed revocation via `POST /auth/me/sessions/:sessionId/revoke` or `POST /auth/me/sessions/revoke` for other sessions |
| Password | Validated and hashed at registration | Excluded from account and profile responses | Profile patch verifies the current password and new password confirmation | `POST /auth/password-reset/request` and `/auth/password-reset/confirm` replace the credential and invalidate old sessions |
| Follow relationship | `POST /social/users/:identifier/follow` or the Auth alias | `GET /users/:identifier/followers` and `/following`, with Social equivalents. List and entry visibility apply | N/A | `DELETE /social/users/:identifier/follow` or the Auth alias |
| Block relationship | `POST /social/users/:identifier/block` | Owner-only `GET /social/blocks` and desktop **Settings → Privacy & Security → Blocked accounts** | N/A | `DELETE /social/users/:identifier/block`. Account deletion cleans incoming and outgoing blocks |
| Verification token | Auth issues registration and account-email verification material | Status endpoints expose scoped state. Token material is delivered through the configured verification channel | N/A | Confirmation consumes the proof. Expired and replayed proofs are rejected |
| Security audit logs | Auth records account and credential events, including successful session rotation and both email confirmation flows | `GET /admin/audit-logs?source=security` requires `view_audit_logs`. The desktop action filter includes email verification and account cleanup | Immutable through the application | MongoDB TTL applies `AUTH_SECURITY_AUDIT_RETENTION_DAYS` (90 days by default). Reads exclude expired records |

## Scope and verification

Auth and Social share the identity datastore for relationship storage. The existing cleanup worker deletes fixed batches of at most 100 follow and block records involving the deleted account. Relationship lists preserve their existing pagination envelopes. A page may contain fewer rows when a participant is blocked, suspended, inactive, or deleted.

On replica sets, relationship writes lock the two participating accounts and update the edges and follow counts in one transaction. Auth’s deletion update conflicts with in-progress writes involving that account. Cleanup batches use a transaction so repairing the count of a surviving user can retry after a concurrent follow. Standalone MongoDB rechecks account availability and blocks before a create returns and removes a newly inserted edge after a failed recheck.

Removing an avatar or banner clears its profile reference. Existing Media assets and historical quiz, comment, attempt, and financial records follow their owning service's retention rules. See the [profile API](profile-account-api.md) and [deletion workflow](account-cleanup.md).

Auth audit records identify the actor and event without storing credentials, email addresses or verification codes. Refresh and email confirmation audit writes use the existing best-effort policy if audit storage is unavailable. See [current verification](maintenance/VERIFICATION.md#account-responsibility-matrix-recheck--2026-12-05). Multi-write interruption recovery on standalone MongoDB, historical backfill, production relay and retention configuration, and manual browser accessibility remain open.
