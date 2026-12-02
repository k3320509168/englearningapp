import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  collectMapShellPrecacheAssets,
  injectSwPrecacheExtra,
  SW_CACHE_VERSION_PLACEHOLDER,
  SW_PRECACHE_PLACEHOLDER,
} from './sw-precache';

describe('sw-precache', () => {
  it('收集地圖畫布、Phaser 與戰場/劇情分塊閉包，並排除大型按需題庫與詞庫分塊', () => {
    const assets = collectMapShellPrecacheAssets({
      'assets/MapScene-1.js': {
        type: 'chunk',
        facadeModuleId: '/repo/src/game/MapScene.ts',
        imports: ['assets/phaser.esm-1.js', 'assets/sprites-1.js', 'assets/r0-1.js'],
        viteMetadata: { importedCss: new Set(['assets/index-1.css']), importedAssets: new Set(['assets/font.woff2']) },
      },
      'assets/MainScene-1.js': {
        type: 'chunk',
        facadeModuleId: '/repo/src/game/MainScene.ts',
        imports: ['assets/phaser.esm-1.js', 'assets/vocab-r0-1.js'],
      },
      'assets/phaser.esm-1.js': { type: 'chunk', name: 'phaser.esm', imports: [] },
      'assets/sprites-1.js': { type: 'chunk', facadeModuleId: '/repo/src/game/art/sprites.ts', imports: [] },
      'assets/r0-1.js': { type: 'chunk', imports: [] },
      'assets/vocab-r0-1.js': { type: 'chunk', imports: [] },
      'assets/generated-vocab-1.js': { type: 'chunk', imports: [] },
      'assets/questionRevisions-1.js': { type: 'chunk', imports: [] },
    });

    expect(assets).toContain('assets/MapScene-1.js');
    expect(assets).toContain('assets/MainScene-1.js');
    expect(assets).toContain('assets/phaser.esm-1.js');
    expect(assets).toContain('assets/sprites-1.js');
    expect(assets).toContain('assets/index-1.css');
    expect(assets).toContain('assets/font.woff2');
    expect(assets).not.toContain('assets/r0-1.js');
    expect(assets).not.toContain('assets/vocab-r0-1.js');
    expect(assets).not.toContain('assets/generated-vocab-1.js');
    expect(assets).not.toContain('assets/questionRevisions-1.js');
  });

  it('public/sw.js 具備獨立版號與預快取標記、失敗時中止安裝且可安全注入不同建置版號', () => {
    const sw = fs.readFileSync('public/sw.js', 'utf8');
    expect(sw).toContain(SW_PRECACHE_PLACEHOLDER);
    expect(sw).toContain(SW_CACHE_VERSION_PLACEHOLDER);
    expect(sw).toContain('e.waitUntil(precache().then(() => self.skipWaiting()));');
    const out1 = injectSwPrecacheExtra(sw, ['assets/MapScene-1.js']);
    const out2 = injectSwPrecacheExtra(sw, ['assets/MapScene-2.js']);
    expect(out1).toContain('const PRECACHE_EXTRA = ["assets/MapScene-1.js"];');
    expect(out1).toMatch(/const CACHE = "english-rpg-[0-9a-f]{10}";/);
    expect(out1).not.toBe(out2);
    expect(() => injectSwPrecacheExtra('const x = 1;', [])).toThrow();
  });

  it('預快取失敗時中止 install 且不呼叫 skipWaiting、不覆寫舊快取；成功後 activate 只清舊版', async () => {
    const sw = injectSwPrecacheExtra(fs.readFileSync('public/sw.js', 'utf8'), ['assets/MapScene-1.js']);
    const expectedCache = sw.match(/const CACHE = "([^"]+)";/)?.[1];
    expect(expectedCache).toBeTruthy();

    const runSw = (failPrecache: boolean) => {
      const listeners: Record<string, (e: { waitUntil: (p: Promise<unknown>) => void }) => void> = {};
      const cacheStores = new Map<string, Set<string>>([['english-rpg-old', new Set(['/englearningapp/'])]]);
      const skipWaiting = vi.fn();
      const claim = vi.fn(() => Promise.resolve());
      const fakeCaches = {
        open: async (name: string) => {
          if (!cacheStores.has(name)) cacheStores.set(name, new Set());
          return {
            addAll: async (urls: string[]) => {
              if (failPrecache) throw new Error('network failed');
              urls.forEach(u => cacheStores.get(name)!.add(u));
            },
            put: async (url: string) => { cacheStores.get(name)!.add(url); },
          };
        },
        keys: async () => [...cacheStores.keys()],
        delete: async (k: string) => cacheStores.delete(k),
      };
      const fakeSelf = {
        registration: { scope: 'https://example.com/englearningapp/' },
        location: { origin: 'https://example.com', href: 'https://example.com/englearningapp/sw.js' },
        addEventListener: (type: string, fn: (e: { waitUntil: (p: Promise<unknown>) => void }) => void) => { listeners[type] = fn; },
        skipWaiting,
        clients: { claim },
      };
      const fakeFetch = async () => ({
        ok: true,
        text: async () => '<script src="./assets/index-1.js"></script>',
      });
      new Function('self', 'caches', 'fetch', sw)(fakeSelf, fakeCaches, fakeFetch);
      return { listeners, cacheStores, skipWaiting, claim };
    };

    const failed = runSw(true);
    let failPromise: Promise<unknown> | undefined;
    failed.listeners.install({ waitUntil: p => { failPromise = p; } });
    await expect(failPromise).rejects.toThrow('network failed');
    expect(failed.skipWaiting).not.toHaveBeenCalled();
    expect(failed.cacheStores.has('english-rpg-old')).toBe(true);

    const ok = runSw(false);
    let installPromise: Promise<unknown> | undefined;
    ok.listeners.install({ waitUntil: p => { installPromise = p; } });
    await installPromise;
    expect(ok.skipWaiting).toHaveBeenCalledTimes(1);
    expect(ok.cacheStores.get(expectedCache!)).toContain('https://example.com/englearningapp/assets/MapScene-1.js');

    let activatePromise: Promise<unknown> | undefined;
    ok.listeners.activate({ waitUntil: p => { activatePromise = p; } });
    await activatePromise;
    expect(ok.claim).toHaveBeenCalledTimes(1);
    expect(ok.cacheStores.has('english-rpg-old')).toBe(false);
    expect(ok.cacheStores.has(expectedCache!)).toBe(true);
  });
});
