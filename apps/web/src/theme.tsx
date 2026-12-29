import { Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { t } from './i18n';

// Also read by public/theme.js.
const THEME_KEY = 'taskflow.theme';
const THEMES = [
  { id: 'light', Icon: Sun },
  { id: 'dark', Icon: Moon },
  { id: 'system', Icon: Monitor },
] as const;

export function ThemeSwitch() {
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_KEY) ?? 'system');

  function choose(id: string) {
    setTheme(id);
    if (id === 'system') {
      localStorage.removeItem(THEME_KEY);
      delete document.documentElement.dataset.theme;
    } else {
      localStorage.setItem(THEME_KEY, id);
      document.documentElement.dataset.theme = id;
    }
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls.
    <div className="segmented theme-switch" role="group" aria-label={t.theme.title}>
      {THEMES.map(({ id, Icon }) => (
        <button
          key={id}
          type="button"
          title={t.theme[id]}
          aria-pressed={theme === id}
          onClick={() => choose(id)}
        >
          <Icon aria-hidden="true" />
          <span className="visually-hidden">{t.theme[id]}</span>
        </button>
      ))}
    </div>
  );
}
