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
  const [submitting, setSubmitting] = useState(false);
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
    if (submitting) {
      return;
    }
    setSubmitting(true);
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
      setSubmitting(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter while composing IME text confirms the composition, not the 待办.
    if (event.key === 'Enter' && event.nativeEvent.isComposing) {
      event.preventDefault();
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
              <span className="todo-text">{todo.text}</span>
              <TodoTimeButton todo={todo} onWheelSteps={handleTodoWheelSteps} />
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
          disabled={submitting}
        >
          <EnterIcon />
        </button>
      </form>
    </div>
  );
}
