import { useCallback, useEffect, useRef, useState } from 'react';
import type { TodoCore } from './core/todoCore';
import type { Language } from './i18n';
import { announceReminder } from './platform/focusAlerts';

const REMINDER_POLL_MS = 15_000;
const REMINDER_NOTICE_DURATION_MS = 8000;

export interface ReminderSession {
  reminderTexts: string[] | null;
  dismissReminder: () => void;
}

/** Polls TodoCore for due 待办 reminders, announces them and marks them fired. */
export function useReminders(
  core: TodoCore,
  lang: Language,
  onStateChanged: () => void,
): ReminderSession {
  const [reminderTexts, setReminderTexts] = useState<string[] | null>(null);
  const langRef = useRef(lang);
  langRef.current = lang;

  const dismissReminder = useCallback(() => setReminderTexts(null), []);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const result = await core.collectDueReminders();
        if (cancelled || !result.ok || result.reminders.length === 0) {
          return;
        }
        for (const todo of result.reminders) {
          announceReminder(todo.text, langRef.current);
        }
        setReminderTexts(result.reminders.map((todo) => todo.text));
        onStateChanged();
      } catch (error) {
        console.error('Failed to check due reminders', error);
      }
    };
    void check();
    const intervalId = window.setInterval(() => {
      void check();
    }, REMINDER_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [core, onStateChanged]);

  useEffect(() => {
    if (reminderTexts === null) {
      return;
    }
    const timeoutId = window.setTimeout(() => setReminderTexts(null), REMINDER_NOTICE_DURATION_MS);
    return () => window.clearTimeout(timeoutId);
  }, [reminderTexts]);

  return { reminderTexts, dismissReminder };
}
