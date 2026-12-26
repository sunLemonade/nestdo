import {
  DEFAULT_FOCUS_MINUTES,
  MAX_NOTE_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
  MAX_TAG_NAME_LENGTH,
  SCHEMA_VERSION,
} from './constants';
import { isValidDateKey, isValidRecurrenceRule, isValidTimeKey } from './dates';
import { focusModeFor, isValidFocusMinutes } from './focusClock';
import { validateTodoHierarchy } from './hierarchy';
import type {
  AppState,
  CompletionRecord,
  FocusSessionRecord,
  FocusTimer,
  LanguagePreference,
  Priority,
  Project,
  RecurrenceRule,
  Settings,
  Tag,
  ThemePreference,
  Todo,
} from './types';

const PRIORITIES: readonly Priority[] = ['none', 'low', 'medium', 'high'];
const LANGUAGES: readonly LanguagePreference[] = ['system', 'zh', 'en'];
const THEMES: readonly ThemePreference[] = ['system', 'light', 'dark'];

export function createDefaultSettings(): Settings {
  return { language: 'system', theme: 'system', minimizeToTray: true };
}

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
    projects: [],
    tags: [],
    completions: [],
    focusSessions: [],
    settings: createDefaultSettings(),
    inputFocusMinutes: DEFAULT_FOCUS_MINUTES,
    focusTimer: null,
  };
}

interface BaseTodoFields {
  id: string;
  text: string;
  parentId: string | null;
  order: number;
  completed: boolean;
  completedAt: number | null;
  focusMinutes: number;
}

function parseBaseTodoFields(value: Record<string, unknown>): BaseTodoFields | null {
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

function parseTodoV1(value: unknown): Todo | null {
  if (!isRecord(value)) {
    return null;
  }
  const base = parseBaseTodoFields(value);
  if (base === null) {
    return null;
  }
  return {
    ...base,
    projectId: null,
    note: '',
    priority: 'none',
    dueDate: null,
    dueTime: null,
    reminderAt: null,
    reminderFired: false,
    tagIds: [],
    recurrence: null,
  };
}

function parseTodoV2(
  value: unknown,
  projectIds: ReadonlySet<string>,
  tagIds: ReadonlySet<string>,
): Todo | null {
  if (!isRecord(value)) {
    return null;
  }
  const base = parseBaseTodoFields(value);
  if (base === null) {
    return null;
  }
  const {
    projectId,
    note,
    priority,
    dueDate,
    dueTime,
    reminderAt,
    reminderFired,
    tagIds: todoTagIds,
    recurrence,
  } = value;

  if (projectId !== null && (typeof projectId !== 'string' || !projectIds.has(projectId))) {
    return null;
  }
  if (typeof note !== 'string' || note.length > MAX_NOTE_LENGTH) {
    return null;
  }
  if (typeof priority !== 'string' || !PRIORITIES.includes(priority as Priority)) {
    return null;
  }
  if (dueDate !== null && !isValidDateKey(dueDate)) {
    return null;
  }
  if (dueTime !== null && !isValidTimeKey(dueTime)) {
    return null;
  }
  if (dueTime !== null && dueDate === null) {
    return null;
  }
  if (reminderAt !== null && (!isFiniteNumber(reminderAt) || dueDate === null)) {
    return null;
  }
  if (typeof reminderFired !== 'boolean') {
    return null;
  }
  if (reminderAt === null && reminderFired) {
    return null;
  }
  if (!Array.isArray(todoTagIds)) {
    return null;
  }
  const parsedTagIds: string[] = [];
  for (const tagId of todoTagIds) {
    if (typeof tagId !== 'string' || !tagIds.has(tagId) || parsedTagIds.includes(tagId)) {
      return null;
    }
    parsedTagIds.push(tagId);
  }
  if (recurrence !== null && !isValidRecurrenceRule(recurrence)) {
    return null;
  }
  if (recurrence !== null && dueDate === null) {
    return null;
  }
  return {
    ...base,
    projectId,
    note,
    priority: priority as Priority,
    dueDate,
    dueTime,
    reminderAt,
    reminderFired,
    tagIds: parsedTagIds,
    recurrence:
      recurrence === null
        ? null
        : {
            frequency: (recurrence as RecurrenceRule).frequency,
            interval: (recurrence as RecurrenceRule).interval,
          },
  };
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

function parseFocusTimer(
  timerValue: unknown,
  todos: readonly Todo[],
): FocusTimer | null | undefined {
  if (timerValue === null) {
    return null;
  }
  if (!isFocusTimer(timerValue)) {
    return undefined;
  }
  if (!todos.some((todo) => todo.id === timerValue.todoId)) {
    return undefined;
  }
  return {
    todoId: timerValue.todoId,
    mode: timerValue.mode,
    targetMinutes: timerValue.targetMinutes,
    startedAt: timerValue.startedAt,
    pausedAt: timerValue.pausedAt,
    pausedTotalMs: timerValue.pausedTotalMs,
  };
}

function parseStateV1(value: Record<string, unknown>): AppState | null {
  if (!Array.isArray(value.todos)) {
    return null;
  }
  const todos: Todo[] = [];
  for (const item of value.todos) {
    const todo = parseTodoV1(item);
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
  const focusTimer = parseFocusTimer(value.focusTimer, todos);
  if (focusTimer === undefined) {
    return null;
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    todos,
    projects: [],
    tags: [],
    completions: [],
    focusSessions: [],
    settings: createDefaultSettings(),
    inputFocusMinutes: value.inputFocusMinutes,
    focusTimer,
  };
}

function parseProjects(value: unknown): Project[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const projects: Project[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    if (!isRecord(item)) {
      return null;
    }
    const { id, name, color, order, createdAt } = item;
    if (typeof id !== 'string' || id.length === 0 || ids.has(id)) {
      return null;
    }
    if (typeof name !== 'string' || name.trim().length === 0 || name.length > MAX_PROJECT_NAME_LENGTH) {
      return null;
    }
    if (typeof color !== 'string' || color.length === 0) {
      return null;
    }
    if (!isFiniteNumber(order) || !isFiniteNumber(createdAt)) {
      return null;
    }
    ids.add(id);
    projects.push({ id, name, color, order, createdAt });
  }
  return projects;
}

function parseTags(value: unknown): Tag[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const tags: Tag[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    if (!isRecord(item)) {
      return null;
    }
    const { id, name, color, createdAt } = item;
    if (typeof id !== 'string' || id.length === 0 || ids.has(id)) {
      return null;
    }
    if (typeof name !== 'string' || name.trim().length === 0 || name.length > MAX_TAG_NAME_LENGTH) {
      return null;
    }
    if (typeof color !== 'string' || color.length === 0) {
      return null;
    }
    if (!isFiniteNumber(createdAt)) {
      return null;
    }
    ids.add(id);
    tags.push({ id, name, color, createdAt });
  }
  return tags;
}

function parseCompletions(value: unknown): CompletionRecord[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const records: CompletionRecord[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      return null;
    }
    const { id, todoId, completedAt } = item;
    if (typeof id !== 'string' || id.length === 0 || typeof todoId !== 'string' || !isFiniteNumber(completedAt)) {
      return null;
    }
    records.push({ id, todoId, completedAt });
  }
  return records;
}

function parseFocusSessions(value: unknown): FocusSessionRecord[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const records: FocusSessionRecord[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      return null;
    }
    const { id, todoId, text, startedAt, endedAt, elapsedMs, plannedMinutes } = item;
    if (
      typeof id !== 'string' ||
      id.length === 0 ||
      typeof todoId !== 'string' ||
      typeof text !== 'string' ||
      !isFiniteNumber(startedAt) ||
      !isFiniteNumber(endedAt) ||
      !isFiniteNumber(elapsedMs) ||
      elapsedMs < 0 ||
      !isValidFocusMinutes(plannedMinutes)
    ) {
      return null;
    }
    records.push({ id, todoId, text, startedAt, endedAt, elapsedMs, plannedMinutes });
  }
  return records;
}

function parseSettings(value: unknown): Settings | null {
  if (!isRecord(value)) {
    return null;
  }
  const { language, theme, minimizeToTray } = value;
  if (typeof language !== 'string' || !LANGUAGES.includes(language as LanguagePreference)) {
    return null;
  }
  if (typeof theme !== 'string' || !THEMES.includes(theme as ThemePreference)) {
    return null;
  }
  if (typeof minimizeToTray !== 'boolean') {
    return null;
  }
  return {
    language: language as LanguagePreference,
    theme: theme as ThemePreference,
    minimizeToTray,
  };
}

function parseStateV2(value: Record<string, unknown>): AppState | null {
  const projects = parseProjects(value.projects);
  if (projects === null) {
    return null;
  }
  const tags = parseTags(value.tags);
  if (tags === null) {
    return null;
  }
  const projectIds = new Set(projects.map((project) => project.id));
  const tagIds = new Set(tags.map((tag) => tag.id));
  if (!Array.isArray(value.todos)) {
    return null;
  }
  const todos: Todo[] = [];
  for (const item of value.todos) {
    const todo = parseTodoV2(item, projectIds, tagIds);
    if (todo === null) {
      return null;
    }
    todos.push(todo);
  }
  if (!validateTodoHierarchy(todos)) {
    return null;
  }
  const byId = new Map(todos.map((todo) => [todo.id, todo]));
  for (const todo of todos) {
    if (todo.parentId === null) {
      continue;
    }
    const parent = byId.get(todo.parentId);
    if (parent !== undefined && parent.projectId !== todo.projectId) {
      return null;
    }
  }
  const completions = parseCompletions(value.completions);
  if (completions === null) {
    return null;
  }
  const focusSessions = parseFocusSessions(value.focusSessions);
  if (focusSessions === null) {
    return null;
  }
  const settings = parseSettings(value.settings);
  if (settings === null) {
    return null;
  }
  if (!isValidFocusMinutes(value.inputFocusMinutes)) {
    return null;
  }
  const focusTimer = parseFocusTimer(value.focusTimer, todos);
  if (focusTimer === undefined) {
    return null;
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    todos,
    projects,
    tags,
    completions,
    focusSessions,
    settings,
    inputFocusMinutes: value.inputFocusMinutes,
    focusTimer,
  };
}

/**
 * Parses and validates a persisted AppState (schema v2) or migrates a schema v1
 * document. Returns null for syntax errors and semantically invalid states, so
 * callers treat them all as corrupt files.
 */
export function parseState(raw: string): AppState | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) {
    return null;
  }
  if (value.schemaVersion === 1) {
    return parseStateV1(value);
  }
  if (value.schemaVersion === SCHEMA_VERSION) {
    return parseStateV2(value);
  }
  return null;
}
