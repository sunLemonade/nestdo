import type { Clock, Storage } from './ports';
import { DEFAULT_FOCUS_MINUTES, FOCUS_STEP_MINUTES, MAX_TODO_LEVEL, SCHEMA_VERSION } from './constants';
import { createInitialState, parseState } from './codec';
import {
  clampFocusMinutes,
  computeFocusProgress,
  describeFocusProgress,
  focusModeFor,
  formatFocusClock,
  formatFocusMinutes,
  formatFocusTime,
  isCountupFocus,
  isValidFocusMinutes,
  toFocusFinishedEvent,
} from './focusClock';
import {
  buildTodoById,
  checkIndent,
  compareByOrder,
  compareSiblings,
  computeHierarchyStates,
  deriveLevel,
} from './hierarchy';
import type { TodoHierarchyState } from './hierarchy';
import type {
  AppState,
  FocusFinishedEvent,
  FocusMinutes,
  FocusProgress,
  FocusProgressView,
  FocusTimer,
  Todo,
} from './types';

export { DEFAULT_FOCUS_MINUTES, MAX_TODO_LEVEL, SCHEMA_VERSION };
export {
  describeFocusProgress,
  formatFocusClock,
  formatFocusMinutes,
  formatFocusTime,
  isCountupFocus,
};
export { focusModeFor };
export type { FocusFinishedEvent, FocusProgress, FocusProgressView, FocusTimer, Todo };
export type { IndentBlockReason, TodoHierarchyState } from './hierarchy';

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

export type TodoFailure = { ok: false; error: TodoErrorCode };

export type TodoResult = { ok: true; todo: Todo } | TodoFailure;

export type AdjustInputFocusMinutesResult =
  | { ok: true; inputFocusMinutes: FocusMinutes }
  | TodoFailure;

export type DeleteTodoResult = { ok: true; deletedIds: string[] } | TodoFailure;

export interface StartFocusOptions {
  /** 已有其他进行中的专注计时时，是否先结束旧计时再开始新计时。 */
  replace?: boolean;
}

export type StartFocusResult =
  | { ok: true; timer: FocusTimer; alreadyActive: boolean }
  | TodoFailure;

export type FocusTimerResult = { ok: true; timer: FocusTimer } | TodoFailure;

export type EndFocusResult = { ok: true };

export type CheckFocusTimerResult =
  | { ok: true; status: 'idle' }
  | { ok: true; status: 'running'; progress: FocusProgress }
  | ({ ok: true; status: 'finished' } & FocusFinishedEvent);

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
      const progress = computeFocusProgress(restored.todos, timer, ports.clock.now());
      if (progress.overdue) {
        // 关闭期间到点的倒计时视为已结束：清除并持久化计时，启动后提醒，但不改动待办。
        // 与运行中的 checkFocusTimer 不同，这里保存失败不阻止启动，下一次状态变更会再次保存。
        const nextState: AppState = { ...restored, focusTimer: null };
        try {
          await ports.storage.save(JSON.stringify(nextState));
        } catch {
          // 保存失败也不能阻止应用以已结束状态启动。
        }
        return new TodoCore(ports, nextState, toFocusFinishedEvent(progress));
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

  /** 层级 and indent/outdent availability for every 待办 keyed by id. */
  getHierarchyStates(): Record<string, TodoHierarchyState> {
    return computeHierarchyStates(this.state.todos);
  }

  addTodo(text: string, focusMinutes?: FocusMinutes): Promise<TodoResult> {
    return this.enqueue<TodoResult>(async () => {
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
        order: this.nextOrderForParent(null),
        completed: false,
        completedAt: null,
        focusMinutes: resolvedFocusMinutes,
      };
      const nextState: AppState = { ...this.state, todos: [...this.state.todos, todo] };

      await this.commit(nextState);

      return { ok: true, todo: { ...todo } };
    });
  }

  toggleComplete(
    id: string,
    now: number = this.ports.clock.now(),
  ): Promise<TodoResult> {
    return this.enqueue<TodoResult>(async () => {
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

      await this.commit(nextState);

      return { ok: true, todo: { ...updated } };
    });
  }

  editTodo(id: string, text: string): Promise<TodoResult> {
    return this.enqueue<TodoResult>(async () => {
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

      await this.commit(nextState);

      return { ok: true, todo: { ...updated } };
    });
  }

  /** Makes the 待办 a 子待办 of its immediately preceding 同级 sibling by order. */
  indent(id: string): Promise<TodoResult> {
    return this.enqueue<TodoResult>(async () => {
      const existing = this.state.todos.find((todo) => todo.id === id);
      if (existing === undefined) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }

      const indentCheck = checkIndent(this.state.todos, existing);
      if (!indentCheck.ok) {
        return { ok: false, error: indentCheck.reason };
      }

      const updated: Todo = {
        ...existing,
        parentId: indentCheck.newParent.id,
        order: this.nextOrderForParent(indentCheck.newParent.id),
      };
      const nextState: AppState = {
        ...this.state,
        todos: this.state.todos.map((todo) => (todo.id === id ? updated : todo)),
      };

      await this.commit(nextState);

      return { ok: true, todo: { ...updated } };
    });
  }

  /** Lifts a 子待办 to its former parent's 同级, right after that parent. */
  outdent(id: string): Promise<TodoResult> {
    return this.enqueue<TodoResult>(async () => {
      const existing = this.state.todos.find((todo) => todo.id === id);
      if (existing === undefined) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }
      if (existing.parentId === null) {
        return { ok: false, error: 'ALREADY_TOP_LEVEL' };
      }
      const formerParent = this.state.todos.find((todo) => todo.id === existing.parentId);
      if (formerParent === undefined || formerParent.id === existing.id) {
        return { ok: false, error: 'ALREADY_TOP_LEVEL' };
      }

      const nextTodos = this.placeAfterSibling(formerParent, existing);
      const nextState: AppState = { ...this.state, todos: nextTodos };

      await this.commit(nextState);

      const updated = nextTodos.find((todo) => todo.id === id) ?? existing;
      return { ok: true, todo: { ...updated } };
    });
  }

  /**
   * Gives `moving` the same parent as `anchorSibling` (its former parent) and an
   * `order` immediately after it, between `anchorSibling` and its next 同级 sibling.
   * Uses a fractional midpoint, falling back to renumbering that 同级 group when no
   * numeric gap exists.
   */
  private placeAfterSibling(anchorSibling: Todo, moving: Todo): Todo[] {
    const newParentId = anchorSibling.parentId;
    const newSiblings = this.state.todos
      .filter((todo) => todo.parentId === newParentId && todo.id !== moving.id)
      .sort(compareByOrder);
    const anchorIndex = newSiblings.findIndex((todo) => todo.id === anchorSibling.id);

    if (anchorIndex === -1) {
      return this.state.todos.map((todo) =>
        todo.id === moving.id
          ? { ...moving, parentId: newParentId, order: anchorSibling.order + 1 }
          : todo,
      );
    }

    const next = newSiblings[anchorIndex + 1];
    if (next === undefined || next.order > anchorSibling.order) {
      const order =
        next === undefined
          ? anchorSibling.order + 1
          : anchorSibling.order + (next.order - anchorSibling.order) / 2;
      if (order > anchorSibling.order && (next === undefined || order < next.order)) {
        return this.state.todos.map((todo) =>
          todo.id === moving.id ? { ...moving, parentId: newParentId, order } : todo,
        );
      }
    }

    const orderedIds = [
      ...newSiblings.slice(0, anchorIndex + 1).map((todo) => todo.id),
      moving.id,
      ...newSiblings.slice(anchorIndex + 1).map((todo) => todo.id),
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

      const idsToDelete = this.collectDescendantIds(id);
      const previousTodos = this.state.todos;
      const todos = previousTodos.filter((todo) => !idsToDelete.has(todo.id));
      const focusTimer =
        this.state.focusTimer !== null && idsToDelete.has(this.state.focusTimer.todoId)
          ? null
          : this.state.focusTimer;
      const nextState: AppState = { ...this.state, todos, focusTimer };

      await this.commit(nextState);

      const deletedIds = previousTodos
        .filter((todo) => idsToDelete.has(todo.id))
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

      await this.commit(nextState);

      return { ok: true, inputFocusMinutes };
    });
  }

  /** 按滚轮格数调整指定待办的专注时长，一格为 5 分钟。 */
  adjustTodoFocusMinutes(id: string, steps: number): Promise<TodoResult> {
    return this.enqueue<TodoResult>(async () => {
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

      await this.commit(nextState);

      return { ok: true, todo: { ...updated } };
    });
  }

  /** 当前专注计时进度；无进行中的专注计时时返回 null。时间由 now() 与计时字段推导。 */
  getFocusProgress(now: number = this.ports.clock.now()): FocusProgress | null {
    const timer = this.state.focusTimer;
    return timer === null ? null : computeFocusProgress(this.state.todos, timer, now);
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

      await this.commit(nextState);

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

      await this.commit(nextState);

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

      await this.commit(nextState);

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

      await this.commit(nextState);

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
      const progress = computeFocusProgress(this.state.todos, timer, now);
      if (!progress.overdue) {
        return { ok: true, status: 'running', progress };
      }

      const nextState: AppState = { ...this.state, focusTimer: null };
      await this.commit(nextState);

      return {
        ok: true,
        status: 'finished',
        ...toFocusFinishedEvent(progress),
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

  /** Max order among siblings under `parentId` plus one; -1 yields 0 for an empty group. */
  private nextOrderForParent(parentId: string | null): number {
    let maxOrder = -1;
    for (const todo of this.state.todos) {
      if (todo.parentId === parentId && todo.order > maxOrder) {
        maxOrder = todo.order;
      }
    }
    return maxOrder + 1;
  }

  /** Persists `nextState` first, then adopts it so an in-memory change never outlives a failed save. */
  private async commit(nextState: AppState): Promise<void> {
    await this.persist(nextState);
    this.state = nextState;
  }

  private async persist(state: AppState): Promise<void> {
    await this.ports.storage.save(JSON.stringify(state));
  }
}
