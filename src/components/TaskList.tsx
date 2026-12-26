import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { MAX_TODO_LEVEL } from '../core/constants';
import type { TodoHierarchyState } from '../core/hierarchy';
import type { TodoUpdate } from '../core/todoCore';
import type { Project, Tag, Todo } from '../core/types';
import type { VisibleTodo } from '../core/views';
import { fmtFocusMinutes, formatDueLabel, priorityLabel, recurrenceLabel } from '../i18n/format';
import { useI18n } from '../i18n';
import { useWheelSteps } from '../useWheelSteps';
import { Icon } from './Icon';
import { TaskEditor } from './TaskEditor';

interface TodoTimeButtonProps {
  todo: Todo;
  active: boolean;
  onWheelSteps: (id: string, steps: number) => void;
  onStartFocus: (id: string) => void;
}

function TodoTimeButton({ todo, active, onWheelSteps, onStartFocus }: TodoTimeButtonProps) {
  const { lang, t } = useI18n();
  const handleSteps = useCallback(
    (steps: number) => onWheelSteps(todo.id, steps),
    [onWheelSteps, todo.id],
  );
  const buttonRef = useWheelSteps<HTMLButtonElement>(handleSteps);
  const label = fmtFocusMinutes(lang, todo.focusMinutes);
  const title = active ? t('row.timerActiveTitle') : t('row.timerTitle');

  return (
    <button
      ref={buttonRef}
      type="button"
      className={`todo-time-button${todo.focusMinutes === 0 ? ' todo-time-button--countup' : ''}${
        active ? ' todo-time-button--active' : ''
      }`}
      title={title}
      aria-label={`${t('row.timerAria', { label })}${active ? t('row.timerActiveSuffix') : ''}`}
      onClick={() => onStartFocus(todo.id)}
    >
      <Icon name="clock" size={14} />
      <span>{label}</span>
    </button>
  );
}

interface TaskListProps {
  items: VisibleTodo[];
  today: string;
  projects: Project[];
  tags: Tag[];
  hierarchyStates: Record<string, TodoHierarchyState>;
  activeTimerTodoId: string | null;
  editingId: string | null;
  enteringId: string | null;
  listCommitBusy: boolean;
  onToggleComplete: (id: string) => void;
  onEdit: (todo: Todo) => void;
  onCancelEdit: () => void;
  onSaveEdit: (id: string, patch: TodoUpdate) => Promise<string | null>;
  onDelete: (id: string) => void;
  onIndentOutdent: (action: 'indent' | 'outdent', id: string) => void;
  onStartFocus: (id: string) => void;
  onWheelFocusSteps: (id: string, steps: number) => void;
  onReorder: (id: string, targetId: string, placement: 'before' | 'after') => void;
  onEnterAnimationEnd: (id: string) => void;
}

interface DropTarget {
  id: string;
  placement: 'before' | 'after';
}

const FALLBACK_HIERARCHY_STATE: TodoHierarchyState = {
  level: 1,
  canIndent: false,
  canOutdent: false,
  indentBlockedBy: 'NO_PREVIOUS_SIBLING',
};

export function TaskList({
  items,
  today,
  projects,
  tags,
  hierarchyStates,
  activeTimerTodoId,
  editingId,
  enteringId,
  listCommitBusy,
  onToggleComplete,
  onEdit,
  onCancelEdit,
  onSaveEdit,
  onDelete,
  onIndentOutdent,
  onStartFocus,
  onWheelFocusSteps,
  onReorder,
  onEnterAnimationEnd,
}: TaskListProps) {
  const { lang, t } = useI18n();
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const refocusRowIdRef = useRef<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  useEffect(() => {
    const id = refocusRowIdRef.current;
    if (id === null) {
      return;
    }
    refocusRowIdRef.current = null;
    rowRefs.current.get(id)?.focus();
  }, [items]);

  const tagById = new Map(tags.map((tag) => [tag.id, tag]));

  const handleRowKeyDown = (event: KeyboardEvent<HTMLLIElement>, todoId: string) => {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    // Only when the 待办 row itself has focus; inputs and buttons keep native Tab behavior.
    if (event.nativeEvent.isComposing || event.target !== event.currentTarget) {
      return;
    }
    event.preventDefault();
    refocusRowIdRef.current = todoId;
    onIndentOutdent(event.shiftKey ? 'outdent' : 'indent', todoId);
  };

  const handleDragStart = (event: DragEvent<HTMLLIElement>, todoId: string) => {
    const target = event.target;
    if (
      editingId !== null ||
      listCommitBusy ||
      (target instanceof Element && target.closest('button, input, textarea, select'))
    ) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', todoId);
    setDraggingId(todoId);
  };

  const handleDragOver = (event: DragEvent<HTMLLIElement>, todoId: string) => {
    if (draggingId === null || draggingId === todoId) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const placement = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    setDropTarget((current) =>
      current !== null && current.id === todoId && current.placement === placement
        ? current
        : { id: todoId, placement },
    );
  };

  const handleDrop = (event: DragEvent<HTMLLIElement>, todoId: string) => {
    event.preventDefault();
    const sourceId = draggingId ?? event.dataTransfer.getData('text/plain');
    const placement = dropTarget?.id === todoId ? dropTarget.placement : 'after';
    setDraggingId(null);
    setDropTarget(null);
    if (sourceId !== '' && sourceId !== todoId) {
      onReorder(sourceId, todoId, placement);
    }
  };

  const handleDragEnd = () => {
    setDraggingId(null);
    setDropTarget(null);
  };

  return (
    <ul className="todo-list" aria-label="待办列表">
      {items.map(({ todo, depth }) => {
        const { level, canIndent, canOutdent, indentBlockedBy } =
          hierarchyStates[todo.id] ?? FALLBACK_HIERARCHY_STATE;
        const isEditing = editingId === todo.id;
        const active = activeTimerTodoId === todo.id;
        const indentTitle = canIndent
          ? t('row.indentTitle')
          : indentBlockedBy === 'MAX_LEVEL_REACHED'
            ? t('row.indentBlockedMax', { level: MAX_TODO_LEVEL })
            : t('row.indentBlockedNoPrev');
        const outdentTitle = canOutdent ? t('row.outdentTitle') : t('row.outdentBlocked');
        const dueLabel =
          todo.dueDate === null
            ? null
            : formatDueLabel(lang, todo.dueDate, todo.dueTime, today);
        const classes = [
          'todo-item',
          todo.id === enteringId ? 'todo-item--enter' : '',
          draggingId === todo.id ? 'todo-item--dragging' : '',
          dropTarget?.id === todo.id ? `todo-item--drop-${dropTarget.placement}` : '',
          isEditing ? 'todo-item--editing' : '',
          `priority-${todo.priority}`,
        ]
          .filter((name) => name.length > 0)
          .join(' ');

        return (
          <li
            key={todo.id}
            ref={(node) => {
              if (node === null) {
                rowRefs.current.delete(todo.id);
              } else {
                rowRefs.current.set(todo.id, node);
              }
            }}
            className={classes}
            style={{ marginLeft: (depth - 1) * 20 }}
            data-level={level}
            tabIndex={isEditing ? undefined : 0}
            draggable={!isEditing && !listCommitBusy}
            onDragStart={(event) => handleDragStart(event, todo.id)}
            onDragOver={(event) => handleDragOver(event, todo.id)}
            onDrop={(event) => handleDrop(event, todo.id)}
            onDragEnd={handleDragEnd}
            onKeyDown={(event) => handleRowKeyDown(event, todo.id)}
            onClick={(event) => {
              if (isEditing) {
                return;
              }
              const target = event.target;
              if (
                target instanceof Element &&
                target.closest('button, input, textarea, select, a, label, form')
              ) {
                return;
              }
              event.currentTarget.focus();
            }}
            onAnimationEnd={(event) => {
              if (event.target === event.currentTarget && todo.id === enteringId) {
                onEnterAnimationEnd(todo.id);
              }
            }}
          >
            {isEditing ? (
              <TaskEditor
                todo={todo}
                projects={projects}
                tags={tags}
                hasActiveTimer={active}
                onSave={onSaveEdit}
                onCancel={onCancelEdit}
              />
            ) : (
              <>
                <div className="todo-row">
                  <input
                    className="todo-checkbox"
                    type="checkbox"
                    checked={todo.completed}
                    onChange={() => onToggleComplete(todo.id)}
                    disabled={listCommitBusy}
                    aria-label={
                      todo.completed
                        ? t('row.uncomplete', { text: todo.text })
                        : t('row.complete', { text: todo.text })
                    }
                  />
                  <div className="todo-body">
                    <span
                      className={`todo-text${todo.completed ? ' todo-text--completed' : ''}`}
                      onDoubleClick={() => onEdit(todo)}
                      title={t('row.doubleClickEdit')}
                    >
                      {todo.text}
                    </span>
                    <div className="todo-meta">
                      {dueLabel !== null && (
                        <span
                          className={`todo-chip todo-chip--due${
                            dueLabel.overdue && !todo.completed ? ' todo-chip--overdue' : ''
                          }`}
                          title={dueLabel.overdue && !todo.completed ? t('row.overdue') : undefined}
                        >
                          <Icon name="calendar" size={12} />
                          {dueLabel.text}
                        </span>
                      )}
                      {todo.priority !== 'none' && (
                        <span
                          className={`todo-chip todo-chip--priority todo-chip--priority-${todo.priority}`}
                          aria-label={t('priority.aria', { label: priorityLabel(t, todo.priority) })}
                          title={priorityLabel(t, todo.priority)}
                        >
                          <Icon name="flag" size={12} />
                        </span>
                      )}
                      {todo.recurrence !== null && (
                        <span className="todo-chip" title={t('row.recurringIndicator')}>
                          <Icon name="repeat" size={12} />
                          {recurrenceLabel(t, todo.recurrence)}
                        </span>
                      )}
                      {todo.note.trim().length > 0 && (
                        <span className="todo-chip" title={t('row.noteIndicator')}>
                          <Icon name="note" size={12} />
                        </span>
                      )}
                      {todo.tagIds.map((tagId) => {
                        const tag = tagById.get(tagId);
                        if (tag === undefined) {
                          return null;
                        }
                        return (
                          <span
                            key={tagId}
                            className="todo-chip todo-chip--tag"
                            style={{ borderColor: `${tag.color}55`, color: tag.color }}
                          >
                            <span
                              className="sidebar-color-dot sidebar-color-dot--tag"
                              style={{ backgroundColor: tag.color }}
                              aria-hidden="true"
                            />
                            {tag.name}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="todo-actions">
                  <button
                    className={`todo-action todo-action--icon${canOutdent ? '' : ' todo-action--unavailable'}`}
                    type="button"
                    onClick={() => onIndentOutdent('outdent', todo.id)}
                    aria-label={t('row.outdentAria', { text: todo.text })}
                    title={outdentTitle}
                  >
                    <Icon name="outdent" size={14} />
                  </button>
                  <button
                    className={`todo-action todo-action--icon${canIndent ? '' : ' todo-action--unavailable'}`}
                    type="button"
                    onClick={() => onIndentOutdent('indent', todo.id)}
                    aria-label={t('row.indentAria', { text: todo.text })}
                    title={indentTitle}
                  >
                    <Icon name="indent" size={14} />
                  </button>
                  <TodoTimeButton
                    todo={todo}
                    active={active}
                    onWheelSteps={onWheelFocusSteps}
                    onStartFocus={onStartFocus}
                  />
                  <button
                    className="todo-action todo-action--icon"
                    type="button"
                    onClick={() => onEdit(todo)}
                    aria-label={t('row.editAria', { text: todo.text })}
                    title={t('row.edit')}
                  >
                    <Icon name="edit" size={14} />
                  </button>
                  <button
                    className="todo-action todo-action--icon todo-action--danger"
                    type="button"
                    onClick={() => onDelete(todo.id)}
                    aria-label={t('row.deleteAria', { text: todo.text })}
                    title={t('row.delete')}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
