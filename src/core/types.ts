import { SCHEMA_VERSION } from './constants';

export type FocusMinutes = number;

export interface Todo {
  id: string;
  text: string;
  parentId: string | null;
  order: number;
  completed: boolean;
  completedAt: number | null;
  focusMinutes: FocusMinutes;
}

export interface FocusTimer {
  todoId: string;
  mode: 'countdown' | 'countup';
  targetMinutes: FocusMinutes;
  startedAt: number;
  pausedAt: number | null;
  pausedTotalMs: number;
}

export interface AppState {
  schemaVersion: typeof SCHEMA_VERSION;
  todos: Todo[];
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
