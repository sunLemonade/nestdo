import { describeFocusView } from './i18n/format';
import { useI18n } from './i18n';
import type { FocusProgress } from './core/todoCore';

interface FocusTimerBarProps {
  progress: FocusProgress;
  onOpen: () => void;
}

/** 主列表顶部的进行中计时条：展示待办与剩余/已用时间，点击回到专注界面。 */
export function FocusTimerBar({ progress, onOpen }: FocusTimerBarProps) {
  const { lang, t } = useI18n();
  const { paused, timeShortLabel, timeText, todoText } = describeFocusView(lang, progress);
  const timeLabel = `${timeShortLabel} ${timeText}`;

  return (
    <button
      className={`focus-timer-bar${paused ? ' focus-timer-bar--paused' : ''}`}
      type="button"
      onClick={onOpen}
      title={t('focus.timerBarTitle')}
      aria-label={t('focus.timerBarAria', {
        todoText,
        timeLabel,
        pausedSuffix: paused ? `, ${t('focus.paused')}` : '',
      })}
    >
      <span className="focus-timer-bar-dot" aria-hidden="true" />
      <span className="focus-timer-bar-text">{todoText}</span>
      <span className="focus-timer-bar-time">
        {timeLabel}
        {paused ? ` · ${t('focus.paused')}` : ''}
      </span>
      <span className="focus-timer-bar-hint">{t('focus.timerBarHint')}</span>
    </button>
  );
}
