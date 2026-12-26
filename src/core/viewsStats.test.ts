import { describe, expect, it } from 'vitest';
import { createInitialState } from './codec';
import { addDaysToKey, dateKeyFromMs } from './dates';
import { computeStats } from './stats';
import type { AppState, Todo } from './types';
import { selectSidebarCounts, selectVisibleTodos, viewKey } from './views';

const TODAY = '2026-03-10';

function todo(overrides: Partial<Todo> & Pick<Todo, 'id' | 'text'>): Todo {
  return {
    parentId: null,
    projectId: null,
    order: 0,
    completed: false,
    completedAt: null,
    focusMinutes: 5,
    note: '',
    priority: 'none',
    dueDate: null,
    dueTime: null,
    reminderAt: null,
    reminderFired: false,
    tagIds: [],
    recurrence: null,
    ...overrides,
  };
}

function makeState(overrides: Partial<AppState>): AppState {
  return { ...createInitialState(), ...overrides };
}

describe('selectVisibleTodos', () => {
  it('filters inbox, project and tag views', () => {
    const state = makeState({
      projects: [{ id: 'p1', name: '工作', color: '#000', order: 0, createdAt: 1 }],
      tags: [{ id: 'g1', name: '紧急', color: '#000', createdAt: 1 }],
      todos: [
        todo({ id: 'a', text: '收集箱的事', order: 0 }),
        todo({ id: 'b', text: '项目的事', projectId: 'p1', order: 0 }),
        todo({ id: 'c', text: '带标签', tagIds: ['g1'], order: 1 }),
      ],
    });

    const inbox = selectVisibleTodos(state, { kind: 'inbox' }, { today: TODAY });
    expect(inbox.map((v) => v.todo.text)).toEqual(['收集箱的事', '带标签']);

    const project = selectVisibleTodos(state, { kind: 'project', projectId: 'p1' }, { today: TODAY });
    expect(project.map((v) => v.todo.text)).toEqual(['项目的事']);

    const tag = selectVisibleTodos(state, { kind: 'tag', tagId: 'g1' }, { today: TODAY });
    expect(tag.map((v) => v.todo.text)).toEqual(['带标签']);
  });

  it('builds today from overdue and today-due incomplete todos plus today completions', () => {
    const todayStart = new Date(2026, 2, 10, 12, 0).getTime();
    const state = makeState({
      todos: [
        todo({ id: 'overdue', text: '逾期', dueDate: '2026-03-08', order: 0 }),
        todo({ id: 'dueToday', text: '今天到期', dueDate: TODAY, order: 1 }),
        todo({ id: 'future', text: '以后', dueDate: '2026-03-12', order: 2 }),
        todo({ id: 'noDue', text: '无日期', order: 3 }),
        todo({
          id: 'doneToday',
          text: '今天做完',
          dueDate: '2026-03-09',
          completed: true,
          completedAt: todayStart,
          order: 4,
        }),
        todo({
          id: 'doneEarlier',
          text: '昨天做完',
          dueDate: '2026-03-09',
          completed: true,
          completedAt: new Date(2026, 2, 9, 12, 0).getTime(),
          order: 5,
        }),
      ],
    });

    const today = selectVisibleTodos(state, { kind: 'today' }, { today: TODAY });
    expect(today.map((v) => v.todo.id)).toEqual(['overdue', 'dueToday', 'doneToday']);
  });

  it('sorts today and upcoming by due date, priority, and completed state', () => {
    const state = makeState({
      todos: [
        todo({ id: 'low', text: '低', dueDate: TODAY, priority: 'low', order: 0 }),
        todo({ id: 'high', text: '高', dueDate: TODAY, priority: 'high', order: 1 }),
        todo({ id: 'overdue', text: '逾期', dueDate: '2026-03-01', order: 2 }),
        todo({
          id: 'done',
          text: '已完成',
          dueDate: TODAY,
          completed: true,
          completedAt: new Date(2026, 2, 10, 8, 0).getTime(),
          order: 3,
        }),
      ],
    });
    const today = selectVisibleTodos(state, { kind: 'today' }, { today: TODAY });
    expect(today.map((v) => v.todo.id)).toEqual(['overdue', 'high', 'low', 'done']);

    const upcomingState = makeState({
      todos: [
        todo({ id: 'later', text: '晚', dueDate: '2026-03-15', order: 0 }),
        todo({ id: 'sooner', text: '早', dueDate: '2026-03-11', order: 1 }),
        todo({ id: 'done', text: '完成', dueDate: '2026-03-11', completed: true, completedAt: 1, order: 2 }),
      ],
    });
    const upcoming = selectVisibleTodos(upcomingState, { kind: 'upcoming' }, { today: TODAY });
    expect(upcoming.map((v) => v.todo.id)).toEqual(['sooner', 'later']);
  });

  it('keeps tree depth for visible children and promotes children whose parent is filtered out', () => {
    const state = makeState({
      todos: [
        todo({ id: 'p', text: '父', dueDate: TODAY, order: 0 }),
        todo({ id: 'c', text: '子', parentId: 'p', dueDate: TODAY, order: 0 }),
        todo({ id: 'p2', text: '无日期父', order: 1 }),
        todo({ id: 'c2', text: '带日期子', parentId: 'p2', dueDate: TODAY, order: 1 }),
      ],
    });

    const today = selectVisibleTodos(state, { kind: 'today' }, { today: TODAY });
    expect(today.map((v) => [v.todo.id, v.depth])).toEqual([
      ['p', 1],
      ['c', 2],
      ['c2', 1],
    ]);

    const inbox = selectVisibleTodos(state, { kind: 'inbox' }, { today: TODAY });
    expect(inbox.map((v) => [v.todo.id, v.depth])).toEqual([
      ['p', 1],
      ['c', 2],
      ['p2', 1],
      ['c2', 2],
    ]);
  });

  it('searches text and note, and can search across all views', () => {
    const state = makeState({
      todos: [
        todo({ id: 'a', text: '写周报', note: '', order: 0 }),
        todo({ id: 'b', text: '买菜', note: '记得买牛奶', order: 1 }),
      ],
    });
    const inInbox = selectVisibleTodos(state, { kind: 'inbox' }, { today: TODAY, search: '牛奶' });
    expect(inInbox.map((v) => v.todo.id)).toEqual(['b']);

    const projectSearch = selectVisibleTodos(
      state,
      { kind: 'project', projectId: 'missing' },
      { today: TODAY, search: '周报', searchAll: true },
    );
    expect(projectSearch.map((v) => v.todo.id)).toEqual(['a']);
  });

  it('returns no todos for calendar and stats views and keys views uniquely', () => {
    const state = makeState({ todos: [todo({ id: 'a', text: 'a' })] });
    expect(selectVisibleTodos(state, { kind: 'calendar' }, { today: TODAY })).toEqual([]);
    expect(selectVisibleTodos(state, { kind: 'stats' }, { today: TODAY })).toEqual([]);
    expect(viewKey({ kind: 'project', projectId: 'p' })).toBe('project:p');
    expect(viewKey({ kind: 'tag', tagId: 't' })).toBe('tag:t');
    expect(viewKey({ kind: 'today' })).toBe('today');
  });
});

describe('selectSidebarCounts', () => {
  it('counts incomplete todos per smart list, project and tag', () => {
    const state = makeState({
      projects: [{ id: 'p1', name: '工作', color: '#000', order: 0, createdAt: 1 }],
      tags: [{ id: 'g1', name: '紧急', color: '#000', createdAt: 1 }],
      todos: [
        todo({ id: 'a', text: 'a', dueDate: '2026-03-01', tagIds: ['g1'], order: 0 }),
        todo({ id: 'b', text: 'b', projectId: 'p1', dueDate: TODAY, order: 1 }),
        todo({ id: 'c', text: 'c', projectId: 'p1', dueDate: '2026-03-12', tagIds: ['g1'], order: 2 }),
        todo({ id: 'd', text: 'd', completed: true, completedAt: 1, dueDate: TODAY, projectId: 'p1', order: 3 }),
      ],
    });

    const counts = selectSidebarCounts(state, TODAY);
    expect(counts.inbox).toBe(1);
    expect(counts.today).toBe(2);
    expect(counts.upcoming).toBe(1);
    expect(counts.projects).toEqual({ p1: 2 });
    expect(counts.tags).toEqual({ g1: 2 });
  });
});

describe('computeStats', () => {
  it('buckets completions and focus sessions by local day and computes totals and streak', () => {
    const now = new Date(2026, 2, 10, 12, 0).getTime();
    const yesterday = new Date(2026, 2, 9, 12, 0).getTime();
    const twoDaysAgo = new Date(2026, 2, 8, 12, 0).getTime();
    const old = new Date(2026, 0, 1, 12, 0).getTime();
    const state = makeState({
      completions: [
        { id: 'c1', todoId: 'a', completedAt: now },
        { id: 'c2', todoId: 'b', completedAt: now },
        { id: 'c3', todoId: 'c', completedAt: yesterday },
        { id: 'c4', todoId: 'd', completedAt: old },
      ],
      focusSessions: [
        { id: 'f1', todoId: 'a', text: 'a', startedAt: now - 600_000, endedAt: now, elapsedMs: 600_000, plannedMinutes: 10 },
        { id: 'f2', todoId: 'c', text: 'c', startedAt: twoDaysAgo, endedAt: twoDaysAgo + 60_000, elapsedMs: 60_000, plannedMinutes: 5 },
      ],
    });

    const stats = computeStats(state, now, 14);

    expect(stats.days).toHaveLength(14);
    expect(stats.days[stats.days.length - 1]).toEqual({
      date: '2026-03-10',
      completed: 2,
      focusMs: 600_000,
    });
    expect(stats.days.find((day) => day.date === '2026-03-08')?.focusMs).toBe(60_000);
    expect(stats.days.find((day) => day.date === '2026-03-09')?.completed).toBe(1);
    expect(stats.todayCompleted).toBe(2);
    expect(stats.todayFocusMs).toBe(600_000);
    expect(stats.weekCompleted).toBe(3);
    expect(stats.weekFocusMs).toBe(660_000);
    expect(stats.totalCompleted).toBe(4);
    expect(stats.totalFocusMs).toBe(660_000);
    // Active on 03-10, 03-09, 03-08 then a gap on 03-07.
    expect(stats.streakDays).toBe(3);
  });

  it('counts a streak ending yesterday when today has no activity yet', () => {
    const now = new Date(2026, 2, 10, 8, 0).getTime();
    const yesterday = new Date(2026, 2, 9, 8, 0).getTime();
    const state = makeState({
      completions: [{ id: 'c1', todoId: 'a', completedAt: yesterday }],
    });
    const stats = computeStats(state, now, 7);
    expect(stats.streakDays).toBe(1);
    expect(stats.todayCompleted).toBe(0);
  });

  it('maps timestamps to local date keys consistently with addDaysToKey', () => {
    const key = dateKeyFromMs(new Date(2026, 2, 10, 0, 0, 1).getTime());
    expect(key).toBe('2026-03-10');
    expect(addDaysToKey(key, -9)).toBe('2026-03-01');
  });
});
