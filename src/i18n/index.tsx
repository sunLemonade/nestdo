import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { LanguagePreference } from '../core/types';
import { messages, type Language, type MessageKey } from './messages';

export type { Language, MessageKey };

export function resolveLanguage(preference: LanguagePreference): Language {
  if (preference === 'zh' || preference === 'en') {
    return preference;
  }
  const navigatorLanguage =
    typeof navigator !== 'undefined' && typeof navigator.language === 'string'
      ? navigator.language
      : 'en';
  return navigatorLanguage.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function createTranslator(lang: Language): Translate {
  const dictionary = messages[lang];
  return (key, vars) => {
    let text = dictionary[key];
    if (vars !== undefined) {
      for (const [name, value] of Object.entries(vars)) {
        text = text.split(`{${name}}`).join(String(value));
      }
    }
    return text;
  };
}

interface I18nValue {
  lang: Language;
  t: Translate;
}

const I18nContext = createContext<I18nValue>({ lang: 'en', t: createTranslator('en') });

export function I18nProvider({ lang, children }: { lang: Language; children: ReactNode }) {
  const value = useMemo<I18nValue>(() => ({ lang, t: createTranslator(lang) }), [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}

export function errorMessageKey(error: string): MessageKey | null {
  switch (error) {
    case 'EMPTY_TEXT':
      return 'edit.errorEmpty';
    case 'INVALID_NAME':
    case 'INVALID_COLOR':
      return 'form.errorName';
    default:
      return null;
  }
}
