import { useEffect } from 'react';
import { useI18n, type MessageKey } from '../i18n';
import { Icon } from './Icon';

interface ShortcutsDialogProps {
  onClose: () => void;
}

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') {
    return false;
  }
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export function ShortcutsDialog({ onClose }: ShortcutsDialogProps) {
  const { t } = useI18n();
  const mod = isMacPlatform() ? '⌘' : 'Ctrl';

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const shortcuts: Array<{ keys: string[]; labelKey: MessageKey }> = [
    { keys: [mod, 'N'], labelKey: 'shortcuts.newTask' },
    { keys: [mod, 'F'], labelKey: 'shortcuts.search' },
    { keys: ['Tab'], labelKey: 'shortcuts.indent' },
    { keys: ['Shift', 'Tab'], labelKey: 'shortcuts.outdent' },
    { keys: [mod, 'Shift', 'N'], labelKey: 'shortcuts.global' },
    { keys: ['?'], labelKey: 'shortcuts.help' },
    { keys: ['Esc'], labelKey: 'shortcuts.escape' },
  ];

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="modal shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
      >
        <div className="modal-header">
          <h2 id="shortcuts-title" className="modal-title">
            {t('shortcuts.title')}
          </h2>
          <button
            type="button"
            className="header-icon-button"
            onClick={onClose}
            aria-label={t('shortcuts.close')}
            title={t('shortcuts.close')}
          >
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="modal-body">
          <ul className="shortcuts-list">
            {shortcuts.map((shortcut) => (
              <li key={shortcut.labelKey} className="shortcuts-row">
                <span className="shortcuts-keys">
                  {shortcut.keys.map((key, index) => (
                    <span key={`${shortcut.labelKey}-${index}`}>
                      {index > 0 && <span className="shortcuts-plus">+</span>}
                      <kbd className="kbd">{key}</kbd>
                    </span>
                  ))}
                </span>
                <span className="shortcuts-label">{t(shortcut.labelKey)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
