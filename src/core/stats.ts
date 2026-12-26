import { addDaysToKey, dateKeyFromMs, todayKey } from './dates';
import type { AppState } from './types';

export interface DailyStat {
  date: string;
  completed: number;
  focusMs: number;
}

export interface StatsSummary {
  /** Chronological daily buckets ending today, each covering `windowDays` days. */
  days: DailyStat[];
  todayCompleted: number;
  todayFocusMs: number;
  weekCompleted: number;
  weekFocusMs: number;
  totalCompleted: number;
  totalFocusMs: number;
  /** Consecutive active days (a completion or a 专注计时) ending today or yesterday. */
  streakDays: number;
}

/** Aggregates completion and 专注记录 logs into daily buckets and totals. */
export function computeStats(state: AppState, now: number, windowDays = 84): StatsSummary {
  const today = todayKey(now);
  const start = addDaysToKey(today, -(windowDays - 1));
  const buckets = new Map<string, DailyStat>();
  for (let index = 0; index < windowDays; index += 1) {
    const date = addDaysToKey(start, index);
    buckets.set(date, { date, completed: 0, focusMs: 0 });
  }

  for (const record of state.completions) {
    const bucket = buckets.get(dateKeyFromMs(record.completedAt));
    if (bucket !== undefined) {
      bucket.completed += 1;
    }
  }
  for (const session of state.focusSessions) {
    const bucket = buckets.get(dateKeyFromMs(session.endedAt));
    if (bucket !== undefined) {
      bucket.focusMs += session.elapsedMs;
    }
  }

  const days = [...buckets.values()];
  const week = days.slice(-7);
  const todayStat = days[days.length - 1];
  const totalCompleted = state.completions.length;
  const totalFocusMs = state.focusSessions.reduce((sum, session) => sum + session.elapsedMs, 0);

  const activeDates = new Set<string>();
  for (const record of state.completions) {
    activeDates.add(dateKeyFromMs(record.completedAt));
  }
  for (const session of state.focusSessions) {
    if (session.elapsedMs > 0) {
      activeDates.add(dateKeyFromMs(session.endedAt));
    }
  }
  let cursor = activeDates.has(today) ? today : addDaysToKey(today, -1);
  let streakDays = 0;
  while (activeDates.has(cursor)) {
    streakDays += 1;
    cursor = addDaysToKey(cursor, -1);
  }

  return {
    days,
    todayCompleted: todayStat?.completed ?? 0,
    todayFocusMs: todayStat?.focusMs ?? 0,
    weekCompleted: week.reduce((sum, day) => sum + day.completed, 0),
    weekFocusMs: week.reduce((sum, day) => sum + day.focusMs, 0),
    totalCompleted,
    totalFocusMs,
    streakDays,
  };
}
