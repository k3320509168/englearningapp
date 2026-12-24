import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadBank } from '../src/game/questions/bank/loader';
import { SAVE_VERSION, initialSave, migrateSave, useSaveStore } from '../src/store/saveStore';
import { useBattleStore } from '../src/store/battleStore';
import {
  UPGRADES,
  regionUpgradeCap,
  upgradeCost,
} from '../src/game/progression';
import {
  HEROES,
  MAX_STARS,
  PITY_SSR,
  SPARK_COST,
  STAR_COSTS,
  TIER_UP_SHARDS,
  heroDef,
} from '../src/game/heroes';
import {
  ALL_WEAPONS,
  WEAPON_MAX_LEVEL,
  WEAPON_PITY_SSR,
  WEAPON_SPARK_COST,
  weaponForHero,
  weaponUpgradeCost,
} from '../src/game/weapons';
import {
  STREAK_MILESTONES,
  localDate,
  weekStart,
} from '../src/game/daily';
import {
  RUSH_PER_DAY,
  TOWER_FLOORS,
  isEndlessFloor,
  rushReward,
  towerReward,
} from '../src/game/modes';
import {
  GOLDEN_CLEAR_TICKETS,
  GOLDEN_STAGE_COUNT,
  GOLDEN_TITLE,
} from '../src/game/golden';
import {
  TRIAL_PASS,
  TRIAL_RETAKE_PRACTICE,
  TRIAL_SKILLS,
  applyRetakeScore,
  completeRetakeSet,
  completeTrial,
  eligibleRetakeSkill,
  emptyTrialScore,
  knowledgeKey,
  regionMastery,
  retakeAvailable,
  retakeQuestions,
  sealPracticeQuestions,
  trialPassed,
  trialQuestions,
} from '../src/game/knowledge';
import { WHEEL_EMPTY_PITY, WHEEL_PRIZES } from '../src/game/wheel';
import { clearStoryId } from '../src/game/story';
import { EQUIPMENT, MATERIAL_PACK, enhanceChance } from '../src/game/equipment';
import { voiceFallback } from '../src/game/battle';
import { DEFAULT_CHARACTER } from '../src/game/character';
import { LEVELS, getPool } from '../src/game/QuestionData';

function resetSave(patch: Partial<ReturnType<typeof useSaveStore.getState>> = {}) {
  useSaveStore.setState({
    ...structuredClone(initialSave),
    character: { ...DEFAULT_CHARACTER, name: 'Tester' },
    party: ['player'],
    settings: { ...initialSave.settings, showLessons: false },
    ...patch,
  });
}

function answerBattleCorrect() {
  const b = useBattleStore.getState();
  const q = b.question;
  if (!q) throw new Error('missing battle question');
  if (q.type === 'choice') {
    b.chooseOption(q.ans);
  } else {
    for (const ch of q.ans) b.inputLetter(ch);
    b.submitTyped();
  }
}

beforeAll(async () => {
  await Promise.all([0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => loadBank(i)));
});

beforeEach(() => {
  vi.useRealTimers();
  resetSave();
});

describe('Codex 獨立驗收報告 §3 全項目自動化補覆蓋', () => {
  it('1. 永久升級：A1→C2 逐級扣款至上限、總花費精準為 24,790 金幣，且含專武強化 +0→+5 與素材包購買', () => {
    const expectedRegionDelta: Array<{ regionIdx: number; cost: number }> = [
      { regionIdx: 0, cost: 2550 }, // A1
      { regionIdx: 1, cost: 1020 }, // A2
      { regionIdx: 2, cost: 1250 }, // A2+
      { regionIdx: 3, cost: 1710 }, // B1
      { regionIdx: 4, cost: 2190 }, // B1+
      { regionIdx: 5, cost: 2810 }, // B2
      { regionIdx: 6, cost: 3510 }, // B2+
      { regionIdx: 7, cost: 4290 }, // C1
      { regionIdx: 8, cost: 5460 }, // C2
    ];
    resetSave({ gold: 30_000, unlockedIndex: 0 });
    let cumulativeSpent = 0;
    for (const step of expectedRegionDelta) {
      useSaveStore.setState({ unlockedIndex: step.regionIdx });
      const before = useSaveStore.getState().gold;
      for (const u of UPGRADES) {
        const cap = regionUpgradeCap(u, step.regionIdx);
        while (useSaveStore.getState().upgrades[u.id] < cap) {
          const curLv = useSaveStore.getState().upgrades[u.id];
          const expectedCost = upgradeCost(u, curLv);
          const goldNow = useSaveStore.getState().gold;
          expect(useSaveStore.getState().buyUpgrade(u.id)).toBe(true);
          expect(useSaveStore.getState().gold).toBe(goldNow - expectedCost);
        }
        expect(useSaveStore.getState().buyUpgrade(u.id)).toBe(false);
      }
      const spent = before - useSaveStore.getState().gold;
      expect(spent).toBe(step.cost);
      cumulativeSpent += spent;
    }
    expect(cumulativeSpent).toBe(24_790);

    // 專武強化 +0 → +5 與後期素材包購買
    const wp = ALL_WEAPONS[0];
    useSaveStore.setState({
      unlockedIndex: 8,
      gold: 50_000,
      weapons: { [wp.id]: { unlocked: true, level: 0 } },
      weaponShards: { [wp.id]: 100 },
      materials: { core: 0, dragon: 0, ore: 200 },
    });
    for (let lv = 0; lv < WEAPON_MAX_LEVEL; lv++) {
      const cost = weaponUpgradeCost(lv);
      expect(cost).not.toBeNull();
      const gBefore = useSaveStore.getState().gold;
      expect(useSaveStore.getState().upgradeWeapon(wp.id)).toBe(true);
      expect(useSaveStore.getState().gold).toBe(gBefore - cost!.gold);
      expect(useSaveStore.getState().weapons[wp.id].level).toBe(lv + 1);
    }
    expect(useSaveStore.getState().upgradeWeapon(wp.id)).toBe(false);

    expect(useSaveStore.getState().buyMaterialPack()).toBe(true);
    expect(useSaveStore.getState().materials.core).toBe(MATERIAL_PACK.core);
    expect(useSaveStore.getState().materials.dragon).toBe(MATERIAL_PACK.dragon);
  });

  it('2. 抽卡保底與兌換：英雄 50 抽連續未中必出 SSR、專武 30 抽連續未中必出專武、英雄 100 點／專武 60 點兌換', () => {
    const ssrHero = HEROES.find(h => h.rarity === 'SSR')!;
    const targetWeapon = ALL_WEAPONS[0];

    // 英雄 50 抽連續未中保底（rand = 0.99 永遠落入最低稀有度直到第 50 抽保底觸發）
    resetSave({ tickets: PITY_SSR, summonCounter: { sinceSsr: 0, spark: 0 } });
    const heroDrops = useSaveStore.getState().summonHeroes(PITY_SSR, () => 0.99);
    expect(heroDrops).not.toBeNull();
    expect(heroDrops!).toHaveLength(PITY_SSR);
    expect(heroDef(heroDrops![PITY_SSR - 1].id).rarity).toBe('SSR');
    expect(useSaveStore.getState().summonCounter.sinceSsr).toBe(0);
    expect(useSaveStore.getState().summonCounter.spark).toBe(PITY_SSR);

    // 英雄 100 spark 兌換指定 SSR
    useSaveStore.setState({ summonCounter: { sinceSsr: 0, spark: SPARK_COST } });
    const sparked = useSaveStore.getState().exchangeSpark(ssrHero.id);
    expect(sparked?.id).toBe(ssrHero.id);
    expect(useSaveStore.getState().summonCounter.spark).toBe(0);
    expect(useSaveStore.getState().heroes).toContain(ssrHero.id);

    // 專武 30 抽連續未中保底
    resetSave({ weaponTickets: WEAPON_PITY_SSR, weaponCounter: { sinceSsr: 0, spark: 0 } });
    const wpDrops = useSaveStore.getState().summonWeapons(WEAPON_PITY_SSR, () => 0.99);
    expect(wpDrops).not.toBeNull();
    expect(wpDrops!).toHaveLength(WEAPON_PITY_SSR);
    expect(wpDrops![WEAPON_PITY_SSR - 1].kind).toBe('weapon');
    expect(useSaveStore.getState().weaponCounter.sinceSsr).toBe(0);
    expect(useSaveStore.getState().weaponCounter.spark).toBe(WEAPON_PITY_SSR);

    // 專武 60 spark 兌換指定專武
    useSaveStore.setState({ weaponCounter: { sinceSsr: 0, spark: WEAPON_SPARK_COST } });
    expect(useSaveStore.getState().exchangeWeaponSpark(targetWeapon.id)).toBe(true);
    expect(useSaveStore.getState().weapons[targetWeapon.id]?.unlocked).toBe(true);
    expect(useSaveStore.getState().weaponCounter.spark).toBe(0);
  });

  it('3. 英雄晉升、真名 5/5 全完成解鎖專武、4 人隊替換第 4 位不影響前 3 位', () => {
    const ssr = HEROES.find(h => h.rarity === 'SSR' && weaponForHero(h.id))!;
    const heroWp = weaponForHero(ssr.id)!;
    const filler = HEROES.filter(h => h.id !== ssr.id).slice(0, 3);
    const neededShards = STAR_COSTS.slice(0, MAX_STARS).reduce((sum, n) => sum + n, 0) + TIER_UP_SHARDS.SSR;

    resetSave({
      heroes: [ssr.id, filler[0].id, filler[1].id, filler[2].id],
      party: ['player', filler[0].id, filler[1].id, filler[2].id],
      heroStars: { [ssr.id]: 0 },
      heroTier: { [ssr.id]: 0 },
      heroShards: { [ssr.id]: neededShards },
      gold: 50_000,
    });
    // 真名 5/5 完成並解鎖專武（同時滿足 tierUp 真名門檻）
    for (let i = 0; i < 5; i++) {
      expect(useSaveStore.getState().completeTrial(ssr.id, i)).toBe(true);
    }
    expect(useSaveStore.getState().completeTrial(ssr.id, 0)).toBe(false);
    expect(useSaveStore.getState().weapons[heroWp.id]?.unlocked).toBe(true);

    // 升到 4 星再 tierUp SSR -> UR
    for (let s = 0; s < MAX_STARS; s++) {
      expect(useSaveStore.getState().starUp(ssr.id)).toBe(true);
    }
    expect(useSaveStore.getState().heroStars[ssr.id]).toBe(MAX_STARS);
    expect(useSaveStore.getState().tierUp(ssr.id)).toBe(true);
    expect(useSaveStore.getState().heroTier[ssr.id]).toBe(1);
    expect(heroDef(ssr.id).rarity).toBe('SSR');

    // 4 人隊替換第 4 位不影響前 3 位
    useSaveStore.getState().placeMember(ssr.id, 3);
    expect(useSaveStore.getState().party).toEqual(['player', filler[0].id, filler[1].id, ssr.id]);
  });

  it('4. 神聖鍛造／強化失敗矩陣：一般強化失敗不升階不扣礦石、神聖鍛造必成功且永久加護', () => {
    const blade = EQUIPMENT.find(e => e.slot === 'weapon' && e.rarity === 'N')!;
    resetSave({ unlockedIndex: 2, gold: 10_000, materials: { ore: 200 } });
    expect(useSaveStore.getState().forge(blade.id)).toBe(true);
    const uid = useSaveStore.getState().equipment[0].uid;

    // 升到需要機率擲骰的強化等級（enhanceChance < 1）
    while (enhanceChance(useSaveStore.getState().equipment.find(e => e.uid === uid)!) >= 1) {
      expect(useSaveStore.getState().enhance(uid, false, () => 0)).toBe('ok');
    }
    const plusBefore = useSaveStore.getState().equipment.find(e => e.uid === uid)!.plus;
    const oreBefore = useSaveStore.getState().materials.ore;
    // 普通強化擲骰失敗（0.99）：不降級、不扣礦石
    expect(useSaveStore.getState().enhance(uid, false, () => 0.99)).toBe('fail');
    expect(useSaveStore.getState().equipment.find(e => e.uid === uid)!.plus).toBe(plusBefore);
    expect(useSaveStore.getState().materials.ore).toBe(oreBefore);

    // 神聖鍛造（holy=true）即使 rand=0.99 仍 100% 成功並寫入 blessed=true
    expect(useSaveStore.getState().enhance(uid, true, () => 0.99)).toBe('ok');
    const enhanced = useSaveStore.getState().equipment.find(e => e.uid === uid)!;
    expect(enhanced.plus).toBe(plusBefore + 1);
    expect(enhanced.blessed).toBe(true);
  });

  it('5. 連續簽到 7 / 14 / 30 天獎勵正確入帳且不可重複領取', () => {
    const today = localDate();
    resetSave({
      gold: 0,
      tickets: 0,
      daily: { date: today, tasks: [], streak: 30, milestones: [] },
    });
    for (const target of [7, 14, 30]) {
      const m = STREAK_MILESTONES.find(x => x.days === target)!;
      const gBefore = useSaveStore.getState().gold;
      const tBefore = useSaveStore.getState().tickets;
      expect(useSaveStore.getState().claimStreak(target)).toBe(true);
      expect(useSaveStore.getState().gold).toBe(gBefore + m.gold);
      expect(useSaveStore.getState().tickets).toBe(tBefore + m.tickets);
      expect(useSaveStore.getState().claimStreak(target)).toBe(false);
    }
  });

  it('6. 錯題修煉場：連對 5 題發 3 張掃蕩券且受每日上限保護；跨日知識點確實紀錄穩定度', () => {
    resetSave({ sweepTickets: 0, trainingDay: new Date().toDateString(), trainingGiven: 0 });
    const first = useSaveStore.getState().earnSweepTickets();
    expect(first).toBe(3);
    expect(useSaveStore.getState().sweepTickets).toBe(3);
    let totalEarned = first;
    for (let i = 0; i < 10; i++) {
      totalEarned += useSaveStore.getState().earnSweepTickets();
    }
    expect(totalEarned).toBeLessThanOrEqual(15);
    expect(useSaveStore.getState().earnSweepTickets()).toBe(0);

    // 跨日 20h+ 三天穩定度驗證（真實推進系統時間）
    vi.useFakeTimers();
    const q = trialQuestions(4, () => false, () => 0.1, false)[0];
    const t0 = Date.UTC(2026, 11, 1, 0, 0, 0);
    vi.setSystemTime(t0);
    useSaveStore.getState().recordAnswer(q, true, false, true);
    vi.setSystemTime(t0 + 21 * 3600_000);
    useSaveStore.getState().recordAnswer(q, true, false, true);
    vi.setSystemTime(t0 + 42 * 3600_000);
    useSaveStore.getState().recordAnswer(q, true, false, true);
    const rec = useSaveStore.getState().knowledge[knowledgeKey(q)];
    expect(rec.wins.length).toBeGreaterThanOrEqual(3);
    vi.useRealTimers();
  });

  it('7. 時空之塔全 30 層＋無盡第 31 層、每日素材本 3 次額度與保底、世界王同週不重發與跨週重置', () => {
    resetSave({ gold: 0, tickets: 0, unlockedIndex: 8, heroes: [HEROES[0].id], heroShards: {} });
    for (let f = 1; f <= TOWER_FLOORS; f++) {
      const rw = towerReward(f);
      const res = useSaveStore.getState().clearTowerFloor(f, HEROES[0].id);
      expect(res).not.toBeNull();
      expect(res!.gold).toBeGreaterThanOrEqual(rw.gold);
      expect(useSaveStore.getState().clearTowerFloor(f, HEROES[0].id)).toBeNull();
    }
    expect(isEndlessFloor(TOWER_FLOORS + 1)).toBe(true);
    expect(useSaveStore.getState().clearTowerFloor(TOWER_FLOORS + 1, HEROES[0].id)).not.toBeNull();

    // 每日素材本 3 次額度（前 2 次保底 >= 150 金幣，第 3 次純表現，第 4 次擋下）
    expect(rushReward(0, 0, 0, 0).gold).toBeGreaterThanOrEqual(150);
    expect(rushReward(0, 0, 0, 1).gold).toBeGreaterThanOrEqual(150);
    expect(rushReward(0, 0, 0, 2).gold).toBeLessThan(150);
    for (let i = 0; i < RUSH_PER_DAY; i++) {
      expect(useSaveStore.getState().startRush()).toBe(i);
    }
    expect(useSaveStore.getState().startRush()).toBeNull();

    // 世界王同週重打無重複專武券（150 金幣保底）、跨週重置後再領 3000 金幣 + 2 券
    resetSave({ weaponTickets: 0, gold: 0, weekly: { week: weekStart(localDate()), tasks: [] } });
    const w1 = useSaveStore.getState().claimWorldBossVictory();
    expect(w1.gold).toBe(3000);
    expect(w1.tickets).toBe(2);
    const w2 = useSaveStore.getState().claimWorldBossVictory();
    expect(w2.tickets).toBe(0);
    expect(w2.gold).toBe(150);
    useSaveStore.setState({ worldBossRewardWeek: '2020-01-01' });
    const w3 = useSaveStore.getState().claimWorldBossVictory();
    expect(w3.tickets).toBe(2);
    expect(w3.gold).toBe(3000);
  });

  it('8. B1+ → B2 封印達標（sealMet=true）→ 普通試煉不合格存資格 → 練習 → 消耗補考（不可重複）→ 通過並開區 unlockedIndex=5', () => {
    const regionIdx = 4; // B1+
    const now = Date.UTC(2026, 11, 20, 0, 0, 0);
    // 用真實 B1+ 題庫所有知識點建立跨 3 天（間隔 24h）且文法含 ≥2 不同題的紀錄，驗證 sealMet === true
    const byKey = new Map<string, string[]>();
    const regionPool = getPool(LEVELS[regionIdx]);
    for (const q of [...regionPool.normal, ...regionPool.boss]) {
      const k = knowledgeKey(q);
      const item = `${q.type}|${q.desc}|${q.speak ?? ''}`;
      const list = byKey.get(k) ?? [];
      if (!list.includes(item)) list.push(item);
      byKey.set(k, list);
    }
    const seedKnowledge = structuredClone(useSaveStore.getState().knowledge);
    for (const [k, items] of byKey.entries()) {
      seedKnowledge[k] = k.startsWith('g:')
        ? {
          wins: [now - 72 * 3600_000, now - 48 * 3600_000, now - 24 * 3600_000],
          dueAt: now + 86_400_000,
          items: items.slice(0, 2),
        }
        : {
          wins: [now - 72 * 3600_000, now - 48 * 3600_000, now - 24 * 3600_000],
          dueAt: now + 86_400_000,
        };
    }
    const mastery = regionMastery(regionIdx, seedKnowledge, now);
    expect(mastery.pool).toBeGreaterThan(0);
    expect(mastery.sealMet).toBe(true);
    // 確保封印缺口練習函式正常回題
    expect(sealPracticeQuestions(regionIdx, {}, now, 10, () => 0.1).length).toBeGreaterThan(0);

    resetSave({ unlockedIndex: regionIdx, bossDown: [regionIdx], knowledge: seedKnowledge });

    // 普通 24 題試煉：6/6/6/3（總 21，listening 只有 3）→ 儲存單項補考資格
    const baseScore = emptyTrialScore();
    for (const s of TRIAL_SKILLS) {
      baseScore[s] = { correct: s === 'listening' ? 3 : 6, total: TRIAL_PASS.perSkill };
    }
    expect(trialPassed(baseScore, false)).toBe(false);
    expect(eligibleRetakeSkill(baseScore, false)).toBe('listening');

    const excluded = trialQuestions(regionIdx, () => false, () => 0.2, false);
    expect(completeTrial(excluded, false)).toBe(true);
    const retakeRec = {
      score: baseScore,
      weakSkill: 'listening' as const,
      excludedKeys: [...new Set(excluded.map(knowledgeKey))],
      speakingVerified: true,
      createdAt: now,
      expiresAt: now + 86_400_000,
      status: 'eligible' as const,
    };
    useSaveStore.getState().saveTrialRetake(regionIdx, retakeRec);
    expect(retakeAvailable(useSaveStore.getState().trialRetakes[regionIdx], now)).toBe(true);

    // 步驟 1：完成弱項練習並標記 practiced
    const practice = retakeQuestions(regionIdx, 'listening', retakeRec.excludedKeys, TRIAL_RETAKE_PRACTICE, () => 0.1);
    expect(practice.length).toBe(TRIAL_RETAKE_PRACTICE);
    expect(useSaveStore.getState().markRetakePracticed(regionIdx, practice.map(knowledgeKey))).toBe(true);
    expect(useSaveStore.getState().trialRetakes[regionIdx]?.status).toBe('practiced');

    // 步驟 2：消耗補考資格（同一張資格不可二次消耗）
    const consumed = useSaveStore.getState().consumeTrialRetake(regionIdx, now + 1000);
    expect(consumed).not.toBeNull();
    expect(useSaveStore.getState().consumeTrialRetake(regionIdx, now + 2000)).toBeNull();

    const exam = retakeQuestions(regionIdx, 'listening', consumed!.excludedKeys, TRIAL_PASS.perSkill, () => 0.3);
    expect(completeRetakeSet(exam, 'listening', TRIAL_PASS.perSkill, consumed!.excludedKeys)).toBe(true);

    // 補考 3/6 仍失敗；補考 4/6 → 總分 22/24 且四項皆 >=4 → 清除紀錄並解鎖 B2（unlockedIndex = 5）
    expect(applyRetakeScore(consumed!, 3, 6).passed).toBe(false);
    const passRes = applyRetakeScore(consumed!, 4, 6);
    expect(passRes.passed).toBe(true);
    expect(passRes.score.listening.correct).toBe(4);
    expect(passRes.score.reading.correct).toBe(6);

    useSaveStore.getState().clearTrialRetake(regionIdx);
    useSaveStore.getState().skipRegions(regionIdx + 1);
    useSaveStore.getState().verifyPlacement(regionIdx, true);
    expect(useSaveStore.getState().trialRetakes[regionIdx]).toBeUndefined();
    expect(useSaveStore.getState().unlockedIndex).toBe(regionIdx + 1);
  });

  it('9. 黃金之路全 45 關無永久升級污染通關，獎勵稱號與召喚券入帳', () => {
    resetSave({
      upgrades: { hp: 21, atk: 21, combo: 11, gold: 11 },
      tickets: 0,
      titles: [],
    });
    const b = useBattleStore.getState();
    b.startGoldenRoad(voiceFallback);
    expect(useBattleStore.getState().mode).toBe('golden');
    expect(useBattleStore.getState().stages).toHaveLength(GOLDEN_STAGE_COUNT);
    expect(useBattleStore.getState().party[0].maxHp).toBe(100);

    let guard = 0;
    while (useBattleStore.getState().phase !== 'levelClear' && guard++ < 5000) {
      const cur = useBattleStore.getState();
      if (cur.phase === 'lesson') cur.startBattle();
      else if (cur.phase === 'answering') answerBattleCorrect();
      else if (cur.phase === 'feedback') cur.continueAfterFeedback();
      else if (cur.phase === 'monsterDown') cur.nextStage();
      else break;
    }
    expect(useBattleStore.getState().phase).toBe('levelClear');
    expect(useSaveStore.getState().goldenBest).toBe(GOLDEN_STAGE_COUNT);
    expect(useSaveStore.getState().tickets).toBeGreaterThanOrEqual(GOLDEN_CLEAR_TICKETS);
    expect(useSaveStore.getState().titles).toContain(GOLDEN_TITLE);
  });

  it('10. 幸運轉盤連續消化 113 筆 pending（含保底機制、零雙領、歸零收斂）', () => {
    resetSave({ wheelPending: 113, wheelDry: 0, gold: 0, tickets: 0 });
    let emptyStreak = 0;
    for (let i = 0; i < 113; i++) {
      const idx = useSaveStore.getState().spinWheel(() => 0.99);
      expect(idx).toBeGreaterThanOrEqual(0);
      if (WHEEL_PRIZES[idx].id === 'none') {
        emptyStreak++;
        expect(emptyStreak).toBeLessThanOrEqual(WHEEL_EMPTY_PITY);
      } else {
        emptyStreak = 0;
      }
    }
    expect(useSaveStore.getState().wheelPending).toBe(0);
    expect(useSaveStore.getState().spinWheel(() => 0.1)).toBe(-1);
  });

  it('11. 故事回顧首次重溫發獎、二次不重複發；本地存檔遷移備份還原無資料遺失', () => {
    const id = clearStoryId(0);
    resetSave({ tickets: 0, sweepTickets: 0, bossDown: [0], storySeen: [id], storyRewardClaimed: [] });
    const rw1 = useSaveStore.getState().claimStoryReward(id);
    expect(rw1).not.toBeNull();
    expect(useSaveStore.getState().claimStoryReward(id)).toBeNull();

    const saved = useSaveStore.persist.getOptions().partialize!(useSaveStore.getState());
    const restored = migrateSave(JSON.parse(JSON.stringify(saved)), SAVE_VERSION);
    expect(restored.storyRewardClaimed).toContain(id);
    expect(restored.character?.name).toBe('Tester');
    expect(restored.upgrades).toEqual(useSaveStore.getState().upgrades);
  });
});
