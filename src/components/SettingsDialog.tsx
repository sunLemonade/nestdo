import { useEffect, useState } from 'react';
import type { LanguagePreference, Settings, ThemePreference } from '../core/types';
import { useI18n } from '../i18n';
import { checkForAppUpdate, pickTextFile, saveTextFile } from '../platform/desktop';
import { Icon } from './Icon';

const THEME_OPTIONS: readonly ThemePreference[] = ['system', 'light', 'dark'];

interface SettingsDialogProps {
  settings: Settings;
  version: string;
  today: string;
  onUpdateSettings: (patch: Partial<Settings>) => Promise<void>;
  getExportData: () => string;
  onImport: (raw: string) => Promise<boolean>;
  onClose: () => void;
}

export function SettingsDialog({
  settings,
  version,
  today,
  onUpdateSettings,
  getExportData,
  onImport,
  onClose,
}: SettingsDialogProps) {
  const { t } = useI18n();
  const [dataStatus, setDataStatus] = useState<string | null>(null);
  const [dataBusy, setDataBusy] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleExport = async () => {
    if (dataBusy) {
      return;
    }
    setDataStatus(null);
    setDataBusy(true);
    try {
      const outcome = await saveTextFile(`nestdo-export-${today}.json`, getExportData());
      if (outcome === 'saved') {
        setDataStatus(t('settings.exportDone'));
      } else if (outcome === 'failed') {
        setDataStatus(t('settings.exportFailed'));
      }
    } finally {
      setDataBusy(false);
    }
  };

  const handleImport = async () => {
    if (dataBusy) {
      return;
    }
    setDataStatus(null);
    setDataBusy(true);
    try {
      const picked = await pickTextFile();
      if (picked.status === 'cancelled') {
        return;
      }
      if (picked.status === 'failed') {
        setDataStatus(t('settings.importFailed'));
        return;
      }
      if (!window.confirm(t('settings.importConfirm'))) {
        return;
      }
      const ok = await onImport(picked.content);
      setDataStatus(ok ? t('settings.imported') : t('settings.importFailed'));
    } finally {
      setDataBusy(false);
    }
  };

  const handleCheckUpdates = async () => {
    if (checking) {
      return;
    }
    setUpdateStatus(null);
    setChecking(true);
    try {
      const outcome = await checkForAppUpdate();
      switch (outcome.status) {
        case 'unsupported':
          setUpdateStatus(t('settings.updateDesktopOnly'));
          break;
        case 'up-to-date':
          setUpdateStatus(t('settings.upToDate'));
          break;
        case 'available':
          setUpdateStatus(t('settings.updateAvailable', { version: outcome.version }));
          break;
        case 'error':
          setUpdateStatus(t('settings.updateError'));
          break;
      }
    } finally {
      setChecking(false);
    }
  };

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
        className="modal settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <div className="modal-header">
          <h2 id="settings-title" className="modal-title">
            {t('settings.title')}
          </h2>
          <button
            type="button"
            className="header-icon-button"
            onClick={onClose}
            aria-label={t('settings.close')}
            title={t('settings.close')}
          >
            <Icon name="x" size={18} />
          </button>
        </div>

        <div className="modal-body">
          <section className="settings-section">
            <h3 className="settings-section-title">{t('settings.appearance')}</h3>
            <div className="settings-row">
              <span className="settings-label">{t('settings.theme')}</span>
              <div className="settings-options" role="group" aria-label={t('settings.theme')}>
                {THEME_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`settings-option${
                      settings.theme === option ? ' settings-option--active' : ''
                    }`}
                    aria-pressed={settings.theme === option}
                    onClick={() => {
                      void onUpdateSettings({ theme: option });
                    }}
                  >
                    {t(`settings.theme.${option}`)}
                  </button>
                ))}
              </div>
            </div>
            <div className="settings-row">
              <label className="settings-label" htmlFor="settings-language">
                {t('settings.language')}
              </label>
              <select
                id="settings-language"
                className="settings-select"
                value={settings.language}
                onChange={(event) => {
                  void onUpdateSettings({ language: event.target.value as LanguagePreference });
                }}
              >
                <option value="system">{t('settings.language.system')}</option>
                <option value="zh">中文</option>
                <option value="en">English</option>
              </select>
            </div>
          </section>

          <section className="settings-section">
            <h3 className="settings-section-title">{t('settings.behavior')}</h3>
            <label className="settings-checkbox-row">
              <input
                type="checkbox"
                checked={settings.minimizeToTray}
                onChange={(event) => {
                  void onUpdateSettings({ minimizeToTray: event.target.checked });
                }}
              />
              <span>
                <span className="settings-checkbox-label">{t('settings.minimizeToTray')}</span>
                <span className="settings-hint">{t('settings.minimizeToTrayHint')}</span>
              </span>
            </label>
            <div className="settings-static">
              <span className="settings-checkbox-label">{t('settings.globalShortcut')}</span>
              <span className="settings-hint">{t('settings.globalShortcutHint')}</span>
            </div>
          </section>

          <section className="settings-section">
            <h3 className="settings-section-title">{t('settings.data')}</h3>
            <p className="settings-hint">{t('settings.dataHint')}</p>
            <div className="settings-actions">
              <button
                type="button"
                className="todo-action"
                disabled={dataBusy}
                onClick={() => {
                  void handleExport();
                }}
              >
                {t('settings.export')}
              </button>
              <button
                type="button"
                className="todo-action"
                disabled={dataBusy}
                onClick={() => {
                  void handleImport();
                }}
              >
                {t('settings.import')}
              </button>
              <span className="settings-hint">{t('settings.importHint')}</span>
            </div>
            {dataStatus !== null && (
              <p className="settings-status" role="status">
                {dataStatus}
              </p>
            )}
          </section>

          <section className="settings-section">
            <h3 className="settings-section-title">{t('settings.updates')}</h3>
            <div className="settings-actions">
              <button
                type="button"
                className="todo-action"
                disabled={checking}
                onClick={() => {
                  void handleCheckUpdates();
                }}
              >
                {checking ? t('settings.updateChecking') : t('settings.checkUpdates')}
              </button>
              {updateStatus !== null && (
                <span className="settings-status" role="status">
                  {updateStatus}
                </span>
              )}
            </div>
          </section>

          <section className="settings-section">
            <h3 className="settings-section-title">{t('settings.about')}</h3>
            <p className="settings-hint">{t('settings.aboutText', { version })}</p>
          </section>
        </div>
      </div>
    </div>
  );
}
