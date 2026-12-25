import type { Clock, Storage } from './ports';
import type { AppState, FocusMinutes, FocusTimer, Todo } from './types';

export interface TodoCorePorts {
  clock: Clock;
  storage: Storage;
}

export type TodoErrorCode =
  | 'EMPTY_TEXT'
  | 'INVALID_FOCUS_MINUTES'
  | 'INVALID_STEP'
  | 'TODO_NOT_FOUND'
  | 'ACTIVE_FOCUS_TIMER';

export type AddTodoResult =
  | { ok: true; todo: Todo }
  | { ok: false; error: TodoErrorCode };

export type AdjustInputFocusMinutesResult =
  | { ok: true; inputFocusMinutes: FocusMinutes }
  | { ok: false; error: TodoErrorCode };

export type AdjustTodoFocusMinutesResult =
  | { ok: true; todo: Todo }
  | { ok: false; error: TodoErrorCode };

export const SCHEMA_VERSION = 1 as const;
export const DEFAULT_FOCUS_MINUTES = 5;

const MIN_FOCUS_MINUTES = 0;
const MAX_FOCUS_MINUTES = 120;
const FOCUS_STEP_MINUTES = 5;

/** 专注时长为 0 时是正计时，大于 0 时是倒计时。 */
export function focusModeFor(focusMinutes: FocusMinutes): FocusTimer['mode'] {
  return focusMinutes === 0 ? 'countup' : 'countdown';
}

/** 输入框与时间按钮上的专注时长文案。 */
export function formatFocusMinutes(focusMinutes: FocusMinutes): string {
  return focusMinutes === 0 ? '正计时' : `${focusMinutes} 分钟`;
}

function clampFocusMinutes(value: number): FocusMinutes {
  return Math.min(MAX_FOCUS_MINUTES, Math.max(MIN_FOCUS_MINUTES, value));
}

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
  private mutationQueue: Promise<void> = Promise.resolve();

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

  addTodo(text: string, focusMinutes?: FocusMinutes): Promise<AddTodoResult> {
    return this.enqueue<AddTodoResult>(async () => {
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        return { ok: false, error: 'EMPTY_TEXT' };
      }
      const resolvedFocusMinutes = focusMinutes ?? this.state.inputFocusMinutes;
      if (!isValidFocusMinutes(resolvedFocusMinutes)) {
        return { ok: false, error: 'INVALID_FOCUS_MINUTES' };
      }

      const todo: Todo = {
        id: createId(),
        text: trimmed,
        parentId: null,
        order: this.nextTopLevelOrder(),
        completed: false,
        completedAt: null,
        focusMinutes: resolvedFocusMinutes,
      };
      const nextState: AppState = { ...this.state, todos: [...this.state.todos, todo] };

      await this.persist(nextState);
      this.state = nextState;

      return { ok: true, todo: { ...todo } };
    });
  }

  /** 按滚轮格数调整输入框的专注时长，一格为 5 分钟。 */
  adjustInputFocusMinutes(steps: number): Promise<AdjustInputFocusMinutesResult> {
    return this.enqueue<AdjustInputFocusMinutesResult>(async () => {
      if (!Number.isInteger(steps)) {
        return { ok: false, error: 'INVALID_STEP' };
      }
      const inputFocusMinutes = clampFocusMinutes(
        this.state.inputFocusMinutes + steps * FOCUS_STEP_MINUTES,
      );
      if (inputFocusMinutes === this.state.inputFocusMinutes) {
        return { ok: true, inputFocusMinutes };
      }
      const nextState: AppState = { ...this.state, inputFocusMinutes };

      await this.persist(nextState);
      this.state = nextState;

      return { ok: true, inputFocusMinutes };
    });
  }

  /** 按滚轮格数调整指定待办的专注时长，一格为 5 分钟。 */
  adjustTodoFocusMinutes(id: string, steps: number): Promise<AdjustTodoFocusMinutesResult> {
    return this.enqueue<AdjustTodoFocusMinutesResult>(async () => {
      if (!Number.isInteger(steps)) {
        return { ok: false, error: 'INVALID_STEP' };
      }
      const current = this.state.todos.find((todo) => todo.id === id);
      if (current === undefined) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }
      if (this.state.focusTimer !== null && this.state.focusTimer.todoId === id) {
        return { ok: false, error: 'ACTIVE_FOCUS_TIMER' };
      }
      const focusMinutes = clampFocusMinutes(current.focusMinutes + steps * FOCUS_STEP_MINUTES);
      if (focusMinutes === current.focusMinutes) {
        return { ok: true, todo: { ...current } };
      }
      const updated: Todo = { ...current, focusMinutes };
      const nextState: AppState = {
        ...this.state,
        todos: this.state.todos.map((todo) => (todo.id === id ? updated : todo)),
      };

      await this.persist(nextState);
      this.state = nextState;

      return { ok: true, todo: { ...updated } };
    });
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.mutationQueue.then(operation);
    this.mutationQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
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
