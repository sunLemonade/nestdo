interface FocusFinishedNoticeProps {
  todoText: string;
  onDismiss: () => void;
}

/** 倒计时到点后的页内提示，可手动关闭，也会在一段时间后自动消失。 */
export function FocusFinishedNotice({ todoText, onDismiss }: FocusFinishedNoticeProps) {
  return (
    <div className="focus-finished-notice" role="status">
      <span>
        {todoText.length > 0 ? `专注时间到：「${todoText}」` : '专注时间到'}
      </span>
      <button className="focus-finished-notice-button" type="button" onClick={onDismiss}>
        知道了
      </button>
    </div>
  );
}
