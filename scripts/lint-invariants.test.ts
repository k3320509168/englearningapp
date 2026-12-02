import { describe, expect, it } from 'vitest';
import {
  checkConflictMarkers,
  checkCssArchitecture,
  checkDocsConsistency,
  checkRadioA11y,
  checkRuntimeAndTestInvariants,
  checkSwAndBuildInvariants,
} from './lint-invariants';

describe('lint-invariants', () => {
  it('flags unresolved git conflict markers while ignoring normal horizontal rules', () => {
    expect(checkConflictMarkers('a.md', 'normal text\n===\n---\n')).toEqual([]);
    const errs = checkConflictMarkers('AGENTS.md', '<<<<<<< HEAD\nfoo\n=======\nbar\n>>>>>>> origin/main\n');
    expect(errs).toHaveLength(3);
  });

  it('validates active AGENTS.md and PM_STATUS.md ownership without false passes on conflicting roles', () => {
    expect(
      checkDocsConsistency(
        '## 現行分工\n- **Antigravity 是主要程式建構者**\n分支 `agy/round5`\n## 目前進度\n舊版 `feat/round4`',
        '# PM_STATUS\n**Antigravity 是主要程式建構者**\n## 1. 歷史分工\nGPT 成為主要的 Coder',
      ),
    ).toEqual([]);

    const bad = checkDocsConsistency(
      '## 現行分工\n- **Codex 是主要程式建構者**\n## 目前進度',
      '# PM_STATUS\nGPT 成為主要的 Coder\n## 1. 歷史分工\n',
    );
    expect(bad).toHaveLength(5);
  });

  it('validates accessible names on role="radio", role={"radio"}, aria-label={null}, and label htmlFor association', () => {
    // 可見文字、非空 aria-label、包在 <label> 內，或以 htmlFor 關聯的原生 radio 皆應通過
    expect(checkRadioA11y('Char.tsx', '<button role="radio">劍士</button>')).toEqual([]);
    expect(
      checkRadioA11y(
        'SettingsModal.tsx',
        '<button role="radio" aria-checked={a === b} onClick={() => set(b)} aria-label={label}>{label}</button>',
      ),
    ).toEqual([]);
    expect(checkRadioA11y('CaravanModal.tsx', '<label><input type="radio" name="x" />路線 A</label>')).toEqual([]);
    expect(checkRadioA11y('HtmlFor.tsx', '<><label htmlFor="r">選項 A</label><input id="r" type="radio" /></>')).toEqual([]);

    // 空字串、null、undefined 之 aria-label、僅含 aria-hidden 圖示或 role={"radio"} 無名稱皆應失敗
    expect(checkRadioA11y('Bad1.tsx', '<button role="radio" aria-label="" />')).toHaveLength(1);
    expect(checkRadioA11y('Bad2.tsx', '<button role="radio" aria-label={null} />')).toHaveLength(1);
    expect(checkRadioA11y('Bad3.tsx', '<button role={"radio"} />')).toHaveLength(1);
    expect(checkRadioA11y('Bad4.tsx', '<button role="radio"><span aria-hidden="true">⚔</span></button>')).toHaveLength(1);
    expect(checkRadioA11y('Bad5.tsx', '<input type="radio" />')).toHaveLength(1);
  });

  it('guards Service Worker precache AST markers, waitUntil-wrapped skipWaiting, and active plugins list in vite.config.ts', () => {
    const validSw = `
      const CACHE = /* __SW_CACHE_VERSION__ */ 'english-rpg-v4';
      const PRECACHE_EXTRA = /* __SW_PRECACHE_EXTRA__ */ [];
      self.addEventListener('install', (e) => {
        e.waitUntil(precache().then(() => self.skipWaiting()));
      });
    `;
    const validVite = `
      function swPrecachePlugin() { return { name: 'x' }; }
      export default defineConfig({ plugins: [react(), swPrecachePlugin()] });
    `;
    expect(checkSwAndBuildInvariants(validSw, validVite)).toEqual([]);

    // 即使保留函式定義，未啟用 swPrecachePlugin() 必須失敗
    expect(
      checkSwAndBuildInvariants(validSw, 'function swPrecachePlugin() {} export default defineConfig({ plugins: [react()] });'),
    ).toHaveLength(1);

    // 移除 e.waitUntil 包覆時必須失敗
    const noWaitUntilSw = `
      const CACHE = /* __SW_CACHE_VERSION__ */ 'v4';
      const PRECACHE_EXTRA = /* __SW_PRECACHE_EXTRA__ */ [];
      self.addEventListener('install', (e) => {
        precache().then(() => self.skipWaiting());
      });
    `;
    expect(checkSwAndBuildInvariants(noWaitUntilSw, validVite)).toHaveLength(1);
  });

  it('guards AST structure of Caravan PracticeBoundary, startLevel Array.from index, BattleHUD expressions, and rollover buffer', () => {
    const valid = {
      caravanModal: `
        export function M() {
          return (
            <PracticeBoundary onRetry={() => {
              LazyCaravanWritingPractice.retry();
              LazyCaravanSpeakingPractice.retry();
              LazyOpenWritingTaskPanel.retry();
            }}>
              <LazyCaravanWritingPractice />
              <LazyCaravanSpeakingPractice />
              <LazyOpenWritingTaskPanel />
            </PracticeBoundary>
          );
        }
      `,
      startLevel: `
        export function beginLevel() {
          const missing = Array.from({ length: region + 1 }, (_, i) => i).filter(i => !isBankLoaded(i));
          void Promise.all(missing.map(i => loadBank(i)));
        }
      `,
      battleHud: `
        const hud = {
          stageProgress: \`\${stageInMap(s.stageIdx)}/\${MAP_SIZE}\`,
          regionProgress: \`全區 \${s.stageIdx + 1}/\${count}\`,
        };
      `,
      dateRolloverSpec: "const beforeMidnight = new Date('2026-11-22T23:58:00+08:00');",
    };
    expect(checkRuntimeAndTestInvariants(valid)).toEqual([]);

    // 驗證 Codex 構造的三項 AST 繞過案例均會被擋下
    const bypassed = {
      caravanModal: `
        export function M() {
          return <>
            <PracticeBoundary onRetry={() => {}}><div /></PracticeBoundary>
            <LazyCaravanWritingPractice /><LazyCaravanSpeakingPractice /><LazyOpenWritingTaskPanel />
          </>;
        }
      `,
      startLevel: `
        export function beginLevel() {
          const missing = Array.from({ length: region + 1 }, (_, i) => region).filter(i => !isBankLoaded(i));
          void Promise.all(missing.map(i => loadBank(i)));
        }
      `,
      battleHud: `
        const hud = {
          stageProgress: "stageInMap MAP_SIZE",
          regionProgress: "全區",
        };
      `,
      dateRolloverSpec: "const beforeMidnight = new Date('2026-11-22T23:59:55+08:00');",
    };
    expect(checkRuntimeAndTestInvariants(bypassed)).toHaveLength(4);
  });

  it('guards sequential ordered CSS split in src/index.css and forbids mixed @layer rules', () => {
    const validIndex = `
      @import "./styles/01-tokens.css";
      @import "./styles/02-core-ui.css";
      @import "./styles/03-modes-story.css";
      @import "./styles/04-layout-c8.css";
      @import "./styles/05-codex-polish.css";
    `;
    expect(checkCssArchitecture(validIndex, { '01-tokens.css': ':root {}' })).toEqual([]);
    expect(checkCssArchitecture('@import "./styles/04-layout-c8.css";', {})).toHaveLength(1);
    expect(checkCssArchitecture(validIndex, { '02-core-ui.css': '@layer base { .btn {} }' })).toHaveLength(1);
  });
});
