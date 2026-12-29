import { Monitor, Moon, Sun } from 'lucide-react';
import { useState } from 'react';

// Also read by public/theme.js.
const THEME_KEY = 'taskflow.theme';
const THEMES = [
  { id: 'light', label: 'Claro', Icon: Sun },
  { id: 'dark', label: 'Oscuro', Icon: Moon },
  { id: 'system', label: 'Como el sistema', Icon: Monitor },
];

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
    <div className="segmented theme-switch" role="group" aria-label="Tema">
      {THEMES.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          title={label}
          aria-pressed={theme === id}
          onClick={() => choose(id)}
        >
          <Icon aria-hidden="true" />
          <span className="visually-hidden">{label}</span>
        </button>
      ))}
    </div>
  );
}
