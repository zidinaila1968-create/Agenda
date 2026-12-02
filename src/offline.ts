/** Android bundles its shell itself; its synthetic WebView origin does not serve service workers. */
export function registerOfflineShell() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || 'MesCongesAndroid' in window) return;
  const base = new URL(import.meta.env.BASE_URL, window.location.href);
  navigator.serviceWorker.register(new URL('sw.js', base).href, { scope: base.pathname })
    .catch(error => console.warn('Le mode hors ligne n’a pas pu être préparé.', error));
}
