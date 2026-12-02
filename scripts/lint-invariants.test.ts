import { describe, expect, it } from 'vitest';
import {
  checkConflictMarkers,
  checkCssArchitecture,
  checkCssContrastAndTypography,
  checkDocsConsistency,
  checkIconOnlyButtonA11y,
  checkModalFocusContract,
  checkRadioA11y,
  checkRuntimeAndTestInvariants,
  checkSwAndBuildInvariants,
  checkZeroPhaserUiLeak,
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
      @import "./styles/06-surfaces-themes.css";
    `;
    expect(checkCssArchitecture(validIndex, { '01-tokens.css': ':root {}' })).toEqual([]);
    expect(checkCssArchitecture('@import "./styles/04-layout-c8.css";', {}).length).toBeGreaterThanOrEqual(1);
    expect(checkCssArchitecture(`/* ${validIndex} */`, {}).length).toBeGreaterThanOrEqual(1);
    expect(checkCssArchitecture(validIndex, { '02-core-ui.css': '@layer base { .btn {} }' })).toHaveLength(1);
    expect(checkCssArchitecture(validIndex, { '06-surfaces-themes.css': '@import "./override.css";' })).toHaveLength(1);
  });

  it('enforces WCAG contrast thresholds and readable English/digit typography across CSS cascade scopes', () => {
    const validTokens = `
      :root {
        --bg: #101127;
        --text: #f1f0f8;
        --accent: #ffd15c;
        --surface-slate: #1b1f3a;
        --surface-vellum: #232033;
        --vellum-border: #8f744d;
        --vellum-ink: #f3ecdc;
        --vellum-muted: #c5bcd1;
        --surface-astral: #1a1834;
        --astral-border: #7869b8;
        --font-num: "UiDigits", "Press Start 2P", monospace;
        --font-word: "Segoe UI", Arial, sans-serif;
      }
    `;
    expect(checkCssContrastAndTypography(validTokens)).toEqual([]);

    const badTokens = validTokens
      .replace('#f3ecdc', '#332f48')
      .replace('"UiDigits", "Press Start 2P"', '"Press Start 2P"')
      .replace('"Segoe UI"', '"Press Start 2P"');
    expect(checkCssContrastAndTypography(badTokens).length).toBeGreaterThanOrEqual(3);

    // 局部低對比覆寫（含跨規則同 selector 累積覆寫）與禁用選項像素字型覆寫皆不可假過
    expect(
      checkCssContrastAndTypography(validTokens, {
        '06-surfaces-themes.css': `
          .modal.surface-vellum { --vellum-ink: #2c2841; }
          .game-shell { --text: #aaaaaa; }
          .game-shell { --bg: #666666; }
          .option-btn { font-family: "Pixelify Sans", sans-serif; }
        `,
      }).length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('forbids UI theme modules and React components from importing or re-exporting Phaser/backgrounds', () => {
    expect(
      checkZeroPhaserUiLeak({
        'src/game/regionTheme.ts': `import type { Region } from './regions'; export const ok = 1;`,
        'src/components/Good.tsx': `import type Phaser from 'phaser'; export function Good() { return <div />; }`,
      }),
    ).toEqual([]);

    expect(
      checkZeroPhaserUiLeak({
        'src/game/regionTheme.ts': `import { THEMES } from './art/backgrounds'; export const leak = THEMES;`,
        'src/components/Bad.tsx': `import Phaser from 'phaser'; export const scene = Phaser.Scene;`,
        'src/components/ReexportBad.tsx': `export { default } from 'phaser';`,
        'src/components/TplBad.tsx': 'export const load = () => import(`phaser`);',
        'src/components/DynBad.tsx': 'export const load = (p: string) => import(p);',
      }),
    ).toHaveLength(5);
  });

  it('guards Modal dialog focus trap contract (blocking dummy-string bypasses) and strict button a11y', () => {
    const validModal = `
      export default function Modal() {
        useEffect(() => {
          const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { onCloseRef.current(); }
            if (e.key === 'Tab') {
              e.preventDefault();
              if (e.shiftKey) { last.focus(); } else { first.focus(); }
            }
          };
          window.addEventListener('keydown', onKey, true);
          return () => {
            window.removeEventListener('keydown', onKey, true);
            clearStageInert();
            prevFocused?.focus({ preventScroll: true });
          };
        }, []);
        return <div role="dialog" aria-modal="true" />;
      }
    `;
    expect(checkModalFocusContract(validModal)).toEqual([]);

    // Codex 假過反例：只有零散字串字面量但無實際事件註冊／trap／清理
    const dummyStringModal = `
      export default function Modal() {
        const a = 'Escape';
        const b = 'Tab';
        prevFocused?.focus();
        return <div role="dialog" aria-modal="true" />;
      }
    `;
    expect(checkModalFocusContract(dummyStringModal).length).toBeGreaterThanOrEqual(5);

    expect(
      checkIconOnlyButtonA11y({
        'src/components/Bar.tsx': `
          export function Bar() {
            return <>
              <button aria-label="選單"><PixelIcon name="menu" /></button>
              <button><PixelIcon name="scroll" /> 圖鑑</button>
              <button><img alt="說明" src="x.png" /></button>
            </>;
          }
        `,
      }),
    ).toEqual([]);

    // Codex 假過反例：空 aria-label、空 alt、null、aria-hidden 子文字、自閉合 <button />
    expect(
      checkIconOnlyButtonA11y({
        'src/components/BadBtns.tsx': `
          export function BadBtns() {
            return <>
              <button><PixelIcon name="menu" /></button>
              <button aria-label=""><PixelIcon name="menu" /></button>
              <button><img alt="" src="x.png" /></button>
              <button>{null}</button>
              <button><span aria-hidden="true">X</span></button>
              <button />
            </>;
          }
        `,
      }),
    ).toHaveLength(6);
  });
});
