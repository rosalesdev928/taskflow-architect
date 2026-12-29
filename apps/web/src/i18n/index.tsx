import { useSyncExternalStore } from 'react';
import { en } from './en';
import { es } from './es';

const LANGUAGE_KEY = 'taskflow.language';
const LANGUAGES = [
  { id: 'es', name: 'Español', texts: es },
  { id: 'en', name: 'English', texts: en },
];
const listeners = new Set<() => void>();

const find = (id: string | null) => LANGUAGES.find((language) => language.id === id);
let current = find(localStorage.getItem(LANGUAGE_KEY)) ?? { id: 'es', name: 'Español', texts: es };

/**
 * The texts in the chosen language. Read it while drawing, never into a constant of a module:
 * `App` draws everything again when the language changes.
 */
export let t = current.texts;
document.documentElement.lang = current.id;

function choose(language: typeof current) {
  current = language;
  t = language.texts;
  document.documentElement.lang = language.id;
  localStorage.setItem(LANGUAGE_KEY, language.id);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useLanguage = (): string => useSyncExternalStore(subscribe, () => current.id);

export function LanguageSwitch() {
  const active = useLanguage();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls.
    <div className="segmented language-switch" role="group" aria-label={t.language}>
      {LANGUAGES.map((language) => (
        <button
          key={language.id}
          type="button"
          title={language.name}
          aria-pressed={active === language.id}
          onClick={() => choose(language)}
        >
          <span aria-hidden="true">{language.id.toUpperCase()}</span>
          <span className="visually-hidden" lang={language.id}>
            {language.name}
          </span>
        </button>
      ))}
    </div>
  );
}
