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
