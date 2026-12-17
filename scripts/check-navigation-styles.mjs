import { readFileSync } from 'node:fs';

// The refreshed shared controls must use the existing token registry, including in portals.
// This is deliberately scoped: older feature-specific styles are not certified by this gate.
const files = [
  'apps/desktop-web/src/components/layout/WorkspaceSidebar.css',
  'apps/desktop-web/src/components/ui/IconNavigation.css',
  'apps/desktop-web/src/design-system/NavigationLayouts.css',
  'apps/desktop-web/src/pages/Quiz/QuizSettings.css',
  'apps/desktop-web/src/pages/marketplace/MarketplaceCatalogPage.css',
  'apps/desktop-web/src/components/marketplace/MarketplaceFilter.css',
];
const violations = [];
for (const file of files) {
  const css = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  for (const [index, line] of css.split('\n').entries()) {
    if (/#(?:[\da-f]{3,8})\b|\b(?:rgb|rgba|hsl|hsla)\s*\(/i.test(line)) violations.push(`${file}:${index + 1}: use a semantic color token`);
  }
}
if (violations.length) { console.error(violations.join('\n')); process.exitCode = 1; }
else console.log(`Shared navigation and bento color-token checks passed (${files.length} stylesheets).`);
