import { DEFAULT_FOCUS_MINUTES, SCHEMA_VERSION } from './constants';
import { focusModeFor, isValidFocusMinutes } from './focusClock';
import { validateTodoHierarchy } from './hierarchy';
import type { AppState, FocusTimer, Todo } from './types';

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createInitialState(): AppState {
  return {
    schemaVersion: SCHEMA_VERSION,
    todos: [],
    inputFocusMinutes: DEFAULT_FOCUS_MINUTES,
    focusTimer: null,
  };
}

function parseTodo(value: unknown): Todo | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, text, parentId, order, completed, completedAt, focusMinutes } = value;
  if (typeof id !== 'string' || id.length === 0) {
    return null;
  }
  if (typeof text !== 'string') {
    return null;
  }
  if (parentId !== null && typeof parentId !== 'string') {
    return null;
  }
  if (!isFiniteNumber(order)) {
    return null;
  }
  if (typeof completed !== 'boolean') {
    return null;
  }
  if (completedAt !== null && !isFiniteNumber(completedAt)) {
    return null;
  }
  if (completed && completedAt === null) {
    return null;
  }
  if (!completed && completedAt !== null) {
    return null;
  }
  if (!isValidFocusMinutes(focusMinutes)) {
    return null;
  }
  return { id, text, parentId, order, completed, completedAt, focusMinutes };
}

function isFocusTimer(value: unknown): value is FocusTimer {
  if (!isRecord(value)) {
    return false;
  }
  const { todoId, mode, targetMinutes, startedAt, pausedAt, pausedTotalMs } = value;
  return (
    typeof todoId === 'string' &&
    todoId.length > 0 &&
    (mode === 'countdown' || mode === 'countup') &&
    isValidFocusMinutes(targetMinutes) &&
    mode === focusModeFor(targetMinutes) &&
    isFiniteNumber(startedAt) &&
    (pausedAt === null || isFiniteNumber(pausedAt)) &&
    isFiniteNumber(pausedTotalMs) &&
    pausedTotalMs >= 0
  );
}

/**
 * Parses and validates a persisted AppState. Returns null for both syntax errors
 * and semantically invalid states (duplicate ids, broken/cyclic hierarchy, depth
 * over MAX_TODO_LEVEL, dangling focusTimer.todoId, inconsistent completion fields),
 * so callers treat them all as corrupt files.
 */
export function parseState(raw: string): AppState | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value) || value.schemaVersion !== SCHEMA_VERSION) {
    return null;
  }
  if (!Array.isArray(value.todos)) {
    return null;
  }
  const todos: Todo[] = [];
  for (const item of value.todos) {
    const todo = parseTodo(item);
    if (todo === null) {
      return null;
    }
    todos.push(todo);
  }
  if (!validateTodoHierarchy(todos)) {
    return null;
  }
  if (!isValidFocusMinutes(value.inputFocusMinutes)) {
    return null;
  }
  const focusTimerValue = value.focusTimer;
  let focusTimer: FocusTimer | null = null;
  if (focusTimerValue !== null) {
    if (!isFocusTimer(focusTimerValue)) {
      return null;
    }
    if (!todos.some((todo) => todo.id === focusTimerValue.todoId)) {
      return null;
    }
    focusTimer = {
      todoId: focusTimerValue.todoId,
      mode: focusTimerValue.mode,
      targetMinutes: focusTimerValue.targetMinutes,
      startedAt: focusTimerValue.startedAt,
      pausedAt: focusTimerValue.pausedAt,
      pausedTotalMs: focusTimerValue.pausedTotalMs,
    };
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    todos,
    inputFocusMinutes: value.inputFocusMinutes,
    focusTimer,
  };
}
