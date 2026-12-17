import { create } from 'zustand';
import api from '../api/axios';
import { useUIStore } from './uiStore';

const uiStore = useUIStore;
export { uiStore };

export const DEFAULT_SETTINGS = {
  personalThemeCss: '',
  theme: 'black', fontSize: 'md', density: 'comfortable', timerVisibility: 'visible',
  isNavigatorCollapsed: false, isAICollapsed: false,
  showCorrectAnswerInstantly: false, reducedMotion: false, focusMode: false,
  aiExplanations: true, aiPersonality: 'Encouraging',
  panelWidths: { navigator: 20, workspace: 55, ai: 25 },
  keyboardShortcutsEnabled: true, soundCues: false, autoAdvance: false,
  messagingSendOnEnter: true, messagingReadReceipts: true, messagingTypingIndicators: true,
};

export const normalizeTheme = (theme) => {
  if (!theme) return 'black';
  if (theme === 'dark' || theme === 'oled') return 'black';
  const valid = ['black', 'light', 'midnight', 'high-contrast', 'system'];
  return valid.includes(theme) ? theme : 'black';
};

const STORAGE_PREFIX = 'mcq.settings.preferences.v2:';

// Shared singleton state bag across multiple bundles / reloads in test and runtime environments
const storeState = globalThis.__quizFocusSettings || (globalThis.__quizFocusSettings = {
  accountId: null,
  sessionGeneration: 0,
  serverSessionAuthenticated: false,
  writeQueue: Promise.resolve(),
  writeController: null,
  persistTimer: null,
  pendingPatch: {},
  failedPatch: {},
  inFlightPatch: {},
  store: null,
});

const storageKey = () => `${STORAGE_PREFIX}${storeState.accountId || 'guest'}`;
const pendingStorageKey = () => `${storageKey()}:pending`;

const runtimePreferences = (value = {}) => {
  const result = Object.fromEntries(
    Object.keys(DEFAULT_SETTINGS).filter((key) => value[key] !== undefined).map((key) => [key, value[key]])
  );
  if (result.theme !== undefined) {
    result.theme = normalizeTheme(result.theme);
  }
  return result;
};

const loadPrefs = (key = storageKey()) => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? runtimePreferences(value) : {};
  } catch { return {}; }
};

const savePendingPrefs = () => {
  if (!storeState.accountId) return;
  const patch = { ...storeState.failedPatch, ...storeState.inFlightPatch, ...storeState.resetPending, ...storeState.pendingPatch };
  try {
    if (Object.keys(patch).length) localStorage.setItem(pendingStorageKey(), JSON.stringify(patch));
    else localStorage.removeItem(pendingStorageKey());
  } catch { /* Preferences can still sync without browser storage. */ }
};

const savePrefs = () => {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(runtimePreferences(useSettingsStore.getState())));
    localStorage.setItem('mcq.sound.enabled', String(useSettingsStore.getState().soundCues));
    localStorage.setItem('mcq.quiz.autoAdvance', String(useSettingsStore.getState().autoAdvance));
  } catch { /* Settings still work when browser storage is unavailable. */ }
};

// Serialize profile and preference writes and scope queued requests to a session.
const queueAccountWrite = (write) => {
  const generation = storeState.sessionGeneration;
  const operation = storeState.writeQueue.catch(() => {}).then(async () => {
    if (!storeState.serverSessionAuthenticated || generation !== storeState.sessionGeneration) {
      throw new Error('Your session changed. Please try again.');
    }
    const controller = new AbortController();
    storeState.writeController = controller;
    try {
      const client = globalThis.__testAxios || api;
      const response = await write(client, controller.signal);
      if (!storeState.serverSessionAuthenticated || generation !== storeState.sessionGeneration) {
        throw new Error('Your session changed. Please try again.');
      }
      return response;
    } finally {
      if (storeState.writeController === controller) storeState.writeController = null;
    }
  });
  storeState.writeQueue = operation.catch(() => {});
  return operation;
};

export const queueProfileUpdate = (payload) => queueAccountWrite((client, signal) => (
  client.patch('/auth/me', payload, { signal })
));

const flushPreferences = async () => {
  clearTimeout(storeState.persistTimer);
  if (storeState.resetPending || Object.keys(storeState.inFlightPatch).length) return;
  const patch = { ...storeState.failedPatch, ...storeState.pendingPatch };
  if (!Object.keys(patch).length || !storeState.serverSessionAuthenticated) return;
  storeState.pendingPatch = {};
  storeState.failedPatch = {};
  storeState.inFlightPatch = patch;
  const generation = storeState.sessionGeneration;
  useSettingsStore.setState({ syncStatus: 'saving', syncError: '' });
  try {
    await queueProfileUpdate({ preferences: patch });
    if (generation !== storeState.sessionGeneration) return;
    storeState.inFlightPatch = {};
    useSettingsStore.setState({ syncStatus: Object.keys(storeState.pendingPatch).length ? 'saving' : 'saved' });
  } catch (error) {
    if (generation !== storeState.sessionGeneration) return;
    storeState.failedPatch = patch;
    storeState.inFlightPatch = {};
    useSettingsStore.setState({
      syncStatus: 'error',
      syncError: error.response?.data?.message || error.message || 'Changes are saved on this device. Retry to sync your account.',
    });
  } finally {
    if (generation === storeState.sessionGeneration) {
      savePendingPrefs();
      if (Object.keys(storeState.pendingPatch).length) {
        clearTimeout(storeState.persistTimer);
        storeState.persistTimer = setTimeout(flushPreferences, 300);
      }
    }
  }
};

const persistPatch = (patch) => {
  const normalizedPatch = { ...patch };
  if (normalizedPatch.theme !== undefined) {
    normalizedPatch.theme = normalizeTheme(normalizedPatch.theme);
  }
  useSettingsStore.setState(normalizedPatch);
  savePrefs();
  if (!storeState.serverSessionAuthenticated) return;
  storeState.pendingPatch = { ...storeState.pendingPatch, ...normalizedPatch };
  savePendingPrefs();
  useSettingsStore.setState({ syncStatus: 'saving', syncError: '' });
  clearTimeout(storeState.persistTimer);
  storeState.persistTimer = setTimeout(flushPreferences, 300);
};

export const setServerSessionAuthenticated = (authenticated, userId = null) => {
  const nextAccount = authenticated ? String(userId || storeState.accountId || '') : null;
  if (storeState.accountId !== nextAccount || storeState.serverSessionAuthenticated !== authenticated) {
    storeState.sessionGeneration += 1;
    storeState.writeController?.abort();
    clearTimeout(storeState.persistTimer);
    storeState.pendingPatch = {};
    storeState.failedPatch = {};
    storeState.inFlightPatch = {};
    storeState.resetPending = false;
    const previousAccount = storeState.accountId;
    storeState.accountId = nextAccount;

    // Handle seamless guest-to-account migration:
    if (!previousAccount && nextAccount) {
      const guestKey = `${STORAGE_PREFIX}guest`;
      const guestPrefs = loadPrefs(guestKey);
      if (guestPrefs && Object.keys(guestPrefs).length > 0) {
        const accountPrefs = loadPrefs(storageKey());
        const merged = { ...accountPrefs, ...guestPrefs };
        if (guestPrefs.theme) {
          merged.theme = normalizeTheme(guestPrefs.theme);
        }
        try {
          localStorage.setItem(storageKey(), JSON.stringify(merged));
          localStorage.removeItem(guestKey);
        } catch { /* ignore */ }
        storeState.pendingPatch = { ...storeState.pendingPatch, ...guestPrefs };
        if (storeState.pendingPatch.theme) {
          storeState.pendingPatch.theme = normalizeTheme(storeState.pendingPatch.theme);
        }
      }
    }

    storeState.pendingPatch = storeState.accountId
      ? { ...storeState.pendingPatch, ...loadPrefs(pendingStorageKey()) }
      : {};
    const hasPending = Object.keys(storeState.pendingPatch).length > 0;
    useSettingsStore.setState({
      ...DEFAULT_SETTINGS,
      ...loadPrefs(),
      ...storeState.pendingPatch,
      isDrawerOpen: false,
      syncStatus: hasPending ? 'saving' : 'idle',
      syncError: '',
    });
    savePrefs();
    if (hasPending) {
      clearTimeout(storeState.persistTimer);
      storeState.persistTimer = setTimeout(flushPreferences, 300);
    }
  }
  storeState.serverSessionAuthenticated = authenticated;
};

export const hydrateServerPreferences = (prefs = {}) => {
  useSettingsStore.setState({
    ...DEFAULT_SETTINGS,
    ...runtimePreferences(prefs || {}),
    ...storeState.inFlightPatch,
    ...storeState.failedPatch,
    ...storeState.pendingPatch,
  });
  savePrefs();
};

export async function resetAccountPreferences() {
  if (!storeState.serverSessionAuthenticated || storeState.resetPending) {
    throw new Error('Account preferences cannot be reset right now.');
  }
  const generation = storeState.sessionGeneration;
  const queuedBeforeReset = storeState.pendingPatch;
  const previousSyncError = useSettingsStore.getState().syncError;
  clearTimeout(storeState.persistTimer);
  storeState.pendingPatch = {};
  storeState.resetPending = queuedBeforeReset;
  useSettingsStore.setState({ syncStatus: 'saving', syncError: '' });
  try {
    const { data } = await queueAccountWrite((client, signal) => client.delete('/auth/me/preferences', { signal }));
    if (generation !== storeState.sessionGeneration) throw new Error('Your session changed. Please try again.');
    const preferences = data.data.preferences;
    storeState.failedPatch = {};
    hydrateServerPreferences(preferences);
    try { uiStore.getState().setTheme?.(useSettingsStore.getState().theme); } catch { /* Browser storage is optional. */ }
    useSettingsStore.setState({ syncStatus: 'saved' });
    return preferences;
  } catch (error) {
    if (generation === storeState.sessionGeneration) {
      storeState.pendingPatch = { ...queuedBeforeReset, ...storeState.pendingPatch };
      useSettingsStore.setState({
        syncStatus: Object.keys(storeState.failedPatch).length ? 'error' : 'idle',
        syncError: previousSyncError,
      });
    }
    throw error;
  } finally {
    if (generation === storeState.sessionGeneration) {
      storeState.resetPending = false;
      savePendingPrefs();
      if (Object.keys(storeState.pendingPatch).length) {
        clearTimeout(storeState.persistTimer);
        storeState.persistTimer = setTimeout(flushPreferences, 300);
      }
    }
  }
}

export async function clearCachedPreferences() {
  await storeState.writeQueue;
  await flushPreferences();
  if (Object.keys({ ...storeState.failedPatch, ...storeState.pendingPatch, ...storeState.inFlightPatch }).length) return false;
  try {
    localStorage.removeItem(storageKey());
    localStorage.removeItem(pendingStorageKey());
    localStorage.removeItem('mcq.ui.preferences.v1');
  } catch { return false; }
  return true;
}

if (!storeState.store) {
  storeState.store = create((set, get) => ({
    ...DEFAULT_SETTINGS,
    ...loadPrefs(),
    isDrawerOpen: false,
    syncStatus: 'idle',
    syncError: '',
    toggleDrawer: () => set((state) => ({ isDrawerOpen: !state.isDrawerOpen })),
    setDrawerOpen: (open) => set({ isDrawerOpen: open }),
    setTheme: (theme) => {
      const normalized = normalizeTheme(theme);
      persistPatch({ theme: normalized });
      try {
        uiStore.getState().setTheme?.(normalized);
      } catch {}
      if (typeof document !== 'undefined' && document.documentElement) {
        document.documentElement.setAttribute('data-theme', normalized);
      }
    },
    updatePreference: (key, value) => {
      const val = key === 'theme' ? normalizeTheme(value) : value;
      persistPatch({ [key]: val });
      if (key === 'theme') {
        try {
          uiStore.getState().setTheme?.(val);
        } catch {}
        if (typeof document !== 'undefined' && document.documentElement) {
          document.documentElement.setAttribute('data-theme', val);
        }
      }
    },
    setFontSize: (fontSize) => persistPatch({ fontSize }),
    setDensity: (density) => persistPatch({ density }),
    setTimerVisibility: (timerVisibility) => persistPatch({ timerVisibility }),
    setPanelWidths: (panelWidths) => persistPatch({ panelWidths }),
    setNavigatorCollapsed: (isNavigatorCollapsed) => persistPatch({ isNavigatorCollapsed }),
    toggleNavigatorCollapsed: () => persistPatch({ isNavigatorCollapsed: !get().isNavigatorCollapsed }),
    setAICollapsed: (isAICollapsed) => persistPatch({ isAICollapsed }),
    toggleAICollapsed: () => persistPatch({ isAICollapsed: !get().isAICollapsed }),
    toggleBothSidePanels: () => {
      const collapsed = !(get().isNavigatorCollapsed && get().isAICollapsed);
      persistPatch({ isNavigatorCollapsed: collapsed, isAICollapsed: collapsed });
    },
    setKeyboardShortcutsEnabled: (keyboardShortcutsEnabled) => persistPatch({ keyboardShortcutsEnabled }),
    setShowCorrectAnswerInstantly: (showCorrectAnswerInstantly) => persistPatch({ showCorrectAnswerInstantly }),
    setReducedMotion: (reducedMotion) => persistPatch({ reducedMotion }),
    setAIExplanations: (aiExplanations) => persistPatch({ aiExplanations }),
    setAIPersonality: (aiPersonality) => persistPatch({ aiPersonality }),
    retryPreferenceSync: flushPreferences,
  }));
}

export const useSettingsStore = storeState.store;
