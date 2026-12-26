import { SCHEMA_VERSION } from './constants';

export type FocusMinutes = number;

export type Priority = 'none' | 'low' | 'medium' | 'high';

export type ThemePreference = 'system' | 'light' | 'dark';

export type LanguagePreference = 'system' | 'zh' | 'en';

export type RecurrenceFrequency = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'everyNDays';

/** 重复待办 rule: how the next 截止日期 is derived after completion. */
export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  /** Only used by `everyNDays`; 1 for every other frequency. */
  interval: number;
}

export interface Project {
  id: string;
  name: string;
  color: string;
  order: number;
  createdAt: number;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  createdAt: number;
}

export interface Todo {
  id: string;
  text: string;
  parentId: string | null;
  /** null means the 待办 belongs to the built-in Inbox (收集箱). */
  projectId: string | null;
  order: number;
  completed: boolean;
  completedAt: number | null;
  focusMinutes: FocusMinutes;
  note: string;
  priority: Priority;
  /** Local date key `YYYY-MM-DD`; null means no due date. */
  dueDate: string | null;
  /** Local time key `HH:mm`; null means an all-day due date. */
  dueTime: string | null;
  /** Epoch ms when a reminder fires; null means no reminder. */
  reminderAt: number | null;
  reminderFired: boolean;
  tagIds: string[];
  recurrence: RecurrenceRule | null;
}

export interface FocusTimer {
  todoId: string;
  mode: 'countdown' | 'countup';
  targetMinutes: FocusMinutes;
  startedAt: number;
  pausedAt: number | null;
  pausedTotalMs: number;
}

export interface Settings {
  language: LanguagePreference;
  theme: ThemePreference;
  minimizeToTray: boolean;
}

/** A single completion event, kept even when the 待办 is later unchecked, deleted or recurs. */
export interface CompletionRecord {
  id: string;
  todoId: string;
  completedAt: number;
}

/** A finished 专注计时 session used for 专注统计. */
export interface FocusSessionRecord {
  id: string;
  todoId: string;
  text: string;
  startedAt: number;
  endedAt: number;
  elapsedMs: number;
  plannedMinutes: FocusMinutes;
}

export interface AppState {
  schemaVersion: typeof SCHEMA_VERSION;
  todos: Todo[];
  projects: Project[];
  tags: Tag[];
  completions: CompletionRecord[];
  focusSessions: FocusSessionRecord[];
  settings: Settings;
  inputFocusMinutes: FocusMinutes;
  focusTimer: FocusTimer | null;
}

/** A derived view of the active 专注计时, computed from `now()` and the timer fields. */
export interface FocusProgress {
  timer: FocusTimer;
  todo: Todo | null;
  elapsedMs: number;
  /** 倒计时剩余毫秒数（下限为 0）；正计时为 null。 */
  remainingMs: number | null;
  /** 倒计时已归零。 */
  overdue: boolean;
}

/** 专注界面与计时条共用的专注计时展示视图。 */
export interface FocusProgressView {
  paused: boolean;
  isCountdown: boolean;
  modeText: '倒计时' | '正计时';
  /** 专注界面上的时间说明：「剩余时间」或「已用时间」。 */
  timeCaption: '剩余时间' | '已用时间';
  /** 计时条上的短标签：「剩余」或「已用」。 */
  timeShortLabel: '剩余' | '已用';
  timeText: string;
  todoText: string;
}

/** 倒计时到点事件：清除计时后交给壳层发出提醒，不修改任何待办的完成状态。 */
export interface FocusFinishedEvent {
  timer: FocusTimer;
  todo: Todo | null;
  elapsedMs: number;
}
