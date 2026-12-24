import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { codexItems } from '../src/game/codex';
import { EQUIPMENT, type EquipDef } from '../src/game/equipment';
import { LEVELS } from '../src/game/QuestionData';
import { addBankVocab } from '../src/game/vocab';
import {
  checkBatch2UxInvariants,
  checkBatch3RetentionInvariants,
  checkConflictMarkers,
  checkCssArchitecture,
  checkCssContrastAndTypography,
  checkCodexCleanliness,
  checkDocsConsistency,
  checkEconomyProgression,
  checkEquipmentProgression,
  checkEquipmentRefunds,
  checkGentlePaceAndExpedition,
  checkGoldenMilestones,
  checkHeroAndModalStackInvariants,
  checkIconOnlyButtonA11y,
  checkLayoutAndTouchCss,
  checkListeningInvariants,
  checkLongUpgradesAndBattleFx,
  checkMarkdownCharts,
  checkMobileViewportInvariants,
  checkModalFocusContract,
  checkRadioA11y,
  checkReadingTimerInvariants,
  checkRuntimeAndTestInvariants,
  checkSaveBoundaries,
  checkSealRecommendation,
  checkShardExchange,
  checkSpeakingInvariants,
  checkSwAndBuildInvariants,
  checkToolingInvariants,
  checkTrialRetake,
  checkWeaponShardExchange,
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

  it('validates speaking recognition, keyboard hotkeys, and overlay guards without false passes', () => {
    const valid = {
      questionSets: {
        'r0.json': [{ type: 'voice' as const, desc: '請唸出：兩點整', ans: "IT IS TWO O'CLOCK", speak: "it is two o'clock" }],
      },
      speechTs: `
        export function createRecognizer() {
          let engineStarted = false;
          let pendingRestart = false;
          const beginStart = () => { engineStarted = true; recognition.start(); };
          recognition.onresult = (e: any) => { segments.length = e.results.length; };
          recognition.onend = () => { const shouldRestart = pendingRestart; pendingRestart = false; if (shouldRestart) beginStart(); };
          return {
            stop: () => {
              const shouldStopEngine = engineStarted || state === 'active';
              if (shouldStopEngine) recognition.stop();
            },
          };
        }
      `,
      speakingHotkeyTs: `
        export function canStartSpeakingByEnter(e: KeyboardEvent, containerEl?: HTMLElement | null): boolean {
          if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing) return false;
          if (containerEl && (!containerEl.isConnected || containerEl.closest('[inert], [aria-hidden="true"]'))) return false;
          const ui = useUiStore.getState();
          if (ui.studyWord || ui.hintOpen || ui.retreatAsk || ui.celebrations[0]?.blocking) return false;
          return true;
        }
      `,
      battleHudTsx: `
        function VoiceAnswer() {
          const voiceRef = useRef<HTMLDivElement>(null);
          useEffect(() => {
            const onKey = (e: KeyboardEvent) => {
              if (useUiStore.getState().modal || useBattleStore.getState().phase !== 'answering') return;
              if (!canStartSpeakingByEnter(e, voiceRef.current)) return;
              recognizer.current?.start();
            };
            window.addEventListener('keydown', onKey);
            return () => window.removeEventListener('keydown', onKey);
          }, []);
        }
      `,
      quizRunnerTsx: `
        export function QuizRunner() {
          const quizRef = useRef<HTMLElement>(null);
          useEffect(() => {
            keyRef.current = (e: KeyboardEvent) => {
              if (canStartSpeakingByEnter(e, quizRef.current)) recognizer.current?.start();
            };
          });
          useEffect(() => {
            const onKey = (e: KeyboardEvent) => keyRef.current(e);
            window.addEventListener('keydown', onKey);
            return () => window.removeEventListener('keydown', onKey);
          }, []);
        }
      `,
      trueNameModalTsx: `
        function TrialPanel() {
          const panelRef = useRef<HTMLElement>(null);
          useEffect(() => {
            const onKey = (e: KeyboardEvent) => {
              if (!canStartSpeakingByEnter(e, panelRef.current)) return;
              recognizer.current?.start();
            };
            window.addEventListener('keydown', onKey);
            return () => window.removeEventListener('keydown', onKey);
          }, []);
        }
      `,
      worldBossModalTsx: `
        export function WorldBossModal() {
          const containerRef = useRef<HTMLDivElement>(null);
          useEffect(() => {
            const onKey = (e: KeyboardEvent) => {
              if (!canStartSpeakingByEnter(e, containerRef.current)) return;
              recognizer.current?.start();
            };
            window.addEventListener('keydown', onKey);
            return () => window.removeEventListener('keydown', onKey);
          }, []);
        }
      `,
      modalTsx: `
        export function Modal() {
          useEffect(() => {
            if (dialog) dialog.focus({ preventScroll: true });
            window.addEventListener('keydown', onKey, true);
            return () => window.removeEventListener('keydown', onKey, true);
          }, []);
        }
      `,
    };
    expect(checkSpeakingInvariants(valid)).toEqual([]);

    // Codex 假過反例：未註冊死函式、if (false) 死分支、字串假屬性、cleanSegs.flat、未接 listener 的 keydown、未呼叫的 dialog.focus 輔助函式
    const fakePassAttempt = checkSpeakingInvariants({
      questionSets: { 'empty.json': [{ type: 'choice', desc: 'A', ans: 'A' }] },
      speechTs: `
        export function createRecognizer() {
          const candidates = () => [...cleanSegs.flat()];
          recognition.onresult = (e: any) => { if (false) { segments.length = e.results.length; } };
          recognition.onend = () => {};
          return { stop: () => {} };
        }
      `,
      speakingHotkeyTs: `
        export function canStartSpeakingByEnter() {
          const labels = ['defaultPrevented', 'isComposing', 'closest', 'inert', 'studyWord', 'hintOpen', 'retreatAsk', 'blocking'];
          return labels.length > 0;
        }
      `,
      battleHudTsx: `
        function VoiceAnswer() {
          const unusedHelper = (e: KeyboardEvent) => {
            if (ui.modal || b.phase !== 'answering') return;
            if (canStartSpeakingByEnter(e, voiceRef.current)) recognizer.current?.start();
          };
          return null;
        }
      `,
      quizRunnerTsx: `const dead = (e: KeyboardEvent) => { if (canStartSpeakingByEnter(e, quizRef.current)) recognizer.current?.start(); };`,
      trueNameModalTsx: `
        function TrialPanel() {
          useEffect(() => {
            const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter') recognizer.current?.start(); };
            window.addEventListener('keydown', onKey);
          }, []);
        }
      `,
      worldBossModalTsx: `
        export function WorldBossModal() {
          const dead = (e: KeyboardEvent) => { if (canStartSpeakingByEnter(e, containerRef.current)) recognizer.current?.start(); };
          useEffect(() => {
            const onKey = () => {};
            window.addEventListener('keydown', onKey);
          }, []);
        }
      `,
      modalTsx: `
        export function Modal() {
          const deadFocus = () => dialog.focus();
          useEffect(() => {
            const first = getFocusableElements(dialog)[0] ?? dialog;
            first.focus();
            window.addEventListener('keydown', onKey, true);
          }, []);
        }
      `,
    });
    expect(fakePassAttempt).toHaveLength(8);

    // Codex 第二輪個別突襲反例：
    // 1) WorldBoss onKey 開頭無條件 return 導致後續 guard/start 不可達
    expect(
      checkSpeakingInvariants({
        ...valid,
        worldBossModalTsx: `
          export function WorldBossModal() {
            const containerRef = useRef<HTMLDivElement>(null);
            useEffect(() => {
              const onKey = (e: KeyboardEvent) => {
                return;
                if (!canStartSpeakingByEnter(e, containerRef.current)) return;
                recognizer.current?.start();
              };
              window.addEventListener('keydown', onKey);
            }, []);
          }
        `,
      }),
    ).toHaveLength(1);

    // 2) 呼叫 guard 但丟棄回傳值，未實際控制 recognizer.current?.start()
    expect(
      checkSpeakingInvariants({
        ...valid,
        trueNameModalTsx: `
          function TrialPanel() {
            const panelRef = useRef<HTMLElement>(null);
            useEffect(() => {
              const onKey = (e: KeyboardEvent) => {
                canStartSpeakingByEnter(e, panelRef.current);
                recognizer.current?.start();
              };
              window.addEventListener('keydown', onKey);
            }, []);
          }
        `,
      }),
    ).toHaveLength(1);

    // 3) BattleHUD modal / phase 未做早退控制流程
    expect(
      checkSpeakingInvariants({
        ...valid,
        battleHudTsx: `
          function VoiceAnswer() {
            const voiceRef = useRef<HTMLDivElement>(null);
            useEffect(() => {
              const onKey = (e: KeyboardEvent) => {
                void useUiStore.getState().modal;
                void useBattleStore.getState().phase;
                if (!canStartSpeakingByEnter(e, voiceRef.current)) return;
                recognizer.current?.start();
              };
              window.addEventListener('keydown', onKey);
            }, []);
          }
        `,
      }),
    ).toHaveLength(1);

    // 4) Codex 第三輪突襲：已註冊 onKey 內部包了一層未呼叫的巢狀 helper，按鍵實際不做事
    expect(
      checkSpeakingInvariants({
        ...valid,
        worldBossModalTsx: `
          export function WorldBossModal() {
            const containerRef = useRef<HTMLDivElement>(null);
            useEffect(() => {
              const onKey = (e: KeyboardEvent) => {
                const unused = () => {
                  if (!canStartSpeakingByEnter(e, containerRef.current)) return;
                  recognizer.current?.start();
                };
                void unused;
              };
              window.addEventListener('keydown', onKey);
            }, []);
          }
        `,
      }),
    ).toHaveLength(1);

    // 5) Codex 第四／五輪突襲：已註冊 onKey 內部宣告未呼叫的 function unused() 或物件方法 run()
    expect(
      checkSpeakingInvariants({
        ...valid,
        worldBossModalTsx: `
          export function WorldBossModal() {
            const containerRef = useRef<HTMLDivElement>(null);
            useEffect(() => {
              const onKey = (e: KeyboardEvent) => {
                function unused() {
                  if (!canStartSpeakingByEnter(e, containerRef.current)) return;
                  recognizer.current?.start();
                }
                void unused;
              };
              window.addEventListener('keydown', onKey);
            }, []);
          }
        `,
      }),
    ).toHaveLength(1);

    expect(
      checkSpeakingInvariants({
        ...valid,
        worldBossModalTsx: `
          export function WorldBossModal() {
            const containerRef = useRef<HTMLDivElement>(null);
            useEffect(() => {
              const onKey = (e: KeyboardEvent) => {
                const unused = {
                  run() {
                    if (!canStartSpeakingByEnter(e, containerRef.current)) return;
                    recognizer.current?.start();
                  },
                };
                void unused;
              };
              window.addEventListener('keydown', onKey);
            }, []);
          }
        `,
      }),
    ).toHaveLength(1);
  });

  it('guards full-repo eslint max-warnings=0, lint:content completeness, and resolved tsconfig.tests coverage', () => {
    const validPkg = readFileSync('package.json', 'utf8');
    const validTsconfig = readFileSync('tsconfig.json', 'utf8');
    const validTsconfigTests = readFileSync('tsconfig.tests.json', 'utf8');
    const realContext = {
      basePath: process.cwd(),
      configHost: ts.sys,
      requiredFiles: ['playwright.config.ts', 'tests/audit-ui.test.tsx', 'e2e/mainline.spec.ts'],
    };
    expect(checkToolingInvariants(validPkg, validTsconfig, validTsconfigTests, realContext)).toEqual([]);

    // 1) Codex P2 繞過反例：eslint 加 --ignore-pattern / --no-warn-ignored、前方加 exit 0 &&、或 lint:content 改為 echo skipped / 前加 exit 0 &&
    const pkgBypassIgnore = JSON.stringify({
      scripts: {
        lint: 'eslint . --max-warnings=0 --ignore-pattern "**/*" --no-warn-ignored && npm run lint:content',
        'lint:content': 'echo skipped',
      },
    });
    expect(
      checkToolingInvariants(pkgBypassIgnore, validTsconfig, validTsconfigTests, realContext).length,
    ).toBeGreaterThanOrEqual(9);

    const parsedValidPkg = JSON.parse(validPkg) as { scripts: Record<string, string> };
    const pkgExitBypass = JSON.stringify({
      scripts: {
        lint: `exit 0 && ${parsedValidPkg.scripts.lint}`,
        'lint:content': `exit 0 && ${parsedValidPkg.scripts['lint:content']}`,
      },
    });
    const exitBypassErrors = checkToolingInvariants(pkgExitBypass, validTsconfig, validTsconfigTests, realContext);
    expect(exitBypassErrors.some(e => e.includes('scripts.lint') && e.includes('exit 0'))).toBe(true);
    expect(exitBypassErrors.some(e => e.includes('lint:content') && e.includes('exit 0'))).toBe(true);

    // 2) Codex P2 退化反例：保留 include 但加 exclude: ["tests/**", "e2e/**"]、或設 noCheck: true / 關閉 strict 子選項
    const degradedTsconfigTests = JSON.stringify({
      compilerOptions: {
        noEmit: true,
        noCheck: true,
        strict: true,
        strictNullChecks: false,
        noImplicitAny: false,
        strictPropertyInitialization: false,
        strictBuiltinIteratorReturn: false,
        noUnusedLocals: true,
        noUnusedParameters: true,
      },
      include: ['playwright.config.ts', 'e2e/**/*.ts', 'tests/**/*.ts', 'tests/**/*.tsx'],
      exclude: ['tests/**', 'e2e/**'],
    });
    const tsErrors = checkToolingInvariants(validPkg, validTsconfig, degradedTsconfigTests, realContext);
    expect(tsErrors.some(e => e.includes('noCheck'))).toBe(true);
    expect(tsErrors.some(e => e.includes('strictNullChecks'))).toBe(true);
    expect(tsErrors.some(e => e.includes('noImplicitAny'))).toBe(true);
    expect(tsErrors.some(e => e.includes('strictPropertyInitialization'))).toBe(true);
    expect(tsErrors.some(e => e.includes('strictBuiltinIteratorReturn'))).toBe(true);
    expect(tsErrors.some(e => e.includes('tests/audit-ui.test.tsx'))).toBe(true);
    expect(tsErrors.some(e => e.includes('e2e/mainline.spec.ts'))).toBe(true);
  });

  it('guards 44px touch targets, codex popup grid header, wrapped hero filters, and 4-column desktop party bar', () => {
    const validStyles = {
      'src/styles/02-core-ui.css': readFileSync('src/styles/02-core-ui.css', 'utf8'),
      'src/styles/03-modes-story.css': readFileSync('src/styles/03-modes-story.css', 'utf8'),
      'src/styles/04-layout-c8.css': readFileSync('src/styles/04-layout-c8.css', 'utf8'),
      'src/styles/05-codex-polish.css': readFileSync('src/styles/05-codex-polish.css', 'utf8'),
    };
    expect(checkLayoutAndTouchCss(validStyles)).toEqual([]);

    const brokenCss = {
      '05-codex-polish.css': `
        .btn-small { min-height: 40px; }
        .segmented button { min-height: 40px; }
        .stepper .btn-small { min-width: 36px; min-height: 40px; }
        .swatch { width: 34px; height: 34px; }
        .next-step { padding: 4px; }
        .pill { padding: 4px 10px; }
        .hero-filter { flex-wrap: nowrap; overflow-x: auto; }
        .hero-filter .pill { padding: 4px 9px; }
        .hero-search-input { padding: 6px; }
        .hero-search-clear { padding: 2px; }
        .adventure-btn { min-height: 42px; }
        .codex-popup-header { display: flex; position: relative; }
        .codex-popup-title-box { flex: 1; }
        .codex-popup-word { font-size: 22px; }
        .codex-popup-close-btn { position: absolute; width: 28px; height: 28px; }
        .codex-popup-main-btns .btn { height: 42px; max-height: 42px; }
        .codex-popup-nav-btns .btn { height: 38px; max-height: 38px; }
        @media (min-width: 1000px) {
          .is-battle .party-bar { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
        }
      `,
    };
    expect(checkLayoutAndTouchCss(brokenCss).length).toBeGreaterThanOrEqual(15);

    // Codex P2 反例：複合選取器與任意 @media（如 1000px、600px、601..1400px）縮水也不得漏檢
    const cascadeOverrides = {
      ...validStyles,
      '99-regression.css': `
        @media (min-width: 1000px) { .codex-popup-close-btn { width: 28px; height: 28px; } }
        @media (max-width: 600px) { .hero-filter button.pill { height: 20px; } }
        @media (min-width: 601px) and (max-width: 1400px) { .codex-popup-close-btn { width: 28px; height: 28px; } }
      `,
    };
    const cascadeErrors = checkLayoutAndTouchCss(cascadeOverrides);
    expect(cascadeErrors.some(e => e.includes('1000px') && e.includes('codex-popup-close-btn'))).toBe(true);
    expect(cascadeErrors.some(e => e.includes('600px') && e.includes('hero-filter button.pill'))).toBe(true);
    expect(cascadeErrors.some(e => e.includes('601px') && e.includes('1400px') && e.includes('codex-popup-close-btn'))).toBe(true);
  });

  it('forbids prompt instructions, duplicate examples, and raw brackets in codex items across all levels', () => {
    expect(
      checkCodexCleanliness({
        'R4': [{ id: 'g:x', title: 'I came up with an alternative solution.', subtitle: '向上級提出替代方案的俐落句', example: '' }],
      }),
    ).toEqual([]);

    const polluted = checkCodexCleanliness({
      'R4': [
        {
          id: 'g:bad',
          title: '【職場應對】請唸出向上級提出替代方案的俐落句：「I came up with...」',
          subtitle: '口說表達「...」：請唸出...',
          example: '\n【短文】Hello',
        },
        {
          id: 'g:dup',
          title: '60 dollars',
          subtitle: '60 元',
          example: 'Breakfast Set: 60 dollars\nBreakfast Set: 60 dollars',
        },
      ],
    });
    expect(polluted).toHaveLength(4);

    // Codex P2 反例：僅存在分區詞庫 (addBankVocab(vocab, regionIdx)) 的污染條目也必須進 checkCodexCleanliness
    addBankVocab(
      {
        REGION_POLLUTION_TEST: {
          pos: 'n.',
          meaning: '【文法】請唸出分區詞庫污染測試',
          example: 'Region pollution sample.',
          exampleZh: '分區測試',
        },
      },
      8,
    );
    const regionItems = codexItems(LEVELS[8], {}, {});
    const regionErrors = checkCodexCleanliness({ [LEVELS[8]]: regionItems });
    expect(regionErrors.some(e => e.includes('word:REGION_POLLUTION_TEST') && e.includes('subtitle'))).toBe(true);
  });

  it('guards all equipment slots against rarity, unlock region, price, and dragon-material inversions', () => {
    expect(checkEquipmentProgression(EQUIPMENT)).toEqual([]);

    const badGear: EquipDef[] = [
      { id: 'star_armor', name: '星辰甲', slot: 'armor', rarity: 'SSR', desc: '', mods: { hp: 0.7 }, cost: { gold: 3500, materials: { ore: 20, dragon: 3 } }, requires: { regionsCleared: 7 } },
      { id: 'flame_armor', name: '熔岩甲', slot: 'armor', rarity: 'UR', desc: '', mods: { hp: 0.9 }, cost: { gold: 3000, materials: { ore: 25, dragon: 2 } }, requires: { regionsCleared: 5 } },
      { id: 'early_dragon_acc', name: '龍晶飾品', slot: 'accessory', rarity: 'SR', desc: '', mods: { atk: 0.2 }, cost: { gold: 500, materials: { dragon: 1 } }, requires: { regionsCleared: 2 } },
    ];
    const errs = checkEquipmentProgression(badGear, 5);
    expect(errs.some(e => e.includes('flame_armor') && e.includes('稀有度倒置'))).toBe(true);
    expect(errs.some(e => e.includes('flame_armor') && e.includes('價格倒置'))).toBe(true);
    expect(errs.some(e => e.includes('early_dragon_acc') && e.includes('龍晶掉落區'))).toBe(true);
  });

  it('guards monotonic region gold/drop scaling and holy-forge discount', async () => {
    const { REGION_GOLD } = await import('../src/game/progression');
    const { DRAGON_REGION, REGION_BOSS_CORE, REGION_BOSS_DRAGON, REGION_BOSS_ORE } = await import('../src/game/equipment');
    expect(
      checkEconomyProgression({
        regionGold: REGION_GOLD,
        bossOre: REGION_BOSS_ORE,
        bossCore: REGION_BOSS_CORE,
        bossDragon: REGION_BOSS_DRAGON,
        dragonRegion: DRAGON_REGION,
      }),
    ).toEqual([]);

    const bad = checkEconomyProgression({
      regionGold: [1, 2, 1.5, 3, 4, 5, 6, 7, 5],
      bossOre: [3, 4, 2, 6, 8, 10, 12, 14, 16],
      bossCore: [1, 1, 1, 2, 2, 3, 4, 5, 6],
      bossDragon: [1, 0, 0, 0, 0, 0, 2, 3, 4],
      dragonRegion: 5,
      holyEnhanceCostFn: item => enhanceCostMock(item),
    });
    function enhanceCostMock(item: { plus: number }) {
      return { gold: 9999 + item.plus, ore: 99 };
    }
    expect(bad.some(e => e.includes('REGION_GOLD'))).toBe(true);
    expect(bad.some(e => e.includes('REGION_BOSS_ORE'))).toBe(true);
    expect(bad.some(e => e.includes('REGION_BOSS_DRAGON[0]'))).toBe(true);
    expect(bad.some(e => e.includes('REGION_BOSS_DRAGON[5]'))).toBe(true);
    expect(bad.some(e => e.includes('holyEnhanceCost'))).toBe(true);
  });

  it('guards equipment refunds, trial retake rules, shard exchange, save boundaries, and golden milestones', () => {
    expect(checkEquipmentRefunds(EQUIPMENT)).toEqual([]);
    expect(checkTrialRetake()).toEqual([]);
    expect(checkShardExchange()).toEqual([]);
    expect(checkSaveBoundaries()).toEqual([]);
    expect(checkGoldenMilestones()).toEqual([]);
    const battleStoreTs = readFileSync('src/store/battleStore.ts', 'utf8');
    const saveStoreTs = readFileSync('src/store/saveStore.ts', 'utf8');
    expect(checkGentlePaceAndExpedition({ battleStoreTs, saveStoreTs })).toEqual([]);
    const badWiring = checkGentlePaceAndExpedition({ battleStoreTs: '', saveStoreTs: 'expeditionRewards?.keys.slice(0, 128)' });
    expect(badWiring.some(e => e.includes('applyGentlePaceLimit'))).toBe(true);
    expect(badWiring.some(e => e.includes('截斷'))).toBe(true);
    expect(badWiring.some(e => e.includes('partialize'))).toBe(true);
    expect(badWiring.some(e => e.includes('gentlePace(saveStore.ts)'))).toBe(true);
    expect(checkReadingTimerInvariants()).toEqual([]);
    expect(checkSealRecommendation()).toEqual([]);
    expect(checkWeaponShardExchange()).toEqual([]);
  });

  it('guards listening playback safeguards, QuizRunner auto-play, dynamic timer, and bans broken Mermaid xychart-beta', () => {
    const speechTs = readFileSync('src/game/speech.ts', 'utf8');
    const quizRunnerTsx = readFileSync('src/components/QuizRunner.tsx', 'utf8');
    expect(checkListeningInvariants({ questionSets: {}, speechTs, quizRunnerTsx })).toEqual([]);

    const bad = checkListeningInvariants({
      questionSets: {
        'r0.json': [
          { type: 'choice', skill: 'listening', desc: 'Listen', speak: 'Hello 中文漏出', ans: 'A', options: ['A. a', 'B. b'] },
          { type: 'choice', skill: 'listening', desc: 'Listen', speak: '', ans: 'A', options: ['A. a', 'B. b'] },
        ],
      },
      speechTs: 'if (playing && Date.now() - lastPlayStart > 5500) {}',
      quizRunnerTsx: 'useEffect(() => { if (autoSpeak && listeningQ) requestAudio(); }, [idx]);',
    });
    expect(bad.some(e => e.includes('5500ms'))).toBe(true);
    expect(bad.some(e => e.includes('u.onerror'))).toBe(true);
    expect(bad.some(e => e.includes('autoSpeak'))).toBe(true);
    expect(bad.some(e => e.includes('包含中文'))).toBe(true);
    expect(bad.some(e => e.includes('缺少有效英文'))).toBe(true);

    // Codex P2 全數真實原始碼反例：真實 QuizRunner 改 false &&、watchdog 0 &&、onerror || 改 &&、void lastRequest、內層監聽器不可遮蔽
    const mutatedQr = quizRunnerTsx.replace('if (listeningQ) requestAudio();', 'if (false && listeningQ) requestAudio();');
    expect(checkListeningInvariants({ questionSets: {}, speechTs, quizRunnerTsx: mutatedQr }).some(e => e.includes('QuizRunner.tsx'))).toBe(true);
    const earlyRetQr = 'useEffect(() => { return; if (listeningQ) requestAudio(); }, [idx]);';
    expect(checkListeningInvariants({ questionSets: {}, speechTs, quizRunnerTsx: earlyRetQr }).some(e => e.includes('QuizRunner.tsx'))).toBe(true);
    const innerAutoQr = 'useEffect(() => { if (listeningQ) { if (autoSpeak) requestAudio(); } }, [idx]);';
    expect(checkListeningInvariants({ questionSets: {}, speechTs, quizRunnerTsx: innerAutoQr }).some(e => e.includes('QuizRunner.tsx'))).toBe(true);
    const unusedHelperQr = 'useEffect(() => { if (listeningQ) { const unused = () => requestAudio(); } }, [idx]);';
    expect(checkListeningInvariants({ questionSets: {}, speechTs, quizRunnerTsx: unusedHelperQr }).some(e => e.includes('QuizRunner.tsx'))).toBe(true);
    const zeroWatchdog = speechTs.replace('if (playing && Date.now()', 'if (0 && playing && Date.now()');
    expect(checkListeningInvariants({ questionSets: {}, speechTs: zeroWatchdog, quizRunnerTsx }).some(e => e.includes('watchdogMs'))).toBe(true);
    const onErrIdx = speechTs.indexOf('u.onerror =');
    const guardIdx = speechTs.indexOf('if (done || playing !== u) return;', onErrIdx);
    const commentedGuard = speechTs.slice(0, guardIdx) + '// if (done || playing !== u) return;' + speechTs.slice(guardIdx + 'if (done || playing !== u) return;'.length);
    expect(checkListeningInvariants({ questionSets: {}, speechTs: commentedGuard, quizRunnerTsx }).some(e => e.includes('u.onerror'))).toBe(true);
    const andGuard = speechTs.slice(0, guardIdx) + 'if (done && playing !== u) return;' + speechTs.slice(guardIdx + 'if (done || playing !== u) return;'.length);
    expect(checkListeningInvariants({ questionSets: {}, speechTs: andGuard, quizRunnerTsx }).some(e => e.includes('u.onerror'))).toBe(true);
    const earlyBlockQr = quizRunnerTsx.replace('if (listeningQ) requestAudio();', 'if (listeningQ) { return; requestAudio(); }');
    expect(checkListeningInvariants({ questionSets: {}, speechTs, quizRunnerTsx: earlyBlockQr }).some(e => e.includes('QuizRunner.tsx'))).toBe(true);
    const wrappedWatchdog = speechTs.replace(
      'if (playing && Date.now() - Math.max(lastPlayStart, lastActivityAt) > watchdogMs) {',
      'if (false) { if (playing && Date.now() - Math.max(lastPlayStart, lastActivityAt) > watchdogMs) {',
    ).replace('if (playing) { queued = request; return; }', '} if (playing) { queued = request; return; }');
    expect(checkListeningInvariants({ questionSets: {}, speechTs: wrappedWatchdog, quizRunnerTsx }).some(e => e.includes('watchdogMs'))).toBe(true);
    const earlyRetSpeak = speechTs.replace(
      'const watchdogMs = Math.max(8000, playingExpectedMs + STALL_GRACE_MS);',
      'const watchdogMs = Math.max(8000, playingExpectedMs + STALL_GRACE_MS); return;',
    );
    expect(checkListeningInvariants({ questionSets: {}, speechTs: earlyRetSpeak, quizRunnerTsx }).some(e => e.includes('watchdogMs'))).toBe(true);
    const earlyRetOnErr = speechTs.slice(0, guardIdx + 'if (done || playing !== u) return;'.length) + ' return;' + speechTs.slice(guardIdx + 'if (done || playing !== u) return;'.length);
    expect(checkListeningInvariants({ questionSets: {}, speechTs: earlyRetOnErr, quizRunnerTsx }).some(e => e.includes('u.onerror'))).toBe(true);
    const voidReset = speechTs.replace("lastRequest = { key: '', at: 0 };", 'void lastRequest;');
    expect(checkListeningInvariants({ questionSets: {}, speechTs: voidReset, quizRunnerTsx }).some(e => e.includes('u.onerror'))).toBe(true);

    const brokenSeries = '```mermaid\nxychart-beta\n  x-axis ["A1", "A2"]\n  line "遊戲時數" [1, 2]\n```';
    const brokenTitle = '```mermaid\nxychart-beta\n  x-axis "Level" ["A1", "A2"]\n  line [1, 2]\n```';
    const validAscii = '```mermaid\nxychart-beta\n  x-axis ["A1", "A2"]\n  line [1, 2]\n```';
    expect(checkMarkdownCharts('report.md', brokenSeries)).toHaveLength(1);
    expect(checkMarkdownCharts('report.md', brokenTitle)).toHaveLength(1);
    expect(checkMarkdownCharts('report.md', validAscii)).toEqual([]);
    expect(checkMarkdownCharts('report.md', '```mermaid\nflowchart LR\n  A["開始"] --> B["結束"]\n```')).toEqual([]);
  });

  it('checkLongUpgradesAndBattleFx 以 AST 與 CSS 級聯擋下真實違規且不誤報合法空白', () => {
    const base = {
      saveStoreTs: readFileSync('src/store/saveStore.ts', 'utf8'),
      battleStoreTs: readFileSync('src/store/battleStore.ts', 'utf8'),
      mainSceneTs: readFileSync('src/game/MainScene.ts', 'utf8'),
      battleHudTsx: readFileSync('src/components/BattleHUD.tsx', 'utf8'),
      beamOverlayTsx: readFileSync('src/components/BattleBeamOverlay.tsx', 'utf8'),
      battleBeamTs: readFileSync('src/game/battleBeam.ts', 'utf8'),
      surfaceCss: readFileSync('src/styles/06-surfaces-themes.css', 'utf8'),
    };
    expect(checkLongUpgradesAndBattleFx(base)).toEqual([]);

    // 合法空白不應誤報
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('this.time.delayedCall(330,', 'this.time.delayedCall( 330,'),
    })).toEqual([]);

    // 反例 1：buyUpgrade 刪除上限早退
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      saveStoreTs: base.saveStoreTs.replace('if (level >= cap) return false;', ''),
    }).some(e => e.includes('buyUpgrade'))).toBe(true);

    // 反例 2：只留 aria-hidden 註解、移除 JSX 屬性
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      beamOverlayTsx: base.beamOverlayTsx.replace('aria-hidden="true"', ''),
    }).some(e => e.includes('aria-hidden'))).toBe(true);

    // 反例 3：CSS 後續覆寫 .beam-overlay pointer-events: auto
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      surfaceCss: `${base.surfaceCss}\n.beam-overlay { pointer-events: auto; }\n`,
    }).some(e => e.includes('pointer-events'))).toBe(true);

    // 反例 4：動態 import('phaser') 與匯入 ../game/fx.ts
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      battleBeamTs: `const p = () => import('phaser');\nvoid p;\n${base.battleBeamTs}`,
    }).some(e => e.includes('phaser'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      battleHudTsx: `import { reducedMotion } from '../game/fx.ts';\nvoid reducedMotion;\n${base.battleHudTsx}`,
    }).some(e => e.includes('fx.ts'))).toBe(true);

    // 反例 5：bossIntro 淡出延長超過 500ms 總時長
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('alpha: 0, duration: 150,', 'alpha: 0, duration: 1500,'),
    }).some(e => e.includes('bossIntro'))).toBe(true);

    // 反例 5b：playSpotlight 未接線 timing.fadeOut 或 clearSpotlight 誤殺相機其他 tween
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replaceAll('duration: timing.fadeOut,', 'duration: timing.fadeIn,'),
    }).some(e => e.includes('fadeOut'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('this.spotlightCamTween.stop();', 'this.tweens?.killTweensOf(cam);'),
    }).some(e => e.includes('killTweensOf(cam)'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('triggerBattleDim({ color: \'#000000\'', 'noop({ color: \'#000000\''),
    }).some(e => e.includes('bossBonusHit'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      battleStoreTs: (base.battleStoreTs ?? '').replace('placementGaugeMult(s.levelIdx) * ', ''),
    }).some(e => e.includes('placementGaugeMult'))).toBe(true);

    // 反例 6：playSpotlight 暗幕 fillAlpha 設為 0
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('0x09071a, 1)', '0x09071a, 0)'),
    }).some(e => e.includes('fillAlpha'))).toBe(true);

    // 反例 7：level > cap、level === cap、cap === level 或把上限守衛包進 if (false)
    for (const badGuard of [
      'if (level > cap) return false;',
      'if (level === cap) return false;',
      'if (cap === level) return false;',
      'if (false) { if (level >= cap) return false; }',
    ]) {
      expect(checkLongUpgradesAndBattleFx({
        ...base,
        saveStoreTs: base.saveStoreTs.replace('if (level >= cap) return false;', badGuard),
      }).some(e => e.includes('buyUpgrade'))).toBe(true);
    }

    // 反例 8：bossIntro duration 常數運算式超標
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('alpha: 0, duration: 150,', 'alpha: 0, duration: 150 + 1500,'),
    }).some(e => e.includes('bossIntro'))).toBe(true);

    // 反例 9 與正例 10：CSS !important（含空白 ! important）與 specificity 級聯判定
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      surfaceCss: `${base.surfaceCss}\n.beam-overlay { pointer-events: auto !important; }\n.beam-overlay { pointer-events: none; }\n`,
    }).some(e => e.includes('pointer-events'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      surfaceCss: `${base.surfaceCss}\n.beam-overlay { pointer-events: auto ! important; }\n.beam-overlay { pointer-events: none; }\n`,
    }).some(e => e.includes('pointer-events'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      surfaceCss: `${base.surfaceCss}\n.hud .beam-overlay { pointer-events: auto; }\n.beam-overlay { pointer-events: none; }\n`,
    }).some(e => e.includes('pointer-events'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      surfaceCss: `${base.surfaceCss}\n.beam-overlay { pointer-events: none !important; }\n.beam-overlay { pointer-events: auto; }\n`,
    })).toEqual([]);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      surfaceCss: `${base.surfaceCss}\n.beam-overlay { pointer-events: none ! important; }\n.beam-overlay { pointer-events: auto; }\n`,
    })).toEqual([]);

    // 反例 11：MAX_CONCURRENT > 2、缺 visibilitychange 清理、bossIntro 全域暫停、黃金之路吃到永久升級
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      beamOverlayTsx: base.beamOverlayTsx.replace('const MAX_CONCURRENT = 2;', 'const MAX_CONCURRENT = 5;'),
    }).some(e => e.includes('MAX_CONCURRENT'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(/if \(document\.hidden\) \{[\s\S]*?\}/, ''),
    }).some(e => e.includes('visibilitychange'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('this.microFreezeSprite(this.monsterSprite, this.monsterIdle, 50);', 'this.scene.pause();'),
    }).some(e => e.includes('scene.pause'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      battleStoreTs: base.battleStoreTs.replace(
        'const stats = playerStats({ upgrades: { hp: 0, atk: 0, combo: 0, gold: 0 } });',
        'const stats = playerStats({ upgrades: save().upgrades });',
      ),
    }).some(e => e.includes('startGoldenRoad'))).toBe(true);
    // 反例 12：裸寫 this.cameras.main.setZoom(1) 會於 SHUTDOWN 時崩潰
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('cam.setZoom(1);', 'this.cameras.main.setZoom(1);'),
    }).some(e => e.includes('setZoom'))).toBe(true);
    // 反例 13：外圍暗幕所有權缺失、true || 繞過、bossIntro 空陣列／漏綁物件與強制清理缺參數
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace("if (forceDimClear || this.activeDimOwner === 'spotlight')", 'if (true)'),
    }).some(e => e.includes('clearSpotlight') && e.includes('activeDimOwner'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        "if (forceDimClear || this.activeDimOwner === 'spotlight')",
        "if (true || forceDimClear || this.activeDimOwner === 'spotlight')",
      ),
    }).some(e => e.includes('clearSpotlight') && e.includes('activeDimOwner'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        "if (this.activeDimOwner === 'none' || this.activeDimOwner === 'spotlight')",
        "if (true || this.activeDimOwner === 'none' || this.activeDimOwner === 'spotlight')",
      ),
    }).some(e => e.includes('playSpotlight') && e.includes('activeDimOwner'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('if (!this.showCenterBanner(2, objs)) return;', ''),
    }).some(e => e.includes('bossIntro') && e.includes('showCenterBanner'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('if (!this.showCenterBanner(2, objs)) return;', 'if (!this.showCenterBanner(2, [])) return;'),
    }).some(e => e.includes('bossIntro') && e.includes('band'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('if (!this.showCenterBanner(2, objs)) return;', 'if (!this.showCenterBanner(2, [band])) return;'),
    }).some(e => e.includes('bossIntro') && e.includes('label'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('() => this.releaseCenterObjs(objs)', '() => this.releaseCenterObjs([])'),
    }).some(e => e.includes('bossIntro') && e.includes('releaseCenterObjs'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('() => this.releaseCenterObjs(objs)', '() => { band.destroy(); label.destroy(); }'),
    }).some(e => e.includes('bossIntro') && e.includes('releaseCenterObjs'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace("    this.activeDimOwner = 'bonus';\n", ''),
    }).some(e => e.includes('bossBonusHit') && e.includes('bonus'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        "    if (!this.showCenterBanner(4, group)) return;\n    this.activeDimOwner = 'bonus';",
        "    this.activeDimOwner = 'bonus';\n    if (!this.showCenterBanner(4, group)) return;",
      ),
    }).some(e => e.includes('bossBonusHit') && e.includes('bonus'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        '      this.clearCenterFx();\n      this.clearSpotlight(true);',
        '      this.clearCenterFx();\n      this.clearSpotlight();',
      ),
    }).some(e => e.includes('SHUTDOWN') && e.includes('clearSpotlight(true)'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        '      if (document.hidden) {\n        this.clearSpotlight(true);\n      }',
        '      if (document.hidden) {\n        this.clearSpotlight();\n      }',
      ),
    }).some(e => e.includes('visibilitychange') && e.includes('clearSpotlight(true)'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        '    if (prev && s.stageIdx !== prev.stageIdx) {\n      this.clearCenterFx();\n      this.clearSpotlight(true);\n    }',
        '    if (prev && s.stageIdx !== prev.stageIdx) {\n      this.clearCenterFx();\n      this.clearSpotlight();\n    }',
      ),
    }).some(e => e.includes('sync()') && e.includes('clearSpotlight(true)'))).toBe(true);
    // 反例 14：優先級降為 0、守衛前額外設定 owner/dim、objs 事後清空或僅釋放子集、if (false) 死分支
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('showCenterBanner(2, objs)', 'showCenterBanner(0, objs)'),
    }).some(e => e.includes('bossIntro') && e.includes('2'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace('showCenterBanner(4, group)', 'showCenterBanner(0, group)'),
    }).some(e => e.includes('bossBonusHit') && e.includes('4'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        '    const group = [dim, title, mult, line];',
        "    this.activeDimOwner = 'bonus';\n    const group = [dim, title, mult, line];",
      ),
    }).some(e => e.includes('bossBonusHit') && e.includes('bonus'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        '    const group = [dim, title, mult, line];',
        "    triggerBattleDim({ color: '#000000', alpha: 0.5, fadeInMs: 10, holdMs: 10, fadeOutMs: 10 });\n    const group = [dim, title, mult, line];",
      ),
    }).some(e => e.includes('bossBonusHit') && e.includes('triggerBattleDim'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        '    if (!this.showCenterBanner(2, objs)) return;',
        '    objs.length = 0;\n    if (!this.showCenterBanner(2, objs)) return;',
      ),
    }).some(e => e.includes('bossIntro') && e.includes('const'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        '    const objs = [band, label];\n    if (!this.showCenterBanner(2, objs)) return;',
        '    const objs = [band, label, width];\n    if (!this.showCenterBanner(2, objs)) return;',
      ).replace('() => this.releaseCenterObjs(objs)', '() => this.releaseCenterObjs([band, label])'),
    }).some(e => e.includes('bossIntro') && e.includes('releaseCenterObjs'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        "if (forceDimClear || this.activeDimOwner === 'spotlight') {\n      this.activeDimOwner = 'none';\n      clearBattleDim();\n    }",
        "if (forceDimClear || this.activeDimOwner === 'spotlight') {\n      if (false) { this.activeDimOwner = 'none'; }\n      clearBattleDim();\n    }",
      ),
    }).some(e => e.includes('clearSpotlight') && e.includes('activeDimOwner'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        '      this.clearCenterFx();\n      this.clearSpotlight(true);',
        '      this.clearCenterFx();\n      if (false) { this.clearSpotlight(true); }',
      ),
    }).some(e => e.includes('SHUTDOWN') && e.includes('可達'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        '      if (document.hidden) {\n        this.clearSpotlight(true);\n      }',
        '      if (document.hidden) {\n        if (false) { this.clearSpotlight(true); }\n      }',
      ),
    }).some(e => e.includes('visibilitychange') && e.includes('可達'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        '    if (prev && s.stageIdx !== prev.stageIdx) {\n      this.clearCenterFx();\n      this.clearSpotlight(true);\n    }',
        '    if (prev && s.stageIdx !== prev.stageIdx) {\n      this.clearCenterFx();\n      if (false) { this.clearSpotlight(true); }\n    }',
      ),
    }).some(e => e.includes('sync()') && e.includes('可達'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        "    triggerBattleDim({ color: '#000000', alpha: 0.58, fadeInMs: 140, holdMs: 780, fadeOutMs: 220 });",
        "    if (false) { triggerBattleDim({ color: '#000000', alpha: 0.58, fadeInMs: 140, holdMs: 780, fadeOutMs: 220 }); }",
      ),
    }).some(e => e.includes('bossBonusHit') && e.includes('triggerBattleDim'))).toBe(true);
    expect(checkLongUpgradesAndBattleFx({
      ...base,
      mainSceneTs: base.mainSceneTs.replace(
        "    triggerBattleDim({ color: '#000000', alpha: 0.58, fadeInMs: 140, holdMs: 780, fadeOutMs: 220 });",
        "    if (true) {} else { triggerBattleDim({ color: '#000000', alpha: 0.58, fadeInMs: 140, holdMs: 780, fadeOutMs: 220 }); }",
      ),
    }).some(e => e.includes('bossBonusHit') && e.includes('triggerBattleDim'))).toBe(true);
  });

  it('checkHeroAndModalStackInvariants 以級聯 CSS 與 AST 防護按鈕壓扁、編號壓字、tooltip 裁切、專武爆框與嵌套 Modal inert', () => {
    const base = {
      coreUiCss: readFileSync('src/styles/02-core-ui.css', 'utf8'),
      storyCss: readFileSync('src/styles/03-modes-story.css', 'utf8'),
      heroModalTsx: readFileSync('src/components/HeroModal.tsx', 'utf8'),
    };
    expect(checkHeroAndModalStackInvariants(base)).toEqual([]);
    // 後置 CSS 覆寫為 flex-shrink: 1
    expect(checkHeroAndModalStackInvariants({
      ...base,
      coreUiCss: `${base.coreUiCss}\n.modal-body > :not(.hero-modal-layout):not([data-flex-scroll]) { flex-shrink: 1; }\n`,
    }).some(e => e.includes('flex-shrink'))).toBe(true);
    // .shard-quiz-btn 改為 0.5 或 nowrap
    expect(checkHeroAndModalStackInvariants({
      ...base,
      storyCss: `${base.storyCss}\n.shard-quiz-btn { flex-shrink: 0.5; }\n`,
    }).some(e => e.includes('shard-quiz-btn'))).toBe(true);
    expect(checkHeroAndModalStackInvariants({
      ...base,
      storyCss: `${base.storyCss}\n.shard-quiz-btn { white-space: nowrap; }\n`,
    }).some(e => e.includes('shard-quiz-btn'))).toBe(true);
    // 後置 .slot-num { position: absolute; }
    expect(checkHeroAndModalStackInvariants({
      ...base,
      coreUiCss: `${base.coreUiCss}\n.slot-num { position: absolute; inset: 0; }\n`,
    }).some(e => e.includes('slot-num'))).toBe(true);
    // 後置 .party-slot { overflow: hidden; } 或複合選取器會裁掉 StarBadge tooltip
    expect(checkHeroAndModalStackInvariants({
      ...base,
      coreUiCss: `${base.coreUiCss}\n.party-slot { overflow: hidden; }\n`,
    }).some(e => e.includes('party-slot'))).toBe(true);
    expect(checkHeroAndModalStackInvariants({
      ...base,
      coreUiCss: `${base.coreUiCss}\n.party-slot.is-selected { overflow: hidden; }\n`,
    }).some(e => e.includes('party-slot'))).toBe(true);
    // 基礎狀態違規不得被局部狀態 safe 規則掩蓋
    expect(checkHeroAndModalStackInvariants({
      ...base,
      coreUiCss: `${base.coreUiCss}\n.party-slot { overflow: hidden; }\n.party-slot.is-selected { overflow: visible; }\n`,
    }).some(e => e.includes('party-slot'))).toBe(true);
    // 複合 .slot-num[aria-hidden] 退回 absolute，及基礎 absolute 被局部屬性覆寫掩蓋
    expect(checkHeroAndModalStackInvariants({
      ...base,
      coreUiCss: `${base.coreUiCss}\n.party-slot .slot-num[aria-hidden] { position: absolute; }\n`,
    }).some(e => e.includes('slot-num'))).toBe(true);
    expect(checkHeroAndModalStackInvariants({
      ...base,
      coreUiCss: `${base.coreUiCss}\n.slot-num { position: absolute; }\n.party-slot .slot-num[data-safe] { position: static; }\n`,
    }).some(e => e.includes('slot-num'))).toBe(true);
    // flex 簡寫後置覆寫（含 !important）必須被同輪級聯攔截
    expect(checkHeroAndModalStackInvariants({
      ...base,
      storyCss: `${base.storyCss}\n.shard-quiz-btn { flex: 1 1 auto !important; }\n`,
    }).some(e => e.includes('shard-quiz-btn'))).toBe(true);
    expect(checkHeroAndModalStackInvariants({
      ...base,
      coreUiCss: `${base.coreUiCss}\n.modal-body > :not(.hero-modal-layout):not([data-flex-scroll]) { flex: 1 1 auto; }\n`,
    }).some(e => e.includes('flex-shrink'))).toBe(true);
    // 專武爆框退回 auto
    expect(checkHeroAndModalStackInvariants({
      ...base,
      coreUiCss: `${base.coreUiCss}\n.hero-detail-aside .hd-weapon-anticipation { grid-column: auto; }\n`,
    }).some(e => e.includes('hd-weapon-anticipation'))).toBe(true);
    // 雙欄結構缺失
    expect(checkHeroAndModalStackInvariants({
      ...base,
      heroModalTsx: base.heroModalTsx.replace('hero-detail-aside', 'legacy-detail'),
    }).some(e => e.includes('HeroModal.tsx'))).toBe(true);
    // 手機詳情 Modal 誤嵌套在父 Modal 內（會繼承 inert）
    expect(checkHeroAndModalStackInvariants({
      ...base,
      heroModalTsx: base.heroModalTsx.replace('    </Modal>\n    {/* 手機端：詳情 Modal', '    {/* 手機端：詳情 Modal').replace('    </>\n  );', '    </Modal>\n    </>\n  );'),
    }).some(e => e.includes('嵌套'))).toBe(true);
  });

  it('checkMobileViewportInvariants 防護矮手機地圖遮欄、轉職樹直排、StarBadge 小熱區與商店切頁未歸頂', () => {
    const base = {
      layoutCss: readFileSync('src/styles/04-layout-c8.css', 'utf8'),
      storyCss: readFileSync('src/styles/03-modes-story.css', 'utf8'),
      shopModalTsx: readFileSync('src/components/ShopModal.tsx', 'utf8'),
    };
    expect(checkMobileViewportInvariants(base)).toEqual([]);
    expect(checkMobileViewportInvariants({
      ...base,
      layoutCss: base.layoutCss.replace('padding-bottom: calc(88px + env(safe-area-inset-bottom));', ''),
    }).some(e => e.includes('矮手機'))).toBe(true);
    expect(checkMobileViewportInvariants({
      ...base,
      storyCss: base.storyCss.replace('.tree-node { white-space: nowrap; }', ''),
    }).some(e => e.includes('轉職樹'))).toBe(true);
    expect(checkMobileViewportInvariants({
      ...base,
      storyCss: base.storyCss.replace('min-height: 44px; padding: 0 6px;', 'min-height: 24px; padding: 0 6px;'),
    }).some(e => e.includes('star-badge'))).toBe(true);
    expect(checkMobileViewportInvariants({
      ...base,
      shopModalTsx: base.shopModalTsx.replaceAll('resetModalScroll(e);', ''),
    }).some(e => e.includes('resetModalScroll'))).toBe(true);
  });

  it('checkBatch2UxInvariants 與 checkBatch3RetentionInvariants 擋下層級、紅點、空帶、導流與批次轉盤退化', () => {
    const b2 = {
      layoutCss: readFileSync('src/styles/04-layout-c8.css', 'utf8'),
      coreUiCss: readFileSync('src/styles/02-core-ui.css', 'utf8'),
      storyCss: readFileSync('src/styles/03-modes-story.css', 'utf8'),
      noticesTs: readFileSync('src/game/notices.ts', 'utf8'),
      celebrationTsx: readFileSync('src/components/CelebrationOverlay.tsx', 'utf8'),
    };
    expect(checkBatch2UxInvariants(b2)).toEqual([]);
    expect(checkBatch2UxInvariants({ ...b2, storyCss: b2.storyCss.replace('z-index: 140;', 'z-index: 50;') }).some(e => e.includes('.celebrate'))).toBe(true);
    expect(checkBatch2UxInvariants({ ...b2, celebrationTsx: b2.celebrationTsx.replace('!storyOpen && ', '') }).some(e => e.includes('story'))).toBe(true);
    expect(checkBatch2UxInvariants({ ...b2, noticesTs: b2.noticesTs.replace('tier <= 4', 'tier <= 3') }).some(e => e.includes('tier <= 3'))).toBe(true);
    expect(checkBatch2UxInvariants({ ...b2, layoutCss: b2.layoutCss.replace('justify-content: flex-start;', 'justify-content: safe center;') }).some(e => e.includes('safe center'))).toBe(true);
    expect(checkBatch2UxInvariants({ ...b2, layoutCss: b2.layoutCss.replace('margin-block: 6px 0;', 'margin-block: auto;') }).some(e => e.includes('margin-block'))).toBe(true);

    const b3 = {
      gateTrialTsx: readFileSync('src/components/GateTrialModal.tsx', 'utf8'),
      shopModalTsx: readFileSync('src/components/ShopModal.tsx', 'utf8'),
      ticketWheelTsx: readFileSync('src/components/TicketWheel.tsx', 'utf8'),
    };
    expect(checkBatch3RetentionInvariants(b3)).toEqual([]);
    expect(checkBatch3RetentionInvariants({ ...b3, gateTrialTsx: b3.gateTrialTsx.replaceAll('練習封印缺口', '') }).some(e => e.includes('GateTrialModal'))).toBe(true);
    expect(checkBatch3RetentionInvariants({ ...b3, shopModalTsx: b3.shopModalTsx.replace('全遊戲上限', '全區上限') }).some(e => e.includes('全區上限'))).toBe(true);
    expect(checkBatch3RetentionInvariants({ ...b3, shopModalTsx: b3.shopModalTsx.replaceAll('百分點', '% step') }).some(e => e.includes('% step'))).toBe(true);
    expect(checkBatch3RetentionInvariants({ ...b3, shopModalTsx: b3.shopModalTsx.replace('本區進度', '進度') }).some(e => e.includes('本區進度'))).toBe(true);
    expect(checkBatch3RetentionInvariants({ ...b3, shopModalTsx: b3.shopModalTsx.replaceAll('buildParty(', 'buildMember(') }).some(e => e.includes('buildParty'))).toBe(true);
    expect(checkBatch3RetentionInvariants({ ...b3, ticketWheelTsx: b3.ticketWheelTsx.replaceAll('spinBatch', 'noop') }).some(e => e.includes('spinBatch'))).toBe(true);
  });
});
