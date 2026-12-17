# Authentication and sessions

- Login accepts the existing `email` field and the `identifier` alias. Both can contain a username or email. Wrong passwords and unknown identifiers share an error message and each performs a bcrypt comparison. Existing account lockout remains five failures followed by 15 minutes. Failure counting is atomic.
- New passwords use the existing bcrypt cost of 12 and a maximum of 72 UTF-8 bytes. Existing credentials use their original comparison path. The minimum remains six characters for compatibility.
- Access and refresh tokens use separate configured keys and HS256. Access verification requires a MongoDB account ID, expiration, and a valid token version when present. Signed media grants carry their own audience, issuer and purpose.
- The access and refresh cookies are HttpOnly and their browser lifetimes follow the signed expiration. In production they use Secure and SameSite=None with configured origins. Cookie-authenticated writes require a matching readable CSRF cookie and header. Bearer-only clients can use their existing authorization path.
- Each new login creates a per-device session with a session ID and its own hashed refresh credential. Refresh rotates that device's credential atomically. Protected HTTP routes and chat sockets validate both the account token version and the session ID. A losing refresh returns 401 without clearing cookies written by a concurrent winner.
- A session records the trusted client IP, user-agent-derived browser/OS/device class, browser language, UI locale, and time zone. Precise coordinates are collected only when the user explicitly opts in at login/registration and approves the browser permission prompt. Coordinates are kept with the session; no third-party lookup is used, so country/region names are not inferred.
- Existing refresh-cookie sessions without a device ID are upgraded at bootstrap. Since earlier versions did not track each device, other old untracked sign-ins may need to sign in again. Session metadata is removed on sign-out or expiration; expired records are pruned hourly.
- Explicit logout revokes the current device session. Users can inspect active sessions and revoke an individual other session; password change and password-confirmed revoke-other-sessions advance the account version and issue a replacement session for the current browser.
- Existing tokens without a session ID remain compatible until refresh. Their next successful refresh upgrades that browser to a tracked session and advances the account version, invalidating older untracked tokens. Accordingly, existing devices may not appear in the session list until refreshed.
- Account deletion disables the account, removes its refresh credential and replaces its stored password with the bcrypt hash of a random value.
- Email changes require the current password and advance the email version. Recovery codes issued for an earlier email version become invalid even if the account returns to the same address.
- The desktop client shares one refresh promise per tab, retries each request once, and checks the browser's current session after a refresh 401. A transient network or service error during refresh keeps local sign-in state. Simultaneous refreshes across tabs still depend on the browser receiving the winner's cookies in time.
- The desktop checks the server on startup, ignores session checks that return after a newer local sign-in or sign-out, and displays a retry message if the server cannot confirm sign-out. Expired sessions prompt users to sign in again. Login and registration accept only local redirect paths.

## Abuse limits

Login and registration each allow 150 requests per source IP per 15 minutes, with a second limit of 50 per IP and normalized identifier on each route. Refresh allows 50 per IP per 15 minutes. Session revocation uses IP and the authenticated user ID. The counters are in memory per Auth replica. They reset when the replica restarts, and the limit returns 429 with `Retry-After`. Auth uses the configured trusted proxy hops to establish the source IP. It does not use an arbitrary identifier sent to refresh as part of the limit.

## Identity CRUD

| Resource | Implementation |
| --- | --- |
| User account | Auth registration and `GET/PATCH/DELETE /api/v1/auth/me`. Email changes require the current password. |
| Profile | Created with the account, edited through Auth, and read through the public profile routes subject to visibility. Profile deletion follows account deletion. |
| Avatar and banner | Media publishes the image and Auth attaches or replaces the profile reference. Clear the avatar with a profile update or remove the banner through its Auth endpoint. |
| Preferences | Auth initializes defaults and accepts partial changes. `DELETE /api/v1/auth/me/preferences` restores server defaults and discards saved overrides. The desktop control is under Settings → Activity & Data. |
| Session | Login creates a device session. Auth lists, rotates, and revokes sessions. |
| Password | Registration and password change store a bcrypt hash. Recovery through the sign-in screens replaces the password and revokes all prior sessions. |
| Follow and block | Social Feed owns follow/unfollow, follower lists, block/unblock, and the current account's block list. |
| Verification token | Auth owns private verification challenges. The account can read the status, while the digest and raw code are excluded. Verified challenges are consumed once and expired challenges are purged. |
| Security audit | Auth appends account security events to `authsecurityaudits`. Admin users with `view_audit_logs` can read them through `GET /api/v1/admin/audit-logs?source=security`. The audit API exposes no record mutation. |

## Account registration and activation

`POST /api/v1/auth/register` requires a display name, user-selected username, email, password, and explicit acceptance of both agreements. Auth normalizes username/email, relies on the existing unique database indexes for concurrency safety, assigns only the normal `user` role, initializes server preferences, and stores the configured agreement versions with acceptance timestamps. Client-supplied roles, agreement versions, and other unknown fields are rejected.

Set `AUTH_TERMS_VERSION`, `AUTH_TERMS_URL`, `AUTH_PRIVACY_VERSION`, and `AUTH_PRIVACY_URL` to approved values before enabling signup. URLs must be HTTPS; incomplete or invalid settings leave signup unavailable while the Auth service remains operational. `GET /api/v1/auth/registration-policy` reports whether the signup policy is configured and returns the current public agreement versions and links.

New accounts begin in `pending_verification`. Auth sends a verification code through the configured relay and issues only a short-lived, HTTP-only `registrationToken` scoped to the registration verification routes; it is not an access or refresh token and is not accepted by other services. `GET /api/v1/auth/verification-status`, `POST /api/v1/auth/resend-verification`, and `POST /api/v1/auth/verify-email` use that restricted cookie. Successful verification activates the account and exchanges the registration token for a normal session. Password login to a pending account issues only the restricted registration token so users can recover after a refresh or on another device. Expired codes do not delete pending users. Existing accounts and seller email verification continue to use their current session-bound routes.

Registration returns a generic account-recovery message for duplicate email collisions. The public username availability endpoint remains an advisory check; the unique MongoDB index is authoritative if two signups race. Existing password policy remains unchanged: bcrypt cost 12, at least six characters, and at most 72 UTF-8 bytes. No breached-password lookup is claimed until an approved data source is selected.

Lifecycle events are first recorded in the Auth account document, then moved idempotently into `authaccountlifecycleoutbox` and delivered with retry/backoff to Analytics. Configure the matching random `ANALYTICS_AUTH_INGEST_KEY` in Auth and Analytics to enable delivery. Event payloads contain the account ID only, never email, passwords, hashes, or verification codes. These events do not synchronously provision profiles or seller/marketplace records.

### Password recovery and audit retention

Set `AUTH_EMAIL_DELIVERY_URL` to the trusted HTTPS relay and `AUTH_EMAIL_DELIVERY_KEY` to its credential. The relay must accept the `reset-account-password` template alongside `verify-account-email`. The recovery template delivers a single-use reset code with a 15-minute expiry. Use the supplied `Idempotency-Key` and keep raw codes out of relay logs. Requests for unknown accounts and valid accounts return the same acceptance response when the relay is configured.

For local Docker development, the automatically loaded `docker-compose.override.yml` configures Auth to send through Mailpit instead. Open `http://localhost:8025` to view captured verification and password-recovery messages; Mailpit does not deliver email externally. Production deployments must exclude the override file and configure the trusted HTTPS relay above.

New security audit records expire after 90 days by default. Set `AUTH_SECURITY_AUDIT_RETENTION_DAYS` to adjust retention for new records. Admin reads hide expired records while MongoDB finishes TTL cleanup. The setting applies to the Auth audit collection. Operational stdout retention is managed separately.

See the [migration plan](28-security-migration-plan.md) for deployment order. [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) · [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
