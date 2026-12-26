import { diffDays, parseDateKey } from '../core/dates';
import { formatFocusTime, isCountupFocus, type FocusProgress } from '../core/todoCore';
import type { Priority, RecurrenceRule } from '../core/types';
import { createTranslator, type Language, type Translate } from './index';

const LOCALES: Record<Language, string> = { zh: 'zh-CN', en: 'en-US' };

export function fmtFocusMinutes(lang: Language, minutes: number): string {
  const t = createTranslator(lang);
  return isCountupFocus(minutes) ? t('focus.countup') : `${minutes} ${lang === 'zh' ? '分钟' : 'min'}`;
}

export interface FocusViewText {
  paused: boolean;
  isCountdown: boolean;
  modeText: string;
  timeCaption: string;
  timeShortLabel: string;
  timeText: string;
  todoText: string;
}

export function describeFocusView(lang: Language, progress: FocusProgress): FocusViewText {
  const t = createTranslator(lang);
  const paused = progress.timer.pausedAt !== null;
  const isCountdown = !isCountupFocus(progress.timer.targetMinutes);
  return {
    paused,
    isCountdown,
    modeText: isCountdown ? t('focus.countdown') : t('focus.countup'),
    timeCaption: isCountdown ? t('focus.remaining') : t('focus.elapsed'),
    timeShortLabel: isCountdown ? t('focus.shortRemaining') : t('focus.shortElapsed'),
    timeText: formatFocusTime(progress),
    todoText: progress.todo?.text ?? t('focus.deletedTodo'),
  };
}

export function formatDateTimeLong(lang: Language, dateKey: string): string {
  return new Intl.DateTimeFormat(LOCALES[lang], {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(parseDateKey(dateKey));
}

export function formatDateShort(lang: Language, dateKey: string, today?: string): string {
  if (today !== undefined) {
    const diff = diffDays(today, dateKey);
    const t = createTranslator(lang);
    if (diff === 0) {
      return t('due.today');
    }
    if (diff === 1) {
      return t('due.tomorrow');
    }
    if (diff === -1) {
      return t('due.yesterday');
    }
  }
  const sameYear =
    today === undefined || dateKey.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat(LOCALES[lang], {
    ...(sameYear ? {} : { year: 'numeric' }),
    month: 'short',
    day: 'numeric',
  }).format(parseDateKey(dateKey));
}

export interface DueLabel {
  text: string;
  overdue: boolean;
}

export function formatDueLabel(
  lang: Language,
  dueDate: string,
  dueTime: string | null,
  today: string,
): DueLabel {
  const base = formatDateShort(lang, dueDate, today);
  return {
    text: dueTime === null ? base : `${base} ${dueTime}`,
    overdue: dueDate < today,
  };
}

export function formatMonthTitle(lang: Language, monthKey: string): string {
  const date = parseDateKey(`${monthKey}-01`);
  return new Intl.DateTimeFormat(LOCALES[lang], { year: 'numeric', month: 'long' }).format(date);
}

export function formatDuration(lang: Language, ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  if (totalMinutes < 1) {
    return lang === 'zh' ? '不足 1 分钟' : '<1m';
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (lang === 'zh') {
    if (hours === 0) {
      return `${minutes} 分钟`;
    }
    return minutes === 0 ? `${hours} 小时` : `${hours} 小时 ${minutes} 分钟`;
  }
  if (hours === 0) {
    return `${minutes}m`;
  }
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

export function priorityLabel(t: Translate, priority: Priority): string {
  return t(`priority.${priority}`);
}

export function recurrenceLabel(t: Translate, rule: RecurrenceRule): string {
  if (rule.frequency === 'everyNDays') {
    return t('recurrence.everyNDays', { interval: rule.interval });
  }
  return t(`recurrence.${rule.frequency}`);
}
