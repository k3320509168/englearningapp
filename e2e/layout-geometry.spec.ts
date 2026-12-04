import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_CHARACTER } from '../src/game/character';
import { ALL_HINTS } from '../src/game/hints';
import { mapStoryId, regionStoryId } from '../src/game/story';

const SAVE_VERSION = Number(readFileSync('src/store/saveStore.ts', 'utf8').match(/export const SAVE_VERSION\s*=\s*(\d+)/)?.[1] ?? 29);

const viewports: Array<[number, number]> = [
  [375, 812],
  [1366, 768],
  [1920, 1080],
];

interface GeometryReport {
  overflowX: boolean;
  smallControls: Array<{ label: string; w: number; h: number; cls: string }>;
  overlaps: Array<{ a: string; b: string; area: number }>;
}

async function auditTopLayerGeometry(page: Page, scopeLabel: string): Promise<GeometryReport> {
  return page.evaluate((scope) => {
    const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
    const modals = [...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')];
    const activeRoot: HTMLElement = modals.length > 0 ? modals[modals.length - 1] : document.body;

    const isVisible = (el: HTMLElement): boolean => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0.5 && r.height > 0.5;
    };

    const isInTopLayer = (el: HTMLElement): boolean => {
      if (el.closest('[inert], [aria-hidden="true"]')) return false;
      if (modals.length > 0 && !activeRoot.contains(el)) return false;
      return true;
    };

    const getClippedRect = (el: HTMLElement): { left: number; top: number; right: number; bottom: number; width: number; height: number } => {
      const r = el.getBoundingClientRect();
      let left = Math.max(0, r.left);
      let top = Math.max(0, r.top);
      let right = Math.min(window.innerWidth, r.right);
      let bottom = Math.min(window.innerHeight, r.bottom);
      let cur = el.parentElement;
      while (cur && cur !== document.documentElement) {
        const st = window.getComputedStyle(cur);
        const clipsX = st.overflowX === 'auto' || st.overflowX === 'scroll' || st.overflowX === 'hidden' || st.overflowX === 'clip';
        const clipsY = st.overflowY === 'auto' || st.overflowY === 'scroll' || st.overflowY === 'hidden' || st.overflowY === 'clip';
        if (clipsX || clipsY) {
          const cr = cur.getBoundingClientRect();
          if (clipsX) {
            left = Math.max(left, cr.left);
            right = Math.min(right, cr.right);
          }
          if (clipsY) {
            top = Math.max(top, cr.top);
            bottom = Math.min(bottom, cr.bottom);
          }
        }
        cur = cur.parentElement;
      }
      const width = Math.max(0, right - left);
      const height = Math.max(0, bottom - top);
      return { left, top, right, bottom, width, height };
    };

    const smallControls: Array<{ label: string; w: number; h: number; cls: string }> = [];
    const controls = [...activeRoot.querySelectorAll<HTMLElement>('button, [role="button"], [role="radio"], input, select, summary')];
    for (const el of controls) {
      if (!isVisible(el) || !isInTopLayer(el)) continue;
      if ((el as HTMLButtonElement).disabled) continue;
      const clipped = getClippedRect(el);
      // 忽略超出 scroll 容器目前可視範圍以外的捲動項，只對實際可視節點做幾何量測
      if (clipped.width <= 1 || clipped.height <= 1) continue;
      const r = el.getBoundingClientRect();
      const cls = typeof el.className === 'string' ? el.className : '';
      // 僅對手機窄螢幕內嵌 QWERTY 打字按鍵（.vkbd-key）允許較窄寬度（每列 10 鍵無法容納 >=44px 寬），其餘所有控制項一律 >=44×44px
      const isVkbd = cls.includes('vkbd-key');

      const minH = 43.5;
      const minW = isVkbd ? 24 : 43.5;
      if (r.height < minH || r.width < minW) {
        smallControls.push({
          label: `${scope}: ${(el.getAttribute('aria-label') || el.innerText || cls).trim().slice(0, 40)}`,
          w: Math.round(r.width * 10) / 10,
          h: Math.round(r.height * 10) / 10,
          cls,
        });
      }
    }

    // 專項檢查頂層可視元件（含關閉鍵與鄰近標題文字、以及任兩個可見頂層控制項之間）經捲動容器裁切後的真實 Bounding Box 零重疊
    const overlaps: Array<{ a: string; b: string; area: number }> = [];
    const closeBtns = [...activeRoot.querySelectorAll<HTMLElement>('.codex-popup-close-btn, .modal-close, .modal-head .btn-small')].filter(
      el => isVisible(el) && isInTopLayer(el),
    );
    const headings = [...activeRoot.querySelectorAll<HTMLElement>('h1, h2, h3, h4, .codex-popup-word, .modal-title')].filter(
      el => isVisible(el) && isInTopLayer(el),
    );
    for (const btn of closeBtns) {
      const rb = getClippedRect(btn);
      if (rb.width <= 1 || rb.height <= 1) continue;
      for (const h of headings) {
        if (btn.contains(h) || h.contains(btn)) continue;
        const rh = getClippedRect(h);
        if (rh.width <= 1 || rh.height <= 1) continue;
        const iw = Math.max(0, Math.min(rb.right, rh.right) - Math.max(rb.left, rh.left));
        const ih = Math.max(0, Math.min(rb.bottom, rh.bottom) - Math.max(rb.top, rh.top));
        if (iw * ih > 1) {
          overlaps.push({
            a: btn.getAttribute('aria-label') || btn.className,
            b: h.innerText.trim().slice(0, 40),
            area: Math.round(iw * ih),
          });
        }
      }
    }
    const visibleControls = controls
      .map(el => ({ el, rect: getClippedRect(el) }))
      .filter(({ el, rect }) => isVisible(el) && isInTopLayer(el) && rect.width > 1 && rect.height > 1);
    for (let i = 0; i < visibleControls.length; i++) {
      const { el: a, rect: ra } = visibleControls[i];
      for (let j = i + 1; j < visibleControls.length; j++) {
        const { el: b, rect: rb } = visibleControls[j];
        if (a.contains(b) || b.contains(a)) continue;
        const iw = Math.max(0, Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left));
        const ih = Math.max(0, Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top));
        if (iw * ih > 1) {
          overlaps.push({
            a: (a.getAttribute('aria-label') || a.innerText || a.className).trim().slice(0, 30),
            b: (b.getAttribute('aria-label') || b.innerText || b.className).trim().slice(0, 30),
            area: Math.round(iw * ih),
          });
        }
      }
    }

    return { overflowX, smallControls, overlaps };
  }, scopeLabel);
}

function attachRuntimeErrorCollector(page: Page): string[] {
  const errs: string[] = [];
  page.on('pageerror', err => errs.push(`pageerror: ${err.message}`));
  page.on('console', msg => {
    if (msg.type() === 'error') errs.push(`console.error: ${msg.text()}`);
  });
  return errs;
}

async function seedRichPlayer(page: Page, unlockedIndex = 4) {
  const storySeen = [regionStoryId(unlockedIndex), mapStoryId(unlockedIndex, 0, 'intro')];
  await page.addInitScript(({ character, hintsSeen, unlockedIndex, saveVersion, storySeen }) => {
    if (localStorage.getItem('english-rpg-save')) return;
    localStorage.setItem(
      'english-rpg-save',
      JSON.stringify({
        version: saveVersion,
        state: {
          character,
          prologueDone: true,
          tutorialDone: true,
          unlockedIndex,
          storySeen,
          gold: 3500,
          tickets: 20,
          heroes: ['bard', 'warrior', 'mage'],
          party: ['player', 'bard', 'warrior', 'mage'],
          heroLevel: { bard: 45, warrior: 45, mage: 45 },
          player: { level: 80, xp: 0, classPath: [] },
          materials: { iron: 10, stone: 10, flame: 10, mythril: 10 },
          hintsSeen,
          settings: {
            volume: 0,
            musicVolume: 0,
            sfxVolume: 0,
            autoSpeak: false,
            voiceAsSpelling: false,
            showLessons: false,
            reduceMotion: true,
          },
        },
      }),
    );
  }, { character: DEFAULT_CHARACTER, hintsSeen: ALL_HINTS, unlockedIndex, saveVersion: SAVE_VERSION, storySeen });
}

for (const [width, height] of viewports) {
  test(`實機幾何、零重疊、44px 觸控目標與關鍵流程檢查 ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const errors = attachRuntimeErrorCollector(page);

    // 1. 全新玩家創角 -> 跳過序章 -> 選新手開戰 -> 直入 P-1 戰鬥（不再被戰前預習卡中斷）
    await page.goto('/englearningapp/');
    const creator = page.getByRole('dialog', { name: /建立主角/ });
    await expect(creator).toBeVisible();
    const creatorGeo = await auditTopLayerGeometry(page, 'character');
    expect(creatorGeo).toEqual({ overflowX: false, smallControls: [], overlaps: [] });

    await creator.getByRole('button', { name: '開始冒險', exact: true }).click();
    const story = page.getByRole('dialog', { name: '故事' });
    await expect(story).toBeVisible();
    await story.getByRole('button', { name: /略過整段/ }).click();

    const placement = page.getByRole('dialog', { name: /程度測驗/ });
    await expect(placement).toBeVisible();
    await placement.getByRole('button', { name: '我是新手，從頭開始', exact: true }).click();

    // P-1 關卡故事略過後，應直接進入可答題狀態 (不再出現「戰前情報」擋路與「⏸ 計時暫停中」在選擇題提示上)
    await expect(story).toBeVisible();
    await story.getByRole('button', { name: /略過整段/ }).click();
    await expect(page.locator('.answer-panel')).toBeVisible();
    await expect(page.locator('.lesson')).toHaveCount(0);
    await expect(page.locator('.hint-paused')).toHaveCount(0);
    const p1BattleGeo = await auditTopLayerGeometry(page, 'p1-battle');
    expect(p1BattleGeo).toEqual({ overflowX: false, smallControls: [], overlaps: [] });
    expect(errors).toEqual([]);
  });

  test(`已建角進階玩家：地圖商隊徽章、英雄不裁邊、圖鑑長句防重疊、工坊44px 與 1366 隊伍4欄 ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const errors = attachRuntimeErrorCollector(page);
    await seedRichPlayer(page, 4);
    await page.goto('/englearningapp/');

    // 2. 地圖：確認顯示尚未體驗商隊支線的醒目標示、.next-step 與 .today-chip >= 44px
    const adventureBtn = page.getByRole('button', { name: /副本與挑戰/ });
    await expect(adventureBtn).toBeVisible();
    await expect(adventureBtn).toContainText('商隊支線');
    const mapGeo = await auditTopLayerGeometry(page, 'map');
    expect(mapGeo).toEqual({ overflowX: false, smallControls: [], overlaps: [] });

    // 3. 隊伍與英雄：UR..N 膠囊全顯示在視口內且無裁半、搜尋與清除 >= 44px
    await page.getByRole('button', { name: /隊伍/ }).click();
    const heroModal = page.getByRole('dialog', { name: /隊伍與英雄/ });
    await expect(heroModal).toBeVisible();
    const heroPills = await heroModal.locator('.hero-filter .pill').evaluateAll(els =>
      els.map(el => {
        const r = el.getBoundingClientRect();
        return { text: el.textContent?.trim(), left: r.left, right: r.right, top: r.top, height: r.height, vw: window.innerWidth };
      }),
    );
    expect(heroPills).toHaveLength(7);
    for (const p of heroPills) {
      expect(p.left).toBeGreaterThanOrEqual(0);
      expect(p.right).toBeLessThanOrEqual(p.vw + 1);
      expect(p.height).toBeGreaterThanOrEqual(43.5);
    }
    const heroGeo = await auditTopLayerGeometry(page, 'heroes');
    expect(heroGeo).toEqual({ overflowX: false, smallControls: [], overlaps: [] });
    await heroModal.getByRole('button', { name: '關閉', exact: true }).click();

    // 4. 圖鑑與長標題詞卡彈窗：標題潔淨、關閉鍵 >= 44px 且與標題零重疊
    await page.getByRole('button', { name: /更多/ }).click();
    await page.getByRole('menuitem', { name: /圖鑑/ }).click();
    const codexModal = page.getByRole('dialog', { name: /古代語典|冒險圖鑑/ });
    await expect(codexModal).toBeVisible();
    await codexModal.getByRole('button', { name: /文法/ }).click();
    const searchInput = codexModal.getByPlaceholder(/搜尋單字/);
    await searchInput.fill('alternative solution');
    const firstCard = codexModal.locator('.codex-card-btn').first();
    await expect(firstCard).toBeVisible();
    await firstCard.click();

    const popup = page.locator('.codex-popup-card');
    await expect(popup).toBeVisible();
    const wordTitle = await popup.locator('.codex-popup-word').innerText();
    const defText = await popup.locator('.codex-popup-def').innerText();
    expect(wordTitle).not.toMatch(/請唸出|請拼出|【/);
    expect(defText).not.toMatch(/請唸出|口說表達|【/);
    const popupGeo = await auditTopLayerGeometry(page, 'codex-popup');
    expect(popupGeo).toEqual({ overflowX: false, smallControls: [], overlaps: [] });
    await popup.getByRole('button', { name: '關閉卡片', exact: true }).click();
    await codexModal.getByRole('button', { name: '關閉', exact: true }).click();

    // 5. 冒險工坊與成長鍛造坊按鈕 >= 44px
    await page.getByRole('button', { name: /工坊/ }).click();
    const shopModal = page.getByRole('dialog', { name: /冒險工坊/ });
    await expect(shopModal).toBeVisible();
    const shopGeo = await auditTopLayerGeometry(page, 'shop');
    expect(shopGeo).toEqual({ overflowX: false, smallControls: [], overlaps: [] });
    await shopModal.getByRole('button', { name: '關閉', exact: true }).click();

    await page.getByRole('button', { name: /成長/ }).click();
    const growthModal = page.getByRole('dialog', { name: new RegExp(DEFAULT_CHARACTER.name) });
    await expect(growthModal).toBeVisible();
    await growthModal.getByRole('tab', { name: '鍛造坊' }).click();
    const forgeGeo = await auditTopLayerGeometry(page, 'growth-forge');
    expect(forgeGeo).toEqual({ overflowX: false, smallControls: [], overlaps: [] });
    await growthModal.getByRole('button', { name: '關閉', exact: true }).click();

    // 6. 戰鬥：進入 R4 4 人滿隊戰鬥，確認四張隊伍卡片同一橫列、彼此水平不重疊、不掉成 3+1
    await page.getByRole('button', { name: /踏上征途|繼續征途/ }).click();
    await expect(page.locator('.answer-panel')).toBeVisible();
    const memberRects = await page.locator('.party-bar .member').evaluateAll(els =>
      els.map(el => {
        const r = el.getBoundingClientRect();
        return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), width: Math.round(r.width), vw: window.innerWidth };
      }),
    );
    expect(memberRects).toHaveLength(4);
    const tops = memberRects.map(r => r.top);
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2);
    const sortedMembers = [...memberRects].sort((a, b) => a.left - b.left);
    for (let i = 0; i < sortedMembers.length; i++) {
      expect(sortedMembers[i].left).toBeGreaterThanOrEqual(0);
      expect(sortedMembers[i].right).toBeLessThanOrEqual(sortedMembers[i].vw + 1);
      expect(sortedMembers[i].width).toBeGreaterThanOrEqual(width >= 1000 ? 80 : 60);
      if (i > 0) {
        expect(sortedMembers[i].left).toBeGreaterThanOrEqual(sortedMembers[i - 1].right - 1);
      }
    }
    const battleGeo = await auditTopLayerGeometry(page, 'battle');
    expect(battleGeo).toEqual({ overflowX: false, smallControls: [], overlaps: [] });

    expect(errors).toEqual([]);
  });
}
