import { formatFocusTime, type FocusProgress } from './core/todoCore';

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
  const paused = progress.timer.pausedAt !== null;
  const isCountdown = progress.timer.mode === 'countdown';
  const timeText = formatFocusTime(progress);
  const todoText = progress.todo?.text ?? '已删除的待办';
  const modeText = isCountdown ? '倒计时' : '正计时';
  const caption = isCountdown ? '剩余时间' : '已用时间';

  return (
    <div className="focus-overlay" role="dialog" aria-modal="true" aria-label="专注界面">
      <button
        className="focus-overlay-minimize"
        type="button"
        onClick={onMinimize}
        title="退出专注界面，计时继续"
      >
        最小化
      </button>
      <div className="focus-overlay-body">
        <p className={`focus-overlay-mode${paused ? ' focus-overlay-mode--paused' : ''}`}>
          {modeText}
          {paused ? ' · 已暂停' : ''}
        </p>
        <h1 className="focus-overlay-todo">{todoText}</h1>
        <p className="focus-overlay-caption">{caption}</p>
        <div className="focus-overlay-time" aria-label={`${caption} ${timeText}`}>
          {timeText}
        </div>
        <div className="focus-overlay-controls">
          <button
            className="focus-overlay-button focus-overlay-button--primary"
            type="button"
            onClick={paused ? onResume : onPause}
          >
            {paused ? '继续' : '暂停'}
          </button>
          <button
            className="focus-overlay-button focus-overlay-button--danger"
            type="button"
            onClick={onEnd}
          >
            结束
          </button>
        </div>
        <p className="focus-overlay-hint">
          {paused ? '计时已暂停，继续后接着走。' : '最小化专注界面不会结束计时。'}
        </p>
      </div>
    </div>
  );
}
