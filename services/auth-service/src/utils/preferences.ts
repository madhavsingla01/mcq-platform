import { AppError } from '../middleware/error.middleware.js';
import { PersonalThemeCss } from '@quizfocus/contracts/v1/personal-theme.js';
import { isRecord } from './requestValues.js';

type PreferenceValue = string | number | boolean;
type PreferenceRule = (value: unknown) => value is PreferenceValue;
interface PreferenceSchema {
  [key: string]: PreferenceRule | PreferenceSchema;
}
interface Preferences {
  [key: string]: PreferenceValue | Preferences;
}

const oneOf = (...values: PreferenceValue[]): PreferenceRule => (value): value is PreferenceValue =>
  values.some(option => option === value);
const boolean: PreferenceRule = (value) => typeof value === 'boolean';
const number = (min: number, max: number): PreferenceRule => (value): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const category: PreferenceRule = (value): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 80;
const difficulty = oneOf('All Levels', 'Beginner', 'Intermediate', 'Advanced');

// Only documented preferences can be persisted. Keep nested updates partial so
// changing a notification does not overwrite a concurrent privacy preference.
export const preferenceSchema: PreferenceSchema = {
  personalThemeCss: (value): value is string => PersonalThemeCss.safeParse(value).success,
  theme: oneOf('black', 'light', 'midnight', 'high-contrast', 'system', 'dark', 'oled'),
  fontSize: oneOf('sm', 'md', 'lg'),
  density: oneOf('comfortable', 'compact'),
  timerVisibility: oneOf('visible', 'hidden'),
  isNavigatorCollapsed: boolean, isAICollapsed: boolean,
  showCorrectAnswerInstantly: boolean, reducedMotion: boolean, focusMode: boolean,
  keyboardShortcutsEnabled: boolean, aiExplanations: boolean,
  aiPersonality: oneOf('Encouraging', 'Concise', 'Socratic', 'Detailed'),
  soundCues: boolean, autoAdvance: boolean, quizTimer: boolean, shuffleQuestions: boolean,
  searchDiscovery: boolean, allowMessagesFrom: oneOf('everyone', 'followers', 'following', 'none'),
  messagingSendOnEnter: boolean, messagingReadReceipts: boolean, messagingTypingIndicators: boolean,
  showOnLeaderboard: boolean, showRankOnProfile: boolean,
  defaultDifficulty: difficulty, primaryCategory: category,
  hideCompletedQuizzes: boolean, filterUnverified: boolean,
  panelWidths: { navigator: number(0, 100), workspace: number(0, 100), ai: number(0, 100) },
  notifications: {
    challengeInvites: boolean, quizResults: boolean, leaderboardUpdates: boolean,
    newFollowers: boolean, commentsAndReplies: boolean, directMessages: boolean,
    emailDigest: oneOf('weekly', 'monthly', 'off'),
  },
  challenges: {
    accept: oneOf('always', 'followers', 'never'), timeLimit: oneOf(30, 60, 90, 120),
    showOnLeaderboards: boolean, showRankOnProfile: boolean,
  },
  feed: {
    defaultDifficulty: difficulty, preferredCategory: category,
    hideCompletedQuizzes: boolean, filterUnverified: boolean,
  },
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));

export function validatePreferences(value: unknown, schema = preferenceSchema, path = 'preferences'): Preferences {
  if (!isPlainObject(value)) throw new AppError(`${path} must be an object`, 400);
  const result: Preferences = {};
  for (const [key, item] of Object.entries(value)) {
    const rule = Object.hasOwn(schema, key) ? schema[key] : undefined;
    if (!rule) throw new AppError(`Unknown preference: ${path}.${key}`, 400);
    if (typeof rule === 'function') {
      if (!rule(item)) throw new AppError(`Invalid value for ${path}.${key}`, 400);
      if (key === 'theme' && (item === 'dark' || item === 'oled')) {
        result[key] = 'black';
      } else {
        result[key] = item;
      }
    } else {
      result[key] = validatePreferences(item, rule, `${path}.${key}`);
    }
  }
  return result;
}

export function preferenceUpdates(preferences: Preferences, prefix = 'preferences'): Record<string, PreferenceValue> {
  const result: Record<string, PreferenceValue> = {};
  for (const [key, value] of Object.entries(preferences)) {
    const path = `${prefix}.${key}`;
    if (typeof value === 'object') Object.assign(result, preferenceUpdates(value, path));
    else result[path] = value;
  }
  return result;
}
