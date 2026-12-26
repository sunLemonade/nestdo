import { describeFocusView } from './i18n/format';
import { useI18n } from './i18n';
import type { FocusProgress } from './core/todoCore';

interface FocusOverlayProps {
  progress: FocusProgress;
  onPause: () => void;
  onResume: () => void;
  onEnd: () => void;
  onMinimize: () => void;
}

/** 专注界面：全屏覆盖层，展示当前待办、时间数字与暂停/继续、结束控制。 */
export function FocusOverlay({
  progress,
  onPause,
  onResume,
  onEnd,
  onMinimize,
}: FocusOverlayProps) {
  const { lang, t } = useI18n();
  const { paused, modeText, timeCaption, timeText, todoText } = describeFocusView(lang, progress);

  return (
    <div className="focus-overlay" role="dialog" aria-modal="true" aria-label={t('focus.overlayAria')}>
      <button
        className="focus-overlay-minimize"
        type="button"
        onClick={onMinimize}
        title={t('focus.minimizeTitle')}
      >
        {t('focus.minimize')}
      </button>
      <div className="focus-overlay-body">
        <p className={`focus-overlay-mode${paused ? ' focus-overlay-mode--paused' : ''}`}>
          {modeText}
          {paused ? ` · ${t('focus.paused')}` : ''}
        </p>
        <h1 className="focus-overlay-todo">{todoText}</h1>
        <p className="focus-overlay-caption">{timeCaption}</p>
        <div className="focus-overlay-time" aria-label={`${timeCaption} ${timeText}`}>
          {timeText}
        </div>
        <div className="focus-overlay-controls">
          <button
            className="focus-overlay-button focus-overlay-button--primary"
            type="button"
            onClick={paused ? onResume : onPause}
          >
            {paused ? t('focus.resume') : t('focus.pause')}
          </button>
          <button
            className="focus-overlay-button focus-overlay-button--danger"
            type="button"
            onClick={onEnd}
          >
            {t('focus.end')}
          </button>
        </div>
        <p className="focus-overlay-hint">
          {paused ? t('focus.hintPaused') : t('focus.hintRunning')}
        </p>
      </div>
    </div>
  );
}
