import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

// Build a small, versioned cache of bundled static files only (never personal data).
function offlineShell(): Plugin {
  let outDir = '';
  return {
    name: 'offline-shell',
    apply: 'build',
    configResolved(config) { outDir = config.build.outDir; },
    async closeBundle() {
      async function files(dir: string): Promise<string[]> {
        const items = await readdir(dir, { withFileTypes: true });
        const nested = await Promise.all(items.map(item => item.isDirectory() ? files(join(dir, item.name)) : [join(dir, item.name)]));
        return nested.flat();
      }
      const worker = await readFile('scripts/offline-worker.js', 'utf8');
      const paths = (await files(outDir)).filter(p => !p.endsWith('.map') && !p.endsWith(`${sep}sw.js`)).sort();
      const hash = createHash('sha256');
      hash.update(worker);
      for (const path of paths) { hash.update(relative(outDir, path)); hash.update(await readFile(path)); }
      const entries = paths.map(p => relative(outDir, p).split(sep).join('/'));
      await writeFile(join(outDir, 'sw.js'), worker.replace('__CACHE_VERSION__', JSON.stringify(hash.digest('hex').slice(0, 20))).replace('__PRECACHE_FILES__', JSON.stringify(entries)));
    },
  };
}
// The APK runs in the device's system WebView (Android 8+), which can be older than Vite's
// default target: lower syntax such as `??=` so an outdated WebView can still parse the bundle.
export const BUILD_TARGET = ['es2019', 'chrome70'];
export default defineConfig({ base: './', plugins: [react(), offlineShell()], build: { target: BUILD_TARGET }, server: { host: '0.0.0.0', allowedHosts: true } });
