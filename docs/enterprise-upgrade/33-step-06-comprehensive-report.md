# Step 06 Report: Enterprise Quiz Engine, Question Bank, Imports & Duplicate Detection

**Step ID:** 06/24 — Enterprise Modernization  
**Role:** Principal MERN Engineer, Backend Architect, Frontend Architect, Data Processing Engineer, Accessibility Engineer, Security Engineer, QA Lead  
**Status:** Complete & Verified  

---

## 1. Executive Summary

Step 06 modernizes QuizFocus's quiz engine, introduces reusable personal Question Bank functionality, hardens file and question duplicate detection, ensures historical attempt immutability, and fixes the administrative access bounce issue.

All 13 test suites (83 tests) in `quiz-service`, 30 tests in `parser-service`, the Gateway test suite, and the root monorepo typecheck across all 19 services and packages compile cleanly with zero errors.

---

## 2. Admin Page Access Root Cause & Resolution

### The Issue
Users who were promoted to `admin` in MongoDB (e.g. via `scripts/make-admin.js` or manual DB update) reported being unable to access `/admin` and being bounced back to `/dashboard`.

### Root Cause Analysis
1. **Session `tokenVersion` Invalidation**:
   When `make-admin.js` grants `role: 'admin'`, it increments `tokenVersion: tokenVersion + 1` and clears `refreshToken` to prevent token tampering.
2. **Stale JWT in Browser**:
   The user's active browser session still carried a JWT issued with the prior `tokenVersion` and `role: 'user'`.
3. **Session Rejection in `admin-service`**:
   When navigating to `/admin`, `AdminAccess.tsx` called `GET /api/v1/admin/session`. In `protectAdmin` middleware, `isCurrentSession(user, decoded)` verified:
   `(claims.tokenVersion ?? 0) === (user.tokenVersion ?? 0)`.
   Because the version in the database was incremented, `admin-service` rejected the request with `401 Unauthorized` (`Session invalidated. Please log in again.`).
4. **Silent Bounce in Frontend**:
   `AdminAccess.tsx` previously had:
   ```tsx
   if (state === 'denied' || !isLoading && !actorId) return <Navigate to="/dashboard" replace />;
   ```
   This silently bounced the user to `/dashboard` without displaying any error message or guidance.
5. **Sidebar Link Visibility**:
   In `Sidebar.jsx`, the "Admin Panel" navigation link is guarded by `{user?.role === 'admin' && ...}`. Until the user re-authenticates to refresh their profile, `useAuthStore` retains the old `role: 'user'`, rendering the link invisible.

### Resolution
- **Re-Authentication**: Once an account is promoted to `admin`, the user must log out and log back in (or sign in via the admin prompt) so that the browser receives an updated JWT with the new `tokenVersion` and `role: 'admin'`.
- **Diagnostic UX in `AdminAccess.tsx`**: Replaced the silent redirect with a clear, user-friendly "Administrative Access Denied" card that explains why the session was rejected, provides a direct "Sign In with Admin Account" button, a "Retry Access Check" button, and a "Return to Dashboard" link.

---

## 3. Architecture & Data Flow

```
[File Upload / Manual Builder]
              │
              ▼
    [File Fingerprinting (SHA-256)]
              │
              ├─ Exact Duplicate Found? ───► Warn User (Owner-Scoped)
              │
              ▼
   [Smart Column Mapping & Parser]
              │
              ▼
   [Safe Question Canonicalization] ──────► [Question Bank (Copy-on-Use)]
              │
              ▼
   [Private Draft (Quiz Core)]
              │
              ▼
    [Validation Rules Engine]
              │
              ▼
   [Published Quiz Snapshot] ─────────────► [Historical Attempt (Immutable)]
```

### Key Architectural Invariants
1. **Standard Quizzes vs. Challenges**:
   - Standard quizzes remain untimed with no upper limit on question count.
   - Challenges remain strictly capped at 10 questions with mandatory timers and deadline enforcement.
2. **Safe Copy-on-Use**:
   - Copying a question from the Question Bank into a quiz creates a distinct, deep-copied `Question` document tied specifically to that `quizId`. Subsequent edits to the banked question will **never** alter the quiz or corrupt existing attempt scoring.
3. **Attempt Immutability**:
   - Active and completed attempts store an isolated snapshot of question and choice states at the moment the attempt begins. Quiz authoring modifications cannot alter past or in-flight attempts.

---

## 4. Phase C & H: Question Bank & Question Duplicate Detection

### 1. Canonicalization & Collision-Resistant Fingerprints (`questionFingerprint.ts`)
Questions are normalized using Unicode NFKC, lowercase conversion, and whitespace run collapsing:
```typescript
const prompt = canonicalizeText(question.questionText || '');
const sortedOptions = (question.options || [])
  .map(opt => ({ text: canonicalizeText(opt.text || ''), isCorrect: Boolean(opt.isCorrect) }))
  .sort((a, b) => a.text.localeCompare(b.text));
```
A deterministic SHA-256 digest is generated across prompt, type, and sorted normalized options.

### 2. Question Bank Schema (`QuestionBank.model.ts`)
- Stored in `QuestionBank` collection in `quiz-service`.
- Owner-scoped by `userId: ObjectId`.
- Compound indexes on `{ userId: 1, fingerprint: 1 }` and `{ userId: 1, createdAt: -1 }`.
- Supports tags, categories, difficulty levels, explanation, versioning, and accessibility media.

### 3. API Endpoints
- `GET /api/v1/quiz/bank`: Lists owner's banked questions with pagination, tag/category filters, and search.
- `POST /api/v1/quiz/bank`: Adds question to bank with exact duplicate detection. Returns `isDuplicate: true` and `EXACT_DUPLICATE_EXISTS` warning unless forced.
- `GET /api/v1/quiz/bank/:id`: Retrieves single banked question.
- `PUT /api/v1/quiz/bank/:id`: Updates banked question, increments version, and recomputes fingerprint without affecting existing quizzes.
- `DELETE /api/v1/quiz/bank/:id`: Deletes question from bank.
- `POST /api/v1/quiz/bank/from-quiz/:quizId`: Imports all questions from an owned quiz into bank with automatic deduplication.
- `POST /api/v1/quiz/bank/use/:id`: Copies banked question into target quiz using safe copy-on-use.

---

## 5. Phase E, F & G: File Import & Duplicate File Detection

- **SHA-256 File Fingerprints**: Raw file bytes are hashed upon upload. Duplicates are queried strictly scoped to `uploaderId: req.user._id`, ensuring zero cross-user privacy leaks.
- **Smart Column Mapping**: Automatically suggests question text, options (A, B, C, D), and answers. Flags missing answer columns and rejects multi-field column re-use.
- **Answer Normalization**: Boolean options accurately map `true`/`false` and `yes`/`no`. Unmatched answer rows are safely reported and skipped.
- **Decompression Bomb Protection**: SheetJS row reading limits are enforced during worksheet parsing to prevent memory exhaustion.
- **Atomic Cleanup on Generation Failure**: If question insertion fails during quiz generation, created metadata and partial question rows are rolled back atomically.

---

## 6. Verification & Test Matrix

| Component | Command | Result |
|---|---|---|
| **Quiz Service Tests** | `npm --prefix services/quiz-service test` | **13 / 13 PASS (83 tests)** |
| **Parser Service Tests** | `npm --prefix services/parser-service test` | **PASS (30 tests)** |
| **Admin Service Tests** | `npm --prefix services/admin-service test` | **PASS (4 tests)** |
| **API Gateway Proxy Tests**| `npm --prefix services/api-gateway test` | **PASS (11 tests)** |
| **Desktop Web Typecheck**| `npm --prefix apps/desktop-web run typecheck`| **PASS (0 errors)** |
| **Monorepo Typecheck** | `npm run typecheck` | **PASS (0 errors across 19 packages)**|

---

## 7. Step 07 Handoff

**Target:** `STEP 07/24 — CHALLENGE ENGINE MODERNIZATION, COMPETITIVE INTEGRITY & RELIABLE LEADERBOARDS`

### Key Architectural Boundaries to Preserve:
1. **Challenge Quota**: Mandatory 10-question upper limit with required timer configuration.
2. **Attempt Sealing**: Results must remain sealed until the challenge deadline passes.
3. **Leaderboard Finalization**: Strict ranking calculation by score and completion time with deterministic tie-breaking.
4. **Creator Exclusion**: Challenge creators cannot enter the public leaderboard for their own competitions.
