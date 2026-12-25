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
