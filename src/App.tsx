import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { FocusFinishedNotice } from './FocusFinishedNotice';
import { FocusOverlay } from './FocusOverlay';
import { FocusReplaceDialog } from './FocusReplaceDialog';
import { FocusTimerBar } from './FocusTimerBar';
import { CalendarView } from './components/CalendarView';
import { Icon, type IconName } from './components/Icon';
import { SettingsDialog } from './components/SettingsDialog';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { Sidebar } from './components/Sidebar';
import { StatsView } from './components/StatsView';
import { TaskList } from './components/TaskList';
import { todayKey } from './core/dates';
import {
  isCountupFocus,
  MAX_TODO_LEVEL,
  type TodoCore,
  type TodoErrorCode,
  type TodoUpdate,
} from './core/todoCore';
import type { AppState, Settings, Todo } from './core/types';
import { selectSidebarCounts, selectVisibleTodos, type View } from './core/views';
import { I18nProvider, resolveLanguage, useI18n, type MessageKey } from './i18n';
import { fmtFocusMinutes } from './i18n/format';
import {
  getAppVersion,
  setupCloseBehavior,
  setupGlobalShortcut,
  setupWindowStatePersistence,
} from './platform/desktop';
import { applyThemePreference } from './theme';
import { useFocusSession } from './useFocusSession';
import { useReminders } from './useReminders';
import { useWheelSteps } from './useWheelSteps';
import { APP_VERSION } from './version';

interface AppProps {
  core: TodoCore;
}

const SIDEBAR_COLLAPSED_KEY = 'nestdo:sidebar-collapsed';

function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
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

const STATIC_VIEW_TITLE_KEYS: Record<Exclude<View['kind'], 'project' | 'tag'>, MessageKey> = {
  inbox: 'nav.inbox',
  today: 'nav.today',
  upcoming: 'nav.upcoming',
  all: 'nav.all',
  calendar: 'nav.calendar',
  stats: 'nav.stats',
};

export function App({ core }: AppProps) {
  const [state, setState] = useState<AppState>(() => core.getState());
  const refresh = useCallback(() => setState(core.getState()), [core]);
  const lang = resolveLanguage(state.settings.language);
  return (
    <I18nProvider lang={lang}>
      <AppContent core={core} state={state} refresh={refresh} />
    </I18nProvider>
  );
}

interface AppContentProps {
  core: TodoCore;
  state: AppState;
  refresh: () => void;
}

function AppContent({ core, state, refresh }: AppContentProps) {
  const { lang, t } = useI18n();
  const { todos, projects, tags, settings } = state;

  const [view, setView] = useState<View>({ kind: 'inbox' });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
  const [search, setSearch] = useState('');
  const [text, setText] = useState('');
  const [enteringId, setEnteringId] = useState<string | null>(null);
  const [listCommitBusy, setListCommitBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [hint, setHint] = useState<{ seq: number; message: string } | null>(null);
  const hintSeq = useRef(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [appVersion, setAppVersion] = useState(APP_VERSION);
  const [today, setToday] = useState(() => todayKey(Date.now()));
  const textInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const platformStartedRef = useRef(false);

  const focusSession = useFocusSession({ core, onTodosChanged: refresh, lang });
  const reminders = useReminders(core, lang, refresh);

  const showHint = useCallback((message: string) => {
    hintSeq.current += 1;
    setHint({ seq: hintSeq.current, message });
  }, []);

  // Theme and document language follow settings.
  useEffect(() => applyThemePreference(settings.theme), [settings.theme]);
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  }, [lang]);

  // Sidebar collapse preference persists locally.
  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? '1' : '0');
    } catch {
      // Preference persistence is best-effort.
    }
  }, [sidebarCollapsed]);

  // Desktop integration: window size persistence, close-to-tray and the global shortcut.
  useEffect(() => {
    if (platformStartedRef.current) {
      return;
    }
    platformStartedRef.current = true;
    void (async () => {
      await setupWindowStatePersistence();
      await setupCloseBehavior(() => settingsRef.current.minimizeToTray);
      await setupGlobalShortcut(() => {
        textInputRef.current?.focus();
      });
      const version = await getAppVersion();
      setAppVersion(version);
    })();
  }, []);

  // Refresh "today" while the app stays open across midnight.
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const next = todayKey(Date.now());
      setToday((current) => (current === next ? current : next));
    }, 30_000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (hint === null) {
      return;
    }
    const timer = window.setTimeout(() => setHint(null), 3500);
    return () => window.clearTimeout(timer);
  }, [hint]);

  // Only a newly added 待办 should scroll into view; other changes keep the viewport.
  useEffect(() => {
    if (enteringId === null) {
      return;
    }
    const node = listRef.current;
    if (node) {
      node.scrollTop = node.scrollHeight;
    }
  }, [enteringId]);

  // Fall back to the inbox when the active project or tag disappears (e.g. after import).
  useEffect(() => {
    setView((current) => {
      if (
        current.kind === 'project' &&
        !projects.some((project) => project.id === current.projectId)
      ) {
        return { kind: 'inbox' };
      }
      if (current.kind === 'tag' && !tags.some((tag) => tag.id === current.tagId)) {
        return { kind: 'inbox' };
      }
      return current;
    });
  }, [projects, tags]);

  useEffect(() => {
    if (editingId !== null && !todos.some((todo) => todo.id === editingId)) {
      setEditingId(null);
    }
  }, [todos, editingId]);

  const counts = useMemo(() => selectSidebarCounts(state, today), [state, today]);
  const hierarchyStates = useMemo(() => core.getHierarchyStates(), [core, state]);
  const visibleItems = useMemo(
    () => selectVisibleTodos(state, view, { today, search }),
    [state, view, today, search],
  );
  const activeTodoId = focusSession.progress?.timer.todoId ?? null;

  const handleInputWheelSteps = useCallback(
    async (steps: number) => {
      try {
        const result = await core.adjustInputFocusMinutes(steps);
        if (result.ok) {
          refresh();
        }
      } catch (error) {
        console.error('Failed to save focus minutes', error);
      }
    },
    [core, refresh],
  );
  const composerRef = useWheelSteps<HTMLFormElement>(handleInputWheelSteps);

  const handleTodoWheelSteps = useCallback(
    async (id: string, steps: number) => {
      try {
        const result = await core.adjustTodoFocusMinutes(id, steps);
        if (result.ok) {
          refresh();
        } else if (result.error === 'ACTIVE_FOCUS_TIMER') {
          showHint(t('row.timerActiveTitle'));
        }
      } catch (error) {
        console.error('Failed to save focus minutes', error);
      }
    },
    [core, refresh, showHint, t],
  );

  // Global keyboard shortcuts.
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (settingsOpen || shortcutsOpen) {
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      const target = event.target;
      const inField =
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (mod && !event.altKey && event.key.toLowerCase() === 'n') {
        event.preventDefault();
        if (view.kind === 'calendar' || view.kind === 'stats') {
          setView({ kind: 'inbox' });
        }
        window.requestAnimationFrame(() => textInputRef.current?.focus());
        return;
      }
      if (mod && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        if (view.kind === 'calendar' || view.kind === 'stats') {
          setView({ kind: 'all' });
        }
        window.requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
        return;
      }
      if (event.key === '?' && !inField && !mod && !event.altKey) {
        event.preventDefault();
        setShortcutsOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [view.kind, settingsOpen, shortcutsOpen]);

  const hierarchyErrorMessage = useCallback(
    (action: 'indent' | 'outdent', error: TodoErrorCode): string => {
      switch (error) {
        case 'NO_PREVIOUS_SIBLING':
          return t('hint.noPreviousSibling');
        case 'MAX_LEVEL_REACHED':
          return t('hint.maxLevel', { level: MAX_TODO_LEVEL });
        case 'ALREADY_TOP_LEVEL':
          return t('hint.alreadyTop');
        case 'TODO_NOT_FOUND':
          return t('hint.todoMissing');
        default:
          return action === 'indent' ? t('hint.indentFailed') : t('hint.outdentFailed');
      }
    },
    [t],
  );

  const runHierarchyAction = useCallback(
    async (action: 'indent' | 'outdent', id: string) => {
      try {
        const result = action === 'indent' ? await core.indent(id) : await core.outdent(id);
        if (result.ok) {
          refresh();
          setHint(null);
        } else {
          showHint(hierarchyErrorMessage(action, result.error));
        }
      } catch (error) {
        console.error(action === 'indent' ? 'Failed to indent task' : 'Failed to outdent task', error);
      }
    },
    [core, refresh, showHint, hierarchyErrorMessage],
  );

  const handleReorder = useCallback(
    async (id: string, targetId: string, placement: 'before' | 'after') => {
      try {
        const result = await core.reorderTodo(id, targetId, placement);
        if (result.ok) {
          refresh();
          setHint(null);
        } else if (result.error === 'INVALID_REORDER_TARGET') {
          showHint(t('hint.reorderOnlySiblings'));
        } else if (result.error === 'TODO_NOT_FOUND') {
          showHint(t('hint.todoMissing'));
          refresh();
        }
      } catch (error) {
        console.error('Failed to reorder tasks', error);
      }
    },
    [core, refresh, showHint, t],
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (listCommitBusy) {
      return;
    }
    const composerProjectId = view.kind === 'project' ? view.projectId : null;
    setListCommitBusy(true);
    try {
      const result = await core.addTodo(text, undefined, { projectId: composerProjectId });
      if (result.ok) {
        refresh();
        setEnteringId(result.todo.id);
        setText('');
        if (search !== '') {
          setSearch('');
        }
        const staysVisible =
          view.kind === 'all' ||
          (view.kind === 'inbox' && composerProjectId === null) ||
          (view.kind === 'project' && composerProjectId === view.projectId);
        if (!staysVisible) {
          setView(
            composerProjectId === null
              ? { kind: 'inbox' }
              : { kind: 'project', projectId: composerProjectId },
          );
        }
        window.requestAnimationFrame(() => textInputRef.current?.focus());
      }
    } catch (error) {
      console.error('Failed to save task', error);
    } finally {
      setListCommitBusy(false);
    }
  };

  const handleToggleComplete = async (id: string) => {
    if (listCommitBusy) {
      return;
    }
    setListCommitBusy(true);
    try {
      const result = await core.toggleComplete(id);
      if (result.ok) {
        refresh();
      }
    } catch (error) {
      console.error('Failed to update task completion', error);
    } finally {
      setListCommitBusy(false);
    }
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Enter while composing IME text confirms the composition, not the 待办.
    if (event.key === 'Enter' && event.nativeEvent.isComposing) {
      event.preventDefault();
    }
  };

  const startEditing = (todo: Todo) => {
    setEditingId(todo.id);
  };

  const cancelEditing = () => {
    setEditingId(null);
    window.requestAnimationFrame(() => textInputRef.current?.focus());
  };

  const handleSaveEdit = async (id: string, patch: TodoUpdate): Promise<string | null> => {
    try {
      const result = await core.updateTodo(id, patch);
      if (result.ok) {
        refresh();
        focusSession.refreshProgress();
        setEditingId((current) => (current === id ? null : current));
        return null;
      }
      if (result.error === 'TODO_NOT_FOUND') {
        refresh();
        setEditingId((current) => (current === id ? null : current));
        return null;
      }
      return result.error;
    } catch (error) {
      console.error('Failed to save task', error);
      return 'UNKNOWN';
    }
  };

  const handleDelete = async (todoId: string) => {
    try {
      const result = await core.deleteTodo(todoId);
      if (result.ok) {
        refresh();
        focusSession.refreshProgress();
        setEditingId((current) => (current === todoId ? null : current));
      }
    } catch (error) {
      console.error('Failed to delete task', error);
    }
  };

  const handleAddProject = async (name: string, color: string): Promise<boolean> => {
    try {
      const result = await core.addProject(name, color);
      if (result.ok) {
        refresh();
        return true;
      }
      return false;
    } catch (error) {
      console.error('Failed to add project', error);
      return false;
    }
  };

  const handleUpdateProject = async (
    id: string,
    patch: { name?: string; color?: string },
  ): Promise<boolean> => {
    try {
      const result = await core.updateProject(id, patch);
      if (result.ok) {
        refresh();
        return true;
      }
      return false;
    } catch (error) {
      console.error('Failed to update project', error);
      return false;
    }
  };

  const handleDeleteProject = async (id: string): Promise<void> => {
    try {
      const result = await core.deleteProject(id);
      if (result.ok) {
        refresh();
        setEditingId(null);
        setView((current) =>
          current.kind === 'project' && current.projectId === id ? { kind: 'inbox' } : current,
        );
      }
    } catch (error) {
      console.error('Failed to delete project', error);
    }
  };

  const handleAddTag = async (name: string, color: string): Promise<boolean> => {
    try {
      const result = await core.addTag(name, color);
      if (result.ok) {
        refresh();
        return true;
      }
      return false;
    } catch (error) {
      console.error('Failed to add tag', error);
      return false;
    }
  };

  const handleUpdateTag = async (
    id: string,
    patch: { name?: string; color?: string },
  ): Promise<boolean> => {
    try {
      const result = await core.updateTag(id, patch);
      if (result.ok) {
        refresh();
        return true;
      }
      return false;
    } catch (error) {
      console.error('Failed to update tag', error);
      return false;
    }
  };

  const handleDeleteTag = async (id: string): Promise<void> => {
    try {
      const result = await core.deleteTag(id);
      if (result.ok) {
        refresh();
        setEditingId(null);
        setView((current) =>
          current.kind === 'tag' && current.tagId === id ? { kind: 'inbox' } : current,
        );
      }
    } catch (error) {
      console.error('Failed to delete tag', error);
    }
  };

  const handleUpdateSettings = async (patch: Partial<Settings>): Promise<void> => {
    try {
      const result = await core.updateSettings(patch);
      if (result.ok) {
        refresh();
      }
    } catch (error) {
      console.error('Failed to update settings', error);
    }
  };

  const handleImport = async (raw: string): Promise<boolean> => {
    try {
      const result = await core.importState(raw);
      if (!result.ok) {
        return false;
      }
      refresh();
      focusSession.refreshProgress();
      setEditingId(null);
      setSearch('');
      return true;
    } catch (error) {
      console.error('Failed to import data', error);
      return false;
    }
  };

  const startEditingFromCalendar = (todo: Todo) => {
    setEditingId(todo.id);
    setSearch('');
    setView(
      todo.projectId === null
        ? { kind: 'inbox' }
        : { kind: 'project', projectId: todo.projectId },
    );
  };

  const handleSelectView = (next: View) => {
    setView(next);
    setEditingId(null);
  };

  const activeProject =
    view.kind === 'project'
      ? (projects.find((project) => project.id === view.projectId) ?? null)
      : null;
  const activeTag =
    view.kind === 'tag' ? (tags.find((tag) => tag.id === view.tagId) ?? null) : null;
  const showSearch = view.kind !== 'calendar' && view.kind !== 'stats';

  let titleNode: ReactNode;
  if (activeProject !== null) {
    titleNode = (
      <>
        <span
          className="sidebar-color-dot main-title-dot"
          style={{ backgroundColor: activeProject.color }}
          aria-hidden="true"
        />
        {activeProject.name}
      </>
    );
  } else if (activeTag !== null) {
    titleNode = (
      <>
        <span
          className="sidebar-color-dot sidebar-color-dot--tag main-title-dot"
          style={{ backgroundColor: activeTag.color }}
          aria-hidden="true"
        />
        {activeTag.name}
      </>
    );
  } else if (view.kind === 'project' || view.kind === 'tag') {
    titleNode = t('nav.inbox');
  } else {
    titleNode = t(STATIC_VIEW_TITLE_KEYS[view.kind]);
  }

  let emptyMessage: string;
  if (search.trim().length > 0) {
    emptyMessage = t('empty.search', { query: search.trim() });
  } else {
    switch (view.kind) {
      case 'inbox':
        emptyMessage = t('empty.inbox');
        break;
      case 'today':
        emptyMessage = t('empty.today');
        break;
      case 'upcoming':
        emptyMessage = t('empty.upcoming');
        break;
      case 'project':
        emptyMessage = t('empty.project');
        break;
      case 'tag':
        emptyMessage = t('empty.tag');
        break;
      default:
        emptyMessage = t('empty.all');
        break;
    }
  }
  const emptyIcon: IconName =
    search.trim().length > 0
      ? 'search'
      : view.kind === 'project'
        ? 'folder'
        : view.kind === 'tag'
          ? 'tag'
          : view.kind === 'today'
            ? 'today'
            : view.kind === 'upcoming'
              ? 'upcoming'
              : view.kind === 'inbox'
                ? 'inbox'
                : 'all';

  const composerProjectId = view.kind === 'project' ? view.projectId : null;
  const composerProject =
    composerProjectId === null
      ? null
      : (projects.find((project) => project.id === composerProjectId) ?? null);
  const replaceTarget =
    focusSession.replaceTargetId === null
      ? null
      : (todos.find((todo) => todo.id === focusSession.replaceTargetId) ?? null);
  const timedTodoText = focusSession.progress?.todo?.text ?? null;

  return (
    <div className="app-shell">
      <Sidebar
        projects={projects}
        tags={tags}
        counts={counts}
        view={view}
        collapsed={sidebarCollapsed}
        onSelectView={handleSelectView}
        onToggleCollapse={() => setSidebarCollapsed((current) => !current)}
        onAddProject={handleAddProject}
        onUpdateProject={handleUpdateProject}
        onDeleteProject={handleDeleteProject}
        onAddTag={handleAddTag}
        onUpdateTag={handleUpdateTag}
        onDeleteTag={handleDeleteTag}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="main-area">
        <header className="main-header">
          <div className="main-title-group">
            <h1 className="main-title">{titleNode}</h1>
            {showSearch && (
              <span className="main-subtitle">
                {t('view.count', { count: visibleItems.length })}
              </span>
            )}
          </div>
          <div className="main-header-actions">
            {showSearch && (
              <div className="search-box">
                <Icon name="search" size={15} />
                <input
                  ref={searchInputRef}
                  className="search-input"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t('view.searchPlaceholder')}
                  aria-label={t('view.searchAria')}
                />
                {search !== '' && (
                  <button
                    type="button"
                    className="search-clear"
                    onClick={() => {
                      setSearch('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label={t('view.clearSearch')}
                    title={t('view.clearSearch')}
                  >
                    <Icon name="x" size={14} />
                  </button>
                )}
              </div>
            )}
            <button
              type="button"
              className="header-icon-button"
              onClick={() => setShortcutsOpen(true)}
              title={t('view.shortcuts')}
              aria-label={t('view.shortcuts')}
            >
              <Icon name="question" size={18} />
            </button>
          </div>
        </header>

        {reminders.reminderTexts !== null && (
          <div className="reminder-toast" role="status">
            <div className="reminder-toast-items">
              {reminders.reminderTexts.map((reminderText, index) => (
                <span key={index}>{t('reminder.notice', { text: reminderText })}</span>
              ))}
            </div>
            <button
              type="button"
              className="reminder-toast-button"
              onClick={reminders.dismissReminder}
            >
              {t('common.gotIt')}
            </button>
          </div>
        )}

        {view.kind === 'calendar' ? (
          <div className="main-scroll">
            <CalendarView
              todos={todos}
              today={today}
              onEdit={startEditingFromCalendar}
              onToggleComplete={(id) => {
                void handleToggleComplete(id);
              }}
            />
          </div>
        ) : view.kind === 'stats' ? (
          <div className="main-scroll">
            <StatsView state={state} today={today} />
          </div>
        ) : (
          <>
            <div className="task-scroll" ref={listRef}>
              {visibleItems.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-state-icon">
                    <Icon name={emptyIcon} size={28} />
                  </span>
                  <p className="empty-state-text">{emptyMessage}</p>
                </div>
              ) : (
                <TaskList
                  items={visibleItems}
                  today={today}
                  projects={projects}
                  tags={tags}
                  hierarchyStates={hierarchyStates}
                  activeTimerTodoId={activeTodoId}
                  editingId={editingId}
                  enteringId={enteringId}
                  listCommitBusy={listCommitBusy}
                  onToggleComplete={(id) => {
                    void handleToggleComplete(id);
                  }}
                  onEdit={startEditing}
                  onCancelEdit={cancelEditing}
                  onSaveEdit={handleSaveEdit}
                  onDelete={(id) => {
                    void handleDelete(id);
                  }}
                  onIndentOutdent={(action, id) => {
                    void runHierarchyAction(action, id);
                  }}
                  onStartFocus={(id) => {
                    void focusSession.startFocus(id);
                  }}
                  onWheelFocusSteps={(id, steps) => {
                    void handleTodoWheelSteps(id, steps);
                  }}
                  onReorder={(id, targetId, placement) => {
                    void handleReorder(id, targetId, placement);
                  }}
                  onEnterAnimationEnd={(id) =>
                    setEnteringId((current) => (current === id ? null : current))
                  }
                />
              )}
            </div>
            {hint !== null && (
              <p className="hierarchy-hint" role="alert" key={hint.seq}>
                {hint.message}
              </p>
            )}
            <form className="composer" onSubmit={handleSubmit} ref={composerRef}>
              <div className="composer-context">
                {composerProject !== null
                  ? t('composer.projectHint', { name: composerProject.name })
                  : t('composer.inboxHint')}
              </div>
              <div className="composer-row">
                <input
                  ref={textInputRef}
                  className="composer-input"
                  type="text"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={handleInputKeyDown}
                  placeholder={t('composer.placeholder')}
                  aria-label={t('composer.aria')}
                  autoFocus
                />
                <span
                  className={`composer-focus-minutes${
                    isCountupFocus(state.inputFocusMinutes)
                      ? ' composer-focus-minutes--countup'
                      : ''
                  }`}
                  title={t('composer.focusMinutesTitle')}
                  aria-live="polite"
                >
                  {fmtFocusMinutes(lang, state.inputFocusMinutes)}
                </span>
                <button
                  className="composer-send"
                  type="submit"
                  aria-label={t('composer.send')}
                  title={t('composer.sendTitle')}
                  disabled={listCommitBusy}
                >
                  <EnterIcon />
                </button>
              </div>
            </form>
          </>
        )}
      </main>

      {focusSession.progress !== null && !focusSession.overlayOpen && (
        <FocusTimerBar progress={focusSession.progress} onOpen={focusSession.openOverlay} />
      )}
      {focusSession.finishedNotice !== null && (
        <FocusFinishedNotice
          todoText={focusSession.finishedNotice}
          onDismiss={focusSession.dismissFinishedNotice}
        />
      )}
      {focusSession.replaceTargetId !== null && (
        <FocusReplaceDialog
          timedTodoText={timedTodoText}
          replaceTargetText={replaceTarget?.text ?? null}
          onCancel={focusSession.cancelReplace}
          onConfirm={() => {
            void focusSession.confirmReplace();
          }}
        />
      )}
      {focusSession.overlayOpen && focusSession.progress !== null && (
        <FocusOverlay
          progress={focusSession.progress}
          onPause={() => {
            void focusSession.pauseFocus();
          }}
          onResume={() => {
            void focusSession.resumeFocus();
          }}
          onEnd={() => {
            void focusSession.endFocus();
          }}
          onMinimize={focusSession.closeOverlay}
        />
      )}
      {settingsOpen && (
        <SettingsDialog
          settings={settings}
          version={appVersion}
          today={today}
          onUpdateSettings={handleUpdateSettings}
          getExportData={() => core.exportState()}
          onImport={handleImport}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
    </div>
  );
}
