import type { Clock, Storage } from './ports';
import {
  DEFAULT_FOCUS_MINUTES,
  FOCUS_STEP_MINUTES,
  MAX_NOTE_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
  MAX_TAG_NAME_LENGTH,
  MAX_TODO_LEVEL,
  PROJECT_COLORS,
  SCHEMA_VERSION,
  TAG_COLORS,
} from './constants';
import { createInitialState, parseState } from './codec';
import {
  advanceRecurrenceDate,
  dueDateTimeMs,
  isValidDateKey,
  isValidRecurrenceRule,
  isValidTimeKey,
} from './dates';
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
  CompletionRecord,
  FocusFinishedEvent,
  FocusMinutes,
  FocusProgress,
  FocusProgressView,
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
  | 'ALREADY_TOP_LEVEL'
  | 'INVALID_NAME'
  | 'INVALID_COLOR'
  | 'INVALID_NOTE'
  | 'INVALID_PROJECT'
  | 'PROJECT_NOT_FOUND'
  | 'INVALID_TAG'
  | 'TAG_NOT_FOUND'
  | 'INVALID_PRIORITY'
  | 'INVALID_DUE_DATE'
  | 'INVALID_REMINDER'
  | 'INVALID_RECURRENCE'
  | 'INVALID_SETTING'
  | 'INVALID_REORDER_TARGET'
  | 'INVALID_IMPORT_DATA';

export type TodoFailure = { ok: false; error: TodoErrorCode };

export type TodoResult = { ok: true; todo: Todo } | TodoFailure;

export type ToggleCompleteResult = { ok: true; todo: Todo; recurred: boolean } | TodoFailure;

export type AdjustInputFocusMinutesResult =
  | { ok: true; inputFocusMinutes: FocusMinutes }
  | TodoFailure;

export type DeleteTodoResult = { ok: true; deletedIds: string[] } | TodoFailure;

export type ProjectResult = { ok: true; project: Project } | TodoFailure;

export type DeleteProjectResult = { ok: true } | TodoFailure;

export type TagResult = { ok: true; tag: Tag } | TodoFailure;

export type DeleteTagResult = { ok: true } | TodoFailure;

export type SettingsResult = { ok: true; settings: Settings } | TodoFailure;

export type RemindersResult = { ok: true; reminders: Todo[] } | TodoFailure;

export type ImportResult = { ok: true } | TodoFailure;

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

export interface AddTodoOptions {
  projectId?: string | null;
  priority?: Priority;
  note?: string;
  dueDate?: string | null;
  dueTime?: string | null;
  reminderAt?: number | null;
  tagIds?: string[];
  recurrence?: RecurrenceRule | null;
}

export interface TodoUpdate {
  text?: string;
  note?: string;
  priority?: Priority;
  focusMinutes?: FocusMinutes;
  projectId?: string | null;
  dueDate?: string | null;
  dueTime?: string | null;
  reminderAt?: number | null;
  tagIds?: string[];
  recurrence?: RecurrenceRule | null;
}

export interface ProjectUpdate {
  name?: string;
  color?: string;
}

export interface TagUpdate {
  name?: string;
  color?: string;
}

const PRIORITIES: readonly Priority[] = ['none', 'low', 'medium', 'high'];
const LANGUAGES: readonly LanguagePreference[] = ['system', 'zh', 'en'];
const THEMES: readonly ThemePreference[] = ['system', 'light', 'dark'];

let fallbackIdCounter = 0;

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  fallbackIdCounter += 1;
  return `todo-${fallbackIdCounter.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeName(name: string, maxLength: number): string | null {
  if (typeof name !== 'string') {
    return null;
  }
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    return null;
  }
  return trimmed;
}

function isValidColor(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 32;
}

function isValidPriority(value: unknown): value is Priority {
  return typeof value === 'string' && PRIORITIES.includes(value as Priority);
}

function normalizeTagIds(tagIds: readonly string[], existing: ReadonlySet<string>): string[] | null {
  if (!Array.isArray(tagIds)) {
    return null;
  }
  const result: string[] = [];
  for (const tagId of tagIds) {
    if (typeof tagId !== 'string' || !existing.has(tagId)) {
      return null;
    }
    if (!result.includes(tagId)) {
      result.push(tagId);
    }
  }
  return result;
}

function copyRecurrence(rule: RecurrenceRule | null): RecurrenceRule | null {
  return rule === null ? null : { frequency: rule.frequency, interval: rule.interval };
}

function cloneTodo(todo: Todo): Todo {
  return { ...todo, tagIds: [...todo.tagIds], recurrence: copyRecurrence(todo.recurrence) };
}

/** Builds a 专注记录 from an active timer at the moment it ends; null when shorter than 1 second. */
function buildFocusSessionRecord(
  todos: readonly Todo[],
  timer: FocusTimer,
  now: number,
): FocusSessionRecord | null {
  const endMs = timer.pausedAt ?? now;
  let elapsedMs = Math.max(0, endMs - timer.startedAt - timer.pausedTotalMs);
  if (timer.mode === 'countdown') {
    elapsedMs = Math.min(elapsedMs, timer.targetMinutes * 60_000);
  }
  if (elapsedMs < 1000) {
    return null;
  }
  const todo = todos.find((item) => item.id === timer.todoId);
  return {
    id: createId(),
    todoId: timer.todoId,
    text: todo?.text ?? '',
    startedAt: timer.startedAt,
    endedAt: endMs,
    elapsedMs,
    plannedMinutes: timer.targetMinutes,
  };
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
        const session = buildFocusSessionRecord(restored.todos, timer, ports.clock.now());
        const nextState: AppState = {
          ...restored,
          focusTimer: null,
          focusSessions:
            session === null ? restored.focusSessions : [...restored.focusSessions, session],
        };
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

    return ordered.map((todo) => cloneTodo(todo));
  }

  getProjects(): Project[] {
    return [...this.state.projects]
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt || a.id.localeCompare(b.id))
      .map((project) => ({ ...project }));
  }

  getTags(): Tag[] {
    return this.state.tags.map((tag) => ({ ...tag }));
  }

  getSettings(): Settings {
    return { ...this.state.settings };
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

  addTodo(
    text: string,
    focusMinutes?: FocusMinutes,
    options: AddTodoOptions = {},
  ): Promise<TodoResult> {
    return this.enqueue<TodoResult>(async () => {
      const trimmed = text.trim();
      if (trimmed.length === 0) {
        return { ok: false, error: 'EMPTY_TEXT' };
      }
      const resolvedFocusMinutes = focusMinutes ?? this.state.inputFocusMinutes;
      if (!isValidFocusMinutes(resolvedFocusMinutes)) {
        return { ok: false, error: 'INVALID_FOCUS_MINUTES' };
      }

      const projectId = options.projectId ?? null;
      if (projectId !== null && !this.state.projects.some((project) => project.id === projectId)) {
        return { ok: false, error: 'INVALID_PROJECT' };
      }
      const note = options.note ?? '';
      if (typeof note !== 'string' || note.length > MAX_NOTE_LENGTH) {
        return { ok: false, error: 'INVALID_NOTE' };
      }
      const priority = options.priority ?? 'none';
      if (!isValidPriority(priority)) {
        return { ok: false, error: 'INVALID_PRIORITY' };
      }
      const dueDate = options.dueDate ?? null;
      if (dueDate !== null && !isValidDateKey(dueDate)) {
        return { ok: false, error: 'INVALID_DUE_DATE' };
      }
      const dueTime = options.dueTime ?? null;
      if (dueTime !== null && (!isValidTimeKey(dueTime) || dueDate === null)) {
        return { ok: false, error: 'INVALID_DUE_DATE' };
      }
      const reminderAt = options.reminderAt ?? null;
      if (
        reminderAt !== null &&
        (typeof reminderAt !== 'number' || !Number.isFinite(reminderAt) || dueDate === null)
      ) {
        return { ok: false, error: 'INVALID_REMINDER' };
      }
      const tagIds = normalizeTagIds(
        options.tagIds ?? [],
        new Set(this.state.tags.map((tag) => tag.id)),
      );
      if (tagIds === null) {
        return { ok: false, error: 'INVALID_TAG' };
      }
      const recurrence = options.recurrence ?? null;
      if (recurrence !== null && (!isValidRecurrenceRule(recurrence) || dueDate === null)) {
        return { ok: false, error: 'INVALID_RECURRENCE' };
      }

      const todo: Todo = {
        id: createId(),
        text: trimmed,
        parentId: null,
        projectId,
        order: this.nextOrderForParent(null, projectId),
        completed: false,
        completedAt: null,
        focusMinutes: resolvedFocusMinutes,
        note,
        priority,
        dueDate,
        dueTime,
        reminderAt,
        reminderFired: false,
        tagIds,
        recurrence: copyRecurrence(recurrence),
      };
      const nextState: AppState = { ...this.state, todos: [...this.state.todos, todo] };

      await this.commit(nextState);

      return { ok: true, todo: cloneTodo(todo) };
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

      if (!existing.completed && existing.recurrence !== null && existing.dueDate !== null) {
        // 重复待办：记录本次完成，按规则把截止日期推进到下一次，待办保持未完成。
        const nextDue = advanceRecurrenceDate(existing.dueDate, existing.recurrence);
        const updated: Todo = {
          ...existing,
          dueDate: nextDue,
          reminderAt:
            existing.reminderAt === null ? null : dueDateTimeMs(nextDue, existing.dueTime),
          reminderFired: false,
        };
        const completion: CompletionRecord = { id: createId(), todoId: id, completedAt: now };
        const nextState: AppState = {
          ...this.state,
          todos: this.state.todos.map((todo) => (todo.id === id ? updated : todo)),
          completions: [...this.state.completions, completion],
        };

        await this.commit(nextState);

        return { ok: true, todo: cloneTodo(updated), recurred: true };
      }

      const completed = !existing.completed;
      const updated: Todo = {
        ...existing,
        completed,
        completedAt: completed ? now : null,
      };
      let completions = this.state.completions;
      if (completed) {
        completions = [...completions, { id: createId(), todoId: id, completedAt: now }];
      } else {
        for (let index = completions.length - 1; index >= 0; index -= 1) {
          if (completions[index].todoId === id) {
            completions = [...completions.slice(0, index), ...completions.slice(index + 1)];
            break;
          }
        }
      }
      const nextState: AppState = {
        ...this.state,
        todos: this.state.todos.map((todo) => (todo.id === id ? updated : todo)),
        completions,
      };

      await this.commit(nextState);

      return { ok: true, todo: cloneTodo(updated), recurred: false };
    });
  }

  editTodo(id: string, text: string): Promise<TodoResult> {
    return this.updateTodo(id, { text });
  }

  /** Applies a partial update with cross-field validation for due dates, reminders and recurrence. */
  updateTodo(id: string, patch: TodoUpdate): Promise<TodoResult> {
    return this.enqueue<TodoResult>(async () => {
      const existing = this.state.todos.find((todo) => todo.id === id);
      if (existing === undefined) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }
      const next: Todo = { ...existing };

      if (patch.text !== undefined) {
        const trimmed = patch.text.trim();
        if (trimmed.length === 0) {
          return { ok: false, error: 'EMPTY_TEXT' };
        }
        next.text = trimmed;
      }
      if (patch.note !== undefined) {
        if (typeof patch.note !== 'string' || patch.note.length > MAX_NOTE_LENGTH) {
          return { ok: false, error: 'INVALID_NOTE' };
        }
        next.note = patch.note;
      }
      if (patch.priority !== undefined) {
        if (!isValidPriority(patch.priority)) {
          return { ok: false, error: 'INVALID_PRIORITY' };
        }
        next.priority = patch.priority;
      }
      if (patch.focusMinutes !== undefined) {
        if (!isValidFocusMinutes(patch.focusMinutes)) {
          return { ok: false, error: 'INVALID_FOCUS_MINUTES' };
        }
        if (this.state.focusTimer !== null && this.state.focusTimer.todoId === id) {
          return { ok: false, error: 'ACTIVE_FOCUS_TIMER' };
        }
        next.focusMinutes = patch.focusMinutes;
      }
      if (patch.projectId !== undefined) {
        if (
          patch.projectId !== null &&
          !this.state.projects.some((project) => project.id === patch.projectId)
        ) {
          return { ok: false, error: 'INVALID_PROJECT' };
        }
        next.projectId = patch.projectId;
      }
      if (patch.dueDate !== undefined) {
        if (patch.dueDate !== null && !isValidDateKey(patch.dueDate)) {
          return { ok: false, error: 'INVALID_DUE_DATE' };
        }
        next.dueDate = patch.dueDate;
      }
      if (patch.dueTime !== undefined) {
        if (patch.dueTime !== null && !isValidTimeKey(patch.dueTime)) {
          return { ok: false, error: 'INVALID_DUE_DATE' };
        }
        next.dueTime = patch.dueTime;
      }
      if (patch.reminderAt !== undefined) {
        if (
          patch.reminderAt !== null &&
          (typeof patch.reminderAt !== 'number' || !Number.isFinite(patch.reminderAt))
        ) {
          return { ok: false, error: 'INVALID_REMINDER' };
        }
        next.reminderAt = patch.reminderAt;
      }
      if (patch.tagIds !== undefined) {
        const tagIds = normalizeTagIds(
          patch.tagIds,
          new Set(this.state.tags.map((tag) => tag.id)),
        );
        if (tagIds === null) {
          return { ok: false, error: 'INVALID_TAG' };
        }
        next.tagIds = tagIds;
      }
      if (patch.recurrence !== undefined) {
        if (patch.recurrence !== null && !isValidRecurrenceRule(patch.recurrence)) {
          return { ok: false, error: 'INVALID_RECURRENCE' };
        }
        next.recurrence = copyRecurrence(patch.recurrence);
      }

      if (next.dueTime !== null && next.dueDate === null) {
        return { ok: false, error: 'INVALID_DUE_DATE' };
      }
      if (next.reminderAt !== null && next.dueDate === null) {
        return { ok: false, error: 'INVALID_REMINDER' };
      }
      if (next.recurrence !== null && next.dueDate === null) {
        return { ok: false, error: 'INVALID_RECURRENCE' };
      }
      if (patch.dueDate !== undefined || patch.reminderAt !== undefined) {
        next.reminderFired = false;
      }

      let todos: Todo[];
      if (next.projectId !== existing.projectId) {
        const movedIds = this.collectDescendantIds(id);
        todos = this.state.todos.map((todo) => {
          if (todo.id === id) {
            return next;
          }
          return movedIds.has(todo.id) ? { ...todo, projectId: next.projectId } : todo;
        });
      } else {
        todos = this.state.todos.map((todo) => (todo.id === id ? next : todo));
      }
      const nextState: AppState = { ...this.state, todos };

      await this.commit(nextState);

      return { ok: true, todo: cloneTodo(next) };
    });
  }

  /** Moves `id` before or after `targetId` among the same 同级 siblings, renumbering that group. */
  reorderTodo(
    id: string,
    targetId: string,
    placement: 'before' | 'after',
  ): Promise<TodoResult> {
    return this.enqueue<TodoResult>(async () => {
      const moving = this.state.todos.find((todo) => todo.id === id);
      if (moving === undefined) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }
      const target = this.state.todos.find((todo) => todo.id === targetId);
      if (target === undefined) {
        return { ok: false, error: 'TODO_NOT_FOUND' };
      }
      if (targetId === id) {
        return { ok: true, todo: cloneTodo(moving) };
      }
      const sameGroup =
        moving.parentId === target.parentId &&
        (moving.parentId !== null || moving.projectId === target.projectId);
      if (!sameGroup) {
        return { ok: false, error: 'INVALID_REORDER_TARGET' };
      }

      const siblings = this.state.todos
        .filter(
          (todo) =>
            todo.parentId === moving.parentId &&
            (moving.parentId !== null || todo.projectId === moving.projectId),
        )
        .sort(compareByOrder)
        .filter((todo) => todo.id !== id);
      const targetIndex = siblings.findIndex((todo) => todo.id === targetId);
      const insertIndex = targetIndex + (placement === 'after' ? 1 : 0);
      siblings.splice(insertIndex, 0, moving);
      const orderById = new Map(siblings.map((todo, index) => [todo.id, index]));
      const todos = this.state.todos.map((todo) => {
        const order = orderById.get(todo.id);
        return order === undefined || order === todo.order ? todo : { ...todo, order };
      });
      const updated = todos.find((todo) => todo.id === id) ?? moving;

      await this.commit({ ...this.state, todos });

      return { ok: true, todo: cloneTodo(updated) };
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
        order: this.nextOrderForParent(indentCheck.newParent.id, indentCheck.newParent.projectId),
      };
      const nextState: AppState = {
        ...this.state,
        todos: this.state.todos.map((todo) => (todo.id === id ? updated : todo)),
      };

      await this.commit(nextState);

      return { ok: true, todo: cloneTodo(updated) };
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
      return { ok: true, todo: cloneTodo(updated) };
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

  addProject(name: string, color?: string): Promise<ProjectResult> {
    return this.enqueue<ProjectResult>(async () => {
      const trimmed = normalizeName(name, MAX_PROJECT_NAME_LENGTH);
      if (trimmed === null) {
        return { ok: false, error: 'INVALID_NAME' };
      }
      const resolvedColor =
        color === undefined
          ? PROJECT_COLORS[this.state.projects.length % PROJECT_COLORS.length]
          : color;
      if (!isValidColor(resolvedColor)) {
        return { ok: false, error: 'INVALID_COLOR' };
      }
      const maxOrder = this.state.projects.reduce((max, project) => Math.max(max, project.order), -1);
      const project: Project = {
        id: createId(),
        name: trimmed,
        color: resolvedColor,
        order: maxOrder + 1,
        createdAt: this.ports.clock.now(),
      };
      await this.commit({ ...this.state, projects: [...this.state.projects, project] });
      return { ok: true, project: { ...project } };
    });
  }

  updateProject(id: string, patch: ProjectUpdate): Promise<ProjectResult> {
    return this.enqueue<ProjectResult>(async () => {
      const existing = this.state.projects.find((project) => project.id === id);
      if (existing === undefined) {
        return { ok: false, error: 'PROJECT_NOT_FOUND' };
      }
      const updated: Project = { ...existing };
      if (patch.name !== undefined) {
        const trimmed = normalizeName(patch.name, MAX_PROJECT_NAME_LENGTH);
        if (trimmed === null) {
          return { ok: false, error: 'INVALID_NAME' };
        }
        updated.name = trimmed;
      }
      if (patch.color !== undefined) {
        if (!isValidColor(patch.color)) {
          return { ok: false, error: 'INVALID_COLOR' };
        }
        updated.color = patch.color;
      }
      await this.commit({
        ...this.state,
        projects: this.state.projects.map((project) => (project.id === id ? updated : project)),
      });
      return { ok: true, project: { ...updated } };
    });
  }

  /** Deletes a project; its 待办 move to the Inbox (收集箱) instead of being deleted. */
  deleteProject(id: string): Promise<DeleteProjectResult> {
    return this.enqueue<DeleteProjectResult>(async () => {
      if (!this.state.projects.some((project) => project.id === id)) {
        return { ok: false, error: 'PROJECT_NOT_FOUND' };
      }
      const projects = this.state.projects.filter((project) => project.id !== id);
      const todos = this.state.todos.map((todo) =>
        todo.projectId === id ? { ...todo, projectId: null } : todo,
      );
      await this.commit({ ...this.state, projects, todos });
      return { ok: true };
    });
  }

  addTag(name: string, color?: string): Promise<TagResult> {
    return this.enqueue<TagResult>(async () => {
      const trimmed = normalizeName(name, MAX_TAG_NAME_LENGTH);
      if (trimmed === null) {
        return { ok: false, error: 'INVALID_NAME' };
      }
      const resolvedColor =
        color === undefined ? TAG_COLORS[this.state.tags.length % TAG_COLORS.length] : color;
      if (!isValidColor(resolvedColor)) {
        return { ok: false, error: 'INVALID_COLOR' };
      }
      const tag: Tag = {
        id: createId(),
        name: trimmed,
        color: resolvedColor,
        createdAt: this.ports.clock.now(),
      };
      await this.commit({ ...this.state, tags: [...this.state.tags, tag] });
      return { ok: true, tag: { ...tag } };
    });
  }

  updateTag(id: string, patch: TagUpdate): Promise<TagResult> {
    return this.enqueue<TagResult>(async () => {
      const existing = this.state.tags.find((tag) => tag.id === id);
      if (existing === undefined) {
        return { ok: false, error: 'TAG_NOT_FOUND' };
      }
      const updated: Tag = { ...existing };
      if (patch.name !== undefined) {
        const trimmed = normalizeName(patch.name, MAX_TAG_NAME_LENGTH);
        if (trimmed === null) {
          return { ok: false, error: 'INVALID_NAME' };
        }
        updated.name = trimmed;
      }
      if (patch.color !== undefined) {
        if (!isValidColor(patch.color)) {
          return { ok: false, error: 'INVALID_COLOR' };
        }
        updated.color = patch.color;
      }
      await this.commit({
        ...this.state,
        tags: this.state.tags.map((tag) => (tag.id === id ? updated : tag)),
      });
      return { ok: true, tag: { ...updated } };
    });
  }

  deleteTag(id: string): Promise<DeleteTagResult> {
    return this.enqueue<DeleteTagResult>(async () => {
      if (!this.state.tags.some((tag) => tag.id === id)) {
        return { ok: false, error: 'TAG_NOT_FOUND' };
      }
      const tags = this.state.tags.filter((tag) => tag.id !== id);
      const todos = this.state.todos.map((todo) =>
        todo.tagIds.includes(id)
          ? { ...todo, tagIds: todo.tagIds.filter((tagId) => tagId !== id) }
          : todo,
      );
      await this.commit({ ...this.state, tags, todos });
      return { ok: true };
    });
  }

  updateSettings(patch: Partial<Settings>): Promise<SettingsResult> {
    return this.enqueue<SettingsResult>(async () => {
      const next: Settings = { ...this.state.settings };
      if (patch.language !== undefined) {
        if (!LANGUAGES.includes(patch.language)) {
          return { ok: false, error: 'INVALID_SETTING' };
        }
        next.language = patch.language;
      }
      if (patch.theme !== undefined) {
        if (!THEMES.includes(patch.theme)) {
          return { ok: false, error: 'INVALID_SETTING' };
        }
        next.theme = patch.theme;
      }
      if (patch.minimizeToTray !== undefined) {
        if (typeof patch.minimizeToTray !== 'boolean') {
          return { ok: false, error: 'INVALID_SETTING' };
        }
        next.minimizeToTray = patch.minimizeToTray;
      }
      await this.commit({ ...this.state, settings: next });
      return { ok: true, settings: { ...next } };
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
        return { ok: true, todo: cloneTodo(current) };
      }
      const updated: Todo = { ...current, focusMinutes };
      const nextState: AppState = {
        ...this.state,
        todos: this.state.todos.map((todo) => (todo.id === id ? updated : todo)),
      };

      await this.commit(nextState);

      return { ok: true, todo: cloneTodo(updated) };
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

      const now = this.ports.clock.now();
      const timer: FocusTimer = {
        todoId,
        mode: focusModeFor(todo.focusMinutes),
        targetMinutes: todo.focusMinutes,
        startedAt: now,
        pausedAt: null,
        pausedTotalMs: 0,
      };
      let focusSessions = this.state.focusSessions;
      if (current !== null) {
        const replaced = buildFocusSessionRecord(this.state.todos, current, now);
        if (replaced !== null) {
          focusSessions = [...focusSessions, replaced];
        }
      }
      const nextState: AppState = { ...this.state, focusTimer: timer, focusSessions };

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

  /** 手动结束专注计时并清除 focusTimer；不修改待办的完成状态，并记录本次 专注记录。 */
  endFocus(now: number = this.ports.clock.now()): Promise<EndFocusResult> {
    return this.enqueue<EndFocusResult>(async () => {
      const timer = this.state.focusTimer;
      if (timer === null) {
        return { ok: true };
      }
      const session = buildFocusSessionRecord(this.state.todos, timer, now);
      const nextState: AppState = {
        ...this.state,
        focusTimer: null,
        focusSessions:
          session === null ? this.state.focusSessions : [...this.state.focusSessions, session],
      };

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

      const session = buildFocusSessionRecord(this.state.todos, timer, now);
      const nextState: AppState = {
        ...this.state,
        focusTimer: null,
        focusSessions:
          session === null ? this.state.focusSessions : [...this.state.focusSessions, session],
      };
      await this.commit(nextState);

      return {
        ok: true,
        status: 'finished',
        ...toFocusFinishedEvent(progress),
      };
    });
  }

  /**
   * Returns every 待办 whose reminder is due and marks it as fired, persisting the
   * change so the same reminder is not delivered twice.
   */
  collectDueReminders(now: number = this.ports.clock.now()): Promise<RemindersResult> {
    return this.enqueue<RemindersResult>(async () => {
      const due = this.state.todos.filter(
        (todo) =>
          !todo.completed &&
          todo.reminderAt !== null &&
          !todo.reminderFired &&
          todo.reminderAt <= now,
      );
      if (due.length === 0) {
        return { ok: true, reminders: [] };
      }
      const dueIds = new Set(due.map((todo) => todo.id));
      const todos = this.state.todos.map((todo) =>
        dueIds.has(todo.id) ? { ...todo, reminderFired: true } : todo,
      );
      await this.commit({ ...this.state, todos });
      return { ok: true, reminders: due.map((todo) => cloneTodo({ ...todo, reminderFired: true })) };
    });
  }

  /** Pretty-printed JSON snapshot for export. */
  exportState(): string {
    return JSON.stringify(this.state, null, 2);
  }

  /** Replaces the whole state from exported JSON (schema v1 is migrated). */
  importState(raw: string): Promise<ImportResult> {
    return this.enqueue<ImportResult>(async () => {
      const imported = parseState(raw);
      if (imported === null) {
        return { ok: false, error: 'INVALID_IMPORT_DATA' };
      }
      await this.commit(imported);
      return { ok: true };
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

  /**
   * Max order among siblings under `parentId` plus one; -1 yields 0 for an empty group.
   * Top-level 同级 are scoped to the same project so each list keeps its own order.
   */
  private nextOrderForParent(parentId: string | null, projectId: string | null = null): number {
    let maxOrder = -1;
    for (const todo of this.state.todos) {
      const sameGroup =
        todo.parentId === parentId && (parentId !== null || todo.projectId === projectId);
      if (sameGroup && todo.order > maxOrder) {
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
