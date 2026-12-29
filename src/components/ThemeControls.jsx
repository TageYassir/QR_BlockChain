import React, { useEffect, useState } from 'react';

const THEMES = ['light', 'dark'];

const ACCENTS = [
  { value: 'indigo', label: 'Indigo' },
  { value: 'teal', label: 'Teal' },
  { value: 'blue', label: 'Blue' },
  { value: 'rose', label: 'Rose' },
];

export default function ThemeControls() {
  const [theme, setTheme] = useState(
    () => localStorage.getItem('chainclaim_theme') || 'light'
  );
  const [accent, setAccent] = useState(
    () => localStorage.getItem('chainclaim_accent') || 'indigo'
  );

  useEffect(() => {
    const root = document.documentElement;

    root.dataset.theme = THEMES.includes(theme) ? theme : 'light';
    root.dataset.accent = ACCENTS.some((item) => item.value === accent)
      ? accent
      : 'indigo';

    localStorage.setItem('chainclaim_theme', root.dataset.theme);
    localStorage.setItem('chainclaim_accent', root.dataset.accent);
  }, [theme, accent]);

  const nextTheme = theme === 'dark' ? 'light' : 'dark';

  return (
    <div className="theme-controls flex items-center justify-end gap-2 px-1 pt-3">
      <button
        type="button"
        onClick={() => setTheme(nextTheme)}
        aria-label={`Switch to ${nextTheme} theme`}
        className="theme-toggle rounded-lg border px-3 py-2 text-sm font-medium"
      >
        {theme === 'dark' ? '☀ Light' : '☾ Dark'}
      </button>

      <label className="flex items-center gap-2 text-sm">
        <span className="sr-only">Accent color</span>
        <select
          value={accent}
          onChange={(event) => setAccent(event.target.value)}
          aria-label="Accent color"
          className="theme-select rounded-lg border px-2 py-2 text-sm"
        >
          {ACCENTS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
