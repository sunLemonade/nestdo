import { describe, expect, it } from 'vitest';
import {
  describeFocusProgress,
  formatFocusClock,
  formatFocusMinutes,
  formatFocusTime,
  focusModeFor,
  isCountupFocus,
  TodoCore,
} from './todoCore';
import type { Clock, Storage } from './ports';
import type { FocusProgress, FocusTimer, Todo } from './types';

class FakeClock implements Clock {
  constructor(private current: number) {}

  now(): number {
    return this.current;
  }

  advance(ms: number): void {
    this.current += ms;
  }
}

class MemoryStorage implements Storage {
  private contents: string | null = null;
  saveCount = 0;
  corruptBackups: string[] = [];
  failBackup = false;
  failSave = false;

  constructor(initial: string | null = null) {
    this.contents = initial;
  }

  async load(): Promise<string | null> {
    return this.contents;
  }

  async save(json: string): Promise<void> {
    if (this.failSave) {
      throw new Error('save failed');
    }
    this.contents = json;
    this.saveCount += 1;
  }

  async backupCorrupt(raw: string): Promise<void> {
    if (this.failBackup) {
      throw new Error('backup failed');
    }
    this.corruptBackups.push(raw);
    this.contents = null;
  }

  snapshot(): string | null {
    return this.contents;
  }
}

function makeCore(storage: MemoryStorage, clock = new FakeClock(1_000)) {
  return TodoCore.load({ clock, storage });
}

function texts(core: TodoCore): string[] {
  return core.getTodos().map((todo) => todo.text);
}

/** Asserts that the 待办 have strictly increasing `order` keys in the given sequence. */
function expectOrderKeysAscending(core: TodoCore, orderedIds: string[]): void {
  const orderById = new Map(core.getTodos().map((todo) => [todo.id, todo.order]));
  for (let index = 1; index < orderedIds.length; index += 1) {
    const previous = orderById.get(orderedIds[index - 1]);
    const current = orderById.get(orderedIds[index]);
    if (previous === undefined || current === undefined) {
      throw new Error('待办 missing while checking order keys');
    }
    expect(previous).toBeLessThan(current);
  }
}

const DEFAULT_SETTINGS = { language: 'system', theme: 'system', minimizeToTray: true };

const TODO_DEFAULTS = {
  parentId: null,
  projectId: null,
  completed: false,
  completedAt: null,
  focusMinutes: 5,
  note: '',
  priority: 'none' as const,
  dueDate: null,
  dueTime: null,
  reminderAt: null,
  reminderFired: false,
  tagIds: [] as string[],
  recurrence: null,
};

const EMPTY_STATE = {
  schemaVersion: 2,
  todos: [],
  projects: [],
  tags: [],
  completions: [],
  focusSessions: [],
  settings: DEFAULT_SETTINGS,
  inputFocusMinutes: 5,
  focusTimer: null,
};

function savedTodo(overrides: Partial<Todo> & Pick<Todo, 'id' | 'text' | 'order'>): Todo {
  return {
    ...TODO_DEFAULTS,
    ...overrides,
  };
}

function todoFixture(
  id: string,
  text: string,
  parentId: string | null,
  order: number,
  overrides: Record<string, unknown> = {},
) {
  return {
    id,
    text,
    order,
    ...TODO_DEFAULTS,
    parentId,
    ...overrides,
  };
}

function savedState(
  todos: unknown[],
  focusTimer: unknown = null,
  extras: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    schemaVersion: 2,
    todos,
    projects: [],
    tags: [],
    completions: [],
    focusSessions: [],
    settings: DEFAULT_SETTINGS,
    inputFocusMinutes: 5,
    focusTimer,
    ...extras,
  });
}

function nestedTodoChain(depth: number): unknown[] {
  const todos: unknown[] = [];
  for (let level = 1; level <= depth; level += 1) {
    todos.push(todoFixture(`t${level}`, `第${level}级`, level === 1 ? null : `t${level - 1}`, 0));
  }
  return todos;
}

async function addTopLevelTodos(core: TodoCore, labels: string[]): Promise<Todo[]> {
  const added: Todo[] = [];
  for (const label of labels) {
    const result = await core.addTodo(label, 5);
    if (!result.ok) {
      throw new Error(`addTodo failed: ${label}`);
    }
    added.push(result.todo);
  }
  return added;
}

/**
 * Builds 父 at level 5 with the given children at level 6:
 * 一, 二, 三, 四, 五, 父, ...子待办, then indents the children under 父 and
 * lifts 父 and 五/四/三 up the chain. 二 stays 顶层 so indenting it one more
 * time pushes 父 to level 6 and the children to level 7.
 */
async function setupSixthLevelSiblings(core: TodoCore, childLabels: string[]) {
  const [first, second, third, fourth, fifth, parent, ...children] = await addTopLevelTodos(
    core,
    ['一', '二', '三', '四', '五', '父', ...childLabels],
  );
  for (const child of children) {
    const result = await core.indent(child.id);
    if (!result.ok) {
      throw new Error(`indent failed: ${result.error}`);
    }
  }
  for (const id of [parent.id, fifth.id, fourth.id, third.id]) {
    const result = await core.indent(id);
    if (!result.ok) {
      throw new Error(`indent failed: ${result.error}`);
    }
  }
  return { first, second, third, fourth, fifth, parent, children };
}

describe('TodoCore', () => {
  it('starts with an empty state when no saved data exists', async () => {
    const storage = new MemoryStorage();

    const core = await makeCore(storage);

    expect(core.getState()).toEqual(EMPTY_STATE);
  });

  it('adds a trimmed top-level 待办 with its 专注时长', async () => {
    const core = await makeCore(new MemoryStorage());

    const result = await core.addTodo('  买牛奶  ', 5);

    expect(result.ok).toBe(true);
    const todos = core.getTodos();
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({
      text: '买牛奶',
      parentId: null,
      completed: false,
      completedAt: null,
      focusMinutes: 5,
    });
    expect(typeof todos[0].order).toBe('number');
    expect(core.getState().todos).toHaveLength(1);
  });

  it('rejects blank text and creates no 待办', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);

    for (const blank of ['', '   ', '\t\n  ']) {
      const result = await core.addTodo(blank, 5);
      expect(result).toEqual({ ok: false, error: 'EMPTY_TEXT' });
    }

    expect(core.getState().todos).toEqual([]);
    expect(storage.saveCount).toBe(0);
  });

  it('appends each new top-level 待办 to the bottom of the list', async () => {
    const core = await makeCore(new MemoryStorage());

    await core.addTodo('第一件', 5);
    await core.addTodo('第二件', 10);
    await core.addTodo('第三件', 0);

    expect(core.getTodos().map((todo) => todo.text)).toEqual(['第一件', '第二件', '第三件']);
    expect(core.getTodos().map((todo) => todo.focusMinutes)).toEqual([5, 10, 0]);
    expect(core.getTodos().every((todo) => todo.parentId === null)).toBe(true);
  });

  it('persists the full AppState as JSON after a state change', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);

    await core.addTodo('买牛奶', 10);

    expect(storage.saveCount).toBe(1);
    const saved = JSON.parse(storage.snapshot() as string);
    expect(saved.schemaVersion).toBe(2);
    expect(saved.inputFocusMinutes).toBe(5);
    expect(saved.focusTimer).toBeNull();
    expect(saved.todos).toHaveLength(1);
    expect(saved.todos[0]).toMatchObject({
      text: '买牛奶',
      parentId: null,
      completed: false,
      completedAt: null,
      focusMinutes: 10,
    });
    expect(saved).toEqual(core.getState());
  });

  it('restores 待办 and inputFocusMinutes on restart', async () => {
    const storage = new MemoryStorage();
    const first = await makeCore(storage);
    await first.addTodo('第一件', 5);
    await first.addTodo('第二件', 10);

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()));

    expect(restarted.getTodos().map((todo) => [todo.text, todo.focusMinutes])).toEqual([
      ['第一件', 5],
      ['第二件', 10],
    ]);
    expect(restarted.getState().inputFocusMinutes).toBe(5);
    expect(restarted.getState().schemaVersion).toBe(2);
    expect(restarted.getState().focusTimer).toBeNull();
  });

  it('restores a persisted inputFocusMinutes and copies it to a new 待办', async () => {
    const saved = JSON.stringify({
      schemaVersion: 1,
      todos: [],
      inputFocusMinutes: 30,
      focusTimer: null,
    });
    const core = await makeCore(new MemoryStorage(saved));

    expect(core.getState().inputFocusMinutes).toBe(30);

    const result = await core.addTodo('专注一下');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.todo.focusMinutes).toBe(30);
    }
  });

  it('rejects a 专注时长 outside the 0-120 range or off the 5-minute step', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);

    for (const invalid of [-5, 3, 125, Number.NaN]) {
      const result = await core.addTodo('测试', invalid);
      expect(result).toEqual({ ok: false, error: 'INVALID_FOCUS_MINUTES' });
    }

    expect(core.getState().todos).toEqual([]);
    expect(storage.saveCount).toBe(0);
  });

  it('starts with an empty state when persisted data cannot be parsed or validated', async () => {
    const invalidRecords = [
      'not json',
      JSON.stringify({ schemaVersion: 2, todos: [], inputFocusMinutes: 5, focusTimer: null }),
      JSON.stringify({
        schemaVersion: 1,
        todos: [{ id: 'a', text: 'x', parentId: null, order: 0, completed: false, completedAt: null, focusMinutes: 7 }],
        inputFocusMinutes: 5,
        focusTimer: null,
      }),
      JSON.stringify({ schemaVersion: 1, todos: 'oops', inputFocusMinutes: 5, focusTimer: null }),
    ];

    for (const raw of invalidRecords) {
      const core = await makeCore(new MemoryStorage(raw));
      expect(core.getState()).toEqual(EMPTY_STATE);
    }
  });

  it('checks a 待办 as 已完成 with completedAt = now and persists it', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    await core.addTodo('买牛奶', 5);
    const before = core.getTodos()[0];

    const result = await core.toggleComplete(before.id, 12_345);

    expect(result).toEqual({
      ok: true,
      todo: { ...before, completed: true, completedAt: 12_345 },
      recurred: false,
    });
    const after = core.getTodos()[0];
    expect(after).toMatchObject({
      id: before.id,
      parentId: before.parentId,
      order: before.order,
      completed: true,
      completedAt: 12_345,
    });
    expect(storage.saveCount).toBe(2);
    expect(JSON.parse(storage.snapshot() as string)).toEqual(core.getState());
  });

  it('unchecks a 已完成 待办 and clears completedAt', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    await core.addTodo('买牛奶', 5);
    const { id } = core.getTodos()[0];
    await core.toggleComplete(id, 12_345);

    const result = await core.toggleComplete(id, 99_999);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.todo.completed).toBe(false);
      expect(result.todo.completedAt).toBeNull();
    }
    expect(core.getTodos()[0]).toMatchObject({ completed: false, completedAt: null });
  });

  it('rejects toggling an unknown 待办 without saving', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);

    const result = await core.toggleComplete('missing', 1_000);

    expect(result).toEqual({ ok: false, error: 'TODO_NOT_FOUND' });
    expect(storage.saveCount).toBe(0);
  });

  it('uses the injected clock when completing a 待办 without an explicit time', async () => {
    const clock = new FakeClock(50_000);
    const core = await makeCore(new MemoryStorage(), clock);
    await core.addTodo('买牛奶', 5);
    const { id } = core.getTodos()[0];

    const result = await core.toggleComplete(id);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.todo.completedAt).toBe(50_000);
    }
  });

  it('places 已完成 待办 above uncompleted siblings, most recently completed on top', async () => {
    const core = await makeCore(new MemoryStorage());
    for (const text of ['A', 'B', 'C', 'D']) {
      await core.addTodo(text, 5);
    }
    const [a, b, c, d] = core.getTodos();

    await core.toggleComplete(c.id, 2_000);
    expect(texts(core)).toEqual(['C', 'A', 'B', 'D']);

    await core.toggleComplete(a.id, 3_000);
    expect(texts(core)).toEqual(['A', 'C', 'B', 'D']);

    await core.toggleComplete(d.id, 1_000);
    expect(texts(core)).toEqual(['A', 'C', 'D', 'B']);

    expect(b.id).toBeTruthy();
  });

  it('keeps uncompleted siblings in order while completed ones move ahead of them', async () => {
    const core = await makeCore(new MemoryStorage());
    for (const text of ['第一件', '第二件', '第三件']) {
      await core.addTodo(text, 5);
    }
    const [, second] = core.getTodos();

    await core.toggleComplete(second.id, 1_000);

    expect(texts(core)).toEqual(['第二件', '第一件', '第三件']);
  });

  it('restores a 待办 to its original position among uncompleted siblings when unchecked', async () => {
    const core = await makeCore(new MemoryStorage());
    for (const text of ['A', 'B', 'C', 'D']) {
      await core.addTodo(text, 5);
    }
    const [a, b, c, d] = core.getTodos();
    await core.toggleComplete(c.id, 2_000);
    await core.toggleComplete(a.id, 3_000);
    await core.toggleComplete(d.id, 1_000);
    expect(texts(core)).toEqual(['A', 'C', 'D', 'B']);

    await core.toggleComplete(c.id, 4_000);

    expect(texts(core)).toEqual(['A', 'D', 'B', 'C']);
    expectOrderKeysAscending(core, [a.id, b.id, c.id, d.id]);
    expect(b.id).toBeTruthy();
  });

  it('sorts each nested 同级 group independently and keeps subtrees under their parent', async () => {
    const storage = new MemoryStorage(
      savedState([
        savedTodo({ id: 'a', text: '父A', order: 0 }),
        savedTodo({ id: 'a1', text: '子A1', parentId: 'a', order: 0 }),
        savedTodo({ id: 'a2', text: '子A2', parentId: 'a', order: 1 }),
        savedTodo({ id: 'b', text: '父B', order: 1 }),
        savedTodo({ id: 'b1', text: '子B1', parentId: 'b', order: 0 }),
        savedTodo({ id: 'b2', text: '子B2', parentId: 'b', order: 1 }),
      ]),
    );
    const core = await makeCore(storage);
    expect(texts(core)).toEqual(['父A', '子A1', '子A2', '父B', '子B1', '子B2']);

    await core.toggleComplete('a2', 2_000);
    expect(texts(core)).toEqual(['父A', '子A2', '子A1', '父B', '子B1', '子B2']);

    await core.toggleComplete('b2', 3_000);
    await core.toggleComplete('b1', 2_500);
    expect(texts(core)).toEqual(['父A', '子A2', '子A1', '父B', '子B2', '子B1']);

    await core.toggleComplete('b', 5_000);
    expect(texts(core)).toEqual(['父B', '子B2', '子B1', '父A', '子A2', '子A1']);

    await core.toggleComplete('b', 6_000);
    expect(texts(core)).toEqual(['父A', '子A2', '子A1', '父B', '子B2', '子B1']);
  });

  it('does not cascade completion to 子待办 and preserves parentId, order and children', async () => {
    const storage = new MemoryStorage(
      savedState([
        savedTodo({ id: 'a', text: '父A', order: 1 }),
        savedTodo({ id: 'a1', text: '子A1', parentId: 'a', order: 0 }),
        savedTodo({ id: 'a2', text: '子A2', parentId: 'a', order: 1 }),
        savedTodo({ id: 'b', text: '父B', order: 0 }),
      ]),
    );
    const core = await makeCore(storage);
    const childrenBefore = core.getTodos().filter((todo) => todo.parentId === 'a');

    const result = await core.toggleComplete('a', 7_000);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.todo).toMatchObject({
        id: 'a',
        parentId: null,
        order: 1,
        completed: true,
        completedAt: 7_000,
      });
    }
    const childrenAfter = core.getTodos().filter((todo) => todo.parentId === 'a');
    expect(childrenAfter).toEqual(childrenBefore);
    expect(childrenAfter.every((todo) => !todo.completed && todo.completedAt === null)).toBe(true);
    expect(texts(core)).toEqual(['父A', '子A1', '子A2', '父B']);
  });

  it('keeps completion state and sibling ordering after a restart', async () => {
    const storage = new MemoryStorage();
    const first = await makeCore(storage);
    for (const text of ['A', 'B', 'C']) {
      await first.addTodo(text, 5);
    }
    const [a, , c] = first.getTodos();
    await first.toggleComplete(c.id, 2_000);
    await first.toggleComplete(a.id, 3_000);
    expect(texts(first)).toEqual(['A', 'C', 'B']);
    const stateBeforeRestart = first.getState();

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()));

    expect(restarted.getState()).toEqual(stateBeforeRestart);
    expect(texts(restarted)).toEqual(['A', 'C', 'B']);
    expect(restarted.getTodos().map((todo) => [todo.text, todo.completed, todo.completedAt])).toEqual([
      ['A', true, 3_000],
      ['C', true, 2_000],
      ['B', false, null],
    ]);

    await restarted.toggleComplete(c.id, 4_000);
    expect(texts(restarted)).toEqual(['A', 'B', 'C']);
  });

  it('preserves nested completion ordering after a restart', async () => {
    const initial = new MemoryStorage(
      savedState([
        savedTodo({ id: 'a', text: '父A', order: 0 }),
        savedTodo({ id: 'a1', text: '子A1', parentId: 'a', order: 0 }),
        savedTodo({ id: 'a2', text: '子A2', parentId: 'a', order: 1 }),
        savedTodo({ id: 'b', text: '父B', order: 1 }),
      ]),
    );
    const first = await makeCore(initial);
    await first.toggleComplete('a2', 1_000);
    await first.toggleComplete('b', 2_000);
    expect(texts(first)).toEqual(['父B', '父A', '子A2', '子A1']);

    const restarted = await makeCore(new MemoryStorage(initial.snapshot()));

    expect(texts(restarted)).toEqual(['父B', '父A', '子A2', '子A1']);
    expect(restarted.getTodos().map((todo) => [todo.id, todo.parentId])).toEqual([
      ['b', null],
      ['a', null],
      ['a2', 'a'],
      ['a1', 'a'],
    ]);
    expectOrderKeysAscending(restarted, ['a', 'b']);
    expectOrderKeysAscending(restarted, ['a1', 'a2']);
  });

  it('edits a 待办 text with trimming, persists it, and restores it on restart', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const added = await core.addTodo('买牛奶', 10);
    expect(added.ok).toBe(true);
    if (!added.ok) {
      return;
    }

    const savesBefore = storage.saveCount;
    const result = await core.editTodo(added.todo.id, '  买燕麦奶  ');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.todo).toMatchObject({
        id: added.todo.id,
        text: '买燕麦奶',
        parentId: null,
        completed: false,
        completedAt: null,
        focusMinutes: 10,
      });
    }
    expect(core.getTodos()[0].text).toBe('买燕麦奶');
    expect(storage.saveCount).toBe(savesBefore + 1);

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()));
    expect(restarted.getTodos().map((todo) => [todo.text, todo.focusMinutes])).toEqual([
      ['买燕麦奶', 10],
    ]);
  });

  it('rejects editing a 待办 to blank text and keeps the original text', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const added = await core.addTodo('买牛奶', 5);
    if (!added.ok) {
      throw new Error('addTodo failed');
    }
    const savesBefore = storage.saveCount;

    for (const blank of ['', '   ', '\t\n ']) {
      const result = await core.editTodo(added.todo.id, blank);
      expect(result).toEqual({ ok: false, error: 'EMPTY_TEXT' });
    }

    expect(core.getTodos().map((todo) => todo.text)).toEqual(['买牛奶']);
    expect(storage.saveCount).toBe(savesBefore);
  });

  it('rejects editing a 待办 that does not exist', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    await core.addTodo('买牛奶', 5);
    const savesBefore = storage.saveCount;

    expect(await core.editTodo('missing', '新文字')).toEqual({
      ok: false,
      error: 'TODO_NOT_FOUND',
    });
    expect(core.getTodos().map((todo) => todo.text)).toEqual(['买牛奶']);
    expect(storage.saveCount).toBe(savesBefore);
  });

  it('deletes a leaf 待办, persists the deletion, and restores it on restart', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const first = await core.addTodo('第一件', 5);
    const second = await core.addTodo('第二件', 10);
    if (!first.ok || !second.ok) {
      throw new Error('addTodo failed');
    }
    const savesBefore = storage.saveCount;

    const result = await core.deleteTodo(second.todo.id);

    expect(result).toEqual({ ok: true, deletedIds: [second.todo.id] });
    expect(core.getTodos().map((todo) => [todo.text, todo.focusMinutes])).toEqual([['第一件', 5]]);
    expect(storage.saveCount).toBe(savesBefore + 1);

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()));
    expect(restarted.getTodos().map((todo) => todo.text)).toEqual(['第一件']);
  });

  it('cascades deletion to every descendant across all levels and keeps other 待办 intact', async () => {
    const fixture = savedState([
      todoFixture('a', 'A', null, 0, { focusMinutes: 10 }),
      todoFixture('a1', 'A1', 'a', 0),
      todoFixture('a1x', 'A1x', 'a1', 0),
      todoFixture('a1x1', 'A1x1', 'a1x', 0),
      todoFixture('a2', 'A2', 'a', 1),
      todoFixture('b', 'B', null, 1),
      todoFixture('b1', 'B1', 'b', 0),
    ]);
    const storage = new MemoryStorage(fixture);
    const core = await makeCore(storage);
    const savesBefore = storage.saveCount;

    const result = await core.deleteTodo('a');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect([...result.deletedIds].sort()).toEqual(['a', 'a1', 'a1x', 'a1x1', 'a2']);
    }
    expect(core.getTodos().map((todo) => todo.id).sort()).toEqual(['b', 'b1']);
    expect(core.getTodos().find((todo) => todo.id === 'b1')?.parentId).toBe('b');
    expect(storage.saveCount).toBe(savesBefore + 1);

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()));
    expect(restarted.getTodos().map((todo) => todo.id).sort()).toEqual(['b', 'b1']);
  });

  it('rejects deleting a 待办 that does not exist', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    await core.addTodo('买牛奶', 5);
    const savesBefore = storage.saveCount;

    expect(await core.deleteTodo('missing')).toEqual({ ok: false, error: 'TODO_NOT_FOUND' });
    expect(core.getTodos().map((todo) => todo.text)).toEqual(['买牛奶']);
    expect(storage.saveCount).toBe(savesBefore);
  });

  it('keeps hierarchy, completion state, order and 专注时长 intact when editing a 子待办', async () => {
    const fixture = savedState([
      todoFixture('a', '父待办', null, 0),
      todoFixture('a1', '旧文字', 'a', 2, {
        completed: true,
        completedAt: 5_000,
        focusMinutes: 25,
      }),
    ]);
    const storage = new MemoryStorage(fixture);
    const core = await makeCore(storage);

    const result = await core.editTodo('a1', '  新文字  ');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.todo).toEqual({
        ...savedTodo({
          id: 'a1',
          text: '新文字',
          parentId: 'a',
          order: 2,
          completed: true,
          completedAt: 5_000,
          focusMinutes: 25,
        }),
      });
    }

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()));
    expect(restarted.getTodos().find((todo) => todo.id === 'a1')).toEqual(
      savedTodo({
        id: 'a1',
        text: '新文字',
        parentId: 'a',
        order: 2,
        completed: true,
        completedAt: 5_000,
        focusMinutes: 25,
      }),
    );
  });

  it('does not expose internal state through returned snapshots', async () => {
    const core = await makeCore(new MemoryStorage());
    await core.addTodo('买牛奶', 5);

    const state = core.getState();
    state.todos[0].text = '被篡改';
    const todos = core.getTodos();
    todos[0].text = '被篡改';

    expect(core.getTodos()[0].text).toBe('买牛奶');
  });
});

describe('专注时长', () => {
  it('derives 正计时 when 专注时长 is 0 and 倒计时 otherwise', () => {
    expect(focusModeFor(0)).toBe('countup');
    expect(focusModeFor(5)).toBe('countdown');
    expect(focusModeFor(120)).toBe('countdown');
    expect(isCountupFocus(0)).toBe(true);
    expect(isCountupFocus(5)).toBe(false);
    expect(isCountupFocus(120)).toBe(false);
  });

  it('shows 正计时 for 0 and "N 分钟" for a positive 专注时长', () => {
    expect(formatFocusMinutes(0)).toBe('正计时');
    expect(formatFocusMinutes(5)).toBe('5 分钟');
    expect(formatFocusMinutes(120)).toBe('120 分钟');
  });

  it('changes inputFocusMinutes by 5 minutes per wheel step and persists it', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);

    expect(await core.adjustInputFocusMinutes(1)).toEqual({ ok: true, inputFocusMinutes: 10 });
    expect(core.getState().inputFocusMinutes).toBe(10);
    expect(JSON.parse(storage.snapshot() as string).inputFocusMinutes).toBe(10);
    expect(storage.saveCount).toBe(1);

    expect(await core.adjustInputFocusMinutes(-1)).toEqual({ ok: true, inputFocusMinutes: 5 });
    expect(core.getState().inputFocusMinutes).toBe(5);
    expect(storage.saveCount).toBe(2);
  });

  it('clamps inputFocusMinutes to 0-120 minutes', async () => {
    const core = await makeCore(new MemoryStorage());

    expect(await core.adjustInputFocusMinutes(-1)).toEqual({ ok: true, inputFocusMinutes: 0 });
    expect(await core.adjustInputFocusMinutes(-4)).toEqual({ ok: true, inputFocusMinutes: 0 });
    expect(await core.adjustInputFocusMinutes(24)).toEqual({ ok: true, inputFocusMinutes: 120 });
    expect(await core.adjustInputFocusMinutes(3)).toEqual({ ok: true, inputFocusMinutes: 120 });
    expect(await core.adjustInputFocusMinutes(-1)).toEqual({ ok: true, inputFocusMinutes: 115 });
  });

  it('rejects non-integer wheel steps without changing inputFocusMinutes', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);

    for (const invalid of [0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(await core.adjustInputFocusMinutes(invalid)).toEqual({
        ok: false,
        error: 'INVALID_STEP',
      });
    }

    expect(core.getState().inputFocusMinutes).toBe(5);
    expect(storage.saveCount).toBe(0);
  });

  it('copies inputFocusMinutes to a new 待办, keeps it for the next one, and restores it after restart', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);

    await core.adjustInputFocusMinutes(3);
    expect(core.getState().inputFocusMinutes).toBe(20);

    const first = await core.addTodo('写周报');
    expect(first.ok).toBe(true);
    if (first.ok) {
      expect(first.todo.focusMinutes).toBe(20);
    }
    expect(core.getState().inputFocusMinutes).toBe(20);

    await core.adjustInputFocusMinutes(1);
    const second = await core.addTodo('整理会议纪要');
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.todo.focusMinutes).toBe(25);
    }
    expect(core.getState().inputFocusMinutes).toBe(25);

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()));
    expect(restarted.getState().inputFocusMinutes).toBe(25);
    expect(restarted.getTodos().map((todo) => [todo.text, todo.focusMinutes])).toEqual([
      ['写周报', 20],
      ['整理会议纪要', 25],
    ]);
  });

  it("changes a 待办's focusMinutes by 5 minutes per step and persists only that 待办", async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const target = await core.addTodo('专注项目', 10);
    const other = await core.addTodo('另一件', 30);
    if (!target.ok || !other.ok) {
      throw new Error('添加待办失败');
    }
    const savesBefore = storage.saveCount;

    const up = await core.adjustTodoFocusMinutes(target.todo.id, 1);
    expect(up).toEqual({ ok: true, todo: { ...target.todo, focusMinutes: 15 } });
    expect(storage.saveCount).toBe(savesBefore + 1);
    expect(
      JSON.parse(storage.snapshot() as string).todos.map((todo: Todo) => todo.focusMinutes),
    ).toEqual([15, 30]);

    const down = await core.adjustTodoFocusMinutes(target.todo.id, -2);
    expect(down).toEqual({ ok: true, todo: { ...target.todo, focusMinutes: 5 } });
    expect(core.getTodos().map((todo) => [todo.id, todo.focusMinutes])).toEqual([
      [target.todo.id, 5],
      [other.todo.id, 30],
    ]);
    expect(core.getState().inputFocusMinutes).toBe(5);

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()));
    expect(restarted.getTodos().map((todo) => [todo.text, todo.focusMinutes])).toEqual([
      ['专注项目', 5],
      ['另一件', 30],
    ]);
  });

  it("clamps a 待办's focusMinutes to 0-120 minutes", async () => {
    const core = await makeCore(new MemoryStorage());
    const added = await core.addTodo('专注项目', 10);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    const id = added.todo.id;

    expect(await core.adjustTodoFocusMinutes(id, -5)).toEqual({
      ok: true,
      todo: { ...added.todo, focusMinutes: 0 },
    });
    expect(await core.adjustTodoFocusMinutes(id, -1)).toEqual({
      ok: true,
      todo: { ...added.todo, focusMinutes: 0 },
    });
    expect(await core.adjustTodoFocusMinutes(id, 30)).toEqual({
      ok: true,
      todo: { ...added.todo, focusMinutes: 120 },
    });
    expect(await core.adjustTodoFocusMinutes(id, 1)).toEqual({
      ok: true,
      todo: { ...added.todo, focusMinutes: 120 },
    });
    expect(await core.adjustTodoFocusMinutes(id, -1)).toEqual({
      ok: true,
      todo: { ...added.todo, focusMinutes: 115 },
    });
  });

  it('rejects adjusting a missing 待办 or using a non-integer step', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const added = await core.addTodo('专注项目', 10);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }

    expect(await core.adjustTodoFocusMinutes('missing-id', 1)).toEqual({
      ok: false,
      error: 'TODO_NOT_FOUND',
    });
    expect(await core.adjustTodoFocusMinutes(added.todo.id, 0.5)).toEqual({
      ok: false,
      error: 'INVALID_STEP',
    });
    expect(core.getTodos()[0].focusMinutes).toBe(10);
    expect(storage.saveCount).toBe(1);
  });

  it('blocks changing focusMinutes of a 待办 that has an active or paused 专注计时', async () => {
    const todo: Todo = savedTodo({
      id: 'todo-1',
      text: '写周报',
      order: 0,
      focusMinutes: 25,
    });
    const timers: FocusTimer[] = [
      {
        todoId: 'todo-1',
        mode: 'countdown',
        targetMinutes: 25,
        startedAt: 1_000,
        pausedAt: null,
        pausedTotalMs: 0,
      },
      {
        todoId: 'todo-1',
        mode: 'countdown',
        targetMinutes: 25,
        startedAt: 1_000,
        pausedAt: 2_000,
        pausedTotalMs: 0,
      },
      {
        todoId: 'todo-1',
        mode: 'countup',
        targetMinutes: 0,
        startedAt: 1_000,
        pausedAt: null,
        pausedTotalMs: 0,
      },
      {
        todoId: 'todo-1',
        mode: 'countup',
        targetMinutes: 0,
        startedAt: 1_000,
        pausedAt: 2_000,
        pausedTotalMs: 0,
      },
    ];

    for (const focusTimer of timers) {
      const storage = new MemoryStorage(
        JSON.stringify({ schemaVersion: 1, todos: [todo], inputFocusMinutes: 5, focusTimer }),
      );
      const core = await makeCore(storage);

      expect(await core.adjustTodoFocusMinutes('todo-1', 1)).toEqual({
        ok: false,
        error: 'ACTIVE_FOCUS_TIMER',
      });
      expect(await core.adjustTodoFocusMinutes('todo-1', -1)).toEqual({
        ok: false,
        error: 'ACTIVE_FOCUS_TIMER',
      });
      expect(core.getTodos()[0].focusMinutes).toBe(25);
      expect(storage.saveCount).toBe(0);
    }
  });

  it('still allows adjusting other 待办 and inputFocusMinutes while a 专注计时 is active', async () => {
    const busy: Todo = savedTodo({
      id: 'todo-1',
      text: '写周报',
      order: 0,
      focusMinutes: 25,
    });
    const other: Todo = savedTodo({
      id: 'todo-2',
      text: '另一件',
      order: 1,
      focusMinutes: 10,
    });
    const focusTimer: FocusTimer = {
      todoId: 'todo-1',
      mode: 'countdown',
      targetMinutes: 25,
      startedAt: 1_000,
      pausedAt: null,
      pausedTotalMs: 0,
    };
    const storage = new MemoryStorage(
      JSON.stringify({
        schemaVersion: 1,
        todos: [busy, other],
        inputFocusMinutes: 5,
        focusTimer,
      }),
    );
    const core = await makeCore(storage);

    expect(await core.adjustTodoFocusMinutes('todo-2', 1)).toEqual({
      ok: true,
      todo: { ...other, focusMinutes: 15 },
    });
    expect(await core.adjustInputFocusMinutes(1)).toEqual({ ok: true, inputFocusMinutes: 10 });
    expect(await core.adjustTodoFocusMinutes('todo-1', 1)).toEqual({
      ok: false,
      error: 'ACTIVE_FOCUS_TIMER',
    });
  });

  it('serializes rapid wheel adjustments so successive steps stack up', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);

    const inputResults = await Promise.all([
      core.adjustInputFocusMinutes(1),
      core.adjustInputFocusMinutes(1),
      core.adjustInputFocusMinutes(1),
    ]);

    expect(inputResults).toEqual([
      { ok: true, inputFocusMinutes: 10 },
      { ok: true, inputFocusMinutes: 15 },
      { ok: true, inputFocusMinutes: 20 },
    ]);
    expect(core.getState().inputFocusMinutes).toBe(20);
    expect(JSON.parse(storage.snapshot() as string).inputFocusMinutes).toBe(20);
    expect(storage.saveCount).toBe(3);

    const added = await core.addTodo('专注项目', 5);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    const todoResults = await Promise.all([
      core.adjustTodoFocusMinutes(added.todo.id, 1),
      core.adjustTodoFocusMinutes(added.todo.id, 1),
    ]);

    expect(todoResults).toEqual([
      { ok: true, todo: { ...added.todo, focusMinutes: 10 } },
      { ok: true, todo: { ...added.todo, focusMinutes: 15 } },
    ]);
    expect(core.getTodos()[0].focusMinutes).toBe(15);
  });

  it('lets a new 待办 inherit an inputFocusMinutes adjustment queued just before it', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);

    const [, added] = await Promise.all([
      core.adjustInputFocusMinutes(2),
      core.addTodo('紧跟调整'),
    ]);

    expect(added.ok).toBe(true);
    if (added.ok) {
      expect(added.todo.focusMinutes).toBe(15);
    }
    expect(core.getState().inputFocusMinutes).toBe(15);
    expect(storage.saveCount).toBe(2);
  });
});

describe('专注计时', () => {
  it('starts a 倒计时 from the 待办 专注时长 and computes elapsed and remaining from now()', async () => {
    const clock = new FakeClock(10_000);
    const storage = new MemoryStorage();
    const core = await makeCore(storage, clock);
    const added = await core.addTodo('写周报', 5);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    const id = added.todo.id;
    const savesBefore = storage.saveCount;

    const result = await core.startFocus(id);

    const expectedTimer: FocusTimer = {
      todoId: id,
      mode: 'countdown',
      targetMinutes: 5,
      startedAt: 10_000,
      pausedAt: null,
      pausedTotalMs: 0,
    };
    expect(result).toEqual({ ok: true, alreadyActive: false, timer: expectedTimer });
    expect(core.getState().focusTimer).toEqual(expectedTimer);
    expect(storage.saveCount).toBe(savesBefore + 1);
    expect(JSON.parse(storage.snapshot() as string).focusTimer).toEqual(expectedTimer);

    expect(core.getFocusProgress()).toMatchObject({
      timer: expectedTimer,
      elapsedMs: 0,
      remainingMs: 300_000,
      overdue: false,
    });
    expect(core.getFocusProgress()?.todo).toEqual(added.todo);

    clock.advance(61_500);
    const progress = core.getFocusProgress();
    expect(progress).toMatchObject({
      timer: expectedTimer,
      elapsedMs: 61_500,
      remainingMs: 238_500,
      overdue: false,
    });
    expect(progress?.todo?.text).toBe('写周报');
  });

  it('starts a 正计时 when the 待办 专注时长 is 0', async () => {
    const clock = new FakeClock(50_000);
    const core = await makeCore(new MemoryStorage(), clock);
    const added = await core.addTodo('自由专注', 0);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }

    const result = await core.startFocus(added.todo.id);

    expect(result).toEqual({
      ok: true,
      alreadyActive: false,
      timer: {
        todoId: added.todo.id,
        mode: 'countup',
        targetMinutes: 0,
        startedAt: 50_000,
        pausedAt: null,
        pausedTotalMs: 0,
      },
    });

    clock.advance(125_000);
    const progress = core.getFocusProgress();
    expect(progress).toMatchObject({
      elapsedMs: 125_000,
      remainingMs: null,
      overdue: false,
    });
  });

  it('rejects starting a 专注计时 for a missing 待办 without saving', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);

    expect(await core.startFocus('missing')).toEqual({ ok: false, error: 'TODO_NOT_FOUND' });
    expect(core.getState().focusTimer).toBeNull();
    expect(storage.saveCount).toBe(0);
  });

  it('freezes elapsed time while paused and continues afterward on resume', async () => {
    const clock = new FakeClock(10_000);
    const storage = new MemoryStorage();
    const core = await makeCore(storage, clock);
    const added = await core.addTodo('写周报', 5);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    const id = added.todo.id;
    await core.startFocus(id);
    clock.advance(40_000);
    const savesBeforePause = storage.saveCount;

    const paused = await core.pauseFocus();

    expect(paused).toEqual({
      ok: true,
      timer: {
        todoId: id,
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 10_000,
        pausedAt: 50_000,
        pausedTotalMs: 0,
      },
    });
    expect(core.getState().focusTimer).toEqual(paused.ok ? paused.timer : null);
    expect(storage.saveCount).toBe(savesBeforePause + 1);
    expect(JSON.parse(storage.snapshot() as string).focusTimer.pausedAt).toBe(50_000);

    clock.advance(30_000);
    expect(core.getFocusProgress()).toMatchObject({
      elapsedMs: 40_000,
      remainingMs: 260_000,
      overdue: false,
    });

    const savesBeforeResume = storage.saveCount;
    const resumed = await core.resumeFocus();

    expect(resumed).toEqual({
      ok: true,
      timer: {
        todoId: id,
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 10_000,
        pausedAt: null,
        pausedTotalMs: 30_000,
      },
    });
    expect(storage.saveCount).toBe(savesBeforeResume + 1);
    expect(JSON.parse(storage.snapshot() as string).focusTimer).toEqual(
      resumed.ok ? resumed.timer : null,
    );

    clock.advance(20_000);
    expect(core.getFocusProgress()).toMatchObject({
      elapsedMs: 60_000,
      remainingMs: 240_000,
      overdue: false,
    });
  });

  it('freezes and resumes a 正计时 the same way', async () => {
    const clock = new FakeClock(1_000);
    const core = await makeCore(new MemoryStorage(), clock);
    const added = await core.addTodo('自由专注', 0);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    await core.startFocus(added.todo.id);
    clock.advance(5_000);

    await core.pauseFocus();
    clock.advance(10_000);
    expect(core.getFocusProgress()).toMatchObject({ elapsedMs: 5_000, remainingMs: null });

    await core.resumeFocus();
    clock.advance(4_000);
    expect(core.getFocusProgress()).toMatchObject({ elapsedMs: 9_000, remainingMs: null });
  });

  it('rejects pausing or resuming without an active 专注计时 and treats repeated calls as no-ops', async () => {
    const clock = new FakeClock(1_000);
    const storage = new MemoryStorage();
    const core = await makeCore(storage, clock);

    expect(await core.pauseFocus()).toEqual({ ok: false, error: 'NO_ACTIVE_FOCUS_TIMER' });
    expect(await core.resumeFocus()).toEqual({ ok: false, error: 'NO_ACTIVE_FOCUS_TIMER' });
    expect(storage.saveCount).toBe(0);

    const added = await core.addTodo('写周报', 5);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    clock.advance(1_000);
    const started = await core.startFocus(added.todo.id);

    const savesBeforeResume = storage.saveCount;
    expect(await core.resumeFocus()).toEqual(
      started.ok ? { ok: true, timer: started.timer } : { ok: false, error: 'TODO_NOT_FOUND' },
    );
    expect(storage.saveCount).toBe(savesBeforeResume);

    clock.advance(1_000);
    const paused = await core.pauseFocus();
    const savesBeforeSecondPause = storage.saveCount;
    clock.advance(5_000);

    expect(await core.pauseFocus()).toEqual(paused);
    expect(storage.saveCount).toBe(savesBeforeSecondPause);
  });

  it('ends the 专注计时, clears focusTimer, persists, and never completes the 待办', async () => {
    const clock = new FakeClock(20_000);
    const storage = new MemoryStorage();
    const core = await makeCore(storage, clock);
    const added = await core.addTodo('写周报', 25);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    await core.startFocus(added.todo.id);
    clock.advance(90_000);

    const savesBeforeEnd = storage.saveCount;
    const ended = await core.endFocus();

    expect(ended).toEqual({ ok: true });
    expect(core.getState().focusTimer).toBeNull();
    expect(core.getFocusProgress()).toBeNull();
    expect(storage.saveCount).toBe(savesBeforeEnd + 1);
    expect(JSON.parse(storage.snapshot() as string).focusTimer).toBeNull();
    expect(core.getTodos()[0]).toMatchObject({ id: added.todo.id, completed: false });

    expect(await core.endFocus()).toEqual({ ok: true });
    expect(storage.saveCount).toBe(savesBeforeEnd + 1);
  });

  it('ends a 正计时 only when the user ends it manually', async () => {
    const clock = new FakeClock(1_000);
    const core = await makeCore(new MemoryStorage(), clock);
    const added = await core.addTodo('自由专注', 0);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    await core.startFocus(added.todo.id);
    clock.advance(10 * 60_000);

    expect(core.getState().focusTimer).not.toBeNull();
    expect(await core.endFocus()).toEqual({ ok: true });
    expect(core.getState().focusTimer).toBeNull();
  });

  it('keeps at most one 专注计时 and rejects starting another 待办 without replace', async () => {
    const clock = new FakeClock(10_000);
    const storage = new MemoryStorage();
    const core = await makeCore(storage, clock);
    const first = await core.addTodo('写周报', 5);
    const second = await core.addTodo('整理会议纪要', 10);
    if (!first.ok || !second.ok) {
      throw new Error('添加待办失败');
    }
    await core.startFocus(first.todo.id);
    const timerBefore = core.getState().focusTimer;
    clock.advance(30_000);
    const savesBefore = storage.saveCount;

    expect(await core.startFocus(second.todo.id)).toEqual({
      ok: false,
      error: 'ACTIVE_FOCUS_TIMER',
    });

    expect(core.getState().focusTimer).toEqual(timerBefore);
    expect(core.getFocusProgress()?.todo?.id).toBe(first.todo.id);
    expect(storage.saveCount).toBe(savesBefore);
  });

  it('replaces the current 专注计时 when replace is true', async () => {
    const clock = new FakeClock(10_000);
    const storage = new MemoryStorage();
    const core = await makeCore(storage, clock);
    const first = await core.addTodo('写周报', 5);
    const second = await core.addTodo('整理会议纪要', 10);
    if (!first.ok || !second.ok) {
      throw new Error('添加待办失败');
    }
    await core.startFocus(first.todo.id);
    clock.advance(30_000);
    const savesBefore = storage.saveCount;

    const replaced = await core.startFocus(second.todo.id, { replace: true });

    const expectedTimer: FocusTimer = {
      todoId: second.todo.id,
      mode: 'countdown',
      targetMinutes: 10,
      startedAt: 40_000,
      pausedAt: null,
      pausedTotalMs: 0,
    };
    expect(replaced).toEqual({ ok: true, alreadyActive: false, timer: expectedTimer });
    expect(core.getState().focusTimer).toEqual(expectedTimer);
    expect(storage.saveCount).toBe(savesBefore + 1);
    expect(JSON.parse(storage.snapshot() as string).focusTimer).toEqual(expectedTimer);
    expect(core.getFocusProgress()).toMatchObject({
      todo: second.todo,
      elapsedMs: 0,
      remainingMs: 600_000,
    });
  });

  it('does not restart the timer when clicking the 待办 that is already being timed', async () => {
    const clock = new FakeClock(10_000);
    const storage = new MemoryStorage();
    const core = await makeCore(storage, clock);
    const added = await core.addTodo('写周报', 5);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    const started = await core.startFocus(added.todo.id);
    if (!started.ok) {
      throw new Error('开始专注计时失败');
    }
    clock.advance(30_000);
    const savesBefore = storage.saveCount;

    expect(await core.startFocus(added.todo.id)).toEqual({
      ok: true,
      alreadyActive: true,
      timer: started.timer,
    });
    expect(storage.saveCount).toBe(savesBefore);
    expect(core.getFocusProgress()).toMatchObject({ elapsedMs: 30_000, remainingMs: 270_000 });

    clock.advance(10_000);
    const paused = await core.pauseFocus();
    const savesBeforePausedClick = storage.saveCount;

    expect(await core.startFocus(added.todo.id)).toEqual({
      ok: true,
      alreadyActive: true,
      timer: paused.ok ? paused.timer : null,
    });
    expect(await core.startFocus(added.todo.id, { replace: true })).toEqual({
      ok: true,
      alreadyActive: true,
      timer: paused.ok ? paused.timer : null,
    });
    expect(storage.saveCount).toBe(savesBeforePausedClick);
    expect(core.getState().focusTimer?.startedAt).toBe(10_000);
    expect(core.getState().focusTimer?.pausedAt).toBe(50_000);
  });

  it('serializes concurrent startFocus calls so only the first starts a timer', async () => {
    const clock = new FakeClock(10_000);
    const core = await makeCore(new MemoryStorage(), clock);
    const first = await core.addTodo('第一件', 5);
    const second = await core.addTodo('第二件', 10);
    if (!first.ok || !second.ok) {
      throw new Error('添加待办失败');
    }

    const results = await Promise.all([
      core.startFocus(first.todo.id),
      core.startFocus(second.todo.id),
    ]);

    expect(results[0]).toMatchObject({ ok: true, alreadyActive: false });
    expect(results[1]).toEqual({ ok: false, error: 'ACTIVE_FOCUS_TIMER' });
    expect(core.getState().focusTimer?.todoId).toBe(first.todo.id);
  });

  it('returns idle from checkFocusTimer when no 专注计时 is active', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);

    expect(await core.checkFocusTimer()).toEqual({ ok: true, status: 'idle' });
    expect(storage.saveCount).toBe(0);
  });

  it('finishes an expired 倒计时, clears focusTimer, persists, and reports the 待办 as a reminder without completing it', async () => {
    const clock = new FakeClock(10_000);
    const storage = new MemoryStorage();
    const core = await makeCore(storage, clock);
    const added = await core.addTodo('写周报', 5);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    await core.startFocus(added.todo.id);
    const startedTimer = core.getState().focusTimer;
    if (startedTimer === null) {
      throw new Error('专注计时未开始');
    }

    clock.advance(299_999);
    expect(await core.checkFocusTimer()).toEqual({
      ok: true,
      status: 'running',
      progress: {
        timer: startedTimer,
        todo: added.todo,
        elapsedMs: 299_999,
        remainingMs: 1,
        overdue: false,
      },
    });

    clock.advance(1);
    const savesBefore = storage.saveCount;
    const finished = await core.checkFocusTimer();

    expect(finished).toEqual({
      ok: true,
      status: 'finished',
      timer: startedTimer,
      todo: added.todo,
      elapsedMs: 300_000,
    });
    expect(core.getState().focusTimer).toBeNull();
    expect(core.getFocusProgress()).toBeNull();
    expect(storage.saveCount).toBe(savesBefore + 1);
    expect(JSON.parse(storage.snapshot() as string).focusTimer).toBeNull();
    expect(core.getTodos()[0]).toMatchObject({
      id: added.todo.id,
      completed: false,
      completedAt: null,
    });

    expect(await core.checkFocusTimer()).toEqual({ ok: true, status: 'idle' });
    expect(storage.saveCount).toBe(savesBefore + 1);
  });

  it('finishes a 倒计时 whose target passed before the next check and reports the elapsed time at the check', async () => {
    const clock = new FakeClock(1_000);
    const core = await makeCore(new MemoryStorage(), clock);
    const added = await core.addTodo('写周报', 5);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    await core.startFocus(added.todo.id);
    clock.advance(420_000);

    const finished = await core.checkFocusTimer();

    expect(finished).toMatchObject({
      ok: true,
      status: 'finished',
      todo: { id: added.todo.id, text: '写周报' },
      elapsedMs: 420_000,
    });
    expect(core.getState().focusTimer).toBeNull();
    expect(core.getTodos()[0].completed).toBe(false);
  });

  it('never auto-finishes a 正计时', async () => {
    const clock = new FakeClock(1_000);
    const storage = new MemoryStorage();
    const core = await makeCore(storage, clock);
    const added = await core.addTodo('自由专注', 0);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    await core.startFocus(added.todo.id);
    const savesBefore = storage.saveCount;
    clock.advance(5 * 60 * 60_000);

    const result = await core.checkFocusTimer();

    expect(result).toMatchObject({
      ok: true,
      status: 'running',
      progress: { elapsedMs: 5 * 60 * 60_000, remainingMs: null, overdue: false },
    });
    expect(core.getState().focusTimer).not.toBeNull();
    expect(storage.saveCount).toBe(savesBefore);
  });

  it('keeps a paused 倒计时 frozen past its target until it is resumed and reaches zero', async () => {
    const clock = new FakeClock(1_000);
    const storage = new MemoryStorage();
    const core = await makeCore(storage, clock);
    const added = await core.addTodo('写周报', 5);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    await core.startFocus(added.todo.id);
    clock.advance(240_000);
    await core.pauseFocus();
    const savesBefore = storage.saveCount;
    clock.advance(600_000);

    expect(await core.checkFocusTimer()).toMatchObject({
      ok: true,
      status: 'running',
      progress: {
        elapsedMs: 240_000,
        remainingMs: 60_000,
        overdue: false,
        timer: { pausedAt: 241_000 },
      },
    });
    expect(storage.saveCount).toBe(savesBefore);

    await core.resumeFocus();
    const pausedTimer = core.getState().focusTimer;
    if (pausedTimer === null) {
      throw new Error('专注计时应仍存在');
    }
    expect(pausedTimer).toMatchObject({ pausedAt: null, startedAt: 1_000 });
    clock.advance(60_000);

    expect(await core.checkFocusTimer()).toMatchObject({
      ok: true,
      status: 'finished',
      elapsedMs: 300_000,
      todo: { id: added.todo.id },
    });
    expect(core.getState().focusTimer).toBeNull();
  });

  it('formats focus clocks as MM:SS or H:MM:SS', () => {
    expect(formatFocusClock(0)).toBe('00:00');
    expect(formatFocusClock(999)).toBe('00:00');
    expect(formatFocusClock(1_000)).toBe('00:01');
    expect(formatFocusClock(59_999)).toBe('00:59');
    expect(formatFocusClock(60_000)).toBe('01:00');
    expect(formatFocusClock(300_000)).toBe('05:00');
    expect(formatFocusClock(3_599_000)).toBe('59:59');
    expect(formatFocusClock(3_600_000)).toBe('1:00:00');
    expect(formatFocusClock(3_661_000)).toBe('1:01:01');
    expect(formatFocusClock(59 * 60_000)).toBe('59:00');
    expect(formatFocusClock(119 * 60_000)).toBe('1:59:00');
    expect(formatFocusClock(120 * 60_000)).toBe('2:00:00');
    expect(formatFocusClock(-5_000)).toBe('00:00');
  });

  it('shows 倒计时 remaining rounded up and 正计时 elapsed rounded down to whole seconds', () => {
    expect(formatFocusTime({ remainingMs: 300_000, elapsedMs: 0 })).toBe('05:00');
    expect(formatFocusTime({ remainingMs: 299_001, elapsedMs: 999 })).toBe('05:00');
    expect(formatFocusTime({ remainingMs: 299_000, elapsedMs: 1_000 })).toBe('04:59');
    expect(formatFocusTime({ remainingMs: 59_001, elapsedMs: 240_999 })).toBe('01:00');
    expect(formatFocusTime({ remainingMs: 59_000, elapsedMs: 241_000 })).toBe('00:59');
    expect(formatFocusTime({ remainingMs: 0, elapsedMs: 300_000 })).toBe('00:00');
    expect(formatFocusTime({ remainingMs: null, elapsedMs: 0 })).toBe('00:00');
    expect(formatFocusTime({ remainingMs: null, elapsedMs: 999 })).toBe('00:00');
    expect(formatFocusTime({ remainingMs: null, elapsedMs: 1_000 })).toBe('00:01');
    expect(formatFocusTime({ remainingMs: null, elapsedMs: 3_661_000 })).toBe('1:01:01');
  });

  it('describes active focus progress for the 专注界面 and 计时条', () => {
    const todo = savedTodo({ id: 't1', text: '写周报', order: 0, focusMinutes: 5 });
    const countdown: FocusProgress = {
      timer: {
        todoId: 't1',
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 10_000,
        pausedAt: null,
        pausedTotalMs: 0,
      },
      todo,
      elapsedMs: 60_000,
      remainingMs: 240_000,
      overdue: false,
    };

    expect(describeFocusProgress(countdown)).toEqual({
      paused: false,
      isCountdown: true,
      modeText: '倒计时',
      timeCaption: '剩余时间',
      timeShortLabel: '剩余',
      timeText: '04:00',
      todoText: '写周报',
    });

    const pausedCountup: FocusProgress = {
      timer: {
        todoId: 't1',
        mode: 'countup',
        targetMinutes: 0,
        startedAt: 10_000,
        pausedAt: 25_000,
        pausedTotalMs: 0,
      },
      todo: null,
      elapsedMs: 15_000,
      remainingMs: null,
      overdue: false,
    };

    expect(describeFocusProgress(pausedCountup)).toEqual({
      paused: true,
      isCountdown: false,
      modeText: '正计时',
      timeCaption: '已用时间',
      timeShortLabel: '已用',
      timeText: '00:15',
      todoText: '已删除的待办',
    });
  });

  it('clears the 专注计时 when its 待办 is deleted and leaves it running when another 待办 is deleted', async () => {
    const clock = new FakeClock(1_000);
    const storage = new MemoryStorage(
      JSON.stringify({
        schemaVersion: 1,
        todos: [
          savedTodo({ id: 'a', text: 'A', order: 0 }),
          savedTodo({ id: 'b', text: 'B', order: 1 }),
        ],
        inputFocusMinutes: 5,
        focusTimer: {
          todoId: 'a',
          mode: 'countdown',
          targetMinutes: 5,
          startedAt: 1_000,
          pausedAt: null,
          pausedTotalMs: 0,
        },
      }),
    );
    const core = await makeCore(storage, clock);

    expect(await core.deleteTodo('b')).toEqual({ ok: true, deletedIds: ['b'] });
    expect(core.getState().focusTimer?.todoId).toBe('a');
    expect(core.getFocusProgress()?.todo?.text).toBe('A');

    expect(await core.deleteTodo('a')).toEqual({ ok: true, deletedIds: ['a'] });
    expect(core.getState().focusTimer).toBeNull();
    expect(JSON.parse(storage.snapshot() as string).focusTimer).toBeNull();
    expect(await core.checkFocusTimer()).toEqual({ ok: true, status: 'idle' });
  });

  it('blocks adjusting the timed 待办 focusMinutes while 专注计时 runs or is paused and allows it after ending', async () => {
    const clock = new FakeClock(1_000);
    const storage = new MemoryStorage();
    const core = await makeCore(storage, clock);
    const added = await core.addTodo('写周报', 25);
    if (!added.ok) {
      throw new Error('添加待办失败');
    }
    const id = added.todo.id;
    await core.startFocus(id);

    expect(await core.adjustTodoFocusMinutes(id, 1)).toEqual({
      ok: false,
      error: 'ACTIVE_FOCUS_TIMER',
    });
    await core.pauseFocus();
    expect(await core.adjustTodoFocusMinutes(id, 1)).toEqual({
      ok: false,
      error: 'ACTIVE_FOCUS_TIMER',
    });
    expect(core.getTodos()[0].focusMinutes).toBe(25);

    await core.endFocus();
    expect(await core.adjustTodoFocusMinutes(id, 1)).toEqual({
      ok: true,
      todo: { ...added.todo, focusMinutes: 30 },
    });
  });
});

describe('层级', () => {
  it('indents a 待办 under the 同级 sibling immediately before it by order, appending it as the last 子待办', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const [a, b, c, d] = await addTopLevelTodos(core, ['A', 'B', 'C', 'D']);
    const savesBefore = storage.saveCount;

    const result = await core.indent(c.id);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.todo).toMatchObject({
        id: c.id,
        text: 'C',
        parentId: b.id,
        completed: false,
        completedAt: null,
        focusMinutes: 5,
      });
    }
    expect(core.getTodos().map((todo) => [todo.id, todo.parentId])).toEqual([
      [a.id, null],
      [b.id, null],
      [c.id, b.id],
      [d.id, null],
    ]);
    expect(storage.saveCount).toBe(savesBefore + 1);
    expect(JSON.parse(storage.snapshot() as string)).toEqual(core.getState());

    // D's preceding 同级 sibling is now B (C moved under B), so D is appended after C.
    const appendResult = await core.indent(d.id);

    expect(appendResult.ok).toBe(true);
    const childrenOfB = core.getTodos().filter((todo) => todo.parentId === b.id);
    expect(childrenOfB.map((todo) => todo.id)).toEqual([c.id, d.id]);
    expectOrderKeysAscending(core, [c.id, d.id]);
  });

  it('rejects indenting a 待办 with no preceding 同级 sibling and does not save', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const [a, b] = await addTopLevelTodos(core, ['A', 'B']);
    const stateBefore = core.getState();
    const savesBefore = storage.saveCount;

    expect(await core.indent(a.id)).toEqual({ ok: false, error: 'NO_PREVIOUS_SIBLING' });
    expect(core.getState()).toEqual(stateBefore);
    expect(storage.saveCount).toBe(savesBefore);

    // The first 子待办 among its siblings cannot be indented either.
    expect((await core.indent(b.id)).ok).toBe(true);
    const stateAfterFirstIndent = core.getState();
    const savesAfterFirstIndent = storage.saveCount;

    expect(await core.indent(b.id)).toEqual({ ok: false, error: 'NO_PREVIOUS_SIBLING' });
    expect(core.getState()).toEqual(stateAfterFirstIndent);
    expect(storage.saveCount).toBe(savesAfterFirstIndent);
  });

  it('picks the preceding sibling by order regardless of completion and keeps the 已完成 state of an indented 待办', async () => {
    const core = await makeCore(new MemoryStorage());
    const [, b, c] = await addTopLevelTodos(core, ['A', 'B', 'C']);
    await core.toggleComplete(b.id, 2_000);
    expect(texts(core)).toEqual(['B', 'A', 'C']);

    const result = await core.indent(c.id);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.todo.parentId).toBe(b.id);
    }
    expect(core.getTodos().find((todo) => todo.id === c.id)?.parentId).toBe(b.id);
    expect(texts(core)).toEqual(['B', 'C', 'A']);

    const otherCore = await makeCore(new MemoryStorage());
    const [x, y] = await addTopLevelTodos(otherCore, ['X', 'Y']);
    await otherCore.toggleComplete(y.id, 3_000);

    const completedResult = await otherCore.indent(y.id);

    expect(completedResult.ok).toBe(true);
    if (completedResult.ok) {
      expect(completedResult.todo).toMatchObject({
        id: y.id,
        parentId: x.id,
        completed: true,
        completedAt: 3_000,
      });
    }
    expect(texts(otherCore)).toEqual(['X', 'Y']);
  });

  it('derives 层级 from the parent chain, with 顶层待办 at level 1', async () => {
    const fixture = savedState([
      todoFixture('a', 'A', null, 0),
      todoFixture('a1', 'A1', 'a', 0),
      todoFixture('a1x', 'A1x', 'a1', 0),
      todoFixture('b', 'B', null, 1),
      todoFixture('b1', 'B1', 'b', 0),
    ]);
    const core = await makeCore(new MemoryStorage(fixture));

    expect(core.getLevel('a')).toBe(1);
    expect(core.getLevel('a1')).toBe(2);
    expect(core.getLevel('a1x')).toBe(3);
    expect(core.getLevel('b')).toBe(1);
    expect(core.getLevel('b1')).toBe(2);
    expect(core.getLevel('missing')).toBeNull();
    expect(core.getLevels()).toEqual({ a: 1, a1: 2, a1x: 3, b: 1, b1: 2 });
  });

  it('allows a level-6 待办 to indent to level 7', async () => {
    const core = await makeCore(new MemoryStorage());
    const { first, parent, children } = await setupSixthLevelSiblings(core, ['甲', '乙']);
    const [childA, childB] = children;
    expect(core.getLevel(first.id)).toBe(1);
    expect(core.getLevel(parent.id)).toBe(5);
    expect(core.getLevel(childA.id)).toBe(6);
    expect(core.getLevel(childB.id)).toBe(6);

    const result = await core.indent(childB.id);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.todo.parentId).toBe(childA.id);
    }
    expect(core.getLevel(childA.id)).toBe(6);
    expect(core.getLevel(childB.id)).toBe(7);
    expect(core.getLevel(parent.id)).toBe(5);
  });

  it('rejects indenting past level 7 and leaves state untouched', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const { first, second, parent, children } = await setupSixthLevelSiblings(core, ['甲', '乙']);
    const [childA, childB] = children;

    const lift = await core.indent(second.id);
    expect(lift.ok).toBe(true);
    expect(core.getLevel(first.id)).toBe(1);
    expect(core.getLevel(parent.id)).toBe(6);
    expect(core.getLevel(childA.id)).toBe(7);
    expect(core.getLevel(childB.id)).toBe(7);

    const stateBefore = core.getState();
    const savesBefore = storage.saveCount;
    const result = await core.indent(childB.id);

    expect(result).toEqual({ ok: false, error: 'MAX_LEVEL_REACHED' });
    expect(core.getState()).toEqual(stateBefore);
    expect(storage.saveCount).toBe(savesBefore);
  });

  it('rejects indenting a 待办 whose 子待办 would exceed level 7', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const { parent, children } = await setupSixthLevelSiblings(core, ['甲', '乙', '丙']);
    const [childA, childB, childC] = children;
    expect(core.getLevel(childA.id)).toBe(6);
    expect(core.getLevel(childB.id)).toBe(6);
    expect(core.getLevel(childC.id)).toBe(6);

    const deep = await core.indent(childC.id);
    expect(deep.ok).toBe(true);
    expect(core.getLevel(childB.id)).toBe(6);
    expect(core.getLevel(childC.id)).toBe(7);

    const stateBefore = core.getState();
    const savesBefore = storage.saveCount;
    const result = await core.indent(childB.id);

    expect(result).toEqual({ ok: false, error: 'MAX_LEVEL_REACHED' });
    expect(core.getState()).toEqual(stateBefore);
    expect(storage.saveCount).toBe(savesBefore);
    expect(core.getTodos().find((todo) => todo.id === childB.id)?.parentId).toBe(parent.id);
    expect(core.getTodos().find((todo) => todo.id === childC.id)?.parentId).toBe(childB.id);
  });

  it('outdents a 子待办 to the 同级 position immediately after its former parent', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const [a, b, c, d] = await addTopLevelTodos(core, ['A', 'B', 'C', 'D']);
    await core.indent(b.id);
    await core.indent(c.id);
    expect(core.getLevel(b.id)).toBe(2);
    expect(core.getLevel(c.id)).toBe(2);
    expect(texts(core)).toEqual(['A', 'B', 'C', 'D']);
    const savesBefore = storage.saveCount;

    const result = await core.outdent(c.id);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.todo).toMatchObject({
        id: c.id,
        text: 'C',
        parentId: null,
        completed: false,
        focusMinutes: 5,
      });
    }
    const after = core.getTodos();
    const aAfter = after.find((todo) => todo.id === a.id);
    const bAfter = after.find((todo) => todo.id === b.id);
    const cAfter = after.find((todo) => todo.id === c.id);
    const dAfter = after.find((todo) => todo.id === d.id);
    if (!aAfter || !bAfter || !cAfter || !dAfter) {
      throw new Error('待办 missing after outdent');
    }
    expect(bAfter.parentId).toBe(a.id);
    expect(cAfter.parentId).toBeNull();
    expect(dAfter.parentId).toBeNull();
    expect(core.getLevel(b.id)).toBe(2);
    expect(core.getLevel(c.id)).toBe(1);
    expect(aAfter.order).toBeLessThan(cAfter.order);
    expect(cAfter.order).toBeLessThan(dAfter.order);
    expect(texts(core)).toEqual(['A', 'B', 'C', 'D']);
    expect(storage.saveCount).toBe(savesBefore + 1);
    expect(JSON.parse(storage.snapshot() as string)).toEqual(core.getState());

    // Outdenting B now places it between A and C.
    const second = await core.outdent(b.id);

    expect(second.ok).toBe(true);
    const afterSecond = core.getTodos();
    const aOrder = afterSecond.find((todo) => todo.id === a.id)?.order;
    const bOrder = afterSecond.find((todo) => todo.id === b.id)?.order;
    const cOrder = afterSecond.find((todo) => todo.id === c.id)?.order;
    if (aOrder === undefined || bOrder === undefined || cOrder === undefined) {
      throw new Error('待办 missing after second outdent');
    }
    expect(aOrder).toBeLessThan(bOrder);
    expect(bOrder).toBeLessThan(cOrder);
    expect(afterSecond.find((todo) => todo.id === b.id)?.parentId).toBeNull();
    expect(texts(core)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('appends an outdented 待办 after its former parent when the parent has no later 同级 sibling', async () => {
    const core = await makeCore(new MemoryStorage());
    const [a, b] = await addTopLevelTodos(core, ['A', 'B']);
    await core.indent(b.id);

    const result = await core.outdent(b.id);

    expect(result.ok).toBe(true);
    const aAfter = core.getTodos().find((todo) => todo.id === a.id);
    const bAfter = core.getTodos().find((todo) => todo.id === b.id);
    if (!aAfter || !bAfter) {
      throw new Error('待办 missing after outdent');
    }
    expect(bAfter.parentId).toBeNull();
    expect(bAfter.order).toBeGreaterThan(aAfter.order);
    expect(core.getLevel(b.id)).toBe(1);
    expect(texts(core)).toEqual(['A', 'B']);
  });

  it('outdents a 待办 together with its 子待办 and lowers their 层级', async () => {
    const core = await makeCore(new MemoryStorage());
    const [a, b, c] = await addTopLevelTodos(core, ['A', 'B', 'C']);
    await core.indent(c.id);
    await core.indent(b.id);
    expect(core.getLevel(b.id)).toBe(2);
    expect(core.getLevel(c.id)).toBe(3);

    const result = await core.outdent(b.id);

    expect(result.ok).toBe(true);
    const bAfter = core.getTodos().find((todo) => todo.id === b.id);
    const cAfter = core.getTodos().find((todo) => todo.id === c.id);
    const aAfter = core.getTodos().find((todo) => todo.id === a.id);
    if (!aAfter || !bAfter || !cAfter) {
      throw new Error('待办 missing after outdent');
    }
    expect(bAfter.parentId).toBeNull();
    expect(cAfter.parentId).toBe(b.id);
    expect(core.getLevel(b.id)).toBe(1);
    expect(core.getLevel(c.id)).toBe(2);
    expect(aAfter.parentId).toBeNull();
    expect(texts(core)).toEqual(['A', 'B', 'C']);
  });

  it('rejects outdenting a 顶层待办 and rejects indent/outdent for missing 待办 without saving', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const [a] = await addTopLevelTodos(core, ['A']);
    const stateBefore = core.getState();
    const savesBefore = storage.saveCount;

    expect(await core.outdent(a.id)).toEqual({ ok: false, error: 'ALREADY_TOP_LEVEL' });
    expect(await core.outdent('missing')).toEqual({ ok: false, error: 'TODO_NOT_FOUND' });
    expect(await core.indent('missing')).toEqual({ ok: false, error: 'TODO_NOT_FOUND' });
    expect(core.getState()).toEqual(stateBefore);
    expect(storage.saveCount).toBe(savesBefore);
  });

  it('reports indent availability from order-based previous sibling and 层级', async () => {
    const core = await makeCore(new MemoryStorage());
    const [a, b, c] = await addTopLevelTodos(core, ['A', 'B', 'C']);

    expect(core.getHierarchyStates()).toEqual({
      [a.id]: { level: 1, canIndent: false, canOutdent: false, indentBlockedBy: 'NO_PREVIOUS_SIBLING' },
      [b.id]: { level: 1, canIndent: true, canOutdent: false, indentBlockedBy: null },
      [c.id]: { level: 1, canIndent: true, canOutdent: false, indentBlockedBy: null },
    });

    // C becomes B's first 子待办, so it has no preceding sibling to indent under.
    await core.indent(c.id);
    // B is 已完成 and displayed first, yet A is still its preceding sibling by order.
    await core.toggleComplete(b.id, 2_000);
    expect(texts(core)).toEqual(['B', 'C', 'A']);

    expect(core.getHierarchyStates()).toEqual({
      [a.id]: { level: 1, canIndent: false, canOutdent: false, indentBlockedBy: 'NO_PREVIOUS_SIBLING' },
      [b.id]: { level: 1, canIndent: true, canOutdent: false, indentBlockedBy: null },
      [c.id]: { level: 2, canIndent: false, canOutdent: true, indentBlockedBy: 'NO_PREVIOUS_SIBLING' },
    });
  });

  it('reports MAX_LEVEL_REACHED when the new parent or descendants would exceed level 7', async () => {
    const depthCore = await makeCore(new MemoryStorage());
    const { children } = await setupSixthLevelSiblings(depthCore, ['甲', '乙', '丙']);
    const [childA, childB, childC] = children;

    expect(depthCore.getHierarchyStates()[childA.id]).toMatchObject({
      level: 6,
      canIndent: false,
      canOutdent: true,
      indentBlockedBy: 'NO_PREVIOUS_SIBLING',
    });
    expect(depthCore.getHierarchyStates()[childB.id]).toMatchObject({
      level: 6,
      canIndent: true,
      canOutdent: true,
      indentBlockedBy: null,
    });

    // Deepening C under B would push C to level 8 if B were indented again.
    await depthCore.indent(childC.id);
    expect(depthCore.getHierarchyStates()[childB.id]).toMatchObject({
      level: 6,
      canIndent: false,
      canOutdent: true,
      indentBlockedBy: 'MAX_LEVEL_REACHED',
    });
    expect(depthCore.getHierarchyStates()[childC.id]).toMatchObject({
      level: 7,
      canIndent: false,
      canOutdent: true,
      indentBlockedBy: 'NO_PREVIOUS_SIBLING',
    });

    const levelCore = await makeCore(new MemoryStorage());
    const lifted = await setupSixthLevelSiblings(levelCore, ['甲', '乙']);
    const [liftA, liftB] = lifted.children;
    expect((await levelCore.indent(lifted.second.id)).ok).toBe(true);

    const states = levelCore.getHierarchyStates();
    expect(states[liftA.id]).toMatchObject({
      level: 7,
      canIndent: false,
      canOutdent: true,
      indentBlockedBy: 'NO_PREVIOUS_SIBLING',
    });
    expect(states[liftB.id]).toMatchObject({
      level: 7,
      canIndent: false,
      canOutdent: true,
      indentBlockedBy: 'MAX_LEVEL_REACHED',
    });
  });

  it('places an outdented 待办 right after its former parent even when sibling order keys tie', async () => {
    const core = await makeCore(
      new MemoryStorage(
        savedState([
          todoFixture('a', 'A', null, 0),
          todoFixture('a1', 'A1', 'a', 0),
          todoFixture('b', 'B', null, 0),
        ]),
      ),
    );

    const result = await core.outdent('a1');

    expect(result.ok).toBe(true);
    expect(texts(core)).toEqual(['A', 'A1', 'B']);
    const topLevelOrders = core
      .getTodos()
      .filter((todo) => todo.parentId === null)
      .map((todo) => todo.order);
    expect(topLevelOrders[0]).toBeLessThan(topLevelOrders[1]);
    expect(topLevelOrders[1]).toBeLessThan(topLevelOrders[2]);
  });

  it('keeps 已完成 first and restores original position within nested 同级 groups created by hierarchy changes', async () => {
    const core = await makeCore(new MemoryStorage());
    const [p, a, b, c, q] = await addTopLevelTodos(core, ['P', 'A', 'B', 'C', 'Q']);
    await core.indent(a.id);
    await core.indent(b.id);
    await core.indent(c.id);
    expect(texts(core)).toEqual(['P', 'A', 'B', 'C', 'Q']);
    expect(core.getLevel(a.id)).toBe(2);

    await core.toggleComplete(b.id, 2_000);
    expect(texts(core)).toEqual(['P', 'B', 'A', 'C', 'Q']);

    await core.toggleComplete(a.id, 3_000);
    expect(texts(core)).toEqual(['P', 'A', 'B', 'C', 'Q']);

    await core.toggleComplete(b.id, 4_000);
    expect(texts(core)).toEqual(['P', 'A', 'B', 'C', 'Q']);

    await core.toggleComplete(c.id, 5_000);
    expect(texts(core)).toEqual(['P', 'C', 'A', 'B', 'Q']);

    await core.toggleComplete(a.id, 6_000);
    expect(texts(core)).toEqual(['P', 'C', 'A', 'B', 'Q']);

    await core.toggleComplete(q.id, 1_000);
    expect(texts(core)).toEqual(['Q', 'P', 'C', 'A', 'B']);

    await core.toggleComplete(p.id, 7_000);
    expect(core.getTodos().filter((todo) => todo.parentId === p.id).map((todo) => todo.id)).toEqual([
      c.id,
      a.id,
      b.id,
    ]);
    expect(texts(core)).toEqual(['P', 'C', 'A', 'B', 'Q']);

    await core.toggleComplete(p.id, 8_000);
    expect(texts(core)).toEqual(['Q', 'P', 'C', 'A', 'B']);
  });

  it('keeps an independent focusMinutes on a 子待办 and persists it across restart', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const [parent, child] = await addTopLevelTodos(core, ['父', '子']);
    await core.indent(child.id);

    const adjusted = await core.adjustTodoFocusMinutes(child.id, 4);

    expect(adjusted.ok).toBe(true);
    if (adjusted.ok) {
      expect(adjusted.todo.focusMinutes).toBe(25);
    }
    expect(core.getTodos().find((todo) => todo.id === parent.id)?.focusMinutes).toBe(5);
    expect(core.getState().inputFocusMinutes).toBe(5);
    expect(core.getLevel(child.id)).toBe(2);

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()));
    const restartedChild = restarted.getTodos().find((todo) => todo.id === child.id);

    expect(restartedChild).toMatchObject({
      parentId: parent.id,
      focusMinutes: 25,
    });
    expect(restarted.getLevel(child.id)).toBe(2);
  });

  it('persists 层级, sibling order and order keys through a restart after indent and outdent', async () => {
    const storage = new MemoryStorage();
    const core = await makeCore(storage);
    const [p, a, b, c, q] = await addTopLevelTodos(core, ['P', 'A', 'B', 'C', 'Q']);
    await core.indent(a.id);
    await core.indent(b.id);
    await core.indent(c.id);
    await core.outdent(c.id);
    await core.adjustTodoFocusMinutes(a.id, 1);
    expect(core.getLevel(a.id)).toBe(2);
    expect(core.getLevel(b.id)).toBe(2);
    expect(core.getLevel(c.id)).toBe(1);
    expect(texts(core)).toEqual(['P', 'A', 'B', 'C', 'Q']);
    const stateBefore = core.getState();
    const todosBefore = core.getTodos();
    const levelsBefore = core.getLevels();
    const cOrderBefore = todosBefore.find((todo) => todo.id === c.id)?.order;

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()));

    expect(restarted.getState()).toEqual(stateBefore);
    expect(restarted.getTodos()).toEqual(todosBefore);
    expect(restarted.getLevels()).toEqual(levelsBefore);
    expect(texts(restarted)).toEqual(['P', 'A', 'B', 'C', 'Q']);
    expect(restarted.getTodos().find((todo) => todo.id === c.id)?.order).toBe(cOrderBefore);
    const pOrder = restarted.getTodos().find((todo) => todo.id === p.id)?.order;
    const cOrder = restarted.getTodos().find((todo) => todo.id === c.id)?.order;
    const qOrder = restarted.getTodos().find((todo) => todo.id === q.id)?.order;
    if (pOrder === undefined || cOrder === undefined || qOrder === undefined) {
      throw new Error('待办 missing after restart');
    }
    expect(pOrder).toBeLessThan(cOrder);
    expect(cOrder).toBeLessThan(qOrder);

    const out = await restarted.outdent(a.id);

    expect(out.ok).toBe(true);
    expect(restarted.getLevel(a.id)).toBe(1);
    expect(restarted.getTodos().find((todo) => todo.id === a.id)?.parentId).toBeNull();
    expect(texts(restarted)).toEqual(['P', 'B', 'A', 'C', 'Q']);
  });
});

describe('持久化与恢复', () => {
  const emptyState = EMPTY_STATE;

  describe('缺失与损坏的数据文件', () => {
    it('starts with an empty state and writes no backup when the data file is missing', async () => {
      const storage = new MemoryStorage(null);

      const core = await makeCore(storage);

      expect(core.getState()).toEqual(emptyState);
      expect(storage.corruptBackups).toEqual([]);
      expect(storage.saveCount).toBe(0);
    });

    it('backs up an unparseable or invalid data file as .corrupt and starts with an empty state', async () => {
      const invalidRecords = [
        'not json',
        '',
        JSON.stringify({ schemaVersion: 2, todos: [], inputFocusMinutes: 5, focusTimer: null }),
        JSON.stringify({ schemaVersion: 1, todos: [], inputFocusMinutes: 7, focusTimer: null }),
        savedState([savedTodo({ id: 'a', text: 'x', order: 0, focusMinutes: 7 })]),
        savedState([savedTodo({ id: 'a', text: 'x', order: 0 })], {
          todoId: 'a',
          mode: 'countup',
          targetMinutes: 5,
          startedAt: 1_000,
          pausedAt: null,
          pausedTotalMs: 0,
        }),
        savedState([savedTodo({ id: 'a', text: 'x', order: 0 })], {
          todoId: 'a',
          mode: 'countdown',
          targetMinutes: 5,
          startedAt: 1_000,
          pausedAt: null,
          pausedTotalMs: -1,
        }),
      ];

      for (const raw of invalidRecords) {
        const storage = new MemoryStorage(raw);

        const core = await makeCore(storage);

        expect(core.getState()).toEqual(emptyState);
        expect(storage.corruptBackups).toEqual([raw]);
        expect(storage.snapshot()).toBeNull();
        expect(storage.saveCount).toBe(0);
      }
    });

    it('backs up semantically corrupted data as .corrupt and starts with an empty state', async () => {
      const semanticRecords = [
        // duplicate id
        savedState([
          savedTodo({ id: 'a', text: '一', order: 0 }),
          savedTodo({ id: 'a', text: '二', order: 1 }),
        ]),
        // parentId pointing to a missing 待办
        savedState([
          savedTodo({ id: 'a', text: 'A', order: 0 }),
          savedTodo({ id: 'b', text: 'B', parentId: 'missing', order: 0 }),
        ]),
        // self-parent
        savedState([savedTodo({ id: 'a', text: 'A', parentId: 'a', order: 0 })]),
        // parent cycle a -> b -> a
        savedState([
          savedTodo({ id: 'a', text: 'A', parentId: 'b', order: 0 }),
          savedTodo({ id: 'b', text: 'B', parentId: 'a', order: 0 }),
        ]),
        // three-node cycle a -> b -> c -> a
        savedState([
          savedTodo({ id: 'a', text: 'A', parentId: 'c', order: 0 }),
          savedTodo({ id: 'b', text: 'B', parentId: 'a', order: 0 }),
          savedTodo({ id: 'c', text: 'C', parentId: 'b', order: 0 }),
        ]),
        // 层级 deeper than 7
        savedState(nestedTodoChain(8)),
        // completed without completedAt
        savedState([
          savedTodo({ id: 'a', text: 'A', order: 0, completed: true, completedAt: null }),
        ]),
        // uncompleted with completedAt
        savedState([
          savedTodo({ id: 'a', text: 'A', order: 0, completed: false, completedAt: 1_000 }),
        ]),
        // focusTimer pointing to a missing 待办
        savedState([savedTodo({ id: 'a', text: 'A', order: 0 })], {
          todoId: 'missing',
          mode: 'countdown',
          targetMinutes: 5,
          startedAt: 1_000,
          pausedAt: null,
          pausedTotalMs: 0,
        }),
      ];

      for (const raw of semanticRecords) {
        const storage = new MemoryStorage(raw);

        const core = await makeCore(storage, new FakeClock(2_000));

        expect(core.getState()).toEqual(emptyState);
        expect(storage.corruptBackups).toEqual([raw]);
        expect(storage.snapshot()).toBeNull();
        expect(storage.saveCount).toBe(0);
      }
    });

    it('loads a valid state with a 7-level chain and a timer on an existing 待办', async () => {
      const todos = nestedTodoChain(7);
      const timer: FocusTimer = {
        todoId: 't7',
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 1_000,
        pausedAt: null,
        pausedTotalMs: 0,
      };
      const storage = new MemoryStorage(savedState(todos, timer));

      const core = await makeCore(storage, new FakeClock(2_000));

      expect(core.getState().todos).toHaveLength(7);
      expect(core.getLevel('t7')).toBe(7);
      expect(core.getState().focusTimer).toEqual(timer);
      expect(storage.corruptBackups).toEqual([]);
    });

    it('starts with an empty state even when backing up a corrupt data file fails', async () => {
      const storage = new MemoryStorage('{broken');
      storage.failBackup = true;

      const core = await makeCore(storage);

      expect(core.getState()).toEqual(emptyState);
      expect(storage.corruptBackups).toEqual([]);
    });

    it('keeps the .corrupt backup intact while new data is written to the main file', async () => {
      const raw = 'not json';
      const storage = new MemoryStorage(raw);
      const core = await makeCore(storage);

      await core.addTodo('重新开始', 5);

      expect(storage.corruptBackups).toEqual([raw]);
      expect(JSON.parse(storage.snapshot() as string).todos[0].text).toBe('重新开始');
    });
  });

  describe('启动恢复', () => {
    it('treats a running 倒计时 that elapsed while closed as finished, clears and persists it, and reports a due reminder without touching 待办 completion', async () => {
      const timedTodo = savedTodo({ id: 'todo-1', text: '写周报', order: 0, focusMinutes: 5 });
      const doneTodo = savedTodo({
        id: 'todo-2',
        text: '已完成的事',
        order: 1,
        completed: true,
        completedAt: 5_000,
      });
      const timer: FocusTimer = {
        todoId: 'todo-1',
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 1_000,
        pausedAt: null,
        pausedTotalMs: 0,
      };
      const storage = new MemoryStorage(savedState([timedTodo, doneTodo], timer));
      const clock = new FakeClock(421_000);

      const core = await makeCore(storage, clock);

      expect(core.getState()).toMatchObject({
        schemaVersion: 2,
        todos: [timedTodo, doneTodo],
        inputFocusMinutes: 5,
        focusTimer: null,
      });
      expect(core.getState().focusSessions).toHaveLength(1);
      expect(core.getState().focusSessions[0]).toMatchObject({
        todoId: 'todo-1',
        text: '写周报',
        startedAt: 1_000,
        endedAt: 421_000,
        elapsedMs: 300_000,
        plannedMinutes: 5,
      });
      expect(core.getFocusProgress()).toBeNull();
      expect(storage.saveCount).toBe(1);
      expect(JSON.parse(storage.snapshot() as string)).toEqual(core.getState());
      expect(core.getStartupFocusFinished()).toEqual({
        timer,
        todo: timedTodo,
        elapsedMs: 420_000,
      });
      expect(await core.checkFocusTimer()).toEqual({ ok: true, status: 'idle' });

      const restartedStorage = new MemoryStorage(storage.snapshot());
      const restarted = await makeCore(restartedStorage, new FakeClock(600_000));
      expect(restarted.getState().focusTimer).toBeNull();
      expect(restarted.getStartupFocusFinished()).toBeNull();
      expect(restarted.getTodos()).toEqual([doneTodo, timedTodo]);
    });

    it('still clears an overdue 倒计时 and reports the reminder when persisting the cleared timer fails', async () => {
      const todo = savedTodo({ id: 'todo-1', text: '写周报', order: 0, focusMinutes: 5 });
      const timer: FocusTimer = {
        todoId: 'todo-1',
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 1_000,
        pausedAt: null,
        pausedTotalMs: 0,
      };
      const storage = new MemoryStorage(savedState([todo], timer));
      storage.failSave = true;

      const core = await makeCore(storage, new FakeClock(421_000));

      expect(core.getState().focusTimer).toBeNull();
      expect(core.getStartupFocusFinished()).toEqual({
        timer,
        todo,
        elapsedMs: 420_000,
      });
    });

    it('treats a 倒计时 as finished at startup when the elapsed time equals its target exactly', async () => {
      const todo = savedTodo({ id: 'todo-1', text: '写周报', order: 0, focusMinutes: 5 });
      const timer: FocusTimer = {
        todoId: 'todo-1',
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 1_000,
        pausedAt: null,
        pausedTotalMs: 60_000,
      };
      const storage = new MemoryStorage(savedState([todo], timer));

      const core = await makeCore(storage, new FakeClock(361_000));

      expect(core.getState().focusTimer).toBeNull();
      expect(core.getStartupFocusFinished()).toEqual({ timer, todo, elapsedMs: 300_000 });
      expect(core.getTodos()[0]).toMatchObject({ completed: false, completedAt: null });
    });

    it('continues a running 倒计时 that has not reached zero from its original startedAt', async () => {
      const todo = savedTodo({ id: 'todo-1', text: '写周报', order: 0, focusMinutes: 5 });
      const timer: FocusTimer = {
        todoId: 'todo-1',
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 1_000,
        pausedAt: null,
        pausedTotalMs: 60_000,
      };
      const storage = new MemoryStorage(savedState([todo], timer));
      const clock = new FakeClock(360_999);

      const core = await makeCore(storage, clock);

      expect(core.getState().focusTimer).toEqual(timer);
      expect(core.getStartupFocusFinished()).toBeNull();
      expect(storage.saveCount).toBe(0);
      expect(core.getFocusProgress()).toMatchObject({
        timer,
        todo,
        elapsedMs: 299_999,
        remainingMs: 1,
        overdue: false,
      });

      clock.advance(1);
      expect(await core.checkFocusTimer()).toMatchObject({
        ok: true,
        status: 'finished',
        elapsedMs: 300_000,
        todo,
      });
      expect(core.getState().focusTimer).toBeNull();
    });

    it('restores a paused 倒计时 as paused with pausedAt kept, even after its target time passed while closed', async () => {
      const todo = savedTodo({ id: 'todo-1', text: '写周报', order: 0, focusMinutes: 5 });
      const timer: FocusTimer = {
        todoId: 'todo-1',
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 10_000,
        pausedAt: 50_000,
        pausedTotalMs: 0,
      };
      const storage = new MemoryStorage(savedState([todo], timer));
      const clock = new FakeClock(1_000_000);

      const core = await makeCore(storage, clock);

      expect(core.getState().focusTimer).toEqual(timer);
      expect(core.getStartupFocusFinished()).toBeNull();
      expect(storage.saveCount).toBe(0);
      expect(core.getFocusProgress()).toMatchObject({
        timer,
        todo,
        elapsedMs: 40_000,
        remainingMs: 260_000,
        overdue: false,
      });
    });

    it('restores a paused 正计时 as paused with pausedAt kept', async () => {
      const todo = savedTodo({ id: 'todo-1', text: '自由专注', order: 0, focusMinutes: 0 });
      const timer: FocusTimer = {
        todoId: 'todo-1',
        mode: 'countup',
        targetMinutes: 0,
        startedAt: 1_000,
        pausedAt: 5_000,
        pausedTotalMs: 0,
      };
      const storage = new MemoryStorage(savedState([todo], timer));

      const core = await makeCore(storage, new FakeClock(100_000));

      expect(core.getState().focusTimer).toEqual(timer);
      expect(core.getStartupFocusFinished()).toBeNull();
      expect(core.getFocusProgress()).toMatchObject({
        timer,
        todo,
        elapsedMs: 4_000,
        remainingMs: null,
        overdue: false,
      });
    });

    it('continues a running 正计时 from its original startedAt after restart and never auto-finishes it', async () => {
      const todo = savedTodo({ id: 'todo-1', text: '自由专注', order: 0, focusMinutes: 0 });
      const timer: FocusTimer = {
        todoId: 'todo-1',
        mode: 'countup',
        targetMinutes: 0,
        startedAt: 1_000,
        pausedAt: null,
        pausedTotalMs: 0,
      };
      const storage = new MemoryStorage(savedState([todo], timer));
      const clock = new FakeClock(3_601_000);

      const core = await makeCore(storage, clock);

      expect(core.getState().focusTimer).toEqual(timer);
      expect(core.getStartupFocusFinished()).toBeNull();
      expect(storage.saveCount).toBe(0);
      expect(core.getFocusProgress()).toMatchObject({
        timer,
        todo,
        elapsedMs: 3_600_000,
        remainingMs: null,
        overdue: false,
      });
      expect(await core.checkFocusTimer()).toMatchObject({
        ok: true,
        status: 'running',
        progress: { elapsedMs: 3_600_000, remainingMs: null },
      });
      expect(core.getState().focusTimer).toEqual(timer);
    });
  });

  describe('计时操作立即持久化', () => {
    it('persists start, pause, resume and end immediately so every step survives a restart', async () => {
      const clock = new FakeClock(10_000);
      const storage = new MemoryStorage();
      const core = await makeCore(storage, clock);
      const added = await core.addTodo('写周报', 5);
      if (!added.ok) {
        throw new Error('添加待办失败');
      }
      const id = added.todo.id;

      const savesBeforeStart = storage.saveCount;
      const started = await core.startFocus(id);
      expect(started.ok).toBe(true);
      expect(storage.saveCount).toBe(savesBeforeStart + 1);
      const afterStart = JSON.parse(storage.snapshot() as string);
      expect(afterStart.focusTimer).toEqual({
        todoId: id,
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 10_000,
        pausedAt: null,
        pausedTotalMs: 0,
      });
      expect(core.getState()).toEqual(afterStart);

      clock.advance(40_000);
      const savesBeforePause = storage.saveCount;
      const paused = await core.pauseFocus();
      expect(paused.ok).toBe(true);
      expect(storage.saveCount).toBe(savesBeforePause + 1);
      const afterPause = JSON.parse(storage.snapshot() as string);
      expect(afterPause.focusTimer).toEqual({
        todoId: id,
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 10_000,
        pausedAt: 50_000,
        pausedTotalMs: 0,
      });
      expect(core.getState()).toEqual(afterPause);

      clock.advance(100_000);
      const pausedStorage = new MemoryStorage(storage.snapshot());
      const pausedRestart = await makeCore(pausedStorage, clock);
      expect(pausedRestart.getState()).toEqual(afterPause);
      expect(pausedRestart.getFocusProgress()).toMatchObject({
        elapsedMs: 40_000,
        remainingMs: 260_000,
      });

      const savesBeforeResume = pausedStorage.saveCount;
      const resumed = await pausedRestart.resumeFocus();
      expect(resumed.ok).toBe(true);
      expect(pausedStorage.saveCount).toBe(savesBeforeResume + 1);
      const afterResume = JSON.parse(pausedStorage.snapshot() as string);
      expect(afterResume.focusTimer).toEqual({
        todoId: id,
        mode: 'countdown',
        targetMinutes: 5,
        startedAt: 10_000,
        pausedAt: null,
        pausedTotalMs: 100_000,
      });
      expect(pausedRestart.getState()).toEqual(afterResume);

      clock.advance(40_000);
      const runningStorage = new MemoryStorage(pausedStorage.snapshot());
      const runningRestart = await makeCore(runningStorage, clock);
      expect(runningRestart.getState()).toEqual(afterResume);
      expect(runningRestart.getFocusProgress()).toMatchObject({
        elapsedMs: 80_000,
        remainingMs: 220_000,
      });

      const savesBeforeEnd = runningStorage.saveCount;
      expect(await runningRestart.endFocus()).toEqual({ ok: true });
      expect(runningStorage.saveCount).toBe(savesBeforeEnd + 1);
      const afterEnd = JSON.parse(runningStorage.snapshot() as string);
      expect(afterEnd.focusTimer).toBeNull();
      expect(runningRestart.getState()).toEqual(afterEnd);

      const endedRestart = await makeCore(new MemoryStorage(runningStorage.snapshot()), clock);
      expect(endedRestart.getState()).toEqual(afterEnd);
      expect(endedRestart.getFocusProgress()).toBeNull();
      expect(endedRestart.getStartupFocusFinished()).toBeNull();
    });

    it('round-trips the full AppState including inputFocusMinutes and a paused focusTimer', async () => {
      const clock = new FakeClock(20_000);
      const storage = new MemoryStorage();
      const core = await makeCore(storage, clock);
      await core.adjustInputFocusMinutes(2);
      const added = await core.addTodo('写周报', 25);
      if (!added.ok) {
        throw new Error('添加待办失败');
      }
      await core.startFocus(added.todo.id);
      clock.advance(30_000);
      await core.pauseFocus();
      const stateBeforeRestart = core.getState();

      const restarted = await makeCore(new MemoryStorage(storage.snapshot()), clock);

      expect(restarted.getState()).toEqual(stateBeforeRestart);
      expect(restarted.getState()).toEqual({
        schemaVersion: 2,
        todos: [added.todo],
        projects: [],
        tags: [],
        completions: [],
        focusSessions: [],
        settings: DEFAULT_SETTINGS,
        inputFocusMinutes: 15,
        focusTimer: {
          todoId: added.todo.id,
          mode: 'countdown',
          targetMinutes: 25,
          startedAt: 20_000,
          pausedAt: 50_000,
          pausedTotalMs: 0,
        },
      });
      expect(restarted.getStartupFocusFinished()).toBeNull();
    });
  });
});
