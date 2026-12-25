import { describe, expect, it } from 'vitest';
import type { Clock, Storage } from './ports';
import { formatFocusMinutes, focusModeFor, TodoCore } from './todoCore';
import type { FocusTimer, Todo } from './types';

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

describe('专注时长', () => {
  it('derives 正计时 when 专注时长 is 0 and 倒计时 otherwise', () => {
    expect(focusModeFor(0)).toBe('countup');
    expect(focusModeFor(5)).toBe('countdown');
    expect(focusModeFor(120)).toBe('countdown');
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
    expect(JSON.parse(storage.snapshot() as string).todos.map((todo: Todo) => todo.focusMinutes)).toEqual([
      15, 30,
    ]);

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
    const todo: Todo = {
      id: 'todo-1',
      text: '写周报',
      parentId: null,
      order: 0,
      completed: false,
      completedAt: null,
      focusMinutes: 25,
    };
    const timers: FocusTimer[] = [
      { todoId: 'todo-1', mode: 'countdown', targetMinutes: 25, startedAt: 1_000, pausedAt: null, pausedTotalMs: 0 },
      { todoId: 'todo-1', mode: 'countdown', targetMinutes: 25, startedAt: 1_000, pausedAt: 2_000, pausedTotalMs: 0 },
      { todoId: 'todo-1', mode: 'countup', targetMinutes: 0, startedAt: 1_000, pausedAt: null, pausedTotalMs: 0 },
      { todoId: 'todo-1', mode: 'countup', targetMinutes: 0, startedAt: 1_000, pausedAt: 2_000, pausedTotalMs: 0 },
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
    const busy: Todo = {
      id: 'todo-1',
      text: '写周报',
      parentId: null,
      order: 0,
      completed: false,
      completedAt: null,
      focusMinutes: 25,
    };
    const other: Todo = { ...busy, id: 'todo-2', text: '另一件', order: 1, focusMinutes: 10 };
    const focusTimer: FocusTimer = {
      todoId: 'todo-1',
      mode: 'countdown',
      targetMinutes: 25,
      startedAt: 1_000,
      pausedAt: null,
      pausedTotalMs: 0,
    };
    const storage = new MemoryStorage(
      JSON.stringify({ schemaVersion: 1, todos: [busy, other], inputFocusMinutes: 5, focusTimer }),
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
