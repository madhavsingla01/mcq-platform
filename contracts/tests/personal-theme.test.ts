import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PersonalThemeCss, parsePersonalThemeCss } from '../v1/personal-theme.js';
import { UserPreferencesInput } from '../v1/social.js';

test('personal CSS accepts bounded color tokens and can be removed with an empty preference', () => {
  assert.deepEqual(parsePersonalThemeCss('/* mine */ :root { --color-bg: #123456; --color-primary: rgb(255, 69, 0); }'), { bg: '#123456', primary: 'rgb(255, 69, 0)' });
  assert.equal(UserPreferencesInput.safeParse({ personalThemeCss: '' }).success, true);
});
test('personal CSS rejects selectors, external resources, escapes, layout overrides and oversized input', () => {
  for (const css of ['body { display: none }', ':root { --color-bg: url(https://evil.example/track); }',
    '@import "https://evil.example";', ':root { --color-bg: v\\61r(--foo); }', ':root { --color-bg: red !important; }',
    ':root { --color-bg: attr(value); }', ':root { --anything: #fff; }', ':root { --color-bg: #000; } body { display: none; }',
    ':root { --color-bg: rgb(1, 2); }', ':root { --color-bg: hsl(1 2 3); }',
    'a'.repeat(32769)]) assert.equal(PersonalThemeCss.safeParse(css).success, false, css.slice(0, 80));
});
