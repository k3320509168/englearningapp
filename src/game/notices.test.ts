import { describe, expect, it } from 'vitest';
import { computeNotices, continueTarget, nextStep } from './notices';
import type { NoticeInput } from './notices';
import { REGIONS } from './regions';

const base = (): NoticeInput => ({
  character: { name: '測試', classId: 'mage', element: 'fire', gender: 'f', hair: 0, skin: 0, outfit: 0 } as unknown as NoticeInput['character'],
  unlockedIndex: 0,
  prologueDone: true,
  levelProgress: {},
  storySeen: [],
  gold: 0,
  tickets: 0,
  summonCounter: { sinceSsr: 0, spark: 0 },
  player: { level: 1, classPath: [] },
  materials: {},
  equipment: [],
  equipped: {},
  heroes: ['knight'],
  heroShards: {},
  heroTier: {},
  trueName: {},
  daily: null,
  mistakes: {},
});

describe('地圖提醒', () => {
  it('新玩家沒有任何紅點，下一步是繼續冒險', () => {
    const n = computeNotices(base());
    expect(n).toMatchObject({ classAdvance: false, forge: false, tierUp: false, summon: false, daily: false, dueMistakes: 0 });
    expect(nextStep(n).action).toBe('continue');
  });

  it('達到等級時提醒轉職（含 Lv160 第四階覺醒）', () => {
    expect(computeNotices({ ...base(), player: { level: 30, classPath: [] }, unlockedIndex: 0 }).classAdvance).toBe(true);
    expect(computeNotices({ ...base(), player: { level: 29, classPath: [] }, unlockedIndex: 5 }).classAdvance).toBe(false);
    // Lv159 不亮、Lv160 三轉後可覺醒必亮、完成四轉後熄滅
    const path3 = ['elementalist', 'archmage', 'arcane_master'];
    expect(computeNotices({ ...base(), player: { level: 159, classPath: path3 }, unlockedIndex: 7 }).classAdvance).toBe(false);
    expect(computeNotices({ ...base(), player: { level: 160, classPath: path3 }, unlockedIndex: 7 }).classAdvance).toBe(true);
    expect(computeNotices({ ...base(), player: { level: 180, classPath: [...path3, 'arcane_master_awake'] }, unlockedIndex: 8 }).classAdvance).toBe(false);
  });

  it('材料與金幣夠、而且還沒擁有時才提醒鍛造', () => {
    const s = { ...base(), gold: 100, materials: { ore: 3 } };
    expect(computeNotices(s).forge).toBe(true);
    // 兩件入門裝備都有了就不再提醒
    const owned = [{ uid: 'a', defId: 'blade_training', plus: 0 }, { uid: 'b', defId: 'armor_cloth', plus: 0 }];
    expect(computeNotices({ ...s, equipment: owned }).forge).toBe(false);
  });

  it('召喚券夠十連才提醒召喚', () => {
    expect(computeNotices({ ...base(), tickets: 9 }).summon).toBe(false);
    expect(computeNotices({ ...base(), tickets: 10 }).summon).toBe(true);
  });

  it('只計算到期的錯題', () => {
    const q = { dueAt: 0 };
    const n = computeNotices({ ...base(), mistakes: { a: q, b: { dueAt: Date.now() + 1e9 } } });
    expect(n.dueMistakes).toBe(1);
  });
});

describe('繼續征途', () => {
  it('第一次進入區域要先看劇情，之後直接從進度繼續', () => {
    expect(continueTarget(base())).toEqual({ kind: 'region', regionIdx: 0, stage: 0, needsStory: true });
    const seen = { ...base(), storySeen: ['region-0'], levelProgress: { [REGIONS[0].id]: 13 } };
    expect(continueTarget(seen)).toEqual({ kind: 'region', regionIdx: 0, stage: 13, needsStory: false });
  });

  it('全部區域通關後前往黃金之路', () => {
    expect(continueTarget({ ...base(), unlockedIndex: REGIONS.length }).kind).toBe('golden');
  });
});

describe('前置區域', () => {
  it('還沒打完失語邊境 P-1 時，下一步優先指向踏上征途而不是去召喚', () => {
    const n = computeNotices({ ...base(), prologueDone: false, tickets: 10 });
    expect(n.summon).toBe(true);
    expect(nextStep(n, { kind: 'prologue', stage: 0 })).toMatchObject({ action: 'continue' });
    expect(nextStep(n, { kind: 'prologue', stage: 0 }).text).toContain('P-1');
    // P-5 召喚引導之前仍不搶先催召喚，直到序章結束後才提示
    expect(nextStep(n, { kind: 'prologue', stage: 2 }).action).toBe('continue');
    expect(nextStep(n, { kind: 'region', stage: 0 }).action).toBe('summon');
  });

  it('還沒打完失語邊境：踏上征途先去那裡；打完或已經往前走就去區域', () => {
    expect(continueTarget({ ...base(), prologueDone: false })).toEqual({ kind: 'prologue', stage: 0 });
    expect(continueTarget({ ...base(), prologueDone: false, levelProgress: { PRE: 4 } })).toEqual({ kind: 'prologue', stage: 4 });
    expect(continueTarget({ ...base(), prologueDone: false, unlockedIndex: 2 }).kind).toBe('region');
  });
});
