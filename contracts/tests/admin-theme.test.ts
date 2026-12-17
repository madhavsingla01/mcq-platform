import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AdminThemeConfigSchema, AdminThemePreset } from '../v1/admin.js';

test('Admin theme import keeps presets, versioned tokens and legacy defaults', () => {
  for (const theme of AdminThemePreset.options) {
    const input = { name: 'Saved theme', version: 3, theme, tokens: { '--color-bg': '#000', '--radius-md': '10px' } };
    assert.deepEqual(AdminThemeConfigSchema.parse(input), input);
  }
  assert.deepEqual(AdminThemeConfigSchema.parse({ name: '', version: -1, theme: 'unknown', tokens: {} }),
    { name: 'Custom Theme', version: 1, theme: 'black', tokens: {} });
});

test('Admin theme input rejects malformed records, token shapes and inherited token bags', () => {
  const inherited: unknown = Object.create({ tokens: { '--color-bg': '#000' } });
  for (const input of [null, [], 'invalid', {}, { tokens: [] }, { tokens: null }, { tokens: { color: '#000' } },
    { tokens: { '--color-bg': 42 } }, { tokens: { '--color-bg': {} } }, inherited]) {
    assert.equal(AdminThemeConfigSchema.safeParse(input).success, false);
  }
});
