import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILD_TARGET } from '../vite.config';

// The APK uses the device's system WebView (Android 8+), which may predate recent web APIs.
const sources = readdirSync(join(__dirname))
  .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f))
  .map((f) => ({ f, text: readFileSync(join(__dirname, f), 'utf8') }));

describe('compatibilité WebView Android', () => {
  it('abaisse la syntaxe du bundle pour les WebView anciennes', () => {
    expect(BUILD_TARGET).toContain('es2019');
  });

  it('n’utilise pas d’API récentes absentes des anciennes WebView dans le code applicatif', () => {
    // Runtime APIs are not lowered by the build; use jsonClone / explicit fallbacks instead.
    const banned = /\bstructuredClone\s*\(|\.replaceAll\s*\(|\bPromise\.any\s*\(|\bObject\.hasOwn\s*\(|\.findLast(Index)?\s*\(|\.at\s*\(-/;
    const offenders = sources.filter(({ text }) => banned.test(text)).map(({ f }) => f);
    expect(offenders).toEqual([]);
  });
});
