import { nativeNightMode, nativeTheme } from './native-shell';

export type ThemePref = 'system' | 'light' | 'dark';
export const THEME_KEY = 'mes-conges-theme';

export function readTheme(): ThemePref {
  try { const v = window.localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch { return 'system'; }
}
function systemDark() {
  const native = nativeNightMode();
  if (native !== undefined) return native;
  try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { return false; }
}
export function resolvedDark(pref = readTheme()) { return pref === 'dark' || (pref === 'system' && systemDark()); }

export function applyTheme(pref = readTheme()) {
  const dark = resolvedDark(pref);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#111814' : '#f8f9f6');
  nativeTheme(dark);
  return dark;
}
export function changeTheme(pref: ThemePref) {
  try { if (pref === 'system') window.localStorage.removeItem(THEME_KEY); else window.localStorage.setItem(THEME_KEY, pref); } catch { /* Session only. */ }
  return applyTheme(pref);
}
/** Follows the system setting while the preference is « system ». */
export function watchSystemTheme() {
  try {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => { if (readTheme() === 'system') applyTheme(); };
    query.addEventListener?.('change', listener);
    return () => query.removeEventListener?.('change', listener);
  } catch { return () => undefined; }
}
