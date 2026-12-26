import { FOCUS_STEP_MINUTES, MAX_FOCUS_MINUTES, MIN_FOCUS_MINUTES } from './constants';
import type {
  FocusFinishedEvent,
  FocusMinutes,
  FocusProgress,
  FocusProgressView,
  FocusTimer,
  Todo,
} from './types';

/** 专注时长为 0 时是正计时，大于 0 时是倒计时。 */
export function focusModeFor(focusMinutes: FocusMinutes): FocusTimer['mode'] {
  return focusMinutes === 0 ? 'countup' : 'countdown';
}

/** 专注时长 0 是否表示正计时。 */
export function isCountupFocus(focusMinutes: FocusMinutes): boolean {
  return focusModeFor(focusMinutes) === 'countup';
}

export function clampFocusMinutes(value: number): FocusMinutes {
  return Math.min(MAX_FOCUS_MINUTES, Math.max(MIN_FOCUS_MINUTES, value));
}

export function isValidFocusMinutes(value: unknown): value is FocusMinutes {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_FOCUS_MINUTES &&
    value <= MAX_FOCUS_MINUTES &&
    value % FOCUS_STEP_MINUTES === 0
  );
}

/** 输入框与时间按钮上的专注时长文案。 */
export function formatFocusMinutes(focusMinutes: FocusMinutes): string {
  return isCountupFocus(focusMinutes) ? '正计时' : `${focusMinutes} 分钟`;
}

/** 专注计时数字的时钟格式：不足一小时为 `MM:SS`，达到一小时为 `H:MM:SS`。 */
export function formatFocusClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const paddedSeconds = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${paddedSeconds}`;
  }
  return `${String(minutes).padStart(2, '0')}:${paddedSeconds}`;
}

/**
 * 专注计时展示用时间文本：倒计时剩余向上取整到秒（开始即显示设定值），
 * 正计时已用向下取整到秒。
 */
export function formatFocusTime(
  progress: Pick<FocusProgress, 'remainingMs' | 'elapsedMs'>,
): string {
  if (progress.remainingMs !== null) {
    return formatFocusClock(Math.ceil(progress.remainingMs / 1000) * 1000);
  }
  return formatFocusClock(progress.elapsedMs);
}

/** 基于 `now()` 与 FocusTimer 字段推导专注计时的已用与剩余时间。 */
export function computeFocusProgress(
  todos: readonly Todo[],
  timer: FocusTimer,
  now: number,
): FocusProgress {
  const effectiveNow = timer.pausedAt ?? now;
  const elapsedMs = Math.max(0, effectiveNow - timer.startedAt - timer.pausedTotalMs);
  const todo = todos.find((item) => item.id === timer.todoId) ?? null;
  const timerCopy: FocusTimer = { ...timer };
  const todoCopy =
    todo === null
      ? null
      : { ...todo, tagIds: [...todo.tagIds], recurrence: todo.recurrence === null ? null : { ...todo.recurrence } };
  if (focusModeFor(timer.targetMinutes) === 'countdown') {
    const targetMs = timer.targetMinutes * 60_000;
    const rawRemainingMs = targetMs - elapsedMs;
    return {
      timer: timerCopy,
      todo: todoCopy,
      elapsedMs,
      remainingMs: Math.max(0, rawRemainingMs),
      overdue: rawRemainingMs <= 0,
    };
  }
  return {
    timer: timerCopy,
    todo: todoCopy,
    elapsedMs,
    remainingMs: null,
    overdue: false,
  };
}

/** 把到点的计时进度转成交给壳层的到点事件。 */
export function toFocusFinishedEvent(progress: FocusProgress): FocusFinishedEvent {
  return {
    timer: progress.timer,
    todo: progress.todo,
    elapsedMs: progress.elapsedMs,
  };
}

/** 专注界面与计时条共用的专注计时展示视图。 */
export function describeFocusProgress(progress: FocusProgress): FocusProgressView {
  const paused = progress.timer.pausedAt !== null;
  const isCountdown = focusModeFor(progress.timer.targetMinutes) === 'countdown';
  return {
    paused,
    isCountdown,
    modeText: isCountdown ? '倒计时' : '正计时',
    timeCaption: isCountdown ? '剩余时间' : '已用时间',
    timeShortLabel: isCountdown ? '剩余' : '已用',
    timeText: formatFocusTime(progress),
    todoText: progress.todo?.text ?? '已删除的待办',
  };
}
