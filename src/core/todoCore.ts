import type { Clock, Storage } from './ports';
import type { AppState, FocusMinutes, FocusTimer, Todo } from './types';

export interface TodoCorePorts {
  clock: Clock;
  storage: Storage;
}

export type TodoErrorCode = 'EMPTY_TEXT' | 'INVALID_FOCUS_MINUTES' | 'NOT_FOUND';

export type TodoResult =
  | { ok: true; todo: Todo }
  | { ok: false; error: TodoErrorCode };

export type AddTodoResult = TodoResult;

export type EditTodoResult = TodoResult;

export type DeleteTodoResult =
  | { ok: true; deletedIds: string[] }
  | { ok: false; error: TodoErrorCode };

export const SCHEMA_VERSION = 1 as const;
export const DEFAULT_FOCUS_MINUTES = 5;

const MIN_FOCUS_MINUTES = 0;
const MAX_FOCUS_MINUTES = 120;
const FOCUS_STEP_MINUTES = 5;

function isValidFocusMinutes(value: unknown): value is FocusMinutes {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_FOCUS_MINUTES &&
    value <= MAX_FOCUS_MINUTES &&
    value % FOCUS_STEP_MINUTES === 0
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createInitialState(): AppState {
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
    (mode === 'countdown' || mode === 'countup') &&
    isValidFocusMinutes(targetMinutes) &&
    isFiniteNumber(startedAt) &&
    (pausedAt === null || isFiniteNumber(pausedAt)) &&
    isFiniteNumber(pausedTotalMs) &&
    pausedTotalMs >= 0
  );
}

function parseState(raw: string): AppState | null {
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
  if (!isValidFocusMinutes(value.inputFocusMinutes)) {
    return null;
  }
  const focusTimerValue = value.focusTimer;
  if (focusTimerValue !== null && !isFocusTimer(focusTimerValue)) {
    return null;
  }
  const focusTimer: FocusTimer | null =
    focusTimerValue === null
      ? null
      : {
          todoId: focusTimerValue.todoId,
          mode: focusTimerValue.mode,
          targetMinutes: focusTimerValue.targetMinutes,
          startedAt: focusTimerValue.startedAt,
          pausedAt: focusTimerValue.pausedAt,
          pausedTotalMs: focusTimerValue.pausedTotalMs,
        };
  return {
    schemaVersion: SCHEMA_VERSION,
    todos,
    inputFocusMinutes: value.inputFocusMinutes,
    focusTimer,
  };
}

let fallbackIdCounter = 0;

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  fallbackIdCounter += 1;
  return `todo-${fallbackIdCounter.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class TodoCore {
  private state: AppState;

  private constructor(
    private readonly ports: TodoCorePorts,
    state: AppState,
  ) {
    this.state = state;
  }

  static async load(ports: TodoCorePorts): Promise<TodoCore> {
    const raw = await ports.storage.load();
    const restored = raw === null ? null : parseState(raw);
    return new TodoCore(ports, restored ?? createInitialState());
  }

  getState(): AppState {
    return structuredClone(this.state);
  }

  getTodos(): Todo[] {
    return [...this.state.todos]
      .sort((a, b) => a.order - b.order)
      .map((todo) => ({ ...todo }));
  }

  async addTodo(
    text: string,
    focusMinutes: FocusMinutes = this.state.inputFocusMinutes,
  ): Promise<AddTodoResult> {
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      return { ok: false, error: 'EMPTY_TEXT' };
    }
    if (!isValidFocusMinutes(focusMinutes)) {
      return { ok: false, error: 'INVALID_FOCUS_MINUTES' };
    }

    const todo: Todo = {
      id: createId(),
      text: trimmed,
      parentId: null,
      order: this.nextTopLevelOrder(),
      completed: false,
      completedAt: null,
      focusMinutes,
    };
    const nextState: AppState = { ...this.state, todos: [...this.state.todos, todo] };

    await this.persist(nextState);
    this.state = nextState;

    return { ok: true, todo: { ...todo } };
  }

  async editTodo(id: string, text: string): Promise<EditTodoResult> {
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      return { ok: false, error: 'EMPTY_TEXT' };
    }
    const index = this.state.todos.findIndex((todo) => todo.id === id);
    if (index === -1) {
      return { ok: false, error: 'NOT_FOUND' };
    }

    const updated: Todo = { ...this.state.todos[index], text: trimmed };
    const todos = [...this.state.todos];
    todos[index] = updated;
    const nextState: AppState = { ...this.state, todos };

    await this.persist(nextState);
    this.state = nextState;

    return { ok: true, todo: { ...updated } };
  }

  async deleteTodo(id: string): Promise<DeleteTodoResult> {
    if (!this.state.todos.some((todo) => todo.id === id)) {
      return { ok: false, error: 'NOT_FOUND' };
    }

    const doomed = this.collectDescendantIds(id);
    const previousTodos = this.state.todos;
    const todos = previousTodos.filter((todo) => !doomed.has(todo.id));
    const nextState: AppState = { ...this.state, todos };

    await this.persist(nextState);
    this.state = nextState;

    const deletedIds = previousTodos
      .filter((todo) => doomed.has(todo.id))
      .map((todo) => todo.id);
    return { ok: true, deletedIds };
  }

  /** Returns the given id plus every descendant reachable through `parentId`. */
  private collectDescendantIds(id: string): Set<string> {
    const ids = new Set<string>([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const todo of this.state.todos) {
        if (todo.parentId !== null && ids.has(todo.parentId) && !ids.has(todo.id)) {
          ids.add(todo.id);
          grew = true;
        }
      }
    }
    return ids;
  }

  private nextTopLevelOrder(): number {
    let maxOrder = -1;
    for (const todo of this.state.todos) {
      if (todo.parentId === null && todo.order > maxOrder) {
        maxOrder = todo.order;
      }
    }
    return maxOrder + 1;
  }

  private async persist(state: AppState): Promise<void> {
    await this.ports.storage.save(JSON.stringify(state));
  }
}
