import { useCallback, useEffect, useRef, useState } from 'react';
import type { Language } from './i18n';
import { announceFocusFinished, primeFocusAlerts } from './platform/focusAlerts';
import type {
  FocusProgress,
  FocusTimerResult,
  StartFocusOptions,
  StartFocusResult,
  TodoCore,
} from './core/todoCore';

const FOCUS_TICK_INTERVAL_MS = 250;
const FINISHED_NOTICE_DURATION_MS = 8000;

/** Runs `onEscape` when Escape is pressed while `enabled` is true. */
function useEscapeKey(enabled: boolean, onEscape: () => void): void {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        onEscape();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enabled, onEscape]);
}

interface UseFocusSessionOptions {
  core: TodoCore;
  /** Re-reads the 待办 list and persisted state from TodoCore when something changed. */
  onTodosChanged: () => void;
  lang: Language;
}

export interface FocusSession {
  progress: FocusProgress | null;
  overlayOpen: boolean;
  replaceTargetId: string | null;
  finishedNotice: string | null;
  startFocus: (id: string) => Promise<void>;
  confirmReplace: () => Promise<void>;
  cancelReplace: () => void;
  pauseFocus: () => Promise<void>;
  resumeFocus: () => Promise<void>;
  endFocus: () => Promise<void>;
  openOverlay: () => void;
  closeOverlay: () => void;
  dismissFinishedNotice: () => void;
  /** Re-reads progress after a 待办 edit/delete, closing the 专注界面 if no timer remains. */
  refreshProgress: () => void;
}

/**
 * Orchestrates the active 专注计时: polling TodoCore, pause/resume/end,
 * starting/replacing timers, the 专注界面 visibility and the due-time reminder.
 */
export function useFocusSession({
  core,
  onTodosChanged,
  lang,
}: UseFocusSessionOptions): FocusSession {
  const [progress, setProgress] = useState<FocusProgress | null>(() => core.getFocusProgress());
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [replaceTargetId, setReplaceTargetId] = useState<string | null>(null);
  const [startupFinished] = useState(() => core.getStartupFocusFinished());
  const [finishedNotice, setFinishedNotice] = useState<string | null>(() =>
    startupFinished === null ? null : (startupFinished.todo?.text ?? ''),
  );
  const startupAlertSentRef = useRef(false);
  const langRef = useRef(lang);
  langRef.current = lang;
  const timerActive = progress !== null;

  const openOverlay = useCallback(() => setOverlayOpen(true), []);
  const closeOverlay = useCallback(() => setOverlayOpen(false), []);
  const cancelReplace = useCallback(() => setReplaceTargetId(null), []);
  const dismissFinishedNotice = useCallback(() => setFinishedNotice(null), []);

  const refreshProgress = useCallback(() => {
    const next = core.getFocusProgress();
    setProgress(next);
    if (next === null) {
      setOverlayOpen(false);
    }
  }, [core]);

  /** 倒计时到点（运行中归零或启动恢复发现关闭期间到点）：显示提示并发出提醒。 */
  const showFocusFinished = useCallback(
    (todoText: string) => {
      setProgress(null);
      setOverlayOpen(false);
      setFinishedNotice(todoText);
      announceFocusFinished(todoText, langRef.current);
      onTodosChanged();
    },
    [onTodosChanged],
  );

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
        console.error('Failed to check the focus timer', error);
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

  useEscapeKey(overlayOpen, closeOverlay);
  useEscapeKey(replaceTargetId !== null, cancelReplace);

  const runStartFocus = async (
    id: string,
    options: StartFocusOptions = {},
  ): Promise<StartFocusResult | null> => {
    primeFocusAlerts();
    try {
      return await core.startFocus(id, options);
    } catch (error) {
      console.error(
        options.replace === true ? 'Failed to replace the focus timer' : 'Failed to start the focus timer',
        error,
      );
      return null;
    }
  };

  const resyncAfterMissingTodo = () => {
    onTodosChanged();
    setProgress(core.getFocusProgress());
  };

  const startFocus = async (id: string): Promise<void> => {
    const result = await runStartFocus(id);
    if (result === null) {
      return;
    }
    if (result.ok) {
      setReplaceTargetId(null);
      setProgress(core.getFocusProgress());
      setOverlayOpen(true);
      onTodosChanged();
      return;
    }
    if (result.error === 'ACTIVE_FOCUS_TIMER') {
      setReplaceTargetId(id);
      return;
    }
    if (result.error === 'TODO_NOT_FOUND') {
      resyncAfterMissingTodo();
    }
  };

  const confirmReplace = async (): Promise<void> => {
    if (replaceTargetId === null) {
      return;
    }
    const targetId = replaceTargetId;
    const result = await runStartFocus(targetId, { replace: true });
    if (result === null) {
      return;
    }
    setReplaceTargetId(null);
    if (result.ok) {
      setProgress(core.getFocusProgress());
      setOverlayOpen(true);
      onTodosChanged();
    } else if (result.error === 'TODO_NOT_FOUND') {
      resyncAfterMissingTodo();
    }
  };

  const runFocusTimerAction = async (
    action: () => Promise<FocusTimerResult>,
    logMessage: string,
  ): Promise<void> => {
    try {
      const result = await action();
      if (result.ok) {
        setProgress(core.getFocusProgress());
      } else if (result.error === 'NO_ACTIVE_FOCUS_TIMER') {
        setProgress(null);
        setOverlayOpen(false);
      }
    } catch (error) {
      console.error(logMessage, error);
    }
  };

  const pauseFocus = (): Promise<void> =>
    runFocusTimerAction(() => core.pauseFocus(), 'Failed to pause the focus timer');

  const resumeFocus = (): Promise<void> =>
    runFocusTimerAction(() => core.resumeFocus(), 'Failed to resume the focus timer');

  const endFocus = async (): Promise<void> => {
    try {
      await core.endFocus();
    } catch (error) {
      console.error('Failed to end the focus timer', error);
    }
    setProgress(core.getFocusProgress());
    setOverlayOpen(false);
    onTodosChanged();
  };

  return {
    progress,
    overlayOpen,
    replaceTargetId,
    finishedNotice,
    startFocus,
    confirmReplace,
    cancelReplace,
    pauseFocus,
    resumeFocus,
    endFocus,
    openOverlay,
    closeOverlay,
    dismissFinishedNotice,
    refreshProgress,
  };
}
