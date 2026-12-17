/** Small native shell features (Android app only); every call is a no-op in a browser. */
type ShellBridge = {
  setLanguage?: (lang: string) => void;
  setTheme?: (dark: boolean) => void;
  nightMode?: () => boolean;
  setWidget?: (json: string) => void;
  appLockStatus?: () => string;
  setAppLock?: (enabled: boolean) => boolean;
};
const bridge = (): ShellBridge | undefined => (window as unknown as { MesCongesAndroid?: ShellBridge }).MesCongesAndroid;

export function nativeLanguage(lang: string) { try { bridge()?.setLanguage?.(lang); } catch { /* Older APK. */ } }
export function nativeTheme(dark: boolean) { try { bridge()?.setTheme?.(dark); } catch { /* Older APK. */ } }
/** System dark mode as seen by the Android app (the WebView may always report a light scheme). */
export function nativeNightMode(): boolean | undefined { try { const b = bridge(); return b?.nightMode ? !!b.nightMode() : undefined; } catch { return undefined; } }

export type WidgetData = { comp: number; annual: number; next?: string; lang: string };
let lastWidget = '';
export function nativeWidget(data: WidgetData) {
  const json = JSON.stringify(data);
  if (json === lastWidget) return;
  try { const b = bridge(); if (b?.setWidget) { b.setWidget(json); lastWidget = json; } } catch { /* Older APK. */ }
}

/** 'on' | 'off' | 'unavailable' (no screen lock on the phone) | null outside the Android app. */
export function appLockStatus(): 'on' | 'off' | 'unavailable' | null {
  try { const v = bridge()?.appLockStatus?.(); return v === 'on' || v === 'off' || v === 'unavailable' ? v : null; } catch { return null; }
}
export function setAppLock(enabled: boolean): boolean { try { return !!bridge()?.setAppLock?.(enabled); } catch { return false; } }

/**
 * The Android back button asks the page first: the handler closes a dialog, the menu or returns to the
 * dashboard and answers true; false lets Android leave the app.
 */
export function registerBackHandler(handler: () => boolean) {
  const w = window as unknown as { __mesCongesBack?: () => boolean };
  w.__mesCongesBack = handler;
  return () => { if (w.__mesCongesBack === handler) delete w.__mesCongesBack; };
}
