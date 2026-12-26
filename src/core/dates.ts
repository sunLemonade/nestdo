import { DEFAULT_REMINDER_TIME, MAX_RECURRENCE_INTERVAL } from './constants';
import type { RecurrenceRule } from './types';

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_KEY_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0');
}

/** Local `YYYY-MM-DD` key for a Date. */
export function formatDateKey(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`;
}

/** Local date key for an epoch-ms timestamp. */
export function dateKeyFromMs(ms: number): string {
  return formatDateKey(new Date(ms));
}

/** Local `YYYY-MM` month key. */
export function monthKeyFromDateKey(dateKey: string): string {
  return dateKey.slice(0, 7);
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const match = DATE_KEY_PATTERN.exec(value);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }
  return day <= daysInMonth(year, month);
}

export function isValidTimeKey(value: unknown): value is string {
  return typeof value === 'string' && TIME_KEY_PATTERN.test(value);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** Local midnight Date for a valid date key. */
export function parseDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** Current local date key. */
export function todayKey(now: number): string {
  return dateKeyFromMs(now);
}

/** Adds calendar days to a date key, staying in local time. */
export function addDaysToKey(dateKey: string, days: number): string {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() + days);
  return formatDateKey(date);
}

/** Calendar-day difference `to - from` (positive when `to` is later). */
export function diffDays(fromKey: string, toKey: string): number {
  const from = parseDateKey(fromKey);
  const to = parseDateKey(toKey);
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

/** Adds months to a date key, clamping to the last day of the target month. */
export function addMonthsToKey(dateKey: string, months: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const targetIndex = month - 1 + months;
  const targetYear = year + Math.floor(targetIndex / 12);
  const targetMonth = ((targetIndex % 12) + 12) % 12 + 1;
  const clampedDay = Math.min(day, daysInMonth(targetYear, targetMonth));
  return `${pad(targetYear, 4)}-${pad(targetMonth, 2)}-${pad(clampedDay, 2)}`;
}

/** Weekday index for a date key: 0 = Sunday … 6 = Saturday. */
export function weekdayOfKey(dateKey: string): number {
  return parseDateKey(dateKey).getDay();
}

/** Epoch ms of `dateKey` at `timeKey` (defaults to 09:00 for all-day due dates). */
export function dueDateTimeMs(dateKey: string, timeKey: string | null): number {
  const [year, month, day] = dateKey.split('-').map(Number);
  const [hour, minute] = (timeKey ?? DEFAULT_REMINDER_TIME).split(':').map(Number);
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
}

/** Next date key for a 重复待办 after completing the occurrence dated `baseKey`. */
export function advanceRecurrenceDate(baseKey: string, rule: RecurrenceRule): string {
  switch (rule.frequency) {
    case 'daily':
      return addDaysToKey(baseKey, 1);
    case 'weekdays': {
      let next = addDaysToKey(baseKey, 1);
      while (weekdayOfKey(next) === 0 || weekdayOfKey(next) === 6) {
        next = addDaysToKey(next, 1);
      }
      return next;
    }
    case 'weekly':
      return addDaysToKey(baseKey, 7);
    case 'monthly':
      return addMonthsToKey(baseKey, 1);
    case 'everyNDays':
      return addDaysToKey(baseKey, Math.max(1, rule.interval));
  }
}

/** Monday-first week key containing `dateKey`. */
export function startOfWeekKey(dateKey: string): string {
  const weekday = weekdayOfKey(dateKey);
  const offset = weekday === 0 ? -6 : 1 - weekday;
  return addDaysToKey(dateKey, offset);
}

/** 42 date keys (6 Monday-first weeks) covering the month that contains `dateKey`. */
export function monthGridKeys(monthKey: string): string[] {
  const first = `${monthKey}-01`;
  const gridStart = startOfWeekKey(first);
  const keys: string[] = [];
  for (let index = 0; index < 42; index += 1) {
    keys.push(addDaysToKey(gridStart, index));
  }
  return keys;
}

/** Adds months to a `YYYY-MM` month key. */
export function addMonthsToMonthKey(monthKey: string, months: number): string {
  return addMonthsToKey(`${monthKey}-01`, months).slice(0, 7);
}

export function isValidRecurrenceRule(value: unknown): value is RecurrenceRule {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const { frequency, interval } = record;
  if (frequency !== 'daily' && frequency !== 'weekdays' && frequency !== 'weekly' && frequency !== 'monthly' && frequency !== 'everyNDays') {
    return false;
  }
  if (typeof interval !== 'number' || !Number.isInteger(interval)) {
    return false;
  }
  if (frequency === 'everyNDays') {
    return interval >= 1 && interval <= MAX_RECURRENCE_INTERVAL;
  }
  return interval === 1;
}
