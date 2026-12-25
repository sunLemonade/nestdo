import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { TodoCore } from './core/todoCore';
import type { Todo } from './core/types';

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

export function App({ core }: AppProps) {
  const [todos, setTodos] = useState<Todo[]>(() => core.getTodos());
  const [text, setText] = useState('');
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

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
      const { inputFocusMinutes } = core.getState();
      const result = await core.addTodo(text, inputFocusMinutes);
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
                >
                  {todo.text}
                </span>
              </div>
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
