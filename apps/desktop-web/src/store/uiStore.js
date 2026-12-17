import { applyTheme, resolveTheme } from '../design-system/utils/applyTheme';
import { create } from 'zustand';

const UI_PREFS_KEY = 'mcq.ui.preferences.v1';

const isBrowser = typeof window !== 'undefined';

const loadPrefs = () => {
  if (!isBrowser) return {};
  try {
    const raw = localStorage.getItem(UI_PREFS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const savePrefs = (prefs) => {
  if (!isBrowser) return;
  try {
    localStorage.setItem(UI_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
};

const savedPrefs = loadPrefs();
const panelWidth = (value, fallback, min, max) => typeof value === 'number' && Number.isFinite(value)
  ? Math.round(Math.min(max, Math.max(min, value))) : fallback;

const persistableKeys = [
  'workspaceSidebarCollapsed',
  'workspaceSidebarWidth',
  'appSidebarExpanded',
  'appSidebarWidth',
  'sidebarCollapsed',
  'sidebarWidth',
  'contentDensity',
  'fontSize',
];

const persistState = (state) => {
  const prefs = {};
  persistableKeys.forEach((key) => {
    if (state[key] !== undefined) {
      prefs[key] = state[key];
    }
  });
  savePrefs(prefs);
};

const UI_THEME_KEY = 'theme';

const VALID_THEMES = ['black', 'light', 'midnight', 'high-contrast', 'system', 'dark', 'oled'];

const normalizeTheme = (theme) => {
  if (!theme) return 'black';
  if (theme === 'dark' || theme === 'oled') return 'black';
  return theme;
};

const getInitialTheme = () => {
  if (!isBrowser) return 'black';
  try {
    const saved = localStorage.getItem(UI_THEME_KEY);
    if (saved && VALID_THEMES.includes(saved)) return normalizeTheme(saved);
    return 'black';
  } catch {
    return 'black';
  }
};

const applyThemeToDOM = (theme) => {
  if (!isBrowser) return;
  const normalized = normalizeTheme(theme);
  const resolved = normalized === 'system'
    ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'black' : 'light')
    : normalized;
  document.documentElement.dataset.themePreference = normalized;
  // The provider owns the palette once mounted, including previews/overrides.
  if (document.documentElement.dataset.themeManaged !== 'true') applyTheme(resolveTheme(resolved));
};

// Immediately apply theme on initial load
applyThemeToDOM(getInitialTheme());

export const useUIStore = create((set, get) => ({
  // Theme
  theme: getInitialTheme(),

  setTheme: (theme) => {
    if (!VALID_THEMES.includes(theme)) return;
    const normalized = normalizeTheme(theme);
    if (isBrowser) {
      try {
        localStorage.setItem(UI_THEME_KEY, normalized);
      } catch {}
    }
    applyThemeToDOM(normalized);
    set({ theme: normalized });
  },

  toggleTheme: () => {
    const next = normalizeTheme(get().theme) === 'black' ? 'light' : 'black';
    if (isBrowser) {
      try {
        localStorage.setItem(UI_THEME_KEY, next);
      } catch {}
    }
    applyThemeToDOM(next);
    set({ theme: next });
  },

  // Layout
  sidebarCollapsed: savedPrefs.sidebarCollapsed ?? false,
  sidebarWidth: savedPrefs.sidebarWidth ?? 320,
  sidebarOpen: false, // mobile sidebar toggle
  workspaceSidebarCollapsed: savedPrefs.workspaceSidebarCollapsed === true,
  workspaceSidebarWidth: panelWidth(savedPrefs.workspaceSidebarWidth, 232, 200, 400),
  appSidebarExpanded: savedPrefs.appSidebarExpanded === true,
  appSidebarWidth: panelWidth(savedPrefs.appSidebarWidth, 216, 200, 320),
  setAppSidebarExpanded: (expanded) => {
    set({ appSidebarExpanded: expanded === true });
    persistState(get());
  },
  setAppSidebarWidth: (width, persist = true) => {
    set({ appSidebarWidth: panelWidth(width, 216, 200, 320) });
    if (persist) persistState(get());
  },
  setWorkspaceSidebarWidth: (width, persist = true) => {
    set({ workspaceSidebarWidth: panelWidth(width, 232, 200, 400) });
    if (persist) persistState(get());
  },
  setWorkspaceSidebarCollapsed: (collapsed) => {
    set({ workspaceSidebarCollapsed: collapsed === true });
    persistState(get());
  },

  // Focus Mode
  focusMode: false,

  // Content density
  contentDensity: savedPrefs.contentDensity ?? 'comfortable', // 'comfortable' | 'compact'

  // Font size
  fontSize: savedPrefs.fontSize ?? 'md', // 'sm' | 'md' | 'lg'

  // Toasts
  toasts: [],

  // Sidebar actions
  toggleSidebar: () => set((s) => {
    const next = { sidebarOpen: !s.sidebarOpen };
    return next;
  }),

  setSidebarOpen: (open) => set({ sidebarOpen: open }),

  setSidebarCollapsed: (collapsed) => {
    set({ sidebarCollapsed: collapsed });
    persistState(get());
  },

  toggleSidebarCollapsed: () => {
    set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed }));
    persistState(get());
  },

  setSidebarWidth: (width) => {
    const clamped = Math.min(Math.max(width, 240), 480);
    set({ sidebarWidth: clamped });
    persistState(get());
  },

  // Focus mode
  toggleFocusMode: () => {
    set((s) => ({ focusMode: !s.focusMode }));
  },

  setFocusMode: (enabled) => set({ focusMode: enabled }),

  // Content density
  setContentDensity: (density) => {
    if (!['comfortable', 'compact'].includes(density)) return;
    set({ contentDensity: density });
    persistState(get());
  },

  toggleContentDensity: () => {
    set((s) => ({
      contentDensity: s.contentDensity === 'comfortable' ? 'compact' : 'comfortable',
    }));
    persistState(get());
  },

  // Font size
  setFontSize: (size) => {
    if (!['sm', 'md', 'lg'].includes(size)) return;
    set({ fontSize: size });
    persistState(get());
  },

  // Toast actions
  addToast: (toast) => set((s) => ({
    toasts: [...s.toasts, { id: Date.now(), duration: 4000, ...toast }],
  })),

  removeToast: (id) => set((s) => ({
    toasts: s.toasts.filter((t) => t.id !== id),
  })),

  // Global Floating Search Modal
  isSearchOpen: false,
  searchInitialQuery: '',
  searchInitialTab: 'top',

  openSearch: (query = '', tab = 'top') => set({
    isSearchOpen: true,
    searchInitialQuery: query,
    searchInitialTab: tab,
  }),

  closeSearch: () => set({
    isSearchOpen: false,
    searchInitialQuery: '',
    searchInitialTab: 'top',
  }),
}));
