import { useI18n } from './i18n';

interface FocusFinishedNoticeProps {
  todoText: string;
  onDismiss: () => void;
}

/** 倒计时到点后的页内提示，可手动关闭，也会在一段时间后自动消失。 */
export function FocusFinishedNotice({ todoText, onDismiss }: FocusFinishedNoticeProps) {
  const { t } = useI18n();
  return (
    <div className="focus-finished-notice" role="status">
      <span>
        {todoText.length > 0
          ? t('focus.finishedWithText', { text: todoText })
          : t('focus.finishedNoText')}
      </span>
      <button className="focus-finished-notice-button" type="button" onClick={onDismiss}>
        {t('focus.gotIt')}
      </button>
    </div>
  );
}
