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
  | 'ACTIVE_FOCUS_TIMER'
  | 'NO_ACTIVE_FOCUS_TIMER'
  | 'NO_PREVIOUS_SIBLING'
  | 'MAX_LEVEL_REACHED'
  | 'ALREADY_TOP_LEVEL';

export type TodoResult =
  | { ok: true; todo: Todo }
  | { ok: false; error: TodoErrorCode };

export type AddTodoResult = TodoResult;

export type AdjustTodoFocusMinutesResult = TodoResult;

export type AdjustInputFocusMinutesResult =
  | { ok: true; inputFocusMinutes: FocusMinutes }
  | { ok: false; error: TodoErrorCode };

export type ToggleCompleteResult = TodoResult;

export type EditTodoResult = TodoResult;

export type IndentResult = TodoResult;

export type OutdentResult = TodoResult;

export type DeleteTodoResult =
  | { ok: true; deletedIds: string[] }
  | { ok: false; error: TodoErrorCode };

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

export interface StartFocusOptions {
  /** 已有其他进行中的专注计时时，是否先结束旧计时再开始新计时。 */
  replace?: boolean;
}

export type StartFocusResult =
  | { ok: true; timer: FocusTimer; alreadyActive: boolean }
  | { ok: false; error: TodoErrorCode };

export type FocusTimerResult =
  | { ok: true; timer: FocusTimer }
  | { ok: false; error: TodoErrorCode };

export type EndFocusResult = { ok: true };

/** 倒计时到点事件：清除计时后交给壳层发出提醒，不修改任何待办的完成状态。 */
export interface FocusFinishedEvent {
  timer: FocusTimer;
  todo: Todo | null;
  elapsedMs: number;
}

export type CheckFocusTimerResult =
  | { ok: true; status: 'idle' }
  | { ok: true; status: 'running'; progress: FocusProgress }
  | ({ ok: true; status: 'finished' } & FocusFinishedEvent);

export const SCHEMA_VERSION = 1 as const;
export const DEFAULT_FOCUS_MINUTES = 5;
export const MAX_TODO_LEVEL = 7;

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
function computeFocusProgress(state: AppState, timer: FocusTimer, now: number): FocusProgress {
  const effectiveNow = timer.pausedAt ?? now;
  const elapsedMs = Math.max(0, effectiveNow - timer.startedAt - timer.pausedTotalMs);
  const todo = state.todos.find((item) => item.id === timer.todoId) ?? null;
  if (timer.mode === 'countdown') {
    const targetMs = timer.targetMinutes * 60_000;
    const rawRemainingMs = targetMs - elapsedMs;
    return {
      timer: { ...timer },
      todo: todo === null ? null : { ...todo },
      elapsedMs,
      remainingMs: Math.max(0, rawRemainingMs),
      overdue: rawRemainingMs <= 0,
    };
  }
  return {
    timer: { ...timer },
    todo: todo === null ? null : { ...todo },
    elapsedMs,
    remainingMs: null,
    overdue: false,
  };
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

function compareSiblings(a: Todo, b: Todo): number {
  if (a.completed !== b.completed) {
    return a.completed ? -1 : 1;
  }
  if (a.completed && b.completed) {
    const aCompletedAt = a.completedAt ?? Number.NEGATIVE_INFINITY;
    const bCompletedAt = b.completedAt ?? Number.NEGATIVE_INFINITY;
    if (aCompletedAt !== bCompletedAt) {
      return bCompletedAt - aCompletedAt;
    }
  }
  if (a.order !== b.order) {
    return a.order - b.order;
  }
  return a.id.localeCompare(b.id);
}

/** Orders 同级 待办 strictly by their manual order key, ignoring completion. */
function compareByOrder(a: Todo, b: Todo): number {
  if (a.order !== b.order) {
    return a.order - b.order;
  }
  return a.id.localeCompare(b.id);
}

function buildTodoById(todos: readonly Todo[]): Map<string, Todo> {
  return new Map(todos.map((todo) => [todo.id, todo]));
}

/** 层级 derives from the parent chain: 顶层待办 is 1, each parent adds one. */
function deriveLevel(byId: ReadonlyMap<string, Todo>, id: string): number | null {
  const start = byId.get(id);
  if (start === undefined) {
    return null;
  }
  let level = 1;
  let current = start;
  const visited = new Set<string>([current.id]);
  while (current.parentId !== null) {
    if (visited.has(current.parentId)) {
      break;
    }
    const parent = byId.get(current.parentId);
    if (parent === undefined) {
      break;
    }
    visited.add(parent.id);
    level += 1;
    current = parent;
  }
  return level;
}

/** Number of parent-child edges from the 待办 down to its deepest 子待办. */
function maxDescendantDepth(todos: readonly Todo[], id: string): number {
  const childrenByParent = new Map<string, Todo[]>();
  for (const todo of todos) {
    if (todo.parentId === null) {
      continue;
    }
    const children = childrenByParent.get(todo.parentId);
    if (children) {
      children.push(todo);
    } else {
      childrenByParent.set(todo.parentId, [todo]);
    }
  }

  const visited = new Set<string>([id]);
  let maxDepth = 0;
  const walk = (currentId: string, depth: number) => {
    for (const child of childrenByParent.get(currentId) ?? []) {
      if (visited.has(child.id)) {
        continue;
      }
      visited.add(child.id);
      maxDepth = Math.max(maxDepth, depth + 1);
      walk(child.id, depth + 1);
    }
  };
  walk(id, 0);
  return maxDepth;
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
    private readonly startupFocusFinished: FocusFinishedEvent | null = null,
  ) {
    this.state = state;
  }

  static async load(ports: TodoCorePorts): Promise<TodoCore> {
    const raw = await ports.storage.load();
    if (raw === null) {
      return new TodoCore(ports, createInitialState());
    }
    const restored = parseState(raw);
    if (restored === null) {
      try {
        await ports.storage.backupCorrupt(raw);
      } catch {
        // 备份失败也不能阻止应用以空状态启动。
      }
      return new TodoCore(ports, createInitialState());
    }

    const timer = restored.focusTimer;
    if (timer !== null && timer.pausedAt === null) {
      const progress = computeFocusProgress(restored, timer, ports.clock.now());
      if (progress.overdue) {
        // 关闭期间到点的倒计时视为已结束：清除并持久化计时，启动后提醒，但不改动待办。
        const nextState: AppState = { ...restored, focusTimer: null };
        try {
          await ports.storage.save(JSON.stringify(nextState));
        } catch {
          // 保存失败也不能阻止应用以已结束状态启动；下一次状态变更会再次保存。
        }
        const finished: FocusFinishedEvent = {
          timer: progress.timer,
          todo: progress.todo,
          elapsedMs: progress.elapsedMs,
        };
        return new TodoCore(ports, nextState, finished);
      }
    }
    return new TodoCore(ports, restored);
  }

  /**
   * 启动恢复时因关闭期间到点而被清除的倒计时，供壳层在启动后发出到点提醒；
   * 没有这类到点提醒时返回 null。
   */
  getStartupFocusFinished(): FocusFinishedEvent | null {
    const finished = this.startupFocusFinished;
    if (finished === null) {
      return null;
    }
    return {
      timer: { ...finished.timer },
      todo: finished.todo === null ? null : { ...finished.todo },
      elapsedMs: finished.elapsedMs,
    };
  }

  getState(): AppState {
    return structuredClone(this.state);
  }

  getTodos(): Todo[] {
    const ids = new Set(this.state.todos.map((todo) => todo.id));
    const byParent = new Map<string | null, Todo[]>();
    for (const todo of this.state.todos) {
      const hasKnownParent =
        todo.parentId !== null && todo.parentId !== todo.id && ids.has(todo.parentId);
      const parentKey = hasKnownParent ? todo.parentId : null;
      const siblings = byParent.get(parentKey);
      if (siblings) {
        siblings.push(todo);
      } else {
        byParent.set(parentKey, [todo]);
      }
    }

    const ordered: Todo[] = [];
    const visited = new Set<string>();
    const visit = (parentId: string | null) => {
      const siblings = [...(byParent.get(parentId) ?? [])].sort(compareSiblings);
      for (const sibling of siblings) {
        if (visited.has(sibling.id)) {
          continue;
        }
        visited.add(sibling.id);
        ordered.push(sibling);
        visit(sibling.id);
      }
    };
    visit(null);

    return ordered.map((todo) => ({ ...todo }));
  }

  /** 层级 of one 待办 derived from the parent chain; null when it does not exist. */
  getLevel(id: string): number | null {
    return deriveLevel(buildTodoById(this.state.todos), id);
  }

  /** 层级 of every 待办 keyed by id, derived from the parent chain. */
  getLevels(): Record<string, number> {
    const byId = buildTodoById(this.state.todos);
    const levels: Record<string, number> = {};
    for (const todo of this.state.todos) {
      levels[todo.id] = deriveLevel(byId, todo.id) ?? 1;
    }
    return levels;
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

  toggleComplete(
    id: string,
    now: number = this.ports.clock.now(),
  ): Promise<ToggleCompleteResult> {
    return this.enqueue<ToggleCompleteResult>(async () => {
      const existing = this.state.todos.find((todo) => todo.id === id);
      if (existing === undefined) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }

      const completed = !existing.completed;
      const updated: Todo = {
        ...existing,
        completed,
        completedAt: completed ? now : null,
      };
      const nextState: AppState = {
        ...this.state,
        todos: this.state.todos.map((todo) => (todo.id === id ? updated : todo)),
      };

      await this.persist(nextState);
      this.state = nextState;

      return { ok: true, todo: { ...updated } };
    });
  }

  editTodo(id: string, text: string): Promise<EditTodoResult> {
    return this.enqueue<EditTodoResult>(async () => {
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        return { ok: false, error: 'EMPTY_TEXT' };
      }
      const index = this.state.todos.findIndex((todo) => todo.id === id);
      if (index === -1) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }

      const updated: Todo = { ...this.state.todos[index], text: trimmed };
      const todos = [...this.state.todos];
      todos[index] = updated;
      const nextState: AppState = { ...this.state, todos };

      await this.persist(nextState);
      this.state = nextState;

      return { ok: true, todo: { ...updated } };
    });
  }

  /** Makes the 待办 a 子待办 of its immediately preceding 同级 sibling by order. */
  indent(id: string): Promise<IndentResult> {
    return this.enqueue<IndentResult>(async () => {
      const existing = this.state.todos.find((todo) => todo.id === id);
      if (existing === undefined) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }

      const siblings = this.state.todos
        .filter((todo) => todo.parentId === existing.parentId)
        .sort(compareByOrder);
      const index = siblings.findIndex((todo) => todo.id === id);
      if (index <= 0) {
        return { ok: false, error: 'NO_PREVIOUS_SIBLING' };
      }
      const newParent = siblings[index - 1];
      const byId = buildTodoById(this.state.todos);
      const newLevel = (deriveLevel(byId, newParent.id) ?? 1) + 1;
      const deepestLevel = newLevel + maxDescendantDepth(this.state.todos, id);
      if (deepestLevel > MAX_TODO_LEVEL) {
        return { ok: false, error: 'MAX_LEVEL_REACHED' };
      }

      let maxChildOrder = -1;
      for (const todo of this.state.todos) {
        if (todo.parentId === newParent.id && todo.order > maxChildOrder) {
          maxChildOrder = todo.order;
        }
      }

      const updated: Todo = {
        ...existing,
        parentId: newParent.id,
        order: maxChildOrder + 1,
      };
      const nextState: AppState = {
        ...this.state,
        todos: this.state.todos.map((todo) => (todo.id === id ? updated : todo)),
      };

      await this.persist(nextState);
      this.state = nextState;

      return { ok: true, todo: { ...updated } };
    });
  }

  /** Lifts a 子待办 to its former parent's 同级, right after that parent. */
  outdent(id: string): Promise<OutdentResult> {
    return this.enqueue<OutdentResult>(async () => {
      const existing = this.state.todos.find((todo) => todo.id === id);
      if (existing === undefined) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }
      if (existing.parentId === null) {
        return { ok: false, error: 'ALREADY_TOP_LEVEL' };
      }
      const parent = this.state.todos.find((todo) => todo.id === existing.parentId);
      if (parent === undefined || parent.id === existing.id) {
        return { ok: false, error: 'ALREADY_TOP_LEVEL' };
      }

      const nextTodos = this.placeAfterSibling(parent, existing);
      const nextState: AppState = { ...this.state, todos: nextTodos };

      await this.persist(nextState);
      this.state = nextState;

      const updated = nextTodos.find((todo) => todo.id === id) ?? existing;
      return { ok: true, todo: { ...updated } };
    });
  }

  /**
   * Gives `moving` the same parent as `parent` and an `order` immediately after it,
   * between `parent` and its next 同级 sibling. Uses a fractional midpoint, falling
   * back to renumbering that 同级 group when no numeric gap exists.
   */
  private placeAfterSibling(parent: Todo, moving: Todo): Todo[] {
    const newParentId = parent.parentId;
    const siblings = this.state.todos
      .filter((todo) => todo.parentId === newParentId && todo.id !== moving.id)
      .sort(compareByOrder);
    const parentIndex = siblings.findIndex((todo) => todo.id === parent.id);

    if (parentIndex === -1) {
      return this.state.todos.map((todo) =>
        todo.id === moving.id ? { ...moving, parentId: newParentId, order: parent.order + 1 } : todo,
      );
    }

    const next = siblings[parentIndex + 1];
    if (next === undefined || next.order > parent.order) {
      const order =
        next === undefined ? parent.order + 1 : parent.order + (next.order - parent.order) / 2;
      if (order > parent.order && (next === undefined || order < next.order)) {
        return this.state.todos.map((todo) =>
          todo.id === moving.id ? { ...moving, parentId: newParentId, order } : todo,
        );
      }
    }

    const orderedIds = [
      ...siblings.slice(0, parentIndex + 1).map((todo) => todo.id),
      moving.id,
      ...siblings.slice(parentIndex + 1).map((todo) => todo.id),
    ];
    const orderById = new Map(orderedIds.map((todoId, index) => [todoId, index]));
    return this.state.todos.map((todo) => {
      const order = orderById.get(todo.id);
      if (order === undefined) {
        return todo;
      }
      return todo.id === moving.id
        ? { ...moving, parentId: newParentId, order }
        : { ...todo, order };
    });
  }

  deleteTodo(id: string): Promise<DeleteTodoResult> {
    return this.enqueue<DeleteTodoResult>(async () => {
      if (!this.state.todos.some((todo) => todo.id === id)) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }

      const doomed = this.collectDescendantIds(id);
      const previousTodos = this.state.todos;
      const todos = previousTodos.filter((todo) => !doomed.has(todo.id));
      const focusTimer =
        this.state.focusTimer !== null && doomed.has(this.state.focusTimer.todoId)
          ? null
          : this.state.focusTimer;
      const nextState: AppState = { ...this.state, todos, focusTimer };

      await this.persist(nextState);
      this.state = nextState;

      const deletedIds = previousTodos
        .filter((todo) => doomed.has(todo.id))
        .map((todo) => todo.id);
      return { ok: true, deletedIds };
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

  /** 当前专注计时进度；无进行中的专注计时时返回 null。时间由 now() 与计时字段推导。 */
  getFocusProgress(now: number = this.ports.clock.now()): FocusProgress | null {
    const timer = this.state.focusTimer;
    return timer === null ? null : computeFocusProgress(this.state, timer, now);
  }

  /**
   * 按待办的专注时长开始专注计时（0 为正计时，大于 0 为倒计时）。
   * 点击正在计时的同一条待办不会重启计时；已有其他计时且未传 replace 时返回错误。
   */
  startFocus(todoId: string, options: StartFocusOptions = {}): Promise<StartFocusResult> {
    return this.enqueue<StartFocusResult>(async () => {
      const todo = this.state.todos.find((item) => item.id === todoId);
      if (todo === undefined) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }
      const current = this.state.focusTimer;
      if (current !== null && current.todoId === todoId) {
        return { ok: true, timer: { ...current }, alreadyActive: true };
      }
      if (current !== null && options.replace !== true) {
        return { ok: false, error: 'ACTIVE_FOCUS_TIMER' };
      }

      const timer: FocusTimer = {
        todoId,
        mode: focusModeFor(todo.focusMinutes),
        targetMinutes: todo.focusMinutes,
        startedAt: this.ports.clock.now(),
        pausedAt: null,
        pausedTotalMs: 0,
      };
      const nextState: AppState = { ...this.state, focusTimer: timer };

      await this.persist(nextState);
      this.state = nextState;

      return { ok: true, timer: { ...timer }, alreadyActive: false };
    });
  }

  /** 暂停当前专注计时，记录 pausedAt；已暂停时保持原状。 */
  pauseFocus(now: number = this.ports.clock.now()): Promise<FocusTimerResult> {
    return this.enqueue<FocusTimerResult>(async () => {
      const timer = this.state.focusTimer;
      if (timer === null) {
        return { ok: false, error: 'NO_ACTIVE_FOCUS_TIMER' };
      }
      if (timer.pausedAt !== null) {
        return { ok: true, timer: { ...timer } };
      }

      const updated: FocusTimer = { ...timer, pausedAt: now };
      const nextState: AppState = { ...this.state, focusTimer: updated };

      await this.persist(nextState);
      this.state = nextState;

      return { ok: true, timer: { ...updated } };
    });
  }

  /** 继续暂停中的专注计时，把暂停时长累加到 pausedTotalMs 并清空 pausedAt。 */
  resumeFocus(now: number = this.ports.clock.now()): Promise<FocusTimerResult> {
    return this.enqueue<FocusTimerResult>(async () => {
      const timer = this.state.focusTimer;
      if (timer === null) {
        return { ok: false, error: 'NO_ACTIVE_FOCUS_TIMER' };
      }
      if (timer.pausedAt === null) {
        return { ok: true, timer: { ...timer } };
      }

      const pausedDeltaMs = Math.max(0, now - timer.pausedAt);
      const updated: FocusTimer = {
        ...timer,
        pausedAt: null,
        pausedTotalMs: timer.pausedTotalMs + pausedDeltaMs,
      };
      const nextState: AppState = { ...this.state, focusTimer: updated };

      await this.persist(nextState);
      this.state = nextState;

      return { ok: true, timer: { ...updated } };
    });
  }

  /** 手动结束专注计时并清除 focusTimer；不修改待办的完成状态。 */
  endFocus(): Promise<EndFocusResult> {
    return this.enqueue<EndFocusResult>(async () => {
      if (this.state.focusTimer === null) {
        return { ok: true };
      }
      const nextState: AppState = { ...this.state, focusTimer: null };

      await this.persist(nextState);
      this.state = nextState;

      return { ok: true };
    });
  }

  /**
   * 检查当前专注计时：倒计时剩余 ≤ 0 时清除计时并返回 finished（提醒由壳层发出），
   * 不修改任何待办的完成状态；正计时与暂停中的计时不会自动结束。
   */
  checkFocusTimer(now: number = this.ports.clock.now()): Promise<CheckFocusTimerResult> {
    return this.enqueue<CheckFocusTimerResult>(async () => {
      const timer = this.state.focusTimer;
      if (timer === null) {
        return { ok: true, status: 'idle' };
      }
      const progress = computeFocusProgress(this.state, timer, now);
      if (!progress.overdue) {
        return { ok: true, status: 'running', progress };
      }

      const nextState: AppState = { ...this.state, focusTimer: null };
      await this.persist(nextState);
      this.state = nextState;

      return {
        ok: true,
        status: 'finished',
        timer: progress.timer,
        todo: progress.todo,
        elapsedMs: progress.elapsedMs,
      };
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
