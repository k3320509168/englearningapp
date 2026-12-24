import { expect, test, type Page } from '@playwright/test';
import { BATTLE_LOGICAL_HEIGHT, BATTLE_LOGICAL_WIDTH, FIGHTER_CHEST_OFFSET_Y, FORMATION, GROUND_Y } from '../src/game/battleFormation';
import { upgradeAtkBonus, upgradeCost, UPGRADES } from '../src/game/progression';
import { PLAYER_MAX_HP } from '../src/game/battle';

type TestWindow = Window & {
  __save?: {
    getState: () => {
      gold: number;
      unlockedIndex: number;
      upgrades: { hp: number; atk: number; combo: number; gold: number };
      party: string[];
      heroes: string[];
      settings: { reduceMotion: boolean };
    };
    setState: (patch: Record<string, unknown>) => void;
  };
  __battle?: {
    getState: () => {
      active: boolean;
      mode: string;
      phase: string;
      stageIdx: number;
      stats: { maxHp: number; atkMult: number; comboStep: number; goldMult: number };
      question: { type: string; options?: string[]; ans?: string; answer?: string } | null;
      party: Array<{ id: string }>;
      startLevel: (levelKey: string, transform?: unknown, fromStage?: number) => void;
      startGoldenRoad: () => void;
      startBattle: () => void;
      exitToMap: () => void;
      requestSkill?: (idx: number) => void;
      confirmSkill?: () => void;
    };
  };
  __ui?: {
    getState: () => {
      openModal: (name: string) => void;
      closeModal: () => void;
    };
  };
};

async function setupCleanPage(page: Page, saveState: Record<string, unknown>) {
  const errors: string[] = [];
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', e => errors.push(String(e)));

  await page.addInitScript(({ seed }) => {
    try {
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          speak: () => {},
          cancel: () => {},
          pause: () => {},
          resume: () => {},
          getVoices: () => [],
          onvoiceschanged: null,
        },
      });
    } catch {
      // ignore read-only environments
    }
    if (!localStorage.getItem('english-rpg-save')) {
      localStorage.setItem('english-rpg-save', JSON.stringify({ state: seed, version: 30 }));
    }
  }, { seed: saveState });

  await page.goto('/englearningapp/', { waitUntil: 'domcontentloaded' });
  await expect.poll(async () => page.evaluate(() => Boolean((window as TestWindow).__save && (window as TestWindow).__ui && (window as TestWindow).__battle)), { timeout: 15_000 }).toBe(true);
  return errors;
}

async function dismissStory(page: Page) {
  for (let i = 0; i < 6; i++) {
    const skip = page.locator('.story-skip');
    if (await skip.count()) {
      await skip.first().click();
      await page.waitForTimeout(150);
    } else if (await page.locator('.story-backdrop').count()) {
      await page.locator('.story-backdrop').first().click({ force: true });
      await page.waitForTimeout(150);
    } else {
      break;
    }
  }
}

function baseSave(overrides: Record<string, unknown> = {}) {
  return {
    version: 30,
    started: true,
    prologueDone: true,
    gold: 2500,
    ore: 30,
    tickets: 10,
    weaponTickets: 5,
    unlockedIndex: 0,
    levelProgress: { A1: 5 },
    bestStage: { A1: 5 },
    upgrades: { hp: 0, atk: 0, combo: 0, gold: 0 },
    character: { name: 'Tester', classId: 'swordsman', element: 'fire', gender: 'male', hair: 0, hairColor: 0, skin: 0, outfit: 0 },
    player: { level: 30, xp: 0, classPath: [] },
    heroes: ['eclipse', 'volcano', 'inferno'],
    heroLevel: { eclipse: 20, volcano: 20, inferno: 20 },
    party: ['player', 'eclipse', 'volcano', 'inferno'],
    settings: { music: false, sfx: false, reduceMotion: false, textScale: 'normal', voiceInput: false },
    tutorial: { firstBattle: true, skillHint: true, summonHint: true, caravanHint: true },
    ...overrides,
  };
}

const atkDef = UPGRADES.find(u => u.id === 'atk')!;

for (const vp of [{ width: 375, height: 812 }, { width: 1366, height: 768 }]) {
  test.describe(`九區永久升級＋戰鬥視覺端對端回測 ${vp.width}x${vp.height}`, () => {
    test('商店實買 A1→A2、待解鎖鎖定、重載保存、降區不倒扣、黃金之路零污染', async ({ page }) => {
      await page.setViewportSize(vp);
      const errors = await setupCleanPage(page, baseSave({ gold: 2000, unlockedIndex: 0 }));

      // 1) A1 買滿攻擊力 Lv.0 -> Lv.5，核對精準扣款
      await page.evaluate(() => (window as TestWindow).__ui!.getState().openModal('shop'));
      await page.getByRole('button', { name: /永久升級/ }).click();
      const atkCard = page.locator('.shop-item').filter({ hasText: '攻擊力' });
      await expect(atkCard).toContainText('Lv.0/5');
      await expect(atkCard).toContainText('全遊戲上限 21');

      let expectedGold = 2000;
      for (let lv = 0; lv < 5; lv++) {
        expectedGold -= upgradeCost(atkDef, lv);
        await atkCard.getByRole('button').click();
      }
      await expect(atkCard).toContainText('Lv.5/5');
      await expect(atkCard.getByRole('button')).toBeDisabled();
      await expect(atkCard.getByRole('button')).toContainText('待解鎖');
      await expect(atkCard).toContainText('迷霧森林');
      expect(await page.evaluate(() => (window as TestWindow).__save!.getState().gold)).toBe(expectedGold);

      // 2) 解鎖 A2 後自動開放至 Lv.7，續買 2 級
      await page.evaluate(() => (window as TestWindow).__save!.setState({ unlockedIndex: 1 }));
      await expect(atkCard).toContainText('Lv.5/7');
      await expect(atkCard.getByRole('button')).toBeEnabled();
      expectedGold -= upgradeCost(atkDef, 5);
      await atkCard.getByRole('button').click();
      expectedGold -= upgradeCost(atkDef, 6);
      await atkCard.getByRole('button').click();
      await expect(atkCard).toContainText('Lv.7/7');
      expect(await page.evaluate(() => (window as TestWindow).__save!.getState().gold)).toBe(expectedGold);

      // 3) 重整頁面確認持久化不歸零
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect.poll(async () => page.evaluate(() => (window as TestWindow).__save?.getState().upgrades.atk)).toBe(7);
      await expect.poll(async () => page.evaluate(() => (window as TestWindow).__save?.getState().gold)).toBe(expectedGold);

      // 4) 實戰核對 ATK 加成生效，且 Golden Road 零污染
      await page.evaluate(() => (window as TestWindow).__battle!.getState().startLevel('PRE', undefined, 0));
      await expect.poll(async () => page.evaluate(() => (window as TestWindow).__battle?.getState().active)).toBe(true);
      const normalStats = await page.evaluate(() => (window as TestWindow).__battle!.getState().stats);
      expect(normalStats.atkMult).toBeCloseTo(1 + upgradeAtkBonus(7), 4);

      await page.evaluate(() => {
        (window as TestWindow).__battle!.getState().exitToMap();
        (window as TestWindow).__battle!.getState().startGoldenRoad();
      });
      await expect.poll(async () => page.evaluate(() => (window as TestWindow).__battle?.getState().mode)).toBe('golden');
      const goldenStats = await page.evaluate(() => (window as TestWindow).__battle!.getState().stats);
      expect(goldenStats.atkMult).toBe(1);
      expect(goldenStats.maxHp).toBe(PLAYER_MAX_HP);
      expect(goldenStats.comboStep).toBe(0.1);
      expect(goldenStats.goldMult).toBe(1);
      await page.evaluate(() => (window as TestWindow).__battle!.getState().exitToMap());

      // 5) 冒險任務黃色按鈕絕不壓扁溢字
      await page.evaluate(() => (window as TestWindow).__ui!.getState().openModal('daily'));
      const shardBtn = page.locator('.shard-quiz-btn');
      await expect(shardBtn).toBeVisible();
      const overflow = await shardBtn.evaluate(el => el.scrollHeight > el.clientHeight + 2);
      expect(overflow).toBe(false);

      expect(errors).toEqual([]);
    });

    test('舊存檔高於目前區域上限時，重載絕不倒扣且鎖定購買', async ({ page }) => {
      await page.setViewportSize(vp);
      const errors = await setupCleanPage(page, baseSave({ unlockedIndex: 0, upgrades: { hp: 8, atk: 9, combo: 5, gold: 4 } }));
      expect(await page.evaluate(() => (window as TestWindow).__save!.getState().upgrades.atk)).toBe(9);
      await page.evaluate(() => (window as TestWindow).__ui!.getState().openModal('shop'));
      await page.getByRole('button', { name: /永久升級/ }).click();
      const atkCard = page.locator('.shop-item').filter({ hasText: '攻擊力' });
      await expect(atkCard).toContainText('Lv.9/5');
      await expect(atkCard.getByRole('button')).toBeDisabled();
      await expect(atkCard.getByRole('button')).toContainText('待解鎖');
      expect(errors).toEqual([]);
    });

    test('4 人滿隊光束座標對齊、點擊穿透、並行上限<=2、減動靜態光圈與 visibilitychange 清除', async ({ page }) => {
      await page.setViewportSize(vp);
      const errors = await setupCleanPage(page, baseSave({ unlockedIndex: 1 }));
      await page.evaluate(() => (window as TestWindow).__battle!.getState().startLevel('PRE', undefined, 0));
      await expect.poll(async () => page.evaluate(() => (window as TestWindow).__battle?.getState().active)).toBe(true);
      await dismissStory(page);
      await page.evaluate(() => {
        const b = (window as TestWindow).__battle!.getState();
        if (b.phase === 'lesson') b.startBattle();
      });
      await dismissStory(page);

      // 等畫布出現
      const canvas = page.locator('.is-battle .game-canvas canvas');
      await expect(canvas).toBeVisible();

      // 真實檢查點擊作答觸發 DOM 光束（試點選項直到答對觸發 attack 事件）
      const buttons = page.locator('.answer-panel button[data-opt]');
      if ((await buttons.count()) > 0) {
        for (let i = 0; i < (await buttons.count()); i++) {
          await dismissStory(page);
          const phase = await page.evaluate(() => (window as TestWindow).__battle!.getState().phase);
          if (phase !== 'answering') break;
          await buttons.nth(i).click();
          const hasBeam = await page.locator('.beam-overlay').count();
          if (hasBeam > 0) {
            const beamCheck = await page.evaluate(() => {
              const ov = document.querySelector('.beam-overlay') as HTMLElement | null;
              const streak = document.querySelector('.beam-streak') as HTMLElement | null;
              const hit = document.elementFromPoint(window.innerWidth / 2, window.innerHeight * 0.7);
              return {
                ariaHidden: ov?.getAttribute('aria-hidden'),
                pointerEvents: ov ? getComputedStyle(ov).pointerEvents : null,
                // 量測 CSS 實際線寬（非旋轉後 bounding box 高度）
                streakThickness: streak ? parseFloat(getComputedStyle(streak).height) : 0,
                hitsOverlay: Boolean(hit && hit.closest('.beam-overlay')),
                streakCount: document.querySelectorAll('.beam-streak').length,
              };
            });
            expect(beamCheck.ariaHidden).toBe('true');
            expect(beamCheck.pointerEvents).toBe('none');
            expect(beamCheck.hitsOverlay).toBe(false);
            expect(beamCheck.streakThickness).toBeLessThanOrEqual(5);
            expect(beamCheck.streakCount).toBeLessThanOrEqual(2);
            break;
          }
          await page.waitForTimeout(200);
          const cont = page.locator('.answer-panel button', { hasText: /繼續|下一題/ });
          if (await cont.count()) await cont.first().click();
        }
      }

      // 驗證 4 人滿隊 slot 0..3 的飛彈終點與共用 FORMATION 完全對齊（誤差 <= 3px）
      const rect = await canvas.boundingBox();
      expect(rect).not.toBeNull();
      const { fireCheck } = await page.evaluate(async ({ logicalW, logicalH, formation, groundY, chestY }) => {
        const modPath = '/src/game/battleBeam.ts';
        const mod = await (import(/* @vite-ignore */ modPath) as Promise<{
          subscribeAnswerBeams: (fn: (msg: unknown) => void) => () => void;
          fireAnswerBeam: (opts: { color: string; light: string; partyIndex: number; calm: boolean }) => void;
        }>);
        const results: Array<{ slot: number; dx: number; dy: number; maxConcurrentSeen: number }> = [];
        const cRect = document.querySelector('.is-battle .game-canvas canvas')!.getBoundingClientRect();
        for (let slot = 0; slot < 4; slot++) {
          let toX = -999;
          let toY = -999;
          const unsub = mod.subscribeAnswerBeams(msg => {
            if (msg !== 'clear' && msg && typeof msg === 'object' && 'toX' in msg && 'toY' in msg) {
              const b = msg as { toX: number; toY: number };
              toX = b.toX;
              toY = b.toY;
            }
          });
          mod.fireAnswerBeam({ color: '#ff5500', light: '#ffdd88', partyIndex: slot, calm: false });
          unsub();
          const expX = cRect.left + (formation[slot].x / logicalW) * cRect.width;
          const expY = cRect.top + ((groundY + formation[slot].dy + chestY) / logicalH) * cRect.height;
          results.push({
            slot,
            dx: Math.abs(toX - expX),
            dy: Math.abs(toY - expY),
            maxConcurrentSeen: document.querySelectorAll('.beam-streak').length,
          });
        }
        // 連發 5 條測試上限 <= 2
        for (let k = 0; k < 5; k++) mod.fireAnswerBeam({ color: '#ff5500', light: '#ffdd88', partyIndex: k % 4, calm: false });
        return { fireCheck: { results, burstCount: document.querySelectorAll('.beam-streak').length } };
      }, {
        logicalW: BATTLE_LOGICAL_WIDTH,
        logicalH: BATTLE_LOGICAL_HEIGHT,
        formation: FORMATION,
        groundY: GROUND_Y,
        chestY: FIGHTER_CHEST_OFFSET_Y,
      });

      for (const r of fireCheck.results) {
        expect(r.dx).toBeLessThanOrEqual(3);
        expect(r.dy).toBeLessThanOrEqual(3);
      }
      await expect.poll(async () => page.evaluate(() => document.querySelectorAll('.beam-streak').length)).toBeLessThanOrEqual(2);

      // visibilitychange hidden 立即清除覆蓋層
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect.poll(async () => page.evaluate(() => document.querySelectorAll('.beam-overlay').length)).toBe(0);
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      });

      // calm / reduceMotion 模式下只出現靜態光圈 .beam-halo.is-calm，絕不出現飛彈 .beam-streak
      await page.evaluate(async () => {
        const modPath = '/src/game/battleBeam.ts';
        const mod = await (import(/* @vite-ignore */ modPath) as Promise<{
          fireAnswerBeam: (opts: { color: string; light: string; partyIndex: number; calm: boolean }) => void;
        }>);
        mod.fireAnswerBeam({ color: '#44aaff', light: '#cceeff', partyIndex: 0, calm: true });
      });
      await expect.poll(async () => page.evaluate(() => document.querySelectorAll('.beam-halo.is-calm').length)).toBe(1);
      expect(await page.evaluate(() => document.querySelectorAll('.beam-streak').length)).toBe(0);

      expect(errors).toEqual([]);
    });

    test('Boss 登場與技能聚光燈真實渲染（畫布像素確實變化且不卡死）', async ({ page }) => {
      await page.setViewportSize(vp);
      const errors = await setupCleanPage(page, baseSave({ unlockedIndex: 1 }));
      // 進入序章 Boss 關（stageIdx = 9）並確認畫布有效繪製
      await page.evaluate(() => (window as TestWindow).__battle!.getState().startLevel('PRE', undefined, 9));
      await expect.poll(async () => page.evaluate(() => (window as TestWindow).__battle?.getState().active)).toBe(true);
      await dismissStory(page);
      const canvas = page.locator('.is-battle .game-canvas canvas');
      await expect(canvas).toBeVisible();
      const box = await canvas.boundingBox();
      expect(box && box.width > 200 && box.height > 120).toBe(true);
      await page.waitForTimeout(600);
      const beforePng = await canvas.screenshot();
      expect(beforePng.byteLength).toBeGreaterThan(2000);

      // 主動觸發一次真實技能事件（store 訂閱 → MainScene.playSkill → playSpotlight 暗幕＋縮放）
      await page.evaluate(() => {
        const b = (window as TestWindow).__battle as unknown as {
          getState: () => { event?: { id: number } | null; party: Array<{ id: string }> };
          setState: (patch: Record<string, unknown>) => void;
        };
        const st = b.getState();
        const nextId = (st.event?.id ?? 0) + 1;
        b.setState({ event: { id: nextId, type: 'skill', member: st.party[0]?.id ?? 'player', skill: 'guard' } });
      });
      await page.waitForTimeout(100);
      const duringPng = await canvas.screenshot();
      expect(Buffer.compare(beforePng, duringPng)).not.toBe(0);

      // 確認 600ms 後無錯誤、戰鬥仍可正常互動（未凍結/未卡死）
      await page.waitForTimeout(600);
      expect(await page.evaluate(() => (window as TestWindow).__battle!.getState().active)).toBe(true);
      expect(errors).toEqual([]);
    });
  });
}
