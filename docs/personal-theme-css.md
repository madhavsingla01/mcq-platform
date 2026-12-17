# Personal theme CSS

Open Settings → Appearance & Accessibility → Your theme CSS. Upload a `.css` file (maximum 32 KB). Loading does not apply changes; Save CSS applies supported color overrides and queues the existing account preference save. Cancel discards the unsaved upload. Remove personal CSS restores the selected base theme. Detailed examples and restrictions live in Settings → Help & About → Upload your own theme. The preferences status reports pending/failed saves and offers retry; local account caching is not proof of server acknowledgment.

```css
:root {
  --color-bg: #000000;
  --color-surface: #111111;
  --color-primary: #ff4500;
  --color-text: #ffffff;
}
```

Supported colors are listed in `contracts/v1/personal-theme.ts`: backgrounds/surfaces/cards, borders/focus, primary/hover/foreground, text, active highlight, success/warning/danger/info and their light variants. Values accept hexadecimal colors, rgb/rgba, hsl/hsla or transparent. One :root block and comments are supported. Arbitrary selectors, layout rules, imports, URLs, escaped values, var()/attr() and !important are rejected. The file is parsed into existing Theme Manager values; it is never injected as a raw stylesheet or shared publicly. Color contrast remains the author's responsibility; removing the overrides restores the built-in theme palette.

Persistence reuses authenticated PATCH `/api/v1/auth/me` with `{ preferences: { personalThemeCss } }`. GET `/api/v1/auth/me` returns the current account's saved preference. An empty string removes the overrides. Auth performs the same shared runtime validation as the browser. Existing session, ownership and CSRF checks remain in force. Pending file reads are invalidated when the account changes.
