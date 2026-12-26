import { dateKeyFromMs } from './dates';
import { compareByOrder, compareSiblings } from './hierarchy';
import type { AppState, Priority, Todo } from './types';

export type View =
  | { kind: 'inbox' }
  | { kind: 'today' }
  | { kind: 'upcoming' }
  | { kind: 'all' }
  | { kind: 'calendar' }
  | { kind: 'stats' }
  | { kind: 'project'; projectId: string }
  | { kind: 'tag'; tagId: string };

export type ViewKind = View['kind'];

export function viewKey(view: View): string {
  switch (view.kind) {
    case 'project':
      return `project:${view.projectId}`;
    case 'tag':
      return `tag:${view.tagId}`;
    default:
      return view.kind;
  }
}

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2, none: 3 };

export interface VisibleTodo {
  todo: Todo;
  /** Display depth inside the current view: 1 for a root, 2 for its 子待办, etc. */
  depth: number;
}

function matchesView(todo: Todo, view: View, today: string): boolean {
  switch (view.kind) {
    case 'inbox':
      return todo.projectId === null;
    case 'all':
      return true;
    case 'project':
      return todo.projectId === view.projectId;
    case 'tag':
      return todo.tagIds.includes(view.tagId);
    case 'today':
      if (todo.completed) {
        return todo.completedAt !== null && dateKeyFromMs(todo.completedAt) === today;
      }
      return todo.dueDate !== null && todo.dueDate <= today;
    case 'upcoming':
      return !todo.completed && todo.dueDate !== null && todo.dueDate > today;
    case 'calendar':
    case 'stats':
      return false;
  }
}

function compareSmart(a: Todo, b: Todo): number {
  if (a.completed !== b.completed) {
    return a.completed ? 1 : -1;
  }
  if (a.completed && b.completed) {
    const diff = (b.completedAt ?? 0) - (a.completedAt ?? 0);
    return diff !== 0 ? diff : compareByOrder(a, b);
  }
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) {
      return 1;
    }
    if (b.dueDate === null) {
      return -1;
    }
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  const priorityDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (priorityDiff !== 0) {
    return priorityDiff;
  }
  return compareByOrder(a, b);
}

function matchesSearch(todo: Todo, query: string): boolean {
  if (query.length === 0) {
    return true;
  }
  return (
    todo.text.toLowerCase().includes(query) || todo.note.toLowerCase().includes(query)
  );
}

export interface SelectOptions {
  /** Local date key of today. */
  today: string;
  search?: string;
  /** When true, search applies across every 待办 instead of the current view. */
  searchAll?: boolean;
}

/**
 * Returns the 待办 visible in a view as a flattened tree with display depth.
 * Smart views (today / upcoming) sort by due date and priority; tree views keep
 * the 同级 ordering rule (already completed 待办 on top, most recent first).
 */
export function selectVisibleTodos(
  state: AppState,
  view: View,
  options: SelectOptions,
): VisibleTodo[] {
  if (view.kind === 'calendar' || view.kind === 'stats') {
    return [];
  }
  const query = (options.search ?? '').trim().toLowerCase();
  const searchAll = options.searchAll === true && query.length > 0;
  const smart = view.kind === 'today' || view.kind === 'upcoming';

  const filtered = state.todos.filter((todo) => {
    const inView = searchAll ? true : matchesView(todo, view, options.today);
    return inView && matchesSearch(todo, query);
  });
  const visibleIds = new Set(filtered.map((todo) => todo.id));
  const childrenByParent = new Map<string, Todo[]>();
  const roots: Todo[] = [];
  for (const todo of filtered) {
    if (todo.parentId !== null && visibleIds.has(todo.parentId) && todo.parentId !== todo.id) {
      const children = childrenByParent.get(todo.parentId);
      if (children) {
        children.push(todo);
      } else {
        childrenByParent.set(todo.parentId, [todo]);
      }
    } else {
      roots.push(todo);
    }
  }
  const comparator = smart ? compareSmart : compareSiblings;
  roots.sort(comparator);
  for (const children of childrenByParent.values()) {
    children.sort(comparator);
  }

  const result: VisibleTodo[] = [];
  const visited = new Set<string>();
  const visit = (todo: Todo, depth: number) => {
    if (visited.has(todo.id)) {
      return;
    }
    visited.add(todo.id);
    result.push({ todo, depth });
    for (const child of childrenByParent.get(todo.id) ?? []) {
      visit(child, depth + 1);
    }
  };
  for (const root of roots) {
    visit(root, 1);
  }
  return result;
}

export interface SidebarCounts {
  inbox: number;
  today: number;
  upcoming: number;
  projects: Record<string, number>;
  tags: Record<string, number>;
}

/** Incomplete counts shown next to sidebar items. */
export function selectSidebarCounts(state: AppState, today: string): SidebarCounts {
  const counts: SidebarCounts = { inbox: 0, today: 0, upcoming: 0, projects: {}, tags: {} };
  for (const todo of state.todos) {
    if (todo.completed) {
      continue;
    }
    if (todo.projectId === null) {
      counts.inbox += 1;
    } else {
      counts.projects[todo.projectId] = (counts.projects[todo.projectId] ?? 0) + 1;
    }
    if (todo.dueDate !== null) {
      if (todo.dueDate <= today) {
        counts.today += 1;
      } else {
        counts.upcoming += 1;
      }
    }
    for (const tagId of todo.tagIds) {
      counts.tags[tagId] = (counts.tags[tagId] ?? 0) + 1;
    }
  }
  return counts;
}
