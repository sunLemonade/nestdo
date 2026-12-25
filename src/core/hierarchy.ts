import { MAX_TODO_LEVEL } from './constants';
import type { Todo } from './types';

export type IndentBlockReason = 'NO_PREVIOUS_SIBLING' | 'MAX_LEVEL_REACHED';

export interface TodoHierarchyState {
  level: number;
  canIndent: boolean;
  canOutdent: boolean;
  /** 缩进被阻止的原因；可缩进时为 null。 */
  indentBlockedBy: IndentBlockReason | null;
}

export type IndentCheck =
  | { ok: true; newParent: Todo }
  | { ok: false; reason: IndentBlockReason };

export function compareSiblings(a: Todo, b: Todo): number {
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
export function compareByOrder(a: Todo, b: Todo): number {
  if (a.order !== b.order) {
    return a.order - b.order;
  }
  return a.id.localeCompare(b.id);
}

export function buildTodoById(todos: readonly Todo[]): Map<string, Todo> {
  return new Map(todos.map((todo) => [todo.id, todo]));
}

/** 层级 derives from the parent chain: 顶层待办 is 1, each parent adds one. */
export function deriveLevel(byId: ReadonlyMap<string, Todo>, id: string): number | null {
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
export function maxDescendantDepth(todos: readonly Todo[], id: string): number {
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

interface HierarchyIndex {
  siblingsByParent: Map<string | null, Todo[]>;
  positionById: Map<string, number>;
  levelById: Map<string, number>;
  maxDescendantDepthById: Map<string, number>;
}

function buildHierarchyIndex(todos: readonly Todo[]): HierarchyIndex {
  const byId = buildTodoById(todos);
  const siblingsByParent = new Map<string | null, Todo[]>();
  for (const todo of todos) {
    const siblings = siblingsByParent.get(todo.parentId);
    if (siblings) {
      siblings.push(todo);
    } else {
      siblingsByParent.set(todo.parentId, [todo]);
    }
  }
  const positionById = new Map<string, number>();
  for (const siblings of siblingsByParent.values()) {
    siblings.sort(compareByOrder);
    siblings.forEach((todo, position) => positionById.set(todo.id, position));
  }
  const levelById = new Map<string, number>();
  const maxDescendantDepthById = new Map<string, number>();
  for (const todo of todos) {
    levelById.set(todo.id, deriveLevel(byId, todo.id) ?? 1);
    maxDescendantDepthById.set(todo.id, maxDescendantDepth(todos, todo.id));
  }
  return { siblingsByParent, positionById, levelById, maxDescendantDepthById };
}

function checkIndentWithIndex(index: HierarchyIndex, todo: Todo): IndentCheck {
  const position = index.positionById.get(todo.id);
  if (position === undefined || position <= 0) {
    return { ok: false, reason: 'NO_PREVIOUS_SIBLING' };
  }
  const newParent = index.siblingsByParent.get(todo.parentId)?.[position - 1];
  if (newParent === undefined) {
    return { ok: false, reason: 'NO_PREVIOUS_SIBLING' };
  }
  const newLevel = (index.levelById.get(newParent.id) ?? 1) + 1;
  const deepestLevel = newLevel + (index.maxDescendantDepthById.get(todo.id) ?? 0);
  if (deepestLevel > MAX_TODO_LEVEL) {
    return { ok: false, reason: 'MAX_LEVEL_REACHED' };
  }
  return { ok: true, newParent };
}

/** Decides whether `todo` can indent under its immediately preceding 同级 sibling by order. */
export function checkIndent(todos: readonly Todo[], todo: Todo): IndentCheck {
  return checkIndentWithIndex(buildHierarchyIndex(todos), todo);
}

/** 层级 and indent/outdent availability for every 待办 keyed by id. */
export function computeHierarchyStates(
  todos: readonly Todo[],
): Record<string, TodoHierarchyState> {
  const index = buildHierarchyIndex(todos);
  const states: Record<string, TodoHierarchyState> = {};
  for (const todo of todos) {
    const level = index.levelById.get(todo.id) ?? 1;
    const indent = checkIndentWithIndex(index, todo);
    states[todo.id] = {
      level,
      canIndent: indent.ok,
      canOutdent: level > 1,
      indentBlockedBy: indent.ok ? null : indent.reason,
    };
  }
  return states;
}

/**
 * Validates a persisted forest: unique ids, parent references that exist,
 * no parent/child cycles, and every 层级 within MAX_TODO_LEVEL.
 */
export function validateTodoHierarchy(todos: readonly Todo[]): boolean {
  const byId = new Map<string, Todo>();
  for (const todo of todos) {
    if (byId.has(todo.id)) {
      return false;
    }
    byId.set(todo.id, todo);
  }
  for (const todo of todos) {
    if (todo.parentId === null) {
      continue;
    }
    if (todo.parentId === todo.id || !byId.has(todo.parentId)) {
      return false;
    }
    let level = 1;
    let current: Todo = todo;
    const visited = new Set<string>();
    while (current.parentId !== null) {
      if (visited.has(current.id)) {
        return false;
      }
      visited.add(current.id);
      const parent = byId.get(current.parentId);
      if (parent === undefined) {
        return false;
      }
      current = parent;
      level += 1;
      if (level > MAX_TODO_LEVEL) {
        return false;
      }
    }
  }
  return true;
}
