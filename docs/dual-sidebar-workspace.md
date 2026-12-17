# Dual-sidebar workspace

## Result

The website now separates application navigation, page controls and content:

1. The application sidebar stays on the left, with an explicit collapse/expand control and a compact icon rail when collapsed.
2. A collapsible context sidebar contains the current workspace's sections, filters and sorting.
3. The main board contains content, feedback and its primary action, without duplicate navigation controls.

The design uses the existing theme tokens and borderless controls. Desktop sidebar widths are centralized as `--app-rail-width`, `--workspace-panel-width` and `--workspace-panel-collapsed-width`. The board has a bounded wide layout and uses container-aware card grids.

## Sidebar sizing and follow-up fixes

Both desktop sidebars have explicit collapse/expand controls. Drag their outer edges to resize; the main board follows immediately without an animated width. App-sidebar widths are bounded to 200–320px, and workspace-sidebar widths to 200–400px. Arrow keys adjust by 8px (32px with Shift); Home/End choose the limits, and double-click resets the default. The focusable separators expose their pane, value and bounds to assistive technology. Cancelled pointer gestures restore the starting width. Live dragging updates memory; completed gestures and keyboard changes persist locally.

Desktop expansion and widths persist independently. The phone drawer uses its existing separate open state, so a saved expanded desktop sidebar does not cover the page when the viewport becomes narrow. The compact workspace disclosure is also independent.

The extra Appearance / Help footer has been removed; those destinations remain available through Settings and existing navigation. The default black theme uses black sidebar surfaces and orange selected rows; other themes retain their own palettes. The settings panel uses one content column inside the board and a centered, bounded shell. Named board container queries stack fields, controls and theme options when stretched sidebars leave a narrow board, even on a wide-screen viewport. The empty Marketplace control wrapper has no layout box once its controls move to the sidebar.

Context identity lives in `WorkspaceSidebarContext.ts`, separately from refreshed components. This prevents lazy pages using a previous development module URL from losing the provider and rendering duplicate controls on the board.

## Integration

| Workspace | Context sidebar | Main board |
| --- | --- | --- |
| Dashboard | Quizzes/drafts/bookmarks, visibility, sorting, Marketplace shortcuts | Continue solving, selected library view and Create quiz |
| Marketplace | Browse/library/listings/create, resource formats, search and resource filters | Resource introduction, cards, errors/retry, pagination and resource actions |
| Creator listings / Library | Existing Marketplace links plus listing-status/access controls | Existing editor, ownership-sensitive actions, listing management, licenses and receipts |
| Analytics | Report sections and period controls | Report heading, data, comparisons and existing error/retry handling |
| Explore | Existing discovery-feed choices | Quiz feed and results |
| Profiles | Profile sections and applicable visibility/activity controls | Profile identity, selected content and community views |
| Settings | Existing account/privacy/appearance/etc. categories | Current settings panel and preference-save feedback |
| Quiz settings | Native links to details, timing, mechanics, visibility, session and owner-only danger section | Existing settings form and save actions |
| Competitions / Notifications | Existing status/topic/difficulty or notification filters | Competition cards / notification list and existing actions |

Messages, the quiz player, builders, mapping, Guide and the separate Admin layout retain their dedicated panels. They do not gain an extra sidebar on top of their existing navigation. The primary sidebar no longer hover-expands over content. Its explicit expanded state changes the shared layout geometry, including in Messages.

## Extending the layout

`components/layout/WorkspaceSidebar.tsx` provides a typed section API. A page keeps its state, API requests and click handlers. It declares where its existing controls belong:

```tsx
<WorkspaceSidebarSection title="Library" order={10}>
  <IconNavigation
    label="Library views"
    selectedId={view}
    onSelect={setView}
    items={views}
  />
</WorkspaceSidebarSection>
```

Sections render into stable sidebar hosts through React portals. The declared order also defines DOM and keyboard order. Collapsing hides rather than unmounts the controls, preserving typed values and internal component state. Account/path scopes remove stale controls during navigation. Standalone consumers and specialized layouts fall back to inline rendering.

Portal events follow their React ancestry rather than the sidebar's DOM ancestry. Each portalled section therefore shares the disclosure's navigation/Escape boundary. Controls that consume Escape, such as dropdowns, retain their own dismissal behavior.

Marketplace route definitions live once in `marketplaceNavigationLinks.ts`; the page component and shell fallback reuse them. Distinct filenames avoid a Windows case-insensitive import collision with `MarketplaceNavigation.jsx`.

## Responsive behavior and accessibility

- At 1100px and above both sidebars remain visible; the second sidebar has its own scrolling body and a persisted desktop collapse preference in the existing UI store.
- Below 1100px the context controls become a sticky disclosure above the board. Its open state is independent of the desktop preference. Navigation closes it; Escape closes it and restores focus. Collapsing preserves filters and drafts.
- Phone layouts retain the existing bottom navigation. Touch controls have at least 44px targets. No dedicated mobile-application code was changed.
- A skip link targets the labelled main landmark. Navigation retains native links, active states, accessible names and focus indicators. Native quiz-setting anchors leave their target visible below the compact controls.
- Sidebars inherit all existing themes. The light theme uses a darker semantic selected-text token to maintain AA contrast on the subtle active surface.
- Layout dimensions do not animate. Interaction motion respects reduced-motion preferences.
- The old document-wide `overflow-x: hidden` created an unintended body scroll container that prevented compact sticky navigation. It now uses `overflow-x: clip`, with the previous behavior retained as a fallback for browsers that do not support clipping.

## Verification

- 103 affected unit/component/theme regressions pass with no failures or skips. Eleven dedicated sidebar tests cover state/DOM preservation, route/account cleanup, section order, standalone/specialized rendering, desktop persistence, compact behavior, Escape/focus, consumed Escape, Strict Mode and 60 simultaneous sections. Evidence: `.runtime/dual-sidebar-regressions.log`.
- The browser matrix covers six workspaces Ã— four concrete themes Ã— five widths (1920, 1440, 1100, 855, 390). It checks geometry, unique controls, text contrast, page-local state, independent scrolling, collapse persistence, native anchors, keyboard access, reduced motion and page errors. Evidence: `.runtime/dual-sidebar-browser-final.log`.
- A separate large-data browser check renders 48 resources, 48 paginated quizzes, 12 active attempts and long multilingual labels at three desktop widths. Evidence: `.runtime/dual-sidebar-scale-browser.log`.
- Touch-emulated browser checks cover 44px targets, disclosure, retained filters and overflow. Evidence: `.runtime/dual-sidebar-touch-browser.log`.
- Desktop TypeScript checking and production build pass. Existing bundle-size warnings remain. Evidence: `.runtime/dual-sidebar-build-final.log`.
- `npm run check:design-ui` checks six shared stylesheets for hardcoded colors. `npm run test:design-ui` includes the new sidebar suite; the existing quality workflow invokes these checks.

The browser scripts use fresh profiles and isolated API fixtures. They do not modify customer records, prove production load capacity or constitute a physical-device test. Existing backend routes, authentication gates, permissions, licensing, payment rules and database data are preserved.

## Follow-up verification

The sidebar corrections pass 105 affected regression tests (13 dedicated sidebar tests), TypeScript checking and a production build. Browser fixtures cover settings at 2075, 1440, 1100, 1099, 855 and 390px; pointer/keyboard resizing of both panes; width and expansion persistence; all four concrete themes; black Messages surfaces; Create/Notifications footer removal; and Marketplace cleanup. Evidence: `.runtime/sidebar-fixes-regressions.log`, `.runtime/sidebar-fixes-browser.log`, `.runtime/sidebar-fixes-build.log`. The wider six-workspace matrix passes all 120 theme/viewport combinations and is recorded in `.runtime/sidebar-fixes-matrix.log`. All nine settings categories also fit at the minimum desktop breakpoint with both panes at their maximum width; cancelled resizing restores the starting width. A separate browser regression mounts a provider and section from distinct component module revisions and proves that exactly one control appears inside the sidebar: `.runtime/sidebar-context-regression.log`.
