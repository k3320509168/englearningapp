import { expect, test } from '@playwright/test';
import { DEFAULT_CHARACTER } from '../src/game/character';

test('Phaser 引擎載入失敗時仍可操作地圖並可透過重試按鈕恢復', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', err => pageErrors.push(err.message));

  await page.addInitScript(character => {
    if (localStorage.getItem('english-rpg-save')) return;
    localStorage.setItem('english-rpg-save', JSON.stringify({
      version: 29,
      state: {
        character,
        prologueDone: true,
        tutorialDone: true,
        unlockedIndex: 0,
        settings: { musicVolume: 0, sfxVolume: 0, volume: 0, autoSpeak: false },
      },
    }));
  }, DEFAULT_CHARACTER);

  let blockPhaser = true;
  await page.route(/phaser(?:\.esm|\.js|[/?])/i, async route => {
    if (blockPhaser) {
      await route.abort('failed');
      return;
    }
    await route.continue();
  });

  await page.goto('/englearningapp/');

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('場景畫面載入失敗');
  const retryButton = page.getByRole('button', { name: '重新載入畫面', exact: true });
  await expect(retryButton).toBeVisible();
  await expect(page.getByRole('button', { name: /踏上征途/ })).toBeVisible();

  // 引擎失敗時地圖操作與彈窗仍能正常開關
  await page.getByRole('button', { name: /副本與挑戰/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: '關閉', exact: true }).click();

  // 恢復網路後點擊重試按鈕，失敗提示消失並正常出現 canvas
  blockPhaser = false;
  await retryButton.click();
  await expect(alert).toHaveCount(0);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test('BattleHUD 與 StoryModal 背景預載失敗時不拋出未捕捉例外且畫面仍可操作', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', err => pageErrors.push(err.message));

  await page.addInitScript(character => {
    const w = window as Window & { __unhandledRejections?: string[] };
    w.__unhandledRejections = [];
    window.addEventListener('unhandledrejection', event => {
      w.__unhandledRejections?.push(String(event.reason));
    });
    if (localStorage.getItem('english-rpg-save')) return;
    localStorage.setItem('english-rpg-save', JSON.stringify({
      version: 29,
      state: {
        character,
        prologueDone: true,
        tutorialDone: true,
        unlockedIndex: 0,
        bossDown: [0],
        storySeen: ['region-0'],
        settings: { musicVolume: 0, sfxVolume: 0, volume: 0, autoSpeak: false },
      },
    }));
  }, DEFAULT_CHARACTER);

  const abortedPreloads: string[] = [];
  await page.route(/(?:BattleHUD|StoryModal)(?:\.tsx|[.-])/i, async route => {
    abortedPreloads.push(route.request().url());
    await route.abort('failed');
  });

  await page.goto('/englearningapp/');
  await page.getByRole('button', { name: /守門人的考驗/ }).click();
  const regionDialog = page.getByRole('dialog', { name: /翠綠草原/ });
  await expect(regionDialog).toBeVisible();
  await expect.poll(() => ({
    hud: abortedPreloads.some(u => u.includes('BattleHUD')),
    story: abortedPreloads.some(u => u.includes('StoryModal')),
  })).toEqual({ hud: true, story: true });

  await regionDialog.getByRole('button', { name: '關閉', exact: true }).click();
  await expect(regionDialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: /守門人的考驗/ })).toBeVisible();

  const unhandledRejections = await page.evaluate(() => (window as Window & { __unhandledRejections?: string[] }).__unhandledRejections ?? []);
  expect(unhandledRejections).toEqual([]);
  expect(pageErrors).toEqual([]);
});
