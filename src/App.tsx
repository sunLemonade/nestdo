import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { formatFocusMinutes, type TodoCore } from './core/todoCore';
import type { FocusMinutes, Todo } from './core/types';

interface AppProps {
  core: TodoCore;
}

function EnterIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="9 10 4 15 9 20" />
      <path d="M20 4v7a4 4 0 0 1-4 4H4" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15.5 14" />
    </svg>
  );
}

/** Turns each wheel notch over the element into one 5-minute step. */
function useWheelSteps<T extends HTMLElement>(
  onSteps: (steps: number) => void,
): RefObject<T | null> {
  const ref = useRef<T>(null);

  useEffect(() => {
    const node = ref.current;
    if (node === null) {
      return;
    }
    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY === 0) {
        return;
      }
      event.preventDefault();
      onSteps(event.deltaY < 0 ? 1 : -1);
    };
    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => node.removeEventListener('wheel', handleWheel);
  }, [onSteps]);

  return ref;
}

interface TodoTimeButtonProps {
  todo: Todo;
  onWheelSteps: (id: string, steps: number) => void;
}

function TodoTimeButton({ todo, onWheelSteps }: TodoTimeButtonProps) {
  const handleSteps = useCallback(
    (steps: number) => onWheelSteps(todo.id, steps),
    [onWheelSteps, todo.id],
  );
  const buttonRef = useWheelSteps<HTMLButtonElement>(handleSteps);
  const label = formatFocusMinutes(todo.focusMinutes);

  return (
    <button
      ref={buttonRef}
      type="button"
      className={`todo-time-button${todo.focusMinutes === 0 ? ' todo-time-button--countup' : ''}`}
      title="悬浮滚轮调整专注时长"
      aria-label={`时间按钮：${label}`}
    >
      <ClockIcon />
      <span>{label}</span>
    </button>
  );
}

export function App({ core }: AppProps) {
  const [todos, setTodos] = useState<Todo[]>(() => core.getTodos());
  const [inputFocusMinutes, setInputFocusMinutes] = useState<FocusMinutes>(
    () => core.getState().inputFocusMinutes,
  );
  const [text, setText] = useState('');
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const editInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const handleInputWheelSteps = useCallback(
    async (steps: number) => {
      try {
        const result = await core.adjustInputFocusMinutes(steps);
        if (result.ok) {
          setInputFocusMinutes(result.inputFocusMinutes);
        }
      } catch (error) {
        console.error('保存专注时长失败', error);
      }
    },
    [core],
  );

  const handleTodoWheelSteps = useCallback(
    async (id: string, steps: number) => {
      try {
        const result = await core.adjustTodoFocusMinutes(id, steps);
        if (result.ok) {
          setTodos(core.getTodos());
        }
      } catch (error) {
        console.error('保存专注时长失败', error);
      }
    },
    [core],
  );

  const inputRef = useWheelSteps<HTMLInputElement>(handleInputWheelSteps);

  useEffect(() => {
    const node = listRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [todos]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await core.addTodo(text);
      if (result.ok) {
        setTodos(core.getTodos());
        setEnteringId(result.todo.id);
        setText('');
        inputRef.current?.focus();
      }
    } catch (error) {
      console.error('保存待办失败', error);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleComplete = async (id: string) => {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      const result = await core.toggleComplete(id);
      if (result.ok) {
        setTodos(core.getTodos());
      }
    } catch (error) {
      console.error('更新待办完成状态失败', error);
    } finally {
      setBusy(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter while composing IME text confirms the composition, not the 待办.
    if (event.key === 'Enter' && event.nativeEvent.isComposing) {
      event.preventDefault();
    }
  };

  const startEditing = (todo: Todo) => {
    setEditingId(todo.id);
    setEditText(todo.text);
    setEditError(null);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditText('');
    setEditError(null);
    inputRef.current?.focus();
  };

  const handleEditSubmit = async (todoId: string) => {
    if (savingEdit) {
      return;
    }
    setSavingEdit(true);
    try {
      const result = await core.editTodo(todoId, editText);
      if (result.ok) {
        setTodos(core.getTodos());
        cancelEditing();
        return;
      }
      if (result.error === 'EMPTY_TEXT') {
        const original = core.getTodos().find((todo) => todo.id === todoId);
        setEditText(original?.text ?? '');
        setEditError('待办文字不能为空');
        editInputRef.current?.focus();
        return;
      }
      // The 待办 no longer exists; leave edit mode with the latest list.
      setTodos(core.getTodos());
      cancelEditing();
    } catch (error) {
      console.error('保存待办文字失败', error);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleEditKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter while composing IME text confirms the composition, not the edit.
    if (event.key === 'Enter' && event.nativeEvent.isComposing) {
      event.preventDefault();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      cancelEditing();
    }
  };

  const handleDelete = async (todoId: string) => {
    try {
      const result = await core.deleteTodo(todoId);
      if (result.ok) {
        const remaining = core.getTodos();
        setTodos(remaining);
        if (editingId !== null && !remaining.some((todo) => todo.id === editingId)) {
          cancelEditing();
        }
      }
    } catch (error) {
      console.error('删除待办失败', error);
    }
  };

  return (
    <div className="app">
      <div className="todo-area" ref={listRef}>
        <ul className="todo-list" aria-label="待办列表">
          {todos.map((todo) => (
            <li
              key={todo.id}
              className={`todo-item${todo.id === enteringId ? ' todo-item--enter' : ''}`}
              onAnimationEnd={(event) => {
                if (event.target === event.currentTarget && todo.id === enteringId) {
                  setEnteringId(null);
                }
              }}
            >
              {editingId === todo.id ? (
                <form
                  className="todo-edit-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void handleEditSubmit(todo.id);
                  }}
                >
                  <input
                    ref={editInputRef}
                    className="todo-edit-input"
                    type="text"
                    value={editText}
                    onChange={(event) => {
                      setEditText(event.target.value);
                      if (editError !== null) {
                        setEditError(null);
                      }
                    }}
                    onKeyDown={handleEditKeyDown}
                    aria-label="编辑待办文字"
                    aria-invalid={editError !== null}
                    autoFocus
                  />
                  <div className="todo-actions">
                    <button
                      className="todo-action todo-action--primary"
                      type="submit"
                      disabled={savingEdit}
                    >
                      保存
                    </button>
                    <button
                      className="todo-action"
                      type="button"
                      onClick={cancelEditing}
                      disabled={savingEdit}
                    >
                      取消
                    </button>
                  </div>
                  {editError !== null && (
                    <p className="todo-edit-error" role="alert">
                      {editError}
                    </p>
                  )}
                </form>
              ) : (
                <>
                  <div className="todo-row">
                    <input
                      className="todo-checkbox"
                      type="checkbox"
                      checked={todo.completed}
                      onChange={() => {
                        void handleToggleComplete(todo.id);
                      }}
                      disabled={busy}
                      aria-label={todo.completed ? `取消完成「${todo.text}」` : `完成「${todo.text}」`}
                    />
                    <span
                      className={`todo-text${todo.completed ? ' todo-text--completed' : ''}`}
                      onDoubleClick={() => startEditing(todo)}
                      title="双击编辑"
                    >
                      {todo.text}
                    </span>
                  </div>
                  <div className="todo-actions">
                    <TodoTimeButton todo={todo} onWheelSteps={handleTodoWheelSteps} />
                    <button
                      className="todo-action"
                      type="button"
                      onClick={() => startEditing(todo)}
                      aria-label={`编辑待办：${todo.text}`}
                      title="编辑"
                    >
                      编辑
                    </button>
                    <button
                      className="todo-action todo-action--danger"
                      type="button"
                      onClick={() => void handleDelete(todo.id)}
                      aria-label={`删除待办：${todo.text}`}
                      title="删除"
                    >
                      删除
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
      <form className="composer" onSubmit={handleSubmit}>
        <input
          ref={inputRef}
          className="composer-input"
          type="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入待办，回车添加"
          aria-label="待办文字"
          autoFocus
        />
        <span
          className={`composer-focus-minutes${inputFocusMinutes === 0 ? ' composer-focus-minutes--countup' : ''}`}
          title="悬浮在输入框上滚动滚轮调整专注时长"
          aria-live="polite"
        >
          {formatFocusMinutes(inputFocusMinutes)}
        </span>
        <button
          className="composer-send"
          type="submit"
          aria-label="发送"
          title="发送"
          disabled={busy}
        >
          <EnterIcon />
        </button>
      </form>
    </div>
  );
}
