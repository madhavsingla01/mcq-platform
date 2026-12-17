# E2E Test Infra: QuizFocus Centralized Theme Manager & Design System

## Test Philosophy
- **Opaque-box & Requirement-driven**: All tests evaluate QuizFocus as an external consumer (anonymous visitor, student, administrator, or assistive technology user) without relying on internal private state.
- **Comprehensive Coverage**: Rigorous test suites covering all 14 features across the 4 systematic testing tiers.
- **Contract-Enforced & Deterministic**: Evaluates CSS variable injection, DOM attributes, localStorage persistence, contract Zod schemas, React component styling, portalled container inheritance, WCAG AA contrast, and administrative RBAC.
- **Methodology**: 4-Tier hierarchical testing adhering to Category-Partition, Boundary Value Analysis (BVA), Pairwise Combinatorial Testing, and Real-World Application Workloads.
- **Native Test Engine**: Native Node.js test runner (`node:test`, `node:assert/strict`) + `@testing-library/react` + `jsdom`. Zero third-party testing runner overhead.

## Feature Inventory (14 Features)
| # | Feature | Source (Requirement) | Tier 1 (Feature) | Tier 2 (Boundary/Edge) | Tier 3 (Cross-Feature) | Tier 4 (Workflows) |
|---|---------|----------------------|:----------------:|:----------------------:|:----------------------:|:------------------:|
| F1 | Foundation & Semantic Design Tokens | ORIGINAL_REQUEST §R1, §R3 | ≥5 | ≥5 | ✓ | ✓ |
| F2 | Five Supported Themes (Black, Light, Midnight, High Contrast, System) | ORIGINAL_REQUEST §R2, §R7 | ≥5 | ≥5 | ✓ | ✓ |
| F3 | Runtime Theme Switching & System Listener | ORIGINAL_REQUEST §R1, §R2 | ≥5 | ≥5 | ✓ | ✓ |
| F4 | Anti-Flash Theme Hydration | ORIGINAL_REQUEST §R4 | ≥5 | ≥5 | ✓ | ✓ |
| F5 | User Media Preservation | ORIGINAL_REQUEST §R3 | ≥5 | ≥5 | ✓ | ✓ |
| F6 | Backend & Contract Theme Support | ORIGINAL_REQUEST §R4 | ≥5 | ≥5 | ✓ | ✓ |
| F7 | User Preference Persistence & Sync | ORIGINAL_REQUEST §R4 | ≥5 | ≥5 | ✓ | ✓ |
| F8 | User Appearance Settings Interface | ORIGINAL_REQUEST §R4 | ≥5 | ≥5 | ✓ | ✓ |
| F9 | Shared UI Components Standardization | ORIGINAL_REQUEST §R3 | ≥5 | ≥5 | ✓ | ✓ |
| F10 | Portalled Components & Overlays Sync | ORIGINAL_REQUEST §R3 | ≥5 | ≥5 | ✓ | ✓ |
| F11 | Visual Theme Manager Interface (/admin/theme-manager) | ORIGINAL_REQUEST §R5 | ≥5 | ≥5 | ✓ | ✓ |
| F12 | Admin Authorization & RBAC Protection | ORIGINAL_REQUEST §R5 | ≥5 | ≥5 | ✓ | ✓ |
| F13 | Full Route Audit & Token Migration | ORIGINAL_REQUEST §R6 | ≥5 | ≥5 | ✓ | ✓ |
| F14 | Static Theme Token Linter | ORIGINAL_REQUEST §R6 | ≥5 | ≥5 | ✓ | ✓ |

## Test Architecture
- **Harness Files**:
  - `mcq-platform/tests/theme-e2e-tier1.test.mjs`: Tier 1 Feature Coverage (≥70 tests across F1–F14).
  - `mcq-platform/tests/theme-e2e-tier2.test.mjs`: Tier 2 Boundary & Corner Cases (≥70 tests across F1–F14).
  - `mcq-platform/tests/theme-e2e-tier3.test.mjs`: Tier 3 Cross-Feature Interactions (≥14 tests covering pairwise interactions).
  - `mcq-platform/tests/theme-e2e-tier4.test.mjs`: Tier 4 Real-World Application Scenarios (≥7 tests covering full multi-step user workflows).
  - `mcq-platform/tests/theme-e2e-runner.mjs`: Master CLI test runner executing all 4 tiers with summary reporting.
- **Pass/Fail Semantics**:
  - Running `node --test mcq-platform/tests/theme-e2e-tier1.test.mjs` executes all Tier 1 tests.
  - Running `node mcq-platform/tests/theme-e2e-runner.mjs` executes the full suite across Tiers 1-4.
  - Process exits with code `0` on 100% pass across all assertions. Any failure produces non-zero exit code.

## Tier Details & Methodology

### Tier 1: Feature Coverage (≥5 tests per feature, ≥70 tests)
- **F1 (Design Tokens)**:
  1. Foundation palette tokens defined and non-empty.
  2. Spacing scale follows 8-pt grid (4px to 64px).
  3. Squircle border-radii defined according to G2 curves.
  4. Motion easings match Emil Kowalski standards (--ease-out, --ease-in-out, --ease-drawer).
  5. Centralized Z-index layers defined with strict monotonic hierarchy.
- **F2 (Five Supported Themes)**:
  1. Black theme sets `--bg-primary: #000000`, `--accent-primary: #FF4500`, `#111111` surface.
  2. Light theme sets light background (`#F8F9FA`) and dark text (`#111827`).
  3. Midnight theme sets dark blue canvas (`#0B0F19`) and surface (`#161B26`).
  4. High Contrast theme provides visible focus indicator (3px) and high contrast borders (2px).
  5. System theme resolves to Black or Light based on OS preference.
- **F3 (Runtime Theme Switching & System Listener)**:
  1. Switching theme immediately updates `document.documentElement` `data-theme`.
  2. Theme switch fires without triggering full-page reload or losing form state.
  3. `matchMedia` listener responds to system dark mode change when in System mode.
  4. System listener does not override explicit theme when user selected non-system theme.
  5. System theme state dispatches custom event / reactive context notification.
- **F4 (Anti-Flash Theme Hydration)**:
  1. Inline script executes synchronously before body/CSS evaluation.
  2. Reads cached theme from `localStorage` under `mcq.settings.preferences.v2`.
  3. Applies `data-theme` and theme class immediately to document root.
  4. Fallback to default 'black' theme if storage is empty.
  5. System mode is resolved in inline script via `matchMedia.matches`.
- **F5 (User Media Preservation)**:
  1. Images (`img`, `.qf-media-image`) have `filter: none !important`.
  2. Video elements preserve true pixel data across all themes.
  3. Canvas elements preserve true pixel data across all themes.
  4. High contrast theme does not invert or recolor uploaded media.
  5. Document thumbnails remain unaltered in all themes.
- **F6 (Backend & Contract Theme Support)**:
  1. `UserPreferencesInput` Zod schema accepts all 5 themes (`black`, `light`, `midnight`, `high-contrast`, `system`).
  2. `preferenceSchema.theme` in auth service validates all 5 themes.
  3. Backward compatibility: legacy `'dark'` and `'oled'` normalize to `'black'`.
  4. Invalid theme names (e.g. `'neon'`, `'rainbow'`) are rejected with 400.
  5. Optional theme property permits updating other preferences without altering theme.
- **F7 (User Preference Persistence & Sync)**:
  1. Anonymous theme choice written to `localStorage` under `mcq.settings.preferences.v2:guest`.
  2. Authenticated user selection updates `mcq.settings.preferences.v2:<userId>`.
  3. Debounced API sync queued to `PATCH /api/v1/auth/me`.
  4. Switching from anonymous to authenticated migrates guest preference.
  5. Hydration from server merges server preferences over local defaults.
- **F8 (User Appearance Settings Interface)**:
  1. Renders visual theme preview cards for all 5 themes.
  2. Selecting card triggers instant theme application.
  3. Active theme card is visibly highlighted with active indicator.
  4. Density control (comfortable vs compact) updates density tokens.
  5. Font size selector updates base font scaling tokens.
- **F9 (Shared UI Components Standardization)**:
  1. `Button` variants (primary, secondary, outline, ghost, danger) consume semantic tokens.
  2. `Card` consumes `--color-surface` and `--color-border`.
  3. `Input` consumes `--color-surface` and `--color-border`, avoiding dark transparent background on Light theme.
  4. `Badge` variants consume semantic status tokens.
  5. `ProgressBar` and `Spinner` consume `--color-primary`.
- **F10 (Portalled Components & Overlays Sync)**:
  1. `CustomSelect` dropdown portalled to `document.body` inherits active theme tokens.
  2. `CustomDialog` backdrop and surface inherit active theme tokens.
  3. `ConfirmDeleteModal` portalled dialog renders with correct danger tokens.
  4. `ShareModal` portalled overlay respects active theme variables.
  5. Sonner `Toaster` portalled notifications inherit active theme styling.
- **F11 (Visual Theme Manager Interface)**:
  1. Route `/admin/theme-manager` renders Theme Manager component.
  2. Viewport switcher changes preview frame to desktop (1200px), tablet (768px), mobile (375px).
  3. Color palette editor allows editing primary/surface/background colors.
  4. Radius and typography controls allow real-time adjustments.
  5. Export theme configuration generates valid JSON; import validates and applies JSON.
- **F12 (Admin Authorization & RBAC Protection)**:
  1. Admin user with permission `*` is granted access to `/admin/theme-manager`.
  2. User with permission `manage_settings` is granted access.
  3. Non-admin user (e.g. student) is redirected to `/dashboard` or gets 403.
  4. Unauthenticated user is redirected to `/login`.
  5. Admin layout sidebar includes Theme Manager link only for authorized admins.
- **F13 (Full Route Audit & Token Migration)**:
  1. Core quiz routes do not contain unauthorized hardcoded hex colors.
  2. Auth pages consume semantic surface and background tokens.
  3. Explore and Dashboard routes consume tokenized spacing and border-radii.
  4. Settings routes consume standard squircle radius tokens.
  5. Marketplace pages consume tokenized card and surface styles.
- **F14 (Static Theme Token Linter)**:
  1. `scripts/audit_theme_tokens.cjs` parses CSS via PostCSS AST.
  2. Linter flags unauthorized raw hex colors outside token files.
  3. Linter flags hardcoded pixel border-radii not matching token variables.
  4. Linter flags hardcoded z-index integers not matching token variables.
  5. `/* theme-token-ignore */` comments are respected as documented exceptions.

### Tier 2: Boundary & Corner Cases (≥5 tests per feature, ≥70 tests)
- **F1**: Empty tokens fallback, extreme spacing values, missing font family fallback, malformed CSS variable names, zero radius squircle handling.
- **F2**: Unknown theme string fallback to 'black', case-insensitive theme names ('BLACK', 'Light'), theme definition with missing token properties, contrasting text when primary is white vs black, high contrast in inverted OS mode.
- **F3**: Rapid sequential toggling between 5 themes without DOM corruption, system change event firing while unmounted, matchMedia unsupported environment (mocking null matchMedia), simultaneous multi-tab storage event theme changes, switching themes during active component transition.
- **F4**: Corrupted/malformed JSON in localStorage, localStorage throwing DOMException (Safari private mode / quota exceeded), missing `head` element edge case, missing `data-theme` attribute fallback, multiple inline scripts defense.
- **F5**: Nested picture/source elements, SVG icons with fill vs images, canvas with WebGL context, video poster attributes, media inside portalled modals.
- **F6**: Empty payload to `PATCH /api/v1/auth/me`, invalid type for theme (number, boolean), null preferences object, legacy `'oled'` payload correctly stored as `'black'`, very long string payload rejection.
- **F7**: localStorage disabled/cleared mid-session, concurrent tabs writing different themes, network failure during debounced API sync, offline mode queuing sync, guest user clearing cookies/storage.
- **F8**: User settings with rapid clicking between theme cards, keyboard navigation (arrow keys/tab) through theme cards, high contrast focus ring visibility in settings, preview rendering at narrow mobile width (320px), switching theme with unsaved profile changes.
- **F9**: Button disabled state across all 5 themes, Button loading spinner color matching variant, Input with error state in High Contrast theme, Card with hover elevation across Light and Black themes, Badge secondary variant readability across all themes.
- **F10**: Portal target container deleted or recreated, multiple dialogs stacked simultaneously with z-index ordering, portalled dropdown positioned near viewport edge, Sonner toast queued while modal dialog is open, tooltip portalled during theme transition.
- **F11**: Corrupted JSON file uploaded to theme manager import, JSON import with missing required tokens, extreme color values (transparent, alpha channel), reset to default when unsaved modifications exist, rollback when no previous versions exist.
- **F12**: Tampered permission array in admin session response, expired JWT token during theme manager session, admin user losing permissions mid-session, direct URL navigation to `/admin/theme-manager` while unauthenticated, non-admin attempting direct REST API call.
- **F13**: Inline styles in dynamically generated elements, CSS with complex pseudo-elements, multi-class overrides, print stylesheet token isolation, dark mode media query overrides.
- **F14**: CSS syntax errors during AST traversal, empty CSS files, comments containing hex colors, multiple ignores on same line, CSS files with minified single-line contents.

### Tier 3: Cross-Feature Combinations (≥14 tests)
1. **F1 + F2 + F9**: Foundation tokens correctly propagate through semantic tokens into shared Button and Card components across all 5 themes.
2. **F2 + F3 + F10**: Active quiz session with open portalled CustomDialog modal during runtime theme switch preserves modal state and updates modal colors instantly.
3. **F3 + F7 + F4**: Runtime theme switch updates localStorage, survives simulated page reload via anti-flash script, and prevents FOUC.
4. **F2 + F5 + R7**: High contrast theme active while media player renders question image and video without filter or color distortion.
5. **F6 + F7 + F8**: User appearance settings selection updates settingsStore, persists to localStorage, and sends contract-validated PATCH payload to auth service.
6. **F11 + F12 + F2**: Admin user accesses Theme Manager, modifies color palette, exports JSON, verifies live preview across mobile/tablet/desktop.
7. **F11 + F1 + F9**: Theme manager custom token overrides update preview component tokens (Button, Card, Input) in real time.
8. **F2 + F7 + F3**: System mode tracks OS change from light to dark, updating settings store, DOM `data-theme`, and triggering theme listener callbacks.
9. **F12 + F11 + F8**: Non-admin user denied access to `/admin/theme-manager`, redirected to `/dashboard`, but successfully changes personal theme in user settings.
10. **F10 + F9 + F2**: High Contrast theme active with portalled CustomSelect dropdown and Sonner toast verifying visible focus rings and WCAG AA contrast.
11. **F6 + F2 + F7**: Legacy user profile with `'oled'` theme hydated from server normalizes to `'black'` and updates DOM without error.
12. **F14 + F13 + F1**: Static linter runs against all routes, verifying all color and radius usages map to foundation/semantic tokens.
13. **F11 + F14 + F1**: Theme manager exported JSON matches foundation/semantic schema and passes validation without unknown keys.
14. **F7 + F8 + F4**: Anonymous guest changes theme, signs in, verifies guest preference migrates to authenticated account and anti-flash reads authenticated user key.

### Tier 4: Real-World Application Scenarios (≥7 tests)
1. **Scenario 1: Complete User Journey (Anonymous to Authenticated)**: Anonymous visitor arrives -> anti-flash applies default Black theme -> user switches to Light in settings -> preference persists in localStorage -> user registers/logs in -> preference migrates to account and syncs via API -> page reload hydrates Light theme with zero flash.
2. **Scenario 2: Active Quiz Session Theme Shift**: Student takes timed quiz -> opens settings or quick switcher -> toggles to Midnight theme -> active question, timer, option cards, and comment section update instantly -> no loss of selected answer or timer countdown.
3. **Scenario 3: Administrator Customization & Deployment**: Admin logs in -> navigates to `/admin/theme-manager` (RBAC verified) -> inspects component preview in Desktop, Tablet, Mobile -> adjusts primary accent and surface elevation -> validates WCAG AA contrast -> exports theme config as JSON -> resets to defaults -> re-imports exported config -> verifies exact restoration.
4. **Scenario 4: High Contrast Accessibility Audit**: Low-vision user selects High Contrast theme -> verifies 3px focus rings on all interactive components (Button, Input, CustomSelect, Quiz OptionCard) -> verifies contrast ratios exceed 4.5:1 (normal text) and 3:1 (large text/borders) -> verifies user diagrams and media remain unfiltered.
5. **Scenario 5: Dynamic OS System Preference Tracking**: User selects System theme -> OS pref-scheme switches from Dark to Light -> theme manager detects change via matchMedia -> document root updates to light without reload -> OS switches back to Dark -> document root updates to Black without reload.
6. **Scenario 6: Portalled Overlays & Destructive Modal Workflow**: User in Midnight theme triggers item deletion -> portalled ConfirmDeleteModal opens -> backdrop blur and danger action tokens render correctly -> user closes modal -> portalled Sonner toast notification appears with matching Midnight styling.
7. **Scenario 7: Full Static & Dynamic Compliance Pipeline**: Execute static token audit script on all route styles -> execute token registry schema validation -> execute component render tests across all 5 themes -> zero hardcoded style violations and 100% theme token inheritance.

## Coverage Thresholds
- **Tier 1 (Feature Coverage)**: 5 tests × 14 features = **≥70 tests**
- **Tier 2 (Boundary & Corner Cases)**: 5 tests × 14 features = **≥70 tests**
- **Tier 3 (Cross-Feature Combinations)**: 14 pairwise interaction tests = **≥14 tests**
- **Tier 4 (Real-World Application Scenarios)**: 7 comprehensive user workflows = **≥7 tests**
- **Total Minimum Threshold**: **≥161 tests**
