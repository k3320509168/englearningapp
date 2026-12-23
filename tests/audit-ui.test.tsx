// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSaveStore, initialSave } from '../src/store/saveStore';
import { useUiStore } from '../src/store/uiStore';
import { setSfxVolume } from '../src/game/sfx';
import WorldBoss from '../src/components/WorldBossModal';
import { CHANT_SPELLS } from '../src/game/worldBoss';
import TrueName from '../src/components/TrueNameModal';
import Gate from '../src/components/GateTrialModal';
import '../scripts/loadBanks';
import * as K from '../src/game/knowledge';
import { questionKey, voiceFallback } from '../src/game/battle';
import { speak } from '../src/game/speech';
import WordStudy from '../src/components/WordStudy';
import { VOCAB, addBankVocab } from '../src/game/vocab';
import MapLevelBar from '../src/components/MapLevelBar';
import ReviewModal from '../src/components/ReviewModal';
import CodexModal from '../src/components/CodexModal';
import HeroModal from '../src/components/HeroModal';
import EnemyStatus from '../src/components/EnemyStatus';
import TicketWheel from '../src/components/TicketWheel';
import SkillBossModal from '../src/components/SkillBossModal';
import TowerModal from '../src/components/TowerModal';
import * as modes from '../src/game/modes';
import { useBattleStore } from '../src/store/battleStore';
vi.mock('../src/game/art/sprites', () => ({ heroDataUrl: () => 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', avatarDataUrl: () => 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' }));
vi.mock('../src/game/questions/bank/loader', () => ({ loadBank: async () => undefined, loadBanksFrom: async () => undefined }));
vi.mock('../src/game/speech', async importOriginal => ({ ...await importOriginal<typeof import('../src/game/speech')>(), speak: vi.fn(), isSpeechRecognitionSupported: () => false }));
let root: Root;
const click = async (text: string) => act(async () => {
  const button = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === text);
  expect(button, text).toBeTruthy(); button!.click();
});
async function typeAndSubmit(value: string) {
  const input = document.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
  setSfxVolume(0);
  useSaveStore.setState({ ...structuredClone(initialSave), settings: { ...initialSave.settings, volume: 0, musicVolume: 0, sfxVolume: 0, autoSpeak: false } });
});
afterEach(async () => { await act(async () => root.unmount()); vi.useRealTimers(); });
it('世界王在StrictMode逐題推進，勝利只發一次3000金幣與2專武券', async () => {
  await act(async () => root.render(<StrictMode><WorldBoss /></StrictMode>));
  await click('⚔️ 開始詠唱破盾突襲！');
  const before = useSaveStore.getState();
  const keywords = ['SACRED', 'GUARDIANS', 'ETERNITY', 'RESOLVE', 'DRAGONS'];
  for (const word of keywords) {
    expect(document.querySelector('input')?.placeholder).toBe('輸入古咒關鍵詞');
    expect(document.getElementById('worldboss-keyword-clue')?.textContent).toContain(`以 ${word.slice(0, 3)} 開頭、共 ${word.length} 個字母`);
    await typeAndSubmit(word);
  }
  expect(document.body.textContent).toContain('世界王討伐大獲全勝');
  expect(useSaveStore.getState().gold - before.gold).toBe(3000);
  expect(useSaveStore.getState().weaponTickets - before.weaponTickets).toBe(2);
  expect(document.querySelector('.worldboss-victory')?.textContent).toContain('首次解鎖稱號');

  await act(async () => root.render(<StrictMode><WorldBoss key="rematch" /></StrictMode>));
  await click('⚔️ 開始詠唱破盾突襲！');
  for (const word of keywords) await typeAndSubmit(word);
  const result = document.querySelector('.worldboss-victory')?.textContent;
  expect(result).toContain('150 金幣');
  expect(result).not.toContain('專武召喚券');
  expect(result).not.toContain('首次解鎖稱號');
  expect(useSaveStore.getState().gold - before.gold).toBe(3150);
  expect(useSaveStore.getState().weaponTickets - before.weaponTickets).toBe(2);
});
it('世界王鍵盤答錯不公布關鍵詞，主動顯示提示後換題會收合', async () => {
  await act(async () => root.render(<WorldBoss />));
  await click('⚔️ 開始詠唱破盾突襲！');
  await typeAndSubmit('flame');
  expect(document.body.textContent).toContain('拼寫未吻合');
  expect(document.body.textContent).toContain('連擊共鳴：0 層');
  const clue = document.getElementById('worldboss-keyword-clue')!;
  expect(clue.textContent).not.toContain('SACRED');
  await click('顯示關鍵詞');
  expect(clue.textContent).toBe('關鍵詞：SACRED');
  await typeAndSubmit('  sacred  ');
  expect(document.body.textContent).toContain('連擊共鳴：1 層');
  expect(clue.textContent).toContain('以 GUA 開頭、共 9 個字母');
});
it('每節古咒的鍵盤線索只對應一個單字', () => {
  for (const { en, keyword } of CHANT_SPELLS) {
    const words = new Set(en.toUpperCase().match(/[A-Z]+/g));
    const matches = [...words].filter(word => word.startsWith(keyword.slice(0, 3)) && word.length === keyword.length);
    expect(matches, en).toEqual([keyword]);
  }
});
it('世界王示範遵守玩家發音音量', async () => {
  vi.mocked(speak).mockClear();
  await act(async () => root.render(<WorldBoss />));
  await click('⚔️ 開始詠唱破盾突襲！');
  const demo = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('示範'))!;
  expect(demo).toBeTruthy(); await act(async () => demo.click());
  expect(vi.mocked(speak).mock.calls.at(-1)?.[2]).toBe(0);
});
it('真名完成第一項後立即開下一項，不會被900ms舊回呼關閉', async () => {
  useSaveStore.setState({ heroes: ['phoenix'] }); useUiStore.setState({ heroId: 'phoenix' });
  await act(async () => root.render(<TrueName />)); vi.useFakeTimers();
  await click('挑戰'); await typeAndSubmit('PHOENIX'); await click('挑戰');
  const next = document.querySelector('.trial-prompt')?.textContent;
  expect(next).toBeTruthy(); await act(async () => vi.advanceTimersByTime(901));
  expect(document.querySelector('.trial-prompt')?.textContent).toBe(next);
});
it('高標準試煉途中封印完成，40/40仍按開局規則解鎖', async () => {
  const seeded = () => { let n = 53; return () => ((n = n * 16807 % 2147483647) / 2147483647); };
  const batch = K.trialQuestions(1, () => false, seeded(), true);
  const keys = [...K.regionIndex(1).keys()], words = keys.filter(k => k.startsWith('w:'));
  const target = K.knowledgeKey(batch.find(q => K.knowledgeKey(q).startsWith('w:'))!);
  const count = K.sealTargets(1, words.length).learn - 1;
  const knowledge = Object.fromEntries([...words.filter(k => k !== target).slice(0, count), ...keys.filter(k => k.startsWith('g:'))].map(k => [k, { wins: [1, 100000000, 200000000], dueAt: 0, items: ['x', 'y'] }]));
  useSaveStore.setState({ bossDown: [0, 1], unlockedIndex: 1, player: { level: 30, xp: 0, classPath: [] }, knowledge, settings: { ...useSaveStore.getState().settings, voiceAsSpelling: true } });
  useUiStore.setState({ regionIdx: 1 });
  expect(K.regionMastery(1, knowledge, Date.now()).sealMet).toBe(false);
  await act(async () => root.render(<Gate />));
  const rng = vi.spyOn(Math, 'random').mockImplementation(seeded());
  await click('開始試煉'); rng.mockRestore();
  for (const original of batch) {
    const q = voiceFallback(original);
    if (q.type === 'choice') {
      const button = [...document.querySelectorAll<HTMLButtonElement>('.option-btn')].find(b => b.textContent?.startsWith(q.ans))!;
      await act(async () => button.click());
    } else await typeAndSubmit(q.ans);
    await act(async () => document.querySelector<HTMLButtonElement>('.trial-result button')!.click());
  }
  expect(K.regionMastery(1, useSaveStore.getState().knowledge, Date.now()).sealMet).toBe(true);
  expect(useSaveStore.getState().unlockedIndex).toBe(2);
  expect(document.body.textContent).toContain('試煉通過');
  expect(Object.keys(useSaveStore.getState().codex).length).toBeGreaterThan(0);
  expect(questionKey(batch[0])).toBeTruthy();
}, 30000);

it('學習卡在mount後新載入詞彙，導航與choice統計正常', async () => {
  useUiStore.setState({ studyWord: null });
  await act(async () => root.render(<WordStudy />));
  VOCAB.ZZZAUDIT = { ...VOCAB.BREAD, word: 'zzzaudit' };
  const question = { type: 'choice' as const, desc: '詞彙統計回歸', ans: 'A', vocabId: 'ZZZAUDIT', speak: 'zzzaudit', options: ['A. bread', 'B. milk'] };
  await act(async () => {
    useSaveStore.getState().recordAnswer(question, false, false);
    useUiStore.getState().openStudy('ZZZAUDIT');
  });
  expect(document.body.textContent).toContain('答錯 1 次');
  const previous = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('上一個詞'));
  expect(previous).toBeTruthy(); expect(previous!.disabled).toBe(false);
  delete VOCAB.ZZZAUDIT;
});
it('後期角色仍可進程度測驗，到期時標示七天回顧', async () => {
  useSaveStore.setState({ unlockedIndex: 7, prologueDone: true, placement: { level: 8, region: 7, at: 1, speakingVerified: true, confidence: 'ok', weak: [], verified: true, verifiedAt: 1 } });
  await act(async () => root.render(<MapLevelBar />));
  await click('7 天回顧到期');
  expect(useUiStore.getState().modal).toBe('placement');
});

it('正式匯入daily:null存檔立即初始化每日與每週資料', async () => {
  const { importSave } = await import('../src/cloud/cloudSave');
  await act(async () => importSave({ state: { ...structuredClone(initialSave), daily: null, weekly: null }, version: 24 }));
  expect(useSaveStore.getState().daily?.tasks.length).toBeGreaterThan(0);
  expect(useSaveStore.getState().weekly?.tasks.length).toBeGreaterThan(0);
});

it('錯題修煉使用原voice題更新SRS，重開同題數也可重新作答', async () => {
  const q = { type: 'voice', desc: '請唸出：蘋果', ans: 'APPLE', speak: 'apple' };
  const key = questionKey(q);
  useSaveStore.setState({ mistakes: { [key]: { question: q, wrongCount: 1, lastWrongAt: Date.now() - 86400000 * 2, box: 0, dueAt: 0 } } });
  await act(async () => root.render(<ReviewModal />));
  const entry = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('進入修煉場'))!;
  await act(async () => entry.click()); await typeAndSubmit('APPLE');
  expect(useSaveStore.getState().mistakes[key].box).toBe(1);
  expect(Object.keys(useSaveStore.getState().mistakes)).toEqual([key]);
  await click('看結算 ⏎');
  const retry = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('再修煉一組'))!;
  await act(async () => retry.click());
  expect(document.querySelector('input')?.disabled).toBe(false);
  await typeAndSubmit('APPLE');
  expect(useSaveStore.getState().mistakes[key].box).toBe(1); // 尚未到期，不可同日刷box
});
it('手機點詳情開啟獨立上層視窗並把內容捲回頂部，不會夾擠圖鑑', async () => {
  const prevWidth = window.innerWidth;
  Object.defineProperty(window, 'innerWidth', { value: 375, configurable: true });
  const scroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: scroll, configurable: true });
  try {
    useSaveStore.setState({ heroes: ['phoenix', 'knight'], party: ['knight', 'phoenix'] });
    await act(async () => root.render(<HeroModal />));
    const button = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('📊 詳情'))!;
    await act(async () => button.click());
    const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')];
    expect(dialogs).toHaveLength(2);
    const backdrops = [...document.querySelectorAll<HTMLElement>('.modal-backdrop')];
    expect(backdrops[0].inert).toBe(true);
    expect(backdrops[1].inert).toBe(false);
    // 上層詳情視窗不可為父 inert/aria-hidden backdrop 的後代，否則所有按鈕被封鎖
    expect(backdrops[0].contains(backdrops[1])).toBe(false);
    expect(dialogs[1].closest('[inert], [aria-hidden="true"]')).toBeNull();
    expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  } finally {
    Object.defineProperty(window, 'innerWidth', { value: prevWidth, configurable: true });
  }
});
it('敵方HTML資訊與戰鬥store的HP同步，不依賴畫布縮放', async () => {
  const B = useBattleStore.getState;
  B().startGoldenRoad(); if (B().phase === 'lesson') B().startBattle();
  await act(async () => root.render(<EnemyStatus />));
  expect(document.body.textContent).toContain(`HP ${B().monsterHp.toLocaleString()} / ${B().monsterMaxHp.toLocaleString()}`);
  await act(async () => useBattleStore.setState({ monsterHp: 7 }));
  expect(document.body.textContent).toContain('HP 7 /');
  B().exitToMap();
});

it('修煉中再次答錯的題，結算後仍列為到期而非誤稱今天全做完', async () => {
  const q = { type: 'spell', desc: '請拼出：蘋果', ans: 'APPLE', speak: 'apple' };
  const key = questionKey(q); const before = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(before);
  useSaveStore.setState({ mistakes: { [key]: { question: q, wrongCount: 1, lastWrongAt: before - 86400000, box: 0, dueAt: 0 } } });
  await act(async () => root.render(<ReviewModal />));
  await act(async () => [...document.querySelectorAll('button')].find(b => b.textContent?.includes('進入修煉場'))!.click());
  vi.mocked(Date.now).mockReturnValue(before + 1000);
  await typeAndSubmit('ZZZ'); await click('看結算 ⏎'); await click('返回錯題清單');
  expect(document.body.textContent).toContain('待複習重點（1）');
  expect(document.body.textContent).not.toContain('今天沒有到期');
  vi.mocked(Date.now).mockRestore();
});

it('轉盤稍後再轉保留次數，重開及跳過動畫不重複發獎', async () => {
  useUiStore.setState({ modal: null, celebrations: [], wheelHidden: false });
  useBattleStore.setState({ active: false });
  useSaveStore.setState({ wheelPending: 2, tickets: 10 });
  await act(async () => root.render(<StrictMode><TicketWheel /></StrictMode>));
  await click('稍後再轉（保留次數）');
  expect(useSaveStore.getState().wheelPending).toBe(2);
  expect(document.querySelector('.wheel-card')).toBeNull();
  await act(async () => useUiStore.getState().setWheelHidden(false));
  vi.useFakeTimers(); const random = vi.spyOn(Math, 'random').mockReturnValue(.2);
  await click('🎯 開始轉盤！');
  expect(useSaveStore.getState().wheelPending).toBe(1); expect(useSaveStore.getState().tickets).toBe(11);
  await click('點擊跳過 ⏭'); await click('再轉一次（剩餘 1 次）'); await click('🎯 開始轉盤！');
  await act(async () => vi.advanceTimersByTime(3401));
  expect(useSaveStore.getState().tickets).toBe(12); expect(useSaveStore.getState().wheelPending).toBe(0);
  await click('開心收下 ⏎'); expect(document.querySelector('.wheel-card')).toBeNull(); random.mockRestore();
});
it('SSR滿星與真名/碎片/金幣條件達成，可經原英雄介面晉升UR且只扣一次', async () => {
  useUiStore.setState({ modal: null, celebrations: [] });
  useSaveStore.setState({ heroes: ['phoenix'], party: ['phoenix'], gold: 1500, heroStars: { phoenix: 4 }, heroShards: { phoenix: 150 }, trueName: { phoenix: [true, true, true, true, true] } });
  await act(async () => root.render(<HeroModal />));
  await act(async () => [...document.querySelectorAll('button')].find(b => b.textContent?.trim().startsWith('養成'))!.click());
  await click('升品階');
  expect(useSaveStore.getState().heroTier.phoenix).toBe(1);
  expect(useSaveStore.getState().gold).toBe(0); expect(useSaveStore.getState().heroShards.phoenix).toBe(0);
  expect(document.body.textContent).toContain('已升品階（UR）');
  expect(useSaveStore.getState().tierUp('phoenix')).toBe(false);
});

it('桌面未按展開時選另一位英雄，也會把可見詳情捲回頂部', async () => {
  const scroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: scroll, configurable: true });
  useSaveStore.setState({ heroes: ['phoenix', 'knight'], party: ['knight', 'phoenix'] });
  await act(async () => root.render(<HeroModal />)); scroll.mockClear();
  const tile = [...document.querySelectorAll<HTMLButtonElement>('.hero-tile')].find(b => b.textContent?.includes('PHOENIX'))!;
  await act(async () => tile.click());
  expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
});


it('備援首通口說魔王顯示可重打補稱號，不冒稱已獲稱號', async () => {
  useSaveStore.setState({ skillBossCleared: ['speaking'], titles: [] });
  await act(async () => root.render(<SkillBossModal />));
  const card = [...document.querySelectorAll('.skill-boss')].find(e => e.textContent?.includes('鬼嘴魔王'))!;
  expect(card.textContent).toContain('重打可挑戰稱號');
  expect(card.textContent).toContain('途中改拼寫仍保留首通召喚券');
  expect(card.textContent).not.toContain('已獲得');
});
it('塔結算列出確實發放的徽章，重開不重複領第一層', async () => {
  const fixed = Array.from({ length: 5 }, () => ({ type: 'choice' as const, desc: 'Which word means 貓?', options: ['A. cat', 'B. dog'], ans: 'A' }));
  const pick = vi.spyOn(modes, 'towerQuestions').mockReturnValue(fixed);
  try {
    await act(async () => root.render(<TowerModal />));
    await click('⚔️ 開始挑戰第 1 層');
    for (let i = 0; i < 5; i++) { await click('A cat'); await click(i === 4 ? '看結果 ⏎' : '下一題 ⏎'); }
    expect(document.querySelector('.tower-settle-rewards')?.textContent).toContain('職業徽章+2');
    expect(useUiStore.getState().celebrations.at(-1)?.sub).toContain('職業徽章 +2');
    expect(useSaveStore.getState().classBadges).toBe(initialSave.classBadges + 2);
    expect(useSaveStore.getState().clearTowerFloor(1, null)).toBe(null);
  } finally { pick.mockRestore(); }
});

it('簽到日曆顯示目前進度，只有實際可領的里程碑列出獎勵', async () => {
  const { default: LoginRewardModal } = await import('../src/components/LoginRewardModal');
  await act(async () => root.render(<LoginRewardModal />));
  const calendar = document.querySelector('.streak-week-grid')!;
  expect(calendar.querySelectorAll('.streak-day-chip')).toHaveLength(7);
  expect(calendar.querySelector('.is-today')?.textContent).toContain('第 1 天');
  expect(calendar.textContent).not.toMatch(/金幣|召喚券|🪙/);
  expect(document.querySelector('.streak-milestones-grid')?.textContent).toContain('100 金幣');
});

it('實際 C1 圖鑑可搜尋並標亮有連字號的例句詞組', async () => {
  vi.useFakeTimers();
  const { default: vocab } = await import('../src/game/questions/bank/vocab-r7.json');
  addBankVocab(vocab, 7);
  useSaveStore.setState({ unlockedIndex: 7, prologueDone: true });
  await act(async () => root.render(<CodexModal />));
  const search = document.querySelector('.codex-search-input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'end to end encryption');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => vi.advanceTimersByTimeAsync(200));
  const cards = document.querySelectorAll<HTMLButtonElement>('button[aria-label="查看 end to end encryption"]');
  expect(cards).toHaveLength(1);
  await act(async () => cards[0].click());
  expect(document.querySelector('.codex-popup-def')?.textContent).toContain('端到端加密');
  expect(document.querySelector('mark.word-kw-highlight')?.textContent).toBe('end-to-end encryption');
});

it('匯入舊 C2 備份後可在修煉場答對新版詞組', async () => {
  const old = { type: 'voice', desc: '請唸出：剛一生效實施之際', ans: 'SCARCELY HAD IT TAKEN', speak: 'scarcely had it taken' };
  const { parseSaveCode, importSave } = await import('../src/cloud/cloudSave');
  const state = { ...useSaveStore.getState(), mistakes: {
    [questionKey(old)]: { question: old, wrongCount: 2, lastWrongAt: 1, dueAt: 0, box: 0 },
  } };
  const parsed = parseSaveCode(JSON.stringify({ state, version: 26 }));
  expect(parsed).toBeTruthy();
  await act(async () => importSave(parsed!));
  await act(async () => root.render(<ReviewModal />));
  expect(document.querySelector('.mistake-text')?.textContent).toContain('它才剛生效');
  expect(document.body.textContent).not.toContain('剛一生效實施之際');
  const entry = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('進入修煉場'))!;
  await act(async () => entry.click());
  await typeAndSubmit('SCARCELYHADITTAKENEFFECT');
  expect(document.body.textContent).toContain('正確');
  expect(useSaveStore.getState().mistakes['voice:SCARCELY HAD IT TAKEN EFFECT'].box).toBe(1);
});

it('商隊支線未開始前在地圖顯示徽章，寫入正式 CARAVAN_PREFIX 進度或完成後消失', async () => {
  const { CARAVAN_STAGES, caravanFlag } = await import('../src/game/caravanScenario');
  useSaveStore.setState({ storySeen: [], unlockedIndex: 1, prologueDone: true });
  await act(async () => root.render(<MapLevelBar />));
  expect(document.querySelector('.chip-sub')?.textContent).toBe('商隊支線');

  await act(async () => {
    useSaveStore.setState({ storySeen: CARAVAN_STAGES.map(s => caravanFlag(`done:${s}`)) });
  });
  expect(document.querySelector('.chip-sub')).toBeNull();
});
