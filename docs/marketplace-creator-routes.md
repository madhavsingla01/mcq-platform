# Marketplace creator routes and screen purposes

Approved for implementation by the user on 2026-11-24. The creator workspace separates management from product preparation. A status link changes the URL and asks the existing seller API for that status; it never changes a listing's lifecycle state merely by visiting it.

| Destination | URL | Designed for |
| --- | --- | --- |
| My Listings / All | `/marketplace/manage` | Manage all owned listings, including rejected/returned and restricted listings that need attention. Access preview, eligible lifecycle actions, seller identity and payouts. |
| Published | `/marketplace/manage/published` | Monitor published listings and archive them when they should stop accepting new sales. Existing buyer access is preserved by the existing backend rules. |
| Draft | `/marketplace/manage/drafts` | Resume unpublished work, edit details, attach contents, submit for review, or delete an eligible never-published draft. |
| In Review | `/marketplace/manage/in-review` | Track `pending_review` submissions and recall them to draft before further changes. |
| Archived | `/marketplace/manage/archived` | Find withdrawn listings and restore eligible ones to draft for a new review. Archival does not delete source content or buyer licenses. |
| List Product | `/marketplace/manage/new` | Prepare a new private draft with its title, contents, price, license and optional cover/preview. Includes the private resource uploader and live preview; omits the listing table and status filters. |
| Edit listing | `/marketplace/manage/:listingId/edit` | Load one listing through the existing ownership-scoped endpoint, then expose the existing editing, moderation-feedback and appeal workflow. Invalid or denied links never expose a fresh creation form. |

## Navigation and state

- My Listings is selected throughout the status and edit routes. List Product is selected only in the new-product editor. The status navigation appears only on listing-management views and has exactly one current link.
- Status navigation uses native links, supporting copy-link, new tabs and browser history. `?page=2` deep-links the server pagination. Changing status starts at page one; Back/Forward restores the route and page. Invalid page values fall back to page one.
- Saving a new or edited draft returns to Draft with a confirmation. A successful review submission returns to In Review. A failed review submission opens the saved listing’s owned edit URL, so a reload resumes the same draft. Retries update that draft rather than create duplicates. If the server already entered review before its response failed, the read-only recovery action confirms the existing submission through the server’s idempotent transition endpoint; it never patches in-review contents.
- Saving changes to an archived listing preserves Archived and returns there; it does not silently restore or publish the listing. Published, in-review and restricted direct edit links show read-only guidance.
- Submit, recall, archive and restore open their resulting status views with confirmation. Deleting the last item on a page returns to the last valid page.
- Seller setup remains in My Listings. The editor links directly to its seller-identity section rather than duplicating the finance form.
- The five views share one typed route/status definition in `marketplaceManageRoutes.ts`. Routes, filter links, headings and purpose descriptions reuse it. API status names remain unchanged (`draft`, `pending_review`, etc.).

## Compatibility and authorization

- Old `/marketplace/manage?listingId=...` links replace-redirect to the owned edit route. Old `?quizId=...` links redirect to List Product while retaining the selected quiz. New notification and quiz links use canonical destinations.
- All routes remain inside the existing authenticated application shell. Owned listing retrieval still uses `/marketplace/creator/listings/:id`; status views still use `/marketplace/creator/listings?status=...&page=...&limit=20`.
- No API, database, moderation, licensing, payment or publication rule is duplicated or relaxed. Versioned mutations, restrictions, verification responses, eligible draft deletion and account-switch cancellation remain in the existing workflow.
- Management screens load listings and seller setup; editors load resources and quizzes. Opening one view does not load the other view's working data.

## Verification

Component tests cover all five direct status URLs, editor/manager separation, current links, browser history, pagination, legacy entry points, invalid/denied edit links, private verification responses, versioned licensed edits, draft deletion and review retry behavior. Notification tests check the canonical owned edit links. Browser checks additionally exercise the real route registrations, refresh, responsive layouts and private draft save destination using isolated API fixtures. No customer records are created by these checks.

## Approved-plan acceptance audit

| Requirement | Authoritative evidence |
| --- | --- |
| Five status routes plus independent new/edit screens | `AppRouter.jsx`, shared typed route definitions, direct URL/reload browser checks at 1440/855/390px |
| Native links, active parent/current status, history and pagination | Seller UI navigation tests and browser Back/Forward/page-restoration checks |
| Correct lifecycle destinations without hidden state changes | Versioned submit/recall/archive/restore UI and browser tests; archived-save and deletion-page regressions |
| Durable failure recovery without duplicate drafts | Failed-review redirect, saved-content reload/retry browser check; unit coverage for ambiguous completed submissions |
| Current authorization, ownership, moderation and entitlement rules | Isolated real-service Marketplace integration suite; direct invalid/denied edit tests; licensed-edit/restriction/verification tests |
| Resource uploader still uses real processing and security controls | Isolated creation/review integration test with installed ClamAV executable, official signature files, parser and media services |
| Existing notification/quiz links | Canonical-link tests and legacy redirect tests |
| Build and compatibility checks | Marketplace UI suite, shared navigation suite, TypeScript check and production build |

Evidence logs for this approval: `.runtime/marketplace-approved-ui.log`, `.runtime/marketplace-approved-navigation.log`, `.runtime/marketplace-approved-browser.log`, `.runtime/marketplace-approved-integration.log`, and `.runtime/marketplace-approved-build.log`. Integration tests use disposable local databases, temporary services and sandbox payment fixtures; browser tests use isolated API fixtures. They do not change customer records or claim live-payment verification.

Final acceptance: 75 Marketplace UI tests, 20 shared navigation tests and all four real-service integration scenarios passed without skips. The browser passed 15 status/viewport combinations plus history, lifecycle and saved-draft reload/retry checks. Desktop TypeScript checking, the production build and whitespace checks passed. Existing bundle-size warnings remain.
