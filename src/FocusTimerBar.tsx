import { formatFocusTime, type FocusProgress } from './core/todoCore';

interface FocusTimerBarProps {
  progress: FocusProgress;
  onOpen: () => void;
}

/** 主列表顶部的进行中计时条：展示待办与剩余/已用时间，点击回到专注界面。 */
export function FocusTimerBar({ progress, onOpen }: FocusTimerBarProps) {
  const paused = progress.timer.pausedAt !== null;
  const isCountdown = progress.timer.mode === 'countdown';
  const timeText = formatFocusTime(progress);
  const todoText = progress.todo?.text ?? '已删除的待办';
  const timeLabel = isCountdown ? `剩余 ${timeText}` : `已用 ${timeText}`;
  const pausedSuffix = paused ? '，已暂停' : '';

  return (
    <button
      className={`focus-timer-bar${paused ? ' focus-timer-bar--paused' : ''}`}
      type="button"
      onClick={onOpen}
      title="点击返回专注界面"
      aria-label={`进行中的专注计时：${todoText}，${timeLabel}${pausedSuffix}。点击返回专注界面`}
    >
      <span className="focus-timer-bar-dot" aria-hidden="true" />
      <span className="focus-timer-bar-text">{todoText}</span>
      <span className="focus-timer-bar-time">
        {timeLabel}
        {paused ? ' · 已暂停' : ''}
      </span>
      <span className="focus-timer-bar-hint">返回专注</span>
    </button>
  );
}
