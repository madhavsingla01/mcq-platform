# E2E Test Suite Ready: QuizFocus Centralized Theme Manager & Design System

## Test Runner
- Command: `node mcq-platform/tests/theme-e2e-runner.mjs`
- Tier-specific execution:
  - Tier 1: `node --test mcq-platform/tests/theme-e2e-tier1.test.mjs` (or `node mcq-platform/tests/theme-e2e-runner.mjs --tier=1`)
  - Tier 2: `node --test mcq-platform/tests/theme-e2e-tier2.test.mjs` (or `node mcq-platform/tests/theme-e2e-runner.mjs --tier=2`)
  - Tier 3: `node --test mcq-platform/tests/theme-e2e-tier3.test.mjs` (or `node mcq-platform/tests/theme-e2e-runner.mjs --tier=3`)
  - Tier 4: `node --test mcq-platform/tests/theme-e2e-tier4.test.mjs` (or `node mcq-platform/tests/theme-e2e-runner.mjs --tier=4`)
- Expected: All 161 tests pass cleanly with exit code 0.

## Coverage Summary
| Tier | Count | Description |
|------|------:|-------------|
| 1. Feature Coverage | 70 | 5 isolated tests per feature across F1 to F14 |
| 2. Boundary & Corner | 70 | 5 boundary/corner tests per feature across F1 to F14 |
| 3. Cross-Feature | 14 | 14 pairwise interaction combinations |
| 4. Real-World Application | 7 | 7 end-to-end multi-step realistic user workflows |
| **Total** | **161** | Full opaque-box E2E test suite coverage |

## Feature Checklist
| Feature | Tier 1 (Coverage) | Tier 2 (Boundary) | Tier 3 (Cross) | Tier 4 (Workflows) |
|---------|:-----------------:|:-----------------:|:--------------:|:------------------:|
| F1: Foundation & Semantic Tokens | 5 | 5 | ✓ | ✓ |
| F2: Five Supported Themes | 5 | 5 | ✓ | ✓ |
| F3: Runtime Theme Switching & System Listener | 5 | 5 | ✓ | ✓ |
| F4: Anti-Flash Theme Hydration | 5 | 5 | ✓ | ✓ |
| F5: User Media Preservation | 5 | 5 | ✓ | ✓ |
| F6: Backend & Contract Theme Support | 5 | 5 | ✓ | ✓ |
| F7: User Preference Persistence & Sync | 5 | 5 | ✓ | ✓ |
| F8: User Appearance Settings Interface | 5 | 5 | ✓ | ✓ |
| F9: Shared UI Components Standardization | 5 | 5 | ✓ | ✓ |
| F10: Portalled Components & Overlays Sync | 5 | 5 | ✓ | ✓ |
| F11: Visual Theme Manager Interface | 5 | 5 | ✓ | ✓ |
| F12: Admin Authorization & RBAC Protection | 5 | 5 | ✓ | ✓ |
| F13: Full Route Audit & Token Migration | 5 | 5 | ✓ | ✓ |
| F14: Static Theme Token Linter | 5 | 5 | ✓ | ✓ |

## Test Suite Files
- `mcq-platform/tests/theme-test-helper.mjs`: Core test harness, JSDOM origin setup, matchMedia listener, WCAG 2.1 relative luminance / contrast calculation, PostCSS AST stylesheet linter, in-memory esbuild component loader.
- `mcq-platform/tests/theme-e2e-tier1.test.mjs`: Tier 1 Feature Coverage (70 tests).
- `mcq-platform/tests/theme-e2e-tier2.test.mjs`: Tier 2 Boundary & Corner Cases (70 tests).
- `mcq-platform/tests/theme-e2e-tier3.test.mjs`: Tier 3 Cross-Feature Interactions (14 tests).
- `mcq-platform/tests/theme-e2e-tier4.test.mjs`: Tier 4 Real-World Application Scenarios (7 tests).
- `mcq-platform/tests/theme-e2e-runner.mjs`: Master CLI isolated child-process runner with tabular execution summary.
