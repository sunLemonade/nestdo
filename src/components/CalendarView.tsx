import { useMemo, useState } from 'react';
import {
  addMonthsToMonthKey,
  monthGridKeys,
  monthKeyFromDateKey,
  weekdayOfKey,
} from '../core/dates';
import type { Todo } from '../core/types';
import { useI18n } from '../i18n';
import { formatDateTimeLong, formatMonthTitle, priorityLabel } from '../i18n/format';
import { Icon } from './Icon';

const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

interface CalendarViewProps {
  todos: Todo[];
  today: string;
  onEdit: (todo: Todo) => void;
  onToggleComplete: (id: string) => void;
}

function sortDayTasks(a: Todo, b: Todo): number {
  if (a.completed !== b.completed) {
    return a.completed ? 1 : -1;
  }
  const aTime = a.dueTime ?? '';
  const bTime = b.dueTime ?? '';
  if (aTime !== bTime) {
    return aTime < bTime ? -1 : 1;
  }
  return a.order - b.order;
}

export function CalendarView({ todos, today, onEdit, onToggleComplete }: CalendarViewProps) {
  const { lang, t } = useI18n();
  const [monthKey, setMonthKey] = useState(() => monthKeyFromDateKey(today));
  const [selectedDate, setSelectedDate] = useState(today);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, Todo[]>();
    for (const todo of todos) {
      if (todo.dueDate === null) {
        continue;
      }
      const list = map.get(todo.dueDate);
      if (list) {
        list.push(todo);
      } else {
        map.set(todo.dueDate, [todo]);
      }
    }
    for (const list of map.values()) {
      list.sort(sortDayTasks);
    }
    return map;
  }, [todos]);

  const gridKeys = useMemo(() => monthGridKeys(monthKey), [monthKey]);
  const selectedTasks = tasksByDate.get(selectedDate) ?? [];

  const shiftMonth = (delta: number) => {
    const nextMonth = addMonthsToMonthKey(monthKey, delta);
    setMonthKey(nextMonth);
    if (!selectedDate.startsWith(nextMonth)) {
      setSelectedDate(`${nextMonth}-01`);
    }
  };

  const goToday = () => {
    setMonthKey(monthKeyFromDateKey(today));
    setSelectedDate(today);
  };

  const selectDay = (dateKey: string) => {
    setSelectedDate(dateKey);
    if (!dateKey.startsWith(monthKey)) {
      setMonthKey(monthKeyFromDateKey(dateKey));
    }
  };

  return (
    <div className="calendar">
      <div className="calendar-header">
        <div className="calendar-nav">
          <button
            type="button"
            className="header-icon-button"
            onClick={() => shiftMonth(-1)}
            title={t('calendar.prevMonth')}
            aria-label={t('calendar.prevMonth')}
          >
            <Icon name="chevronLeft" size={18} />
          </button>
          <h2 className="calendar-month-title">{formatMonthTitle(lang, monthKey)}</h2>
          <button
            type="button"
            className="header-icon-button"
            onClick={() => shiftMonth(1)}
            title={t('calendar.nextMonth')}
            aria-label={t('calendar.nextMonth')}
          >
            <Icon name="chevronRight" size={18} />
          </button>
        </div>
        <button type="button" className="calendar-today-button" onClick={goToday}>
          {t('calendar.today')}
        </button>
      </div>

      <div className="calendar-grid" role="grid">
        {WEEKDAY_ORDER.map((weekday) => (
          <div key={weekday} className="calendar-weekday" role="columnheader">
            {t(`calendar.weekday.${weekday}`)}
          </div>
        ))}
        {gridKeys.map((dateKey) => {
          const tasks = tasksByDate.get(dateKey) ?? [];
          const inMonth = dateKey.startsWith(monthKey);
          const isToday = dateKey === today;
          const isSelected = dateKey === selectedDate;
          const preview = tasks.slice(0, 2);
          const classes = [
            'calendar-cell',
            inMonth ? '' : 'calendar-cell--outside',
            isToday ? 'calendar-cell--today' : '',
            isSelected ? 'calendar-cell--selected' : '',
          ]
            .filter((name) => name.length > 0)
            .join(' ');
          return (
            <button
              key={dateKey}
              type="button"
              className={classes}
              role="gridcell"
              aria-label={formatDateTimeLong(lang, dateKey)}
              aria-pressed={isSelected}
              data-weekday={weekdayOfKey(dateKey)}
              onClick={() => selectDay(dateKey)}
              onDoubleClick={() => selectDay(dateKey)}
            >
              <span className="calendar-day-number">{Number(dateKey.slice(8, 10))}</span>
              <span className="calendar-day-tasks">
                {preview.map((todo) => (
                  <span
                    key={todo.id}
                    className={`calendar-task-pill priority-${todo.priority}${
                      todo.completed ? ' calendar-task-pill--completed' : ''
                    }${todo.dueTime === null ? '' : ' calendar-task-pill--timed'}`}
                  >
                    {todo.dueTime !== null && (
                      <span className="calendar-task-pill-time">{todo.dueTime}</span>
                    )}
                    <span className="calendar-task-pill-text">{todo.text}</span>
                  </span>
                ))}
                {tasks.length > preview.length && (
                  <span className="calendar-more">
                    {t('calendar.more', { count: tasks.length - preview.length })}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>

      <section className="calendar-day-panel" aria-live="polite">
        <h3 className="calendar-day-title">{formatDateTimeLong(lang, selectedDate)}</h3>
        {selectedTasks.length === 0 ? (
          <p className="calendar-day-empty">{t('calendar.emptyDay')}</p>
        ) : (
          <ul className="calendar-day-list">
            {selectedTasks.map((todo) => (
              <li
                key={todo.id}
                className={`calendar-task${todo.completed ? ' calendar-task--completed' : ''}`}
              >
                <input
                  className="todo-checkbox"
                  type="checkbox"
                  checked={todo.completed}
                  onChange={() => onToggleComplete(todo.id)}
                  aria-label={
                    todo.completed
                      ? t('row.uncomplete', { text: todo.text })
                      : t('row.complete', { text: todo.text })
                  }
                />
                <button
                  type="button"
                  className="calendar-task-text"
                  onClick={() => onEdit(todo)}
                  title={t('row.edit')}
                >
                  {todo.text}
                </button>
                {todo.priority !== 'none' && (
                  <span
                    className={`calendar-task-priority priority-${todo.priority}`}
                    title={priorityLabel(t, todo.priority)}
                    aria-label={t('priority.aria', { label: priorityLabel(t, todo.priority) })}
                  >
                    <Icon name="flag" size={12} />
                  </span>
                )}
                {todo.dueTime !== null && (
                  <span className="calendar-task-time">{todo.dueTime}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
