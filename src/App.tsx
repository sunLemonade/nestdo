import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { FocusOverlay } from './FocusOverlay';
import { FocusTimerBar } from './FocusTimerBar';
import {
  formatFocusMinutes,
  MAX_TODO_LEVEL,
  type FocusProgress,
  type TodoCore,
  type TodoErrorCode,
} from './core/todoCore';
import type { FocusMinutes, Todo } from './core/types';
import { announceFocusFinished, primeFocusAlerts } from './platform/focusAlerts';

const FOCUS_TICK_INTERVAL_MS = 250;
const FINISHED_NOTICE_DURATION_MS = 8000;

interface AppProps {
  core: TodoCore;
}

/** Horizontal offset per 层级 step, in pixels. */
const INDENT_STEP_PX = 20;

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

function IndentIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 3h12M7 8h7M2 13h12" />
      <polyline points="2.5 5.5 5 8 2.5 10.5" />
    </svg>
  );
}

function OutdentIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 3h12M7 8h7M2 13h12" />
      <polyline points="5 5.5 2.5 8 5 10.5" />
    </svg>
  );
}

function hierarchyErrorMessage(action: 'indent' | 'outdent', error: TodoErrorCode): string {
  switch (error) {
    case 'NO_PREVIOUS_SIBLING':
      return '没有上方相邻的同级待办，无法缩进';
    case 'MAX_LEVEL_REACHED':
      return `已达最大层级（第 ${MAX_TODO_LEVEL} 级），无法继续缩进`;
    case 'ALREADY_TOP_LEVEL':
      return '已是顶层待办，无法反缩进';
    case 'TODO_NOT_FOUND':
      return '这条待办已不存在';
    default:
      return action === 'indent' ? '无法缩进' : '无法反缩进';
  }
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
  active: boolean;
  onWheelSteps: (id: string, steps: number) => void;
  onStartFocus: (id: string) => void;
}

function TodoTimeButton({ todo, active, onWheelSteps, onStartFocus }: TodoTimeButtonProps) {
  const handleSteps = useCallback(
    (steps: number) => onWheelSteps(todo.id, steps),
    [onWheelSteps, todo.id],
  );
  const buttonRef = useWheelSteps<HTMLButtonElement>(handleSteps);
  const label = formatFocusMinutes(todo.focusMinutes);
  const title = active
    ? '专注计时进行中，无法调整专注时长；点击进入专注界面'
    : '点击开始专注计时；悬浮滚轮调整专注时长';

  return (
    <button
      ref={buttonRef}
      type="button"
      className={`todo-time-button${todo.focusMinutes === 0 ? ' todo-time-button--countup' : ''}${
        active ? ' todo-time-button--active' : ''
      }`}
      title={title}
      aria-label={`时间按钮：${label}${active ? '，专注计时进行中' : ''}`}
      onClick={() => onStartFocus(todo.id)}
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
  const [progress, setProgress] = useState<FocusProgress | null>(() => core.getFocusProgress());
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const [startupFinished] = useState(() => core.getStartupFocusFinished());
  const [finishedNotice, setFinishedNotice] = useState<string | null>(() =>
    startupFinished === null ? null : (startupFinished.todo?.text ?? ''),
  );
  const [hierarchyHint, setHierarchyHint] = useState<{ seq: number; message: string } | null>(null);
  const hintSeq = useRef(0);
  const startupAlertSentRef = useRef(false);
  const editInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const refocusRowIdRef = useRef<string | null>(null);
  const levels = useMemo(() => core.getLevels(), [core, todos]);
  const timerActive = progress !== null;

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

  const handleStartFocus = async (id: string) => {
    primeFocusAlerts();
    try {
      const result = await core.startFocus(id);
      if (result.ok) {
        setReplaceTargetId(null);
        setProgress(core.getFocusProgress());
        setOverlayOpen(true);
        return;
      }
      if (result.error === 'ACTIVE_FOCUS_TIMER') {
        setReplaceTargetId(id);
        return;
      }
      if (result.error === 'TODO_NOT_FOUND') {
        setTodos(core.getTodos());
        setProgress(core.getFocusProgress());
      }
    } catch (error) {
      console.error('开始专注计时失败', error);
    }
  };

  const handleConfirmReplace = async () => {
    if (replaceTargetId === null) {
      return;
    }
    const targetId = replaceTargetId;
    primeFocusAlerts();
    try {
      const result = await core.startFocus(targetId, { replace: true });
      setReplaceTargetId(null);
      if (result.ok) {
        setProgress(core.getFocusProgress());
        setOverlayOpen(true);
      } else if (result.error === 'TODO_NOT_FOUND') {
        setTodos(core.getTodos());
        setProgress(core.getFocusProgress());
      }
    } catch (error) {
      console.error('替换专注计时失败', error);
    }
  };

  const handleCancelReplace = () => {
    setReplaceTargetId(null);
  };

  const handlePauseFocus = async () => {
    try {
      const result = await core.pauseFocus();
      if (result.ok) {
        setProgress(core.getFocusProgress());
      } else if (result.error === 'NO_ACTIVE_FOCUS_TIMER') {
        setProgress(null);
        setOverlayOpen(false);
      }
    } catch (error) {
      console.error('暂停专注计时失败', error);
    }
  };

  const handleResumeFocus = async () => {
    try {
      const result = await core.resumeFocus();
      if (result.ok) {
        setProgress(core.getFocusProgress());
      } else if (result.error === 'NO_ACTIVE_FOCUS_TIMER') {
        setProgress(null);
        setOverlayOpen(false);
      }
    } catch (error) {
      console.error('继续专注计时失败', error);
    }
  };

  const handleEndFocus = async () => {
    try {
      await core.endFocus();
    } catch (error) {
      console.error('结束专注计时失败', error);
    }
    setProgress(core.getFocusProgress());
    setOverlayOpen(false);
  };

  /** 倒计时到点（运行中归零或启动恢复发现关闭期间到点）：显示提示并发出提醒。 */
  const showFocusFinished = useCallback((todoText: string) => {
    setProgress(null);
    setOverlayOpen(false);
    setFinishedNotice(todoText);
    announceFocusFinished(todoText);
  }, []);

  const inputRef = useWheelSteps<HTMLInputElement>(handleInputWheelSteps);

  useEffect(() => {
    // Only a newly added 待办 should scroll into view; hierarchy changes keep the viewport.
    if (enteringId === null) {
      return;
    }
    const node = listRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [enteringId]);

  useEffect(() => {
    if (hierarchyHint === null) {
      return;
    }
    const timer = window.setTimeout(() => setHierarchyHint(null), 3500);
    return () => window.clearTimeout(timer);
  }, [hierarchyHint]);

  useEffect(() => {
    // Keep keyboard focus on the row when a Tab/Shift+Tab indent/outdent reorders it.
    const id = refocusRowIdRef.current;
    if (id === null) {
      return;
    }
    refocusRowIdRef.current = null;
    rowRefs.current.get(id)?.focus();
  }, [todos]);

  // Ticks only while a 专注计时 is active; time math always comes from TodoCore's check.
  useEffect(() => {
    if (!timerActive) {
      return;
    }
    let cancelled = false;
    let timeoutId: number | undefined;
    const poll = async () => {
      try {
        const result = await core.checkFocusTimer();
        if (cancelled) {
          return;
        }
        if (result.status === 'finished') {
          showFocusFinished(result.todo?.text ?? '');
        } else if (result.status === 'running') {
          setProgress(result.progress);
        } else {
          setProgress(null);
          setOverlayOpen(false);
        }
      } catch (error) {
        console.error('检查专注计时失败', error);
      }
      if (!cancelled) {
        timeoutId = window.setTimeout(() => {
          void poll();
        }, FOCUS_TICK_INTERVAL_MS);
      }
    };
    timeoutId = window.setTimeout(() => {
      void poll();
    }, FOCUS_TICK_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [timerActive, core, showFocusFinished]);

  // A 倒计时 that elapsed while the app was closed has already been cleared by
  // TodoCore.load; announce the due reminder once after startup.
  useEffect(() => {
    if (startupAlertSentRef.current) {
      return;
    }
    startupAlertSentRef.current = true;
    if (startupFinished === null) {
      return;
    }
    showFocusFinished(startupFinished.todo?.text ?? '');
  }, [showFocusFinished, startupFinished]);

  useEffect(() => {
    if (finishedNotice === null) {
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setFinishedNotice(null);
    }, FINISHED_NOTICE_DURATION_MS);
    return () => window.clearTimeout(timeoutId);
  }, [finishedNotice]);

  useEffect(() => {
    if (!overlayOpen) {
      return;
    }
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOverlayOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [overlayOpen]);

  useEffect(() => {
    if (replaceTargetId === null) {
      return;
    }
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setReplaceTargetId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [replaceTargetId]);

  const showHierarchyHint = useCallback((message: string) => {
    hintSeq.current += 1;
    setHierarchyHint({ seq: hintSeq.current, message });
  }, []);

  const handleIndent = useCallback(
    async (id: string) => {
      try {
        const result = await core.indent(id);
        if (result.ok) {
          if (document.activeElement === rowRefs.current.get(id)) {
            refocusRowIdRef.current = id;
          }
          setTodos(core.getTodos());
          setHierarchyHint(null);
        } else {
          showHierarchyHint(hierarchyErrorMessage('indent', result.error));
        }
      } catch (error) {
        console.error('缩进待办失败', error);
      }
    },
    [core, showHierarchyHint],
  );

  const handleOutdent = useCallback(
    async (id: string) => {
      try {
        const result = await core.outdent(id);
        if (result.ok) {
          if (document.activeElement === rowRefs.current.get(id)) {
            refocusRowIdRef.current = id;
          }
          setTodos(core.getTodos());
          setHierarchyHint(null);
        } else {
          showHierarchyHint(hierarchyErrorMessage('outdent', result.error));
        }
      } catch (error) {
        console.error('反缩进待办失败', error);
      }
    },
    [core, showHierarchyHint],
  );

  const handleRowKeyDown = (event: KeyboardEvent<HTMLLIElement>, todoId: string) => {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    // Only when the 待办 row itself has focus; inputs and buttons keep native Tab behavior.
    if (event.nativeEvent.isComposing || event.target !== event.currentTarget) {
      return;
    }
    event.preventDefault();
    if (event.shiftKey) {
      void handleOutdent(todoId);
    } else {
      void handleIndent(todoId);
    }
  };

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
        setProgress(core.getFocusProgress());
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
        const nextProgress = core.getFocusProgress();
        setProgress(nextProgress);
        if (nextProgress === null) {
          setOverlayOpen(false);
        }
        if (editingId !== null && !remaining.some((todo) => todo.id === editingId)) {
          cancelEditing();
        }
      }
    } catch (error) {
      console.error('删除待办失败', error);
    }
  };

  const replaceTarget =
    replaceTargetId === null
      ? null
      : (todos.find((todo) => todo.id === replaceTargetId) ?? null);
  const timedTodoText = progress?.todo?.text ?? null;

  return (
    <div className="app">
      {progress !== null && !overlayOpen && (
        <FocusTimerBar progress={progress} onOpen={() => setOverlayOpen(true)} />
      )}
      {finishedNotice !== null && (
        <div className="focus-finished-notice" role="status">
          <span>
            {finishedNotice.length > 0
              ? `专注时间到：「${finishedNotice}」`
              : '专注时间到'}
          </span>
          <button
            className="focus-finished-notice-button"
            type="button"
            onClick={() => setFinishedNotice(null)}
          >
            知道了
          </button>
        </div>
      )}
      <div className="todo-area" ref={listRef}>
        <ul className="todo-list" aria-label="待办列表">
          {todos.map((todo) => {
            const level = levels[todo.id] ?? 1;
            const isEditing = editingId === todo.id;
            const canOutdent = level > 1;
            const canIndent = level < MAX_TODO_LEVEL;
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
                className={`todo-item${todo.id === enteringId ? ' todo-item--enter' : ''}`}
                style={{ marginLeft: (level - 1) * INDENT_STEP_PX }}
                data-level={level}
                tabIndex={isEditing ? undefined : 0}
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
                    setEnteringId(null);
                  }
                }}
              >
                {isEditing ? (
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
                        aria-label={
                          todo.completed ? `取消完成「${todo.text}」` : `完成「${todo.text}」`
                        }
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
                      <button
                        className={`todo-action todo-action--icon${
                          canOutdent ? '' : ' todo-action--unavailable'
                        }`}
                        type="button"
                        onClick={() => void handleOutdent(todo.id)}
                        aria-label={`反缩进待办：${todo.text}`}
                        title={
                          canOutdent
                            ? '反缩进（Shift+Tab）：成为原父待办的下一个同级待办'
                            : '已是顶层待办，无法反缩进（Shift+Tab）'
                        }
                      >
                        <OutdentIcon />
                      </button>
                      <button
                        className={`todo-action todo-action--icon${
                          canIndent ? '' : ' todo-action--unavailable'
                        }`}
                        type="button"
                        onClick={() => void handleIndent(todo.id)}
                        aria-label={`缩进待办：${todo.text}`}
                        title={
                          canIndent
                            ? '缩进（Tab）：成为上方相邻同级待办的子待办'
                            : `已达最大层级（第 ${MAX_TODO_LEVEL} 级），无法继续缩进（Tab）`
                        }
                      >
                        <IndentIcon />
                      </button>
                      <TodoTimeButton
                        todo={todo}
                        active={progress?.timer.todoId === todo.id}
                        onWheelSteps={handleTodoWheelSteps}
                        onStartFocus={(id) => {
                          void handleStartFocus(id);
                        }}
                      />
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
            );
          })}
        </ul>
      </div>
      {hierarchyHint !== null && (
        <p className="hierarchy-hint" role="alert" key={hierarchyHint.seq}>
          {hierarchyHint.message}
        </p>
      )}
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
      {replaceTargetId !== null && (
        <div
          className="confirm-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              handleCancelReplace();
            }
          }}
        >
          <div
            className="confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="replace-focus-title"
            aria-describedby="replace-focus-desc"
          >
            <h2 id="replace-focus-title">已有进行中的专注计时</h2>
            <p id="replace-focus-desc">
              {`当前正在专注${
                timedTodoText !== null ? `「${timedTodoText}」` : '其他待办'
              }。是否结束当前计时并开始${
                replaceTarget !== null ? `「${replaceTarget.text}」` : '新的专注'
              }？`}
            </p>
            <div className="confirm-actions">
              <button
                className="todo-action"
                type="button"
                onClick={handleCancelReplace}
                autoFocus
              >
                取消
              </button>
              <button
                className="todo-action todo-action--primary"
                type="button"
                onClick={() => {
                  void handleConfirmReplace();
                }}
              >
                结束并开始
              </button>
            </div>
          </div>
        </div>
      )}
      {overlayOpen && progress !== null && (
        <FocusOverlay
          progress={progress}
          onPause={() => {
            void handlePauseFocus();
          }}
          onResume={() => {
            void handleResumeFocus();
          }}
          onEnd={() => {
            void handleEndFocus();
          }}
          onMinimize={() => setOverlayOpen(false)}
        />
      )}
    </div>
  );
}
