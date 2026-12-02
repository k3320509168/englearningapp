import fs from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { configDefaults, defineConfig } from 'vitest/config'
import { collectMapShellPrecacheAssets, injectSwPrecacheExtra } from './scripts/sw-precache.js'

/** 建置時將離線重開地圖必需的動態分塊閉包寫入 dist/sw.js，兼顧首屏拆包與首次造訪後離線可開圖。 */
function swPrecachePlugin(): Plugin {
  let outDir = 'dist';
  let extras: string[] = [];
  return {
    name: 'sw-precache-extra',
    apply: 'build',
    configResolved(cfg) {
      outDir = cfg.build.outDir;
    },
    generateBundle(_, bundle) {
      extras = collectMapShellPrecacheAssets(bundle);
    },
    closeBundle() {
      const swPath = path.resolve(outDir, 'sw.js');
      if (!fs.existsSync(swPath)) return;
      const src = fs.readFileSync(swPath, 'utf8');
      fs.writeFileSync(swPath, injectSwPrecacheExtra(src, extras), 'utf8');
    },
  };
}

// https://vite.dev/config/
// BASE_PATH：部署到 GitHub Pages 時網址在子路徑（/englearningapp/），由部署流程設定；本機開發用 /
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), swPrecachePlugin()],
  // exFAT 外接碟上 macOS 會產生 ._ 檔，測試不要讀到
  test: { exclude: [...configDefaults.exclude, '**/._*', '**/e2e/**'] },
})
