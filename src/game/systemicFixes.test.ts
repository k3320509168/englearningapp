import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CHARACTER } from './character';
import { MATERIAL_PACK, crystalOf } from './equipment';
import { GOLDEN_MILESTONES } from './golden';
import { SHARD_EXCHANGE_GOLD, SHARD_EXCHANGE_WEEKLY_MAX } from './heroes';
import { STABLE_GAP, isStable } from './knowledge';
import { SAVE_VERSION, initialSave, migrateSave, useSaveStore } from '../store/saveStore';
import { useBattleStore } from '../store/battleStore';

beforeEach(() => {
  useSaveStore.setState({
    ...structuredClone(initialSave),
    character: { ...DEFAULT_CHARACTER, element: 'fire' },
  });
});

describe('SAVE_VERSION 30 邊界與遷移冪等性', () => {
  it('清洗不合法的 heroStars、裝備 plus/grade/重複 uid、專武等級、同日偽穩定時間戳與舊黃金之路里程碑', () => {
    const raw = {
      ...structuredClone(initialSave),
      goldenBest: 20,
      heroStars: { phoenix: 3.5, eclipse: -2 },
      heroTier: { phoenix: 9 },
      heroLevel: { phoenix: 999, eclipse: 0 },
      weapons: { wp_swordsman: { unlocked: true, level: 99 }, bad: { unlocked: true, level: Number.NaN } },
      equipment: [
        { uid: 'dup', defId: 'blade_training', plus: 99, grade: 9 },
        { uid: 'dup', defId: 'armor_cloth', plus: 1 },
        { uid: 'neg', defId: 'armor_cloth', plus: -3, grade: -1 },
      ],
      knowledge: {
        'w:apple': { wins: [100, 200, 300], dueAt: 0 },
        'w:neg': { wins: [-144_000_000, -72_000_000, 0], dueAt: -1.5 },
        'g:be_verb': { wins: [0, STABLE_GAP, STABLE_GAP * 2], dueAt: 0 },
      },
    };
    const m1 = migrateSave(raw, 29);
    expect(m1.heroStars.phoenix).toBe(3);
    expect(m1.heroStars.eclipse).toBe(0);
    expect(m1.heroTier.phoenix).toBe(1);
    expect(m1.heroLevel.phoenix).toBe(200);
    expect(m1.heroLevel.eclipse).toBe(1);
    expect(m1.weapons.wp_swordsman.level).toBe(5);
    expect(m1.weapons.bad).toBeUndefined();
    expect(m1.equipment.map(e => e.uid)).toEqual(['dup', 'neg']);
    expect(m1.equipment[0].grade).toBe(3);
    expect(m1.equipment[0].plus).toBe(16);
    expect(m1.equipment[1].grade).toBe(0);
    expect(m1.equipment[1].plus).toBe(0);
    expect(isStable(m1.knowledge['w:apple'], 'w:apple')).toBe(false);
    expect(m1.knowledge['w:apple'].wins).toEqual([100]);
    expect(isStable(m1.knowledge['w:neg'], 'w:neg')).toBe(false);
    expect(m1.knowledge['w:neg'].wins).toEqual([0]);
    expect(m1.knowledge['w:neg'].dueAt).toBe(0);
    expect(isStable(m1.knowledge['g:be_verb'], 'g:be_verb')).toBe(false);
    expect(m1.goldenMilestonesClaimed).toEqual([5, 15]);
    // 遷移冪等
    expect(migrateSave(m1, SAVE_VERSION)).toEqual(m1);
  });
});

describe('單項補考原子資格鎖定', () => {
  it('save -> practice -> consume 流程不可在 24 小時內重抽或覆蓋', () => {
    const sv = useSaveStore.getState();
    const score = {
      listening: { correct: 3, total: 6 },
      reading: { correct: 5, total: 6 },
      speaking: { correct: 5, total: 6 },
      writing: { correct: 5, total: 6 },
    };
    sv.saveTrialRetake(0, {
      score,
      weakSkill: 'listening',
      excludedKeys: ['w:apple'],
      speakingVerified: false,
      createdAt: 1000,
      expiresAt: 1000 + 86_400_000,
      status: 'eligible',
    });
    expect(useSaveStore.getState().consumeTrialRetake(0, 2000)).toBeNull();
    expect(useSaveStore.getState().markRetakePracticed(0, ['w:banana'])).toBe(true);
    const consumed = useSaveStore.getState().consumeTrialRetake(0, 2000);
    expect(consumed?.status).toBe('consumed');
    expect(consumed?.excludedKeys).toEqual(['w:apple', 'w:banana']);
    expect(consumed?.speakingVerified).toBe(false);
    // 再次消耗或同一 24h 視窗內覆寫必須被拒絕
    expect(useSaveStore.getState().consumeTrialRetake(0, 3000)).toBeNull();
    sv.saveTrialRetake(0, {
      score,
      weakSkill: 'listening',
      excludedKeys: ['w:cherry'],
      speakingVerified: true,
      createdAt: 5000,
      expiresAt: 5000 + 86_400_000,
      status: 'eligible',
    });
    expect(useSaveStore.getState().trialRetakes[0].status).toBe('consumed');
    // 滾動 24h 從 usedAt 起算：取得資格第 23 小時補考後，第 24 小時不可重新領取補考資格
    const hour = 3_600_000;
    const base = 1_800_000_000_000;
    useSaveStore.getState().clearTrialRetake(1);
    useSaveStore.getState().saveTrialRetake(1, { score, weakSkill: 'listening', excludedKeys: [], speakingVerified: false, createdAt: base, expiresAt: base + 24 * hour, status: 'eligible' });
    useSaveStore.getState().markRetakePracticed(1, []);
    expect(useSaveStore.getState().consumeTrialRetake(1, base + 23 * hour)?.usedAt).toBe(base + 23 * hour);
    useSaveStore.getState().saveTrialRetake(1, { score, weakSkill: 'listening', excludedKeys: [], speakingVerified: false, createdAt: base + 24 * hour, expiresAt: base + 48 * hour, status: 'eligible' });
    expect(useSaveStore.getState().trialRetakes[1].status).toBe('consumed');
    useSaveStore.getState().saveTrialRetake(1, { score, weakSkill: 'listening', excludedKeys: [], speakingVerified: false, createdAt: base + 47 * hour, expiresAt: base + 71 * hour, status: 'eligible' });
    expect(useSaveStore.getState().trialRetakes[1].status).toBe('eligible');
  });
});

describe('溢出碎片兌換與素材補給包', () => {
  it('僅允許兌換扣除保留量後的溢出碎片，並嚴守全局週上限 30', () => {
    useSaveStore.setState({
      gold: 50_000,
      heroes: ['phoenix', 'knight'],
      heroShards: { phoenix: 400, knight: 800 },
      heroStars: { phoenix: 0 },
      heroTier: { phoenix: 0, knight: 1 },
      wishShards: 0,
    });
    const sv = useSaveStore.getState();
    expect(sv.exchangeHeroShards('phoenix', -1)).toBe(false);
    expect(sv.exchangeHeroShards('phoenix', 1.5)).toBe(false);
    expect(sv.exchangeHeroShards('phoenix', 3)).toBe(false); // 只溢出 10 片，SSR 5:1 最多換 2 枚
    expect(sv.exchangeHeroShards('phoenix', 2)).toBe(true);
    expect(useSaveStore.getState().heroShards.phoenix).toBe(390);
    expect(useSaveStore.getState().wishShards).toBe(2);
    expect(useSaveStore.getState().gold).toBe(50_000 - 2 * SHARD_EXCHANGE_GOLD);
    // 全域週上限 30：已換 2 枚，knight 雖溢出 40 枚仍最多再換 28 枚
    expect(sv.exchangeHeroShards('knight', 29)).toBe(false);
    expect(sv.exchangeHeroShards('knight', 28)).toBe(true);
    expect(useSaveStore.getState().shardExchange.count).toBe(SHARD_EXCHANGE_WEEKLY_MAX);
    expect(useSaveStore.getState().wishShards).toBe(SHARD_EXCHANGE_WEEKLY_MAX);
  });

  it('素材補給包在龍晶區前鎖定，解鎖後每週限購 2 包', () => {
    useSaveStore.setState({ gold: 50_000, unlockedIndex: MATERIAL_PACK.unlockRegion - 1, materials: {} });
    expect(useSaveStore.getState().buyMaterialPack()).toBe(false);
    useSaveStore.setState({ unlockedIndex: MATERIAL_PACK.unlockRegion });
    expect(useSaveStore.getState().buyMaterialPack()).toBe(true);
    expect(useSaveStore.getState().buyMaterialPack()).toBe(true);
    expect(useSaveStore.getState().buyMaterialPack()).toBe(false);
    const mats = useSaveStore.getState().materials;
    expect(mats.core).toBe(MATERIAL_PACK.core * 2);
    expect(mats.dragon).toBe(MATERIAL_PACK.dragon * 2);
    expect(mats[crystalOf('fire')]).toBe(MATERIAL_PACK.crystalOwn * 2);
    expect(useSaveStore.getState().gold).toBe(50_000 - MATERIAL_PACK.gold * 2);
  });
});

describe('黃金之路里程碑與純實力道具限制', () => {
  it('原子發放跨過里程碑且絕不重領；黃金之路禁用 hint 道具', () => {
    useSaveStore.setState({ tickets: 0, titles: [], goldenBest: 0, goldenMilestonesClaimed: [], items: { potion: 1, shield: 1, hint: 2 } });
    useSaveStore.getState().recordGolden(20);
    expect(useSaveStore.getState().tickets).toBe(2);
    expect(useSaveStore.getState().titles).toContain(GOLDEN_MILESTONES[0].badge);
    expect(useSaveStore.getState().titles).toContain(GOLDEN_MILESTONES[1].badge);
    useSaveStore.getState().recordGolden(15);
    useSaveStore.getState().recordGolden(20);
    expect(useSaveStore.getState().tickets).toBe(2);
    useSaveStore.getState().recordGolden(35);
    expect(useSaveStore.getState().tickets).toBe(4);

    useBattleStore.setState({
      mode: 'golden',
      phase: 'answering',
      question: { type: 'choice', desc: 'Test?', ans: 'A', options: ['A', 'B', 'C', 'D'] },
      assist: null,
    });
    useBattleStore.getState().consumeItem('hint');
    expect(useSaveStore.getState().items.hint).toBe(2);
  });
});

describe('願望碎片補足專武、動態閱讀給時與封印候選過濾', () => {
  it('願望碎片 1:1 僅可補足已解鎖且未滿級之專武，並拒絕非正整數與超額', () => {
    useSaveStore.setState({
      wishShards: 10,
      weaponShards: { wp_swordsman: 2 },
      weapons: { wp_swordsman: { unlocked: true, level: 0 }, wp_mage: { unlocked: false, level: 0 }, wp_archer: { unlocked: true, level: 5 } },
    });
    const sv = useSaveStore.getState();
    expect(sv.exchangeWishForWeaponShard('wp_mage', 1)).toBe(false);
    expect(sv.exchangeWishForWeaponShard('wp_archer', 1)).toBe(false);
    expect(sv.exchangeWishForWeaponShard('wp_swordsman', 0)).toBe(false);
    expect(sv.exchangeWishForWeaponShard('wp_swordsman', 1.5)).toBe(false);
    expect(sv.exchangeWishForWeaponShard('wp_swordsman', 11)).toBe(false);
    expect(sv.exchangeWishForWeaponShard('wp_swordsman', 3)).toBe(true);
    expect(useSaveStore.getState().wishShards).toBe(7);
    expect(useSaveStore.getState().weaponShards.wp_swordsman).toBe(5);
  });

  it('startBattle 與 continueAfterFeedback 保留主線長閱讀動態給時（依 1.6 詞/秒 + 14s、底限 25s）', () => {
    const longDesc = `Read carefully: ${Array.from({ length: 70 }, (_, i) => `token${i}`).join(' ')}.`;
    const longQ = { type: 'choice' as const, skill: 'reading' as const, desc: longDesc, ans: 'A', options: ['A. one', 'B. two', 'C. three', 'D. four'] };
    useBattleStore.setState({
      mode: 'normal',
      phase: 'lesson',
      original: longQ,
      question: longQ,
      focusMs: 0,
      aidTimeMs: 0,
      party: [],
    });
    useBattleStore.getState().startBattle();
    const afterStart = useBattleStore.getState().questionLimit;
    expect(afterStart).toBeGreaterThanOrEqual(55_000);

    useBattleStore.setState({ phase: 'feedback', wrongStreak: 0 });
    useBattleStore.getState().continueAfterFeedback();
    expect(useBattleStore.getState().questionLimit).toBe(afterStart);
  });

  it('dueKnowledge 先過濾可出題候選再取上限', async () => {
    const { dueKnowledge } = await import('./knowledge');
    const now = 1_000_000;
    const knowledge: Record<string, { wins: number[]; dueAt: number }> = {};
    for (let i = 0; i < 50; i++) knowledge[`w:blocked${i}`] = { wins: [0], dueAt: i };
    knowledge['w:playable'] = { wins: [0, STABLE_GAP], dueAt: 500 };
    expect(dueKnowledge(knowledge, now, 40)).not.toContain('w:playable');
    expect(dueKnowledge(knowledge, now, 40, k => k === 'w:playable')).toEqual(['w:playable']);
  });

  it('sealPracticeQuestions 直接回傳當區未學或缺雙題之封印缺口題目', async () => {
    const { addBank } = await import('./QuestionData');
    const { sealPracticeQuestions } = await import('./knowledge');
    addBank(5, {
      normal: [
        { type: 'choice', skill: 'reading', desc: 'Seal gap word?', ans: 'A', speak: 'frostbyte', options: ['A. a', 'B. b', 'C. c', 'D. d'] },
        { type: 'choice', skill: 'reading', desc: 'Second gap word?', ans: 'A', speak: 'glacierfall', options: ['A. a', 'B. b', 'C. c', 'D. d'] },
      ],
      boss: [],
    });
    const qs = sealPracticeQuestions(5, {}, 1_000_000, 2, () => 0.1);
    expect(qs).toHaveLength(2);
  });

  it('長聽力題（對齊 r8#1606 約 43 詞）動態放寬給時並同步放緩敵人行動條', async () => {
    const { listeningBaseLimit, readingBaseLimit, readingGaugeScale } = await import('./golden');
    const longSpeak = Array.from({ length: 43 }, (_, i) => `term${i}`).join(' ');
    const longListen = {
      type: 'choice' as const,
      skill: 'listening' as const,
      desc: 'Listen carefully and choose the best summary.',
      speak: `${longSpeak}.`,
      ans: 'A',
      options: ['A. Summary one with detail', 'B. Summary two with detail', 'C. Summary three with detail', 'D. Summary four with detail'],
    };
    const ms = listeningBaseLimit(longListen);
    expect(ms).toBeGreaterThanOrEqual(40_000);
    expect(readingBaseLimit(longListen, 'normal')).toBe(ms);
    expect(readingGaugeScale(longListen, 'normal')).toBeLessThan(1);
    expect(readingGaugeScale(longListen, 'golden')).toBe(1);
  });

  it('gentlePace 與弱點／記憶遠征：乘積 < 1、不影響黃金之路與試煉、同卡點每日最多領獎一次', async () => {
    const { GENTLE_PACE_GAUGE_MULT, GENTLE_PACE_TIME_MULT, applyGentlePaceGauge, applyGentlePaceLimit } = await import('./golden');
    const { memoryExpeditionQuestions, rescueRewardFor, weaknessExpeditionQuestions } = await import('./knowledge');
    const { addBank } = await import('./QuestionData');

    expect(GENTLE_PACE_TIME_MULT * GENTLE_PACE_GAUGE_MULT).toBeLessThan(1);
    expect(applyGentlePaceLimit(25_000, true, 'normal')).toBe(33_750);
    expect(applyGentlePaceLimit(25_000, true, 'golden')).toBe(25_000);
    expect(applyGentlePaceLimit(25_000, true, 'skill')).toBe(25_000);
    expect(applyGentlePaceGauge(1, true, 'normal')).toBe(0.68);
    expect(applyGentlePaceGauge(1, true, 'golden')).toBe(1);

    // 每日同卡點獎勵上限與防刷敗驗證
    useSaveStore.setState({ gold: 1000, materials: {}, expeditionRewards: { day: '', keys: [] } });
    const rw = rescueRewardFor(99);
    expect(rw.gold).toBeLessThanOrEqual(450);
    expect(rw.ore).toBeLessThanOrEqual(1);
    expect(useSaveStore.getState().claimExpeditionReward('rescue:r0:5', 9999, 99)).toBe(true);
    expect(useSaveStore.getState().gold).toBe(1450);
    expect(useSaveStore.getState().materials.ore).toBe(1);
    // 同日重複領取必須拒絕
    expect(useSaveStore.getState().claimExpeditionReward('rescue:r0:5', 200, 1)).toBe(false);
    expect(useSaveStore.getState().gold).toBe(1450);
    // 不同卡點可領一次
    expect(useSaveStore.getState().claimExpeditionReward('rescue:r0:6', 200, 1)).toBe(true);
    expect(useSaveStore.getState().gold).toBe(1650);
    // Codex P2 回歸：同日領取 130 個不同卡點後執行 migrateSave 重載，絕不可截斷防重領鍵
    for (let i = 0; i < 130; i++) {
      expect(useSaveStore.getState().claimExpeditionReward(`rescue:r1:${i}`, 150, 0)).toBe(true);
    }
    const reloaded = migrateSave(
      { ...useSaveStore.getState(), settings: { ...useSaveStore.getState().settings, gentlePace: 'false' as unknown as boolean } },
      SAVE_VERSION,
    );
    expect(reloaded.settings.gentlePace).toBe(false);
    expect(reloaded.expeditionRewards.keys).toContain('rescue:r1:129');
    useSaveStore.setState({ expeditionRewards: reloaded.expeditionRewards });
    expect(useSaveStore.getState().claimExpeditionReward('rescue:r1:129', 150, 1)).toBe(false);
    // battleStore 整合驗證：開啟 gentlePace 後僅放大主線 normal 計時，不動 golden
    const shortQ = { type: 'choice' as const, skill: 'reading' as const, desc: 'Cat?', ans: 'A', options: ['A. cat', 'B. dog', 'C. bird', 'D. fish'] };
    useSaveStore.setState({ settings: { ...useSaveStore.getState().settings, gentlePace: true } });
    useBattleStore.setState({ mode: 'normal', phase: 'lesson', original: shortQ, question: shortQ, focusMs: 0, aidTimeMs: 0, party: [] });
    useBattleStore.getState().startBattle();
    expect(useBattleStore.getState().questionLimit).toBe(33_750);
    useBattleStore.setState({ mode: 'skill', phase: 'lesson', original: shortQ, question: shortQ, focusMs: 0, aidTimeMs: 0, party: [], questionLimit: 0 });
    useBattleStore.getState().startBattle();
    expect(useBattleStore.getState().questionLimit).toBe(20_000);
    useBattleStore.setState({ mode: 'golden', phase: 'lesson', original: shortQ, question: shortQ, focusMs: 0, aidTimeMs: 0, party: [], questionLimit: 20_000 });
    useBattleStore.getState().startBattle();
    expect(useBattleStore.getState().questionLimit).toBe(20_000);

    addBank(6, {
      normal: [
        { type: 'choice', skill: 'listening', desc: 'L1', speak: 'alpha beta', ans: 'A', options: ['A. a', 'B. b', 'C. c', 'D. d'] },
        { type: 'choice', skill: 'listening', desc: 'L2', speak: 'gamma delta', ans: 'A', options: ['A. a', 'B. b', 'C. c', 'D. d'] },
        { type: 'choice', skill: 'listening', desc: 'L3', speak: 'epsilon zeta', ans: 'A', options: ['A. a', 'B. b', 'C. c', 'D. d'] },
        { type: 'choice', skill: 'listening', desc: 'L4', speak: 'eta theta', ans: 'A', options: ['A. a', 'B. b', 'C. c', 'D. d'] },
        { type: 'choice', skill: 'reading', desc: 'R1 sentence', ans: 'A', options: ['A. a', 'B. b', 'C. c', 'D. d'] },
        { type: 'choice', skill: 'reading', desc: 'R2 sentence', ans: 'A', options: ['A. a', 'B. b', 'C. c', 'D. d'] },
        { type: 'spell', skill: 'writing', desc: 'W1', ans: 'APPLE' },
        { type: 'voice', skill: 'speaking', desc: 'S1', ans: 'GOOD MORNING', speak: 'good morning' },
      ],
      boss: [],
    });
    const weakSet = weaknessExpeditionQuestions(6, 'listening', 6, () => 0.2);
    expect(weakSet).toHaveLength(6);
    const memSet = memoryExpeditionQuestions(6, () => 0.3);
    expect(memSet).toHaveLength(6);
  });
});
