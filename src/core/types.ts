export type FocusMinutes = number;

export interface Todo {
  id: string;
  text: string;
  parentId: string | null;
  order: number;
  completed: boolean;
  completedAt: number | null;
  focusMinutes: FocusMinutes;
}

export interface FocusTimer {
  todoId: string;
  mode: 'countdown' | 'countup';
  targetMinutes: FocusMinutes;
  startedAt: number;
  pausedAt: number | null;
  pausedTotalMs: number;
}

export interface AppState {
  schemaVersion: 1;
  todos: Todo[];
  inputFocusMinutes: FocusMinutes;
  focusTimer: FocusTimer | null;
}
