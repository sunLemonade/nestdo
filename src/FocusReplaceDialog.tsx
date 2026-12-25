interface FocusReplaceDialogProps {
  timedTodoText: string | null;
  replaceTargetText: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

/** 已有其他专注计时时，确认是否结束当前计时并开始新的专注。 */
export function FocusReplaceDialog({
  timedTodoText,
  replaceTargetText,
  onCancel,
  onConfirm,
}: FocusReplaceDialogProps) {
  return (
    <div
      className="confirm-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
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
            replaceTargetText !== null ? `「${replaceTargetText}」` : '新的专注'
          }？`}
        </p>
        <div className="confirm-actions">
          <button className="todo-action" type="button" onClick={onCancel} autoFocus>
            取消
          </button>
          <button
            className="todo-action todo-action--primary"
            type="button"
            onClick={onConfirm}
          >
            结束并开始
          </button>
        </div>
      </div>
    </div>
  );
}
