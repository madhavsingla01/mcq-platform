# Navigation and theme refresh — 23 November 2026

The final direction is **horizontal, borderless and simple**, superseding the initial vertical-button request. The dedicated mobile application was not changed; the existing website remains responsive.

## Implemented

| Area | Result |
| --- | --- |
| Shared controls | `components/ui/IconNavigation.tsx` supplies horizontal icon links and selection buttons. Routes remain native links with current-page state; selection buttons retain their existing callbacks. Accessible names, native title hints, disabled states, visible keyboard focus, reduced motion and forced-color selection indicators are retained. Long groups scroll rather than overflowing the document. |
| Adoption | Dashboard sections/visibility/Marketplace shortcuts, Explore feeds, Marketplace navigation/formats/listing status, profile sections/activity/connections, Analytics sections, Settings categories, import settings, builder appearance/font controls and shared SettingsMenu sections/options reuse the component. Primary application sidebars keep their structural placement. Descriptive timer-choice cards, ordinary form actions, pagination and action menus keep their existing content and behavior; action borders are removed centrally. |
| Marketplace | Replaced the large enclosing panel with separate introduction, filter and resource surfaces. Filters use shared theme colors instead of inline dark-only styling. Resource cards lose heavy blur/shadows; status/rating colors follow the active palette. Search, format/price/difficulty/subject/sort, pagination, errors, retry and creation routes are preserved. |
| Quiz settings | The old shared stylesheet hid the entire desktop shell below 860px without an alternate view. Dedicated page classes now preserve loading, error and loaded views at those widths. Desktop sections use a restrained bento grid; switch rows stay compact and form fields remain readable. Saving retains private/public semantics and the existing API. |
| Attempt menu | In-progress cards reuse the existing native details/action dialog for Resume attempt, View quiz details and Quiz settings. No destructive attempt mutation or new API was introduced. |
| Theme application | Reused the existing provider and typed token registry. The provider applies the palette before paint and owns mounted theme application; the legacy store delegates to the same applicator. Unchanged custom properties are not rewritten. Foundation/component tokens and theme-aware materials are applied centrally, and theme preview swatches derive from the authoritative palette. |
| Theme transition defect | Browser contrast checks reproduced old pale text remaining temporarily on newly light surfaces because of legacy color transitions. Palette changes now suppress those transitions for two frames, while preserving transform/opacity interactions. Rapid switches cancel an older pending release. Form state is retained, and System follows actual OS preference changes. |
| Readability | Corrected light-theme sidebar selection, setting titles/actions/helper text, off/on switch colors and resource status colors. Muted/status colors meet AA against the actual theme surfaces. Existing Black, Light, Midnight, High Contrast and System options remain available. Theme-specific accents are preserved. |
| Cleanup | Removed the duplicate `SegmentedControls.css` and Marketplace navigation stylesheet, inline Marketplace filter styling and 67 obsolete navigation rules across eight stylesheets. That rule cleanup removed about 12.5 KB of source CSS in addition to the deleted stylesheets. It did not delete unrelated files or user data. |

## Verification

- 92 affected unit/UI regression tests passed with zero failures/skips: navigation/provider, theme contracts/persistence, Marketplace buyer/library/management, Analytics and sharing. Evidence: `.runtime/navigation-theme-verified-tests.log`.
- Seven dedicated navigation/provider tests include query-string current-page identity, disabled/form-safe controls, OS listener cleanup, atomic palette changes, rapid-change cancellation and readable semantic text/status colors.
- Real Chrome renders exercise five routes × four concrete themes × three widths (1440, 855, 390). Checks include horizontal geometry, borderless targets, icon contrast, readable quiz-setting labels/helper text, no document overflow, retained draft text, settings error/save states, native attempt menu, UI theme selection and live OS changes. API responses use isolated fixtures; no real user records are changed. Evidence: `.runtime/navigation-theme-verified-browser.log` and `.runtime/theme-*.png`.
- Desktop TypeScript checking and production build passed. The existing large-bundle warning remains visible. Evidence: `.runtime/navigation-theme-final-build.log`.
- `npm run check:design-ui` prevents hardcoded color literals in the five refreshed shared/bento stylesheets. `npm run test:design-ui` runs the focused navigation and theme regressions. The existing quality workflow runs both commands.

Use the shared component for new section navigation; place colors in `design-system/tokens/semantic.ts`, physical scales in `foundation.ts` and reusable component mappings in `components.ts`. Keep uploaded media and data-dependent chart geometry intact. A keyboard focus outline and native input boundaries are intentional accessibility cues, not decorative button borders.

## Limits of this refresh

This implements the current simpler-navigation/theme-improvement request. It does not certify every historical stylesheet or deliver the larger proposal's global administrator theme authoring, publishing, import/export, history/rollback or a complete visual-regression baseline for every route. Existing user theme preferences remain the persistence mechanism. No backend permission, ownership, payment or business rule was changed. The browser checks cover the website, not a physical mobile device or a production performance benchmark.
