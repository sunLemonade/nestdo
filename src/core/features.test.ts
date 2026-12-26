import { describe, expect, it } from 'vitest';
import {
  addDaysToKey,
  addMonthsToKey,
  advanceRecurrenceDate,
  dueDateTimeMs,
  isValidDateKey,
  isValidTimeKey,
  monthGridKeys,
  startOfWeekKey,
} from './dates';
import type { Clock, Storage } from './ports';
import { TodoCore } from './todoCore';
import type { Todo } from './types';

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

  async backupCorrupt(raw: string): Promise<void> {
    this.corruptBackups.push(raw);
    this.contents = null;
  }

  snapshot(): string | null {
    return this.contents;
  }
}

async function makeCore(storage = new MemoryStorage(), clock = new FakeClock(1_000)) {
  return TodoCore.load({ clock, storage });
}

async function add(core: TodoCore, text: string, options = {}) {
  const result = await core.addTodo(text, 5, options);
  if (!result.ok) {
    throw new Error(`addTodo failed: ${result.error}`);
  }
  return result.todo;
}

describe('schema v1 migration', () => {
  it('loads a v1 document and fills schema v2 defaults', async () => {
    const v1 = JSON.stringify({
      schemaVersion: 1,
      todos: [
        {
          id: 'a',
          text: '旧待办',
          parentId: null,
          order: 0,
          completed: false,
          completedAt: null,
          focusMinutes: 10,
        },
      ],
      inputFocusMinutes: 15,
      focusTimer: null,
    });
    const storage = new MemoryStorage(v1);

    const core = await makeCore(storage);

    expect(core.getState().schemaVersion).toBe(2);
    expect(core.getTodos()[0]).toEqual({
      id: 'a',
      text: '旧待办',
      parentId: null,
      projectId: null,
      order: 0,
      completed: false,
      completedAt: null,
      focusMinutes: 10,
      note: '',
      priority: 'none',
      dueDate: null,
      dueTime: null,
      reminderAt: null,
      reminderFired: false,
      tagIds: [],
      recurrence: null,
    });
    expect(core.getState().inputFocusMinutes).toBe(15);
    expect(core.getState().settings).toEqual({
      language: 'system',
      theme: 'system',
      minimizeToTray: true,
    });
    expect(storage.corruptBackups).toEqual([]);
  });
});

describe('项目', () => {
  it('creates, renames, recolors and deletes projects', async () => {
    const core = await makeCore();
    const created = await core.addProject('  工作  ');
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.project.name).toBe('工作');
    expect(created.project.color).toBeTruthy();

    const updated = await core.updateProject(created.project.id, { name: '公司', color: '#123456' });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.project.name).toBe('公司');
      expect(updated.project.color).toBe('#123456');
    }

    const todo = await add(core, '写报告', { projectId: created.project.id });
    expect(todo.projectId).toBe(created.project.id);

    expect(await core.deleteProject(created.project.id)).toEqual({ ok: true });
    expect(core.getProjects()).toEqual([]);
    expect(core.getTodos()[0].projectId).toBeNull();
  });

  it('validates project names and unknown projects', async () => {
    const core = await makeCore();
    expect(await core.addProject('   ')).toEqual({ ok: false, error: 'INVALID_NAME' });
    expect(await core.addProject('x'.repeat(61))).toEqual({ ok: false, error: 'INVALID_NAME' });
    expect(await core.addProject('ok', '')).toEqual({ ok: false, error: 'INVALID_COLOR' });
    expect(await core.updateProject('missing', { name: 'n' })).toEqual({
      ok: false,
      error: 'PROJECT_NOT_FOUND',
    });
    expect(await core.deleteProject('missing')).toEqual({
      ok: false,
      error: 'PROJECT_NOT_FOUND',
    });
    const added = await core.addTodo('x', 5, { projectId: 'missing' });
    expect(added).toEqual({ ok: false, error: 'INVALID_PROJECT' });
  });
});

describe('标签', () => {
  it('creates, updates and deletes tags, detaching them from todos', async () => {
    const core = await makeCore();
    const first = await core.addTag('紧急');
    const second = await core.addTag('家里');
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) {
      return;
    }
    const todo = await add(core, '买菜', { tagIds: [first.tag.id, second.tag.id] });
    expect(todo.tagIds).toEqual([first.tag.id, second.tag.id]);

    const renamed = await core.updateTag(first.tag.id, { name: '重要' });
    expect(renamed.ok && renamed.tag.name === '重要').toBe(true);

    expect(await core.deleteTag(first.tag.id)).toEqual({ ok: true });
    expect(core.getTags().map((tag) => tag.name)).toEqual(['家里']);
    expect(core.getTodos()[0].tagIds).toEqual([second.tag.id]);
    expect(await core.deleteTag('missing')).toEqual({ ok: false, error: 'TAG_NOT_FOUND' });
    expect(await core.updateTag('missing', { name: 'x' })).toEqual({
      ok: false,
      error: 'TAG_NOT_FOUND',
    });
    expect(await core.addTag('  ')).toEqual({ ok: false, error: 'INVALID_NAME' });
  });

  it('rejects unknown tag ids and duplicates are collapsed', async () => {
    const core = await makeCore();
    const tag = await core.addTag('家');
    if (!tag.ok) {
      return;
    }
    expect(await core.addTodo('x', 5, { tagIds: ['missing'] })).toEqual({
      ok: false,
      error: 'INVALID_TAG',
    });
    const todo = await add(core, 'y', { tagIds: [tag.tag.id, tag.tag.id] });
    expect(todo.tagIds).toEqual([tag.tag.id]);
  });
});

describe('待办字段与校验', () => {
  it('adds a todo with note, priority, due date, reminder, tags and recurrence', async () => {
    const core = await makeCore();
    const project = await core.addProject('学习');
    const tag = await core.addTag('书');
    if (!project.ok || !tag.ok) {
      return;
    }
    const reminderAt = dueDateTimeMs('2026-01-05', '09:30');
    const todo = await add(core, '读书', {
      projectId: project.project.id,
      priority: 'high',
      note: '每天 20 页',
      dueDate: '2026-01-05',
      dueTime: '09:30',
      reminderAt,
      tagIds: [tag.tag.id],
      recurrence: { frequency: 'daily', interval: 1 },
    });
    expect(todo).toMatchObject({
      projectId: project.project.id,
      priority: 'high',
      note: '每天 20 页',
      dueDate: '2026-01-05',
      dueTime: '09:30',
      reminderAt,
      tagIds: [tag.tag.id],
      recurrence: { frequency: 'daily', interval: 1 },
      reminderFired: false,
    });
  });

  it('rejects invalid option combinations when adding a todo', async () => {
    const core = await makeCore();
    expect(await core.addTodo('x', 5, { priority: 'urgent' as never })).toEqual({
      ok: false,
      error: 'INVALID_PRIORITY',
    });
    expect(await core.addTodo('x', 5, { dueDate: '2026-02-30' })).toEqual({
      ok: false,
      error: 'INVALID_DUE_DATE',
    });
    expect(await core.addTodo('x', 5, { dueTime: '08:00' })).toEqual({
      ok: false,
      error: 'INVALID_DUE_DATE',
    });
    expect(await core.addTodo('x', 5, { reminderAt: 123 })).toEqual({
      ok: false,
      error: 'INVALID_REMINDER',
    });
    expect(
      await core.addTodo('x', 5, { recurrence: { frequency: 'daily', interval: 1 } }),
    ).toEqual({ ok: false, error: 'INVALID_RECURRENCE' });
    expect(
      await core.addTodo('x', 5, {
        dueDate: '2026-01-05',
        recurrence: { frequency: 'everyNDays', interval: 0 },
      }),
    ).toEqual({ ok: false, error: 'INVALID_RECURRENCE' });
  });

  it('updates fields and validates due/reminder/recurrence consistency', async () => {
    const core = await makeCore();
    const todo = await add(core, '任务');
    const cleared = await core.updateTodo(todo.id, {
      text: '  新任务 ',
      note: '备注',
      priority: 'medium',
      dueDate: '2026-03-01',
      dueTime: '14:00',
      reminderAt: dueDateTimeMs('2026-03-01', '14:00'),
    });
    expect(cleared.ok).toBe(true);
    if (!cleared.ok) {
      return;
    }
    expect(cleared.todo).toMatchObject({
      text: '新任务',
      note: '备注',
      priority: 'medium',
      dueDate: '2026-03-01',
      dueTime: '14:00',
    });

    expect(await core.updateTodo(todo.id, { dueDate: null })).toEqual({
      ok: false,
      error: 'INVALID_DUE_DATE',
    });
    expect(await core.updateTodo(todo.id, { text: '  ' })).toEqual({
      ok: false,
      error: 'EMPTY_TEXT',
    });
    expect(await core.updateTodo(todo.id, { priority: 'bad' as never })).toEqual({
      ok: false,
      error: 'INVALID_PRIORITY',
    });

    const withoutDue = await core.updateTodo(todo.id, {
      dueDate: null,
      dueTime: null,
      reminderAt: null,
    });
    expect(withoutDue.ok).toBe(true);
    if (withoutDue.ok) {
      expect(withoutDue.todo.dueDate).toBeNull();
      expect(withoutDue.todo.dueTime).toBeNull();
      expect(withoutDue.todo.reminderAt).toBeNull();
    }
  });

  it('moves descendants with a todo when its project changes', async () => {
    const core = await makeCore();
    const project = await core.addProject('项目');
    if (!project.ok) {
      return;
    }
    const parent = await add(core, '父');
    const child = await add(core, '子');
    await core.indent(child.id);

    const moved = await core.updateTodo(parent.id, { projectId: project.project.id });

    expect(moved.ok).toBe(true);
    const todos = core.getTodos();
    expect(todos.find((t) => t.id === parent.id)?.projectId).toBe(project.project.id);
    expect(todos.find((t) => t.id === child.id)?.projectId).toBe(project.project.id);
  });

  it('persists and restores all new todo fields across restart', async () => {
    const storage = new MemoryStorage();
    const clock = new FakeClock(1_000);
    const core = await makeCore(storage, clock);
    const project = await core.addProject('项目');
    const tag = await core.addTag('标签');
    if (!project.ok || !tag.ok) {
      return;
    }
    const todo = await add(core, '带字段', {
      projectId: project.project.id,
      priority: 'low',
      note: 'n',
      dueDate: '2026-06-01',
      dueTime: '10:00',
      reminderAt: dueDateTimeMs('2026-06-01', '10:00'),
      tagIds: [tag.tag.id],
      recurrence: { frequency: 'weekly', interval: 1 },
    });

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()), clock);

    expect(restarted.getTodos()).toEqual([todo]);
    expect(restarted.getProjects()).toEqual(core.getProjects());
    expect(restarted.getTags()).toEqual(core.getTags());
  });
});

describe('重复待办', () => {
  const cases: { frequency: 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'everyNDays'; interval: number; from: string; to: string }[] = [
    { frequency: 'daily', interval: 1, from: '2026-01-31', to: '2026-02-01' },
    { frequency: 'weekdays', interval: 1, from: '2026-01-30', to: '2026-02-02' },
    { frequency: 'weekdays', interval: 1, from: '2026-02-06', to: '2026-02-09' },
    { frequency: 'weekly', interval: 1, from: '2026-01-01', to: '2026-01-08' },
    { frequency: 'monthly', interval: 1, from: '2026-01-31', to: '2026-02-28' },
    { frequency: 'monthly', interval: 1, from: '2026-12-15', to: '2027-01-15' },
    { frequency: 'everyNDays', interval: 3, from: '2026-03-01', to: '2026-03-04' },
  ];

  for (const item of cases) {
    it(`advances ${item.frequency}(${item.interval}) from ${item.from} to ${item.to}`, () => {
      expect(
        advanceRecurrenceDate(item.from, { frequency: item.frequency, interval: item.interval }),
      ).toBe(item.to);
    });
  }

  it('completing a 重复待办 records the completion, advances dueDate and keeps it incomplete', async () => {
    const clock = new FakeClock(100_000);
    const core = await makeCore(new MemoryStorage(), clock);
    const reminderAt = dueDateTimeMs('2026-01-05', '09:00');
    const todo = await add(core, '每日站会', {
      dueDate: '2026-01-05',
      dueTime: '09:00',
      reminderAt,
      recurrence: { frequency: 'daily', interval: 1 },
    });

    const result = await core.toggleComplete(todo.id, 200_000);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.recurred).toBe(true);
    expect(result.todo).toMatchObject({
      completed: false,
      completedAt: null,
      dueDate: '2026-01-06',
      dueTime: '09:00',
      reminderAt: dueDateTimeMs('2026-01-06', '09:00'),
      reminderFired: false,
    });
    expect(core.getState().completions).toEqual([
      expect.objectContaining({ todoId: todo.id, completedAt: 200_000 }),
    ]);
  });

  it('toggles completion records for normal todos and keeps completion history', async () => {
    const core = await makeCore();
    const todo = await add(core, '普通');
    await core.toggleComplete(todo.id, 5_000);
    expect(core.getState().completions).toHaveLength(1);

    await core.toggleComplete(todo.id, 6_000);
    expect(core.getState().completions).toHaveLength(0);
    expect(core.getTodos()[0].completed).toBe(false);
  });
});

describe('拖拽排序', () => {
  it('reorders siblings before or after a target and renumbers the group', async () => {
    const core = await makeCore();
    const a = await add(core, 'A');
    const b = await add(core, 'B');
    const c = await add(core, 'C');

    await core.reorderTodo(c.id, a.id, 'before');
    expect(core.getTodos().map((t) => t.text)).toEqual(['C', 'A', 'B']);
    expect(core.getTodos().map((t) => t.order)).toEqual([0, 1, 2]);

    await core.reorderTodo(c.id, b.id, 'after');
    expect(core.getTodos().map((t) => t.text)).toEqual(['A', 'B', 'C']);
    expect(core.getTodos().map((t) => t.order)).toEqual([0, 1, 2]);
  });

  it('rejects reordering across different parents or projects', async () => {
    const core = await makeCore();
    const project = await core.addProject('P');
    if (!project.ok) {
      return;
    }
    const inboxTodo = await add(core, '收集箱');
    const projectTodo = await add(core, '项目', { projectId: project.project.id });
    const child = await add(core, '子');
    await core.indent(child.id);

    expect(await core.reorderTodo(inboxTodo.id, projectTodo.id, 'after')).toEqual({
      ok: false,
      error: 'INVALID_REORDER_TARGET',
    });
    expect(await core.reorderTodo(inboxTodo.id, child.id, 'after')).toEqual({
      ok: false,
      error: 'INVALID_REORDER_TARGET',
    });
    expect(await core.reorderTodo(inboxTodo.id, 'missing', 'after')).toEqual({
      ok: false,
      error: 'TODO_NOT_FOUND',
    });
  });
});

describe('提醒', () => {
  it('collects due reminders once and persists the fired flag', async () => {
    const core = await makeCore();
    const project = await core.addProject('P');
    if (!project.ok) {
      return;
    }
    const due = await add(core, '该提醒了', {
      dueDate: '2026-01-05',
      reminderAt: 1_000,
    });
    await add(core, '以后再提醒', { dueDate: '2026-01-06', reminderAt: 50_000 });
    const completed = await add(core, '已完成不提醒', {
      dueDate: '2026-01-05',
      reminderAt: 1_000,
    });
    await core.toggleComplete(completed.id, 2_000);

    const first = await core.collectDueReminders(10_000);
    expect(first.ok && first.reminders.map((t) => t.id)).toEqual([due.id]);
    expect(core.getTodos().find((t) => t.id === due.id)?.reminderFired).toBe(true);

    const second = await core.collectDueReminders(10_000);
    expect(second).toEqual({ ok: true, reminders: [] });
  });

  it('resets reminderFired when the due date or reminder changes', async () => {
    const core = await makeCore();
    const todo = await add(core, '提醒', { dueDate: '2026-01-05', reminderAt: 1_000 });
    await core.collectDueReminders(2_000);
    expect(core.getTodos()[0].reminderFired).toBe(true);

    await core.updateTodo(todo.id, { reminderAt: 5_000 });

    expect(core.getTodos()[0].reminderFired).toBe(false);
  });
});

describe('专注记录', () => {
  it('records a session when a focus timer ends and when a countdown finishes', async () => {
    const clock = new FakeClock(10_000);
    const core = await makeCore(new MemoryStorage(), clock);
    const todo = await add(core, '专注', {});
    // addTodo used clock 10_000; give it 25 minutes via wheel steps.
    for (let i = 0; i < 4; i += 1) {
      await core.adjustTodoFocusMinutes(todo.id, 1);
    }

    await core.startFocus(todo.id);
    clock.advance(60_000);
    await core.pauseFocus();
    clock.advance(30_000);
    await core.resumeFocus();
    clock.advance(120_000);
    await core.endFocus();

    expect(core.getState().focusSessions).toHaveLength(1);
    expect(core.getState().focusSessions[0]).toMatchObject({
      todoId: todo.id,
      text: '专注',
      startedAt: 10_000,
      endedAt: 220_000,
      elapsedMs: 180_000,
      plannedMinutes: 25,
    });
  });

  it('caps a finished countdown session at its target and records the replaced timer', async () => {
    const clock = new FakeClock(1_000);
    const core = await makeCore(new MemoryStorage(), clock);
    const first = await add(core, '第一个');
    const second = await add(core, '第二个');

    await core.startFocus(first.id);
    clock.advance(5 * 60_000 + 9_999);
    expect(await core.checkFocusTimer()).toMatchObject({ ok: true, status: 'finished' });
    expect(core.getState().focusSessions[0]).toMatchObject({
      todoId: first.id,
      elapsedMs: 300_000,
      plannedMinutes: 5,
    });

    await core.startFocus(second.id);
    clock.advance(2 * 60_000);
    const replaced = await core.startFocus(first.id, { replace: true });
    expect(replaced.ok).toBe(true);
    expect(core.getState().focusSessions).toHaveLength(2);
    expect(core.getState().focusSessions[1]).toMatchObject({
      todoId: second.id,
      elapsedMs: 120_000,
    });
  });

  it('records a session for a countdown that elapsed while the app was closed', async () => {
    const storage = new MemoryStorage();
    const clock = new FakeClock(1_000);
    const core = await makeCore(storage, clock);
    const todo = await add(core, '离线专注');
    await core.startFocus(todo.id);

    const restarted = await makeCore(new MemoryStorage(storage.snapshot()), new FakeClock(400_000));

    expect(restarted.getState().focusSessions).toHaveLength(1);
    expect(restarted.getState().focusSessions[0]).toMatchObject({
      todoId: todo.id,
      elapsedMs: 300_000,
    });
  });
});

describe('设置、导入导出', () => {
  it('updates settings and validates values', async () => {
    const core = await makeCore();
    const result = await core.updateSettings({ language: 'en', theme: 'dark', minimizeToTray: false });
    expect(result.ok).toBe(true);
    expect(core.getSettings()).toEqual({ language: 'en', theme: 'dark', minimizeToTray: false });
    expect(await core.updateSettings({ theme: 'neon' as never })).toEqual({
      ok: false,
      error: 'INVALID_SETTING',
    });
  });

  it('exports and re-imports the whole state', async () => {
    const core = await makeCore();
    const project = await core.addProject('P');
    if (!project.ok) {
      return;
    }
    await add(core, '导出我', { projectId: project.project.id, priority: 'high' });
    const exported = core.exportState();

    const fresh = await makeCore();
    expect(await fresh.importState(exported)).toEqual({ ok: true });
    expect(fresh.getState()).toEqual(core.getState());
    expect(await fresh.importState('{bad')).toEqual({ ok: false, error: 'INVALID_IMPORT_DATA' });
    expect(fresh.getState()).toEqual(core.getState());
  });

  it('imports a schema v1 export by migrating it', async () => {
    const core = await makeCore();
    const v1 = JSON.stringify({
      schemaVersion: 1,
      todos: [],
      inputFocusMinutes: 5,
      focusTimer: null,
    });
    expect(await core.importState(v1)).toEqual({ ok: true });
    expect(core.getState().schemaVersion).toBe(2);
  });
});

describe('日期工具', () => {
  it('validates date and time keys', () => {
    expect(isValidDateKey('2026-02-28')).toBe(true);
    expect(isValidDateKey('2026-02-29')).toBe(false);
    expect(isValidDateKey('2024-02-29')).toBe(true);
    expect(isValidDateKey('2026-13-01')).toBe(false);
    expect(isValidTimeKey('23:59')).toBe(true);
    expect(isValidTimeKey('24:00')).toBe(false);
    expect(isValidTimeKey('9:00')).toBe(false);
  });

  it('adds months with end-of-month clamping and builds Monday-first grids', () => {
    expect(addMonthsToKey('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsToKey('2026-03-31', -1)).toBe('2026-02-28');
    expect(startOfWeekKey('2026-01-01')).toBe('2025-12-29');
    const grid = monthGridKeys('2026-01');
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe('2025-12-29');
    expect(grid[3]).toBe('2026-01-01');
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('computes reminder timestamps with a 09:00 default', () => {
    expect(dueDateTimeMs('2026-01-05', null)).toBe(new Date(2026, 0, 5, 9, 0).getTime());
    expect(dueDateTimeMs('2026-01-05', '14:30')).toBe(new Date(2026, 0, 5, 14, 30).getTime());
  });
});

describe('Todo snapshot isolation', () => {
  it('returns copies so callers cannot mutate internal todos', async () => {
    const core = await makeCore();
    const todo: Todo = await add(core, 'x', { tagIds: [] });
    const returned = core.getTodos()[0];
    returned.tagIds.push('hacked');
    expect(core.getTodos()[0].tagIds).toEqual([]);
    expect(todo.tagIds).toEqual([]);
  });
});
