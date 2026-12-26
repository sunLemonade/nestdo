import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { dueDateTimeMs } from '../core/dates';
import { MAX_FOCUS_MINUTES, FOCUS_STEP_MINUTES } from '../core/constants';
import type { Priority, Project, RecurrenceFrequency, Tag, Todo } from '../core/types';
import type { TodoUpdate } from '../core/todoCore';
import { useI18n } from '../i18n';

interface TaskEditorProps {
  todo: Todo;
  projects: Project[];
  tags: Tag[];
  hasActiveTimer: boolean;
  onSave: (id: string, patch: TodoUpdate) => Promise<string | null>;
  onCancel: () => void;
}

type RecurrenceChoice = 'none' | RecurrenceFrequency;

export function TaskEditor({
  todo,
  projects,
  tags,
  hasActiveTimer,
  onSave,
  onCancel,
}: TaskEditorProps) {
  const { t } = useI18n();
  const [text, setText] = useState(todo.text);
  const [note, setNote] = useState(todo.note);
  const [projectId, setProjectId] = useState(todo.projectId ?? '');
  const [priority, setPriority] = useState<Priority>(todo.priority);
  const [dueDate, setDueDate] = useState(todo.dueDate ?? '');
  const [dueTime, setDueTime] = useState(todo.dueTime ?? '');
  const [reminder, setReminder] = useState(todo.reminderAt !== null);
  const [recurrenceChoice, setRecurrenceChoice] = useState<RecurrenceChoice>(
    todo.recurrence?.frequency ?? 'none',
  );
  const [recurrenceInterval, setRecurrenceInterval] = useState(
    String(todo.recurrence?.frequency === 'everyNDays' ? todo.recurrence.interval : 2),
  );
  const [tagIds, setTagIds] = useState<string[]>(todo.tagIds);
  const [focusMinutes, setFocusMinutes] = useState(String(todo.focusMinutes));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleDueDateChange = (value: string) => {
    setDueDate(value);
    if (value === '') {
      setDueTime('');
      setReminder(false);
      setRecurrenceChoice('none');
    }
  };

  const toggleTag = (tagId: string) => {
    setTagIds((current) =>
      current.includes(tagId) ? current.filter((id) => id !== tagId) : [...current, tagId],
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      setError(t('edit.errorEmpty'));
      return;
    }
    const parsedFocus = Number(focusMinutes);
    if (
      !Number.isInteger(parsedFocus) ||
      parsedFocus < 0 ||
      parsedFocus > MAX_FOCUS_MINUTES ||
      parsedFocus % FOCUS_STEP_MINUTES !== 0
    ) {
      setError(t('edit.errorGeneric'));
      return;
    }
    const interval =
      recurrenceChoice === 'everyNDays'
        ? Math.max(1, Math.min(365, Math.round(Number(recurrenceInterval) || 1)))
        : 1;
    const recurrence =
      recurrenceChoice === 'none' ? null : { frequency: recurrenceChoice, interval };
    const reminderAt =
      reminder && dueDate !== '' ? dueDateTimeMs(dueDate, dueTime === '' ? null : dueTime) : null;
    const patch: TodoUpdate = {
      text: trimmed,
      note,
      priority,
      focusMinutes: parsedFocus,
      projectId: projectId === '' ? null : projectId,
      dueDate: dueDate === '' ? null : dueDate,
      dueTime: dueDate !== '' && dueTime !== '' ? dueTime : null,
      reminderAt,
      recurrence,
      tagIds,
    };
    setSaving(true);
    try {
      const failure = await onSave(todo.id, patch);
      if (failure !== null) {
        setError(failure === 'EMPTY_TEXT' ? t('edit.errorEmpty') : t('edit.errorGeneric'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === 'Escape') {
      if (event.nativeEvent.isComposing) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <form
      className="task-editor"
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
      aria-label={t('edit.title')}
    >
      <div className="task-editor-row">
        <label className="task-editor-label" htmlFor={`edit-text-${todo.id}`}>
          {t('edit.textLabel')}
        </label>
        <input
          id={`edit-text-${todo.id}`}
          className="task-editor-input"
          type="text"
          value={text}
          autoFocus
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
        />
      </div>

      <div className="task-editor-row">
        <label className="task-editor-label" htmlFor={`edit-note-${todo.id}`}>
          {t('edit.noteLabel')}
        </label>
        <textarea
          id={`edit-note-${todo.id}`}
          className="task-editor-textarea"
          rows={2}
          placeholder={t('edit.notePlaceholder')}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </div>

      <div className="task-editor-grid">
        <label className="task-editor-field">
          <span>{t('edit.project')}</span>
          <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
            <option value="">{t('edit.inbox')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
        </label>

        <label className="task-editor-field">
          <span>{t('edit.priority')}</span>
          <select
            value={priority}
            onChange={(event) => setPriority(event.target.value as Priority)}
          >
            <option value="none">{t('priority.none')}</option>
            <option value="low">{t('priority.low')}</option>
            <option value="medium">{t('priority.medium')}</option>
            <option value="high">{t('priority.high')}</option>
          </select>
        </label>

        <label className="task-editor-field">
          <span>{t('edit.dueDate')}</span>
          <input
            type="date"
            value={dueDate}
            onChange={(event) => handleDueDateChange(event.target.value)}
          />
        </label>

        <label className="task-editor-field">
          <span>{t('edit.dueTime')}</span>
          <input
            type="time"
            value={dueTime}
            disabled={dueDate === ''}
            onChange={(event) => setDueTime(event.target.value)}
          />
        </label>

        <label className="task-editor-field">
          <span>{t('edit.recurrence')}</span>
          <select
            value={recurrenceChoice}
            disabled={dueDate === ''}
            onChange={(event) => setRecurrenceChoice(event.target.value as RecurrenceChoice)}
          >
            <option value="none">{t('recurrence.none')}</option>
            <option value="daily">{t('recurrence.daily')}</option>
            <option value="weekdays">{t('recurrence.weekdays')}</option>
            <option value="weekly">{t('recurrence.weekly')}</option>
            <option value="monthly">{t('recurrence.monthly')}</option>
            <option value="everyNDays">
              {t('recurrence.everyNDays', { interval: Number(recurrenceInterval) || 1 })}
            </option>
          </select>
        </label>

        {recurrenceChoice === 'everyNDays' && (
          <label className="task-editor-field">
            <span>{t('edit.recurrenceInterval')}</span>
            <input
              type="number"
              min={1}
              max={365}
              step={1}
              value={recurrenceInterval}
              onChange={(event) => setRecurrenceInterval(event.target.value)}
            />
          </label>
        )}

        <label className="task-editor-field">
          <span>{t('edit.focusMinutes')}</span>
          <input
            type="number"
            min={0}
            max={MAX_FOCUS_MINUTES}
            step={FOCUS_STEP_MINUTES}
            value={focusMinutes}
            disabled={hasActiveTimer}
            onChange={(event) => setFocusMinutes(event.target.value)}
          />
        </label>
      </div>

      <div className="task-editor-reminder">
        <label className="task-editor-checkbox">
          <input
            type="checkbox"
            checked={reminder}
            disabled={dueDate === ''}
            onChange={(event) => setReminder(event.target.checked)}
          />
          <span>{t('edit.reminder')}</span>
        </label>
        <span className="task-editor-hint">
          {dueDate === ''
            ? t('edit.reminderNeedsDue')
            : t('edit.reminderHint', { time: dueTime === '' ? '09:00' : dueTime })}
        </span>
      </div>

      <div className="task-editor-row">
        <span className="task-editor-label">{t('edit.tags')}</span>
        <div className="task-editor-tags">
          {tags.length === 0 && <span className="task-editor-hint">{t('edit.noTags')}</span>}
          {tags.map((tag) => {
            const selected = tagIds.includes(tag.id);
            return (
              <button
                key={tag.id}
                type="button"
                className={`tag-toggle${selected ? ' tag-toggle--selected' : ''}`}
                aria-pressed={selected}
                onClick={() => toggleTag(tag.id)}
              >
                <span
                  className="sidebar-color-dot sidebar-color-dot--tag"
                  style={{ backgroundColor: tag.color }}
                  aria-hidden="true"
                />
                {tag.name}
              </button>
            );
          })}
        </div>
      </div>

      {hasActiveTimer && <p className="task-editor-hint">{t('row.timerActiveTitle')}</p>}
      {error !== null && (
        <p className="todo-edit-error" role="alert">
          {error}
        </p>
      )}
      <div className="task-editor-actions">
        <button className="todo-action todo-action--primary" type="submit" disabled={saving}>
          {saving ? t('edit.saving') : t('form.save')}
        </button>
        <button className="todo-action" type="button" onClick={onCancel} disabled={saving}>
          {t('form.cancel')}
        </button>
      </div>
    </form>
  );
}
