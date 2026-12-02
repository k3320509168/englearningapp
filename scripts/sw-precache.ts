import { createHash } from 'node:crypto';

export interface BundleAssetInfo {
  type: 'asset' | 'chunk';
  name?: string;
  facadeModuleId?: string | null;
  imports?: readonly string[];
  viteMetadata?: {
    importedCss?: ReadonlySet<string>;
    importedAssets?: ReadonlySet<string>;
  };
}

const MAP_SHELL_ROOTS = [
  /\/src\/game\/MapScene\.ts$/,
  /\/src\/game\/MainScene\.ts$/,
  /\/src\/game\/art\/backgrounds\.ts$/,
  /\/src\/game\/art\/sprites\.ts$/,
  /\/src\/components\/BattleHUD\.tsx$/,
  /\/src\/components\/StoryModal\.tsx$/,
];

const HEAVY_LAZY_CHUNKS = /(?:^|\/)(?:r[0-9]|vocab-r[0-9]|generated-vocab|questionRevisions)-/;
export const SW_PRECACHE_PLACEHOLDER = '/* __SW_PRECACHE_EXTRA__ */ []';
export const SW_CACHE_VERSION_PLACEHOLDER = "/* __SW_CACHE_VERSION__ */ 'english-rpg-v4'";

/** 從 Vite build bundle 中收集首次離線重開地圖與核心介面所需的動態分塊閉包，排除大型題庫／詞庫分塊。 */
export function collectMapShellPrecacheAssets(bundle: Record<string, BundleAssetInfo>): string[] {
  const files = new Set<string>();
  const visited = new Set<string>();

  const walk = (fileName: string) => {
    if (visited.has(fileName) || HEAVY_LAZY_CHUNKS.test(fileName)) return;
    visited.add(fileName);
    const item = bundle[fileName];
    if (!item) return;
    files.add(fileName);
    if (item.type === 'chunk') {
      for (const imp of item.imports ?? []) walk(imp);
      item.viteMetadata?.importedCss?.forEach(f => files.add(f));
      item.viteMetadata?.importedAssets?.forEach(f => files.add(f));
    }
  };

  for (const [fileName, item] of Object.entries(bundle)) {
    if (item.type !== 'chunk') continue;
    const mod = item.facadeModuleId?.replace(/\\/g, '/');
    if (item.name?.includes('phaser') || (mod && MAP_SHELL_ROOTS.some(re => re.test(mod)))) {
      walk(fileName);
    }
  }

  return [...files].sort();
}

/** 將計算出的預快取分塊清單與建置識別快取版號寫入 Service Worker 原始碼。 */
export function injectSwPrecacheExtra(swSource: string, assets: readonly string[]): string {
  if (!swSource.includes(SW_PRECACHE_PLACEHOLDER)) {
    throw new Error('sw-precache-extra placeholder not found in sw.js');
  }
  if (!swSource.includes(SW_CACHE_VERSION_PLACEHOLDER)) {
    throw new Error('sw-cache-version placeholder not found in sw.js');
  }
  const digest = createHash('sha256')
    .update(JSON.stringify(assets))
    .update('\n')
    .update(swSource)
    .digest('hex')
    .slice(0, 10);
  return swSource
    .replace(SW_CACHE_VERSION_PLACEHOLDER, () => JSON.stringify(`english-rpg-${digest}`))
    .replace(SW_PRECACHE_PLACEHOLDER, () => JSON.stringify(assets));
}
