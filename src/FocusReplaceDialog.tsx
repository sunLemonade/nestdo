import { useI18n } from './i18n';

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
  const { t } = useI18n();
  const timed =
    timedTodoText !== null ? `「${timedTodoText}」` : t('focus.replacedTimedFallback');
  const target =
    replaceTargetText !== null ? `「${replaceTargetText}」` : t('focus.replacedTargetFallback');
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
        <h2 id="replace-focus-title">{t('focus.replacedTitle')}</h2>
        <p id="replace-focus-desc">{t('focus.replacedDesc', { timed, target })}</p>
        <div className="confirm-actions">
          <button className="todo-action" type="button" onClick={onCancel} autoFocus>
            {t('form.cancel')}
          </button>
          <button
            className="todo-action todo-action--primary"
            type="button"
            onClick={onConfirm}
          >
            {t('focus.replaceConfirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
