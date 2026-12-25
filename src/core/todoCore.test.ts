import { describe, expect, it } from 'vitest';
import { TodoCore } from './todoCore';
import type { Clock, Storage } from './ports';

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

  constructor(initial: string | null = null) {
    this.contents = initial;
  }

  async load(): Promise<string | null> {
    return this.contents;
  }

  async save(json: string): Promise<void> {
    this.contents = json;
    this.saveCount += 1;
  }

  snapshot(): string | null {
    return this.contents;
  }
}

function makeCore(storage: MemoryStorage, clock = new FakeClock(1_000)) {
  return TodoCore.load({ clock, storage });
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
    parentId,
    order,
    completed: false,
    completedAt: null,
    focusMinutes: 5,
    ...overrides,
  };
}

function savedState(todos: unknown[]): string {
  return JSON.stringify({
    schemaVersion: 1,
    todos,
    inputFocusMinutes: 5,
    focusTimer: null,
  });
}

describe('TodoCore', () => {
  it('starts with an empty state when no saved data exists', async () => {
    const storage = new MemoryStorage();

    const core = await makeCore(storage);

    expect(core.getState()).toEqual({
      schemaVersion: 1,
      todos: [],
      inputFocusMinutes: 5,
      focusTimer: null,
    });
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
    expect(saved.schemaVersion).toBe(1);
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
    expect(restarted.getState().schemaVersion).toBe(1);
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
      expect(core.getState()).toEqual({
        schemaVersion: 1,
        todos: [],
        inputFocusMinutes: 5,
        focusTimer: null,
      });
    }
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

    expect(await core.editTodo('missing', '新文字')).toEqual({ ok: false, error: 'NOT_FOUND' });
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

    expect(await core.deleteTodo('missing')).toEqual({ ok: false, error: 'NOT_FOUND' });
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
        id: 'a1',
        text: '新文字',
        parentId: 'a',
        order: 2,
        completed: true,
        completedAt: 5_000,
        focusMinutes: 25,
      });
    }

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()));
    expect(restarted.getTodos().find((todo) => todo.id === 'a1')).toEqual({
      id: 'a1',
      text: '新文字',
      parentId: 'a',
      order: 2,
      completed: true,
      completedAt: 5_000,
      focusMinutes: 25,
    });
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
