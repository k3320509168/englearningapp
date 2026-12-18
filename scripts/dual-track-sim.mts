// 雙軌擬人模擬（mainline 允許 40 題高標準試煉／seal 嚴格九區遊戲封印），並含智慧導流、合理消費順序、專武願望補足與慢讀者。
// 用法：node --import tsx scripts/dual-track-sim.mts
import fs from 'node:fs';
import { join } from 'node:path';
import { LEVELS, addBank, questionDifficulty, questionSkill } from '../src/game/QuestionData';
import { addBankVocab } from '../src/game/vocab';
import { useBattleStore, setBattleRandom } from '../src/store/battleStore';
import { useSaveStore, initialSave } from '../src/store/saveStore';
import { useUiStore } from '../src/store/uiStore';
import { DEFAULT_CHARACTER } from '../src/game/character';
import { PROLOGUE_KEY, PROLOGUE_STAGES, MAP_SIZE, chapterCount, regionStageCount } from '../src/game/stageLayout';
import { questionKey } from '../src/game/battle';
import { englishWordCount } from '../src/game/golden';
import { ADVANCE_REQ, nextOptions } from '../src/game/growth';
import { EQUIPMENT, MATERIAL_PACK, SLOTS, crystalOf, equipMods, gradeMaterial, gradeOf, resolveCost } from '../src/game/equipment';
import {
  RARITIES, SHARD_EXCHANGE_WEEKLY_MAX, SPARK_COST, TICKET_GOLD_PRICE,
  currentRarity, exchangeableWishShards, heroDef,
} from '../src/game/heroes';
import {
  ALL_WEAPONS, WEAPON_TICKET_GOLD_PRICE, weaponUpgradeCost, wishForNextWeaponLevel,
} from '../src/game/weapons';
import { TIER_UP_TRIALS, trialsDone } from '../src/game/trueName';
import { claimableMilestones } from '../src/game/daily';
import {
  TRIAL_PASS, TRIAL_RETAKE_PRACTICE, TRIAL_SKILLS, applyRetakeScore, completeRetakeSet, completeTrial,
  eligibleRetakeSkill, emptyTrialScore, knowledgeKey, regionIndex, regionMastery, retakeQuestions,
  shouldRecommendSeal, strictTrialWait, trialPassed, trialQuestions,
} from '../src/game/knowledge';
import { advanceAnswerTime } from './sim-clock';
import { simulationClock } from './sim-budget';
import type { Question, QuestionSkill } from '../src/game/types';

useSaveStore.persist.setOptions({
  storage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
});

const BANK_DIR = join(process.cwd(), 'src/game/questions/bank');
for (let i = 0; i < LEVELS.length; i++) {
  addBank(i, JSON.parse(fs.readFileSync(join(BANK_DIR, `r${i}.json`), 'utf8')));
  addBankVocab(JSON.parse(fs.readFileSync(join(BANK_DIR, `vocab-r${i}.json`), 'utf8')), i);
}

const strength = (mods: Record<string, number | undefined>) =>
  (mods.atk ?? 0) + 0.7 * (mods.hp ?? 0) + 2 * (mods.crit ?? 0) + 0.5 * (mods.critDmg ?? 0) + (mods.timeMs ?? 0) / 20000 + (mods.guardEvery ? 2 / mods.guardEvery : 0);

const BASE_MS: Record<QuestionSkill, number> = { listening: 6000, reading: 5000, writing: 9000, speaking: 5000 };

interface Archetype {
  id: string;
  label: string;
  dailyMinutes: number;
  baseAcc: Record<QuestionSkill, number>;
  ceilingAcc: number;
  speedMult: Record<QuestionSkill, number>;
  learnRate: number;
  fatigueAfterMin: number;
  fatiguePenalty: number;
}

const ARCHETYPES: Archetype[] = [
  {
    id: 'starter',
    label: '初學者 (30m/天)',
    dailyMinutes: 30,
    baseAcc: { listening: 0.58, reading: 0.65, speaking: 0.55, writing: 0.60 },
    ceilingAcc: 0.89,
    speedMult: { listening: 1.15, reading: 1.15, speaking: 1.2, writing: 1.2 },
    learnRate: 0.00055,
    fatigueAfterMin: 30,
    fatiguePenalty: 0.06,
  },
  {
    id: 'average',
    label: '一般玩家 (45m/天)',
    dailyMinutes: 45,
    baseAcc: { listening: 0.72, reading: 0.76, speaking: 0.68, writing: 0.72 },
    ceilingAcc: 0.93,
    speedMult: { listening: 1.0, reading: 1.0, speaking: 1.0, writing: 1.0 },
    learnRate: 0.0005,
    fatigueAfterMin: 35,
    fatiguePenalty: 0.08,
  },
  {
    id: 'uneven',
    label: '偏科：讀強聽說弱 (45m/天)',
    dailyMinutes: 45,
    baseAcc: { listening: 0.62, reading: 0.90, speaking: 0.60, writing: 0.78 },
    ceilingAcc: 0.92,
    speedMult: { listening: 1.25, reading: 0.85, speaking: 1.25, writing: 1.0 },
    learnRate: 0.00055,
    fatigueAfterMin: 35,
    fatiguePenalty: 0.07,
  },
  {
    id: 'slow_reader',
    label: '慢讀型 (30m/天)',
    dailyMinutes: 30,
    baseAcc: { listening: 0.78, reading: 0.82, speaking: 0.76, writing: 0.78 },
    ceilingAcc: 0.93,
    speedMult: { listening: 1.2, reading: 1.65, speaking: 1.15, writing: 1.35 },
    learnRate: 0.0005,
    fatigueAfterMin: 25,
    fatiguePenalty: 0.08,
  },
  {
    id: 'advanced',
    label: '進階玩家 (60m/天)',
    dailyMinutes: 60,
    baseAcc: { listening: 0.86, reading: 0.90, speaking: 0.84, writing: 0.87 },
    ceilingAcc: 0.97,
    speedMult: { listening: 0.85, reading: 0.85, speaking: 0.85, writing: 0.85 },
    learnRate: 0.0006,
    fatigueAfterMin: 50,
    fatiguePenalty: 0.04,
  },
];

type Track = 'guided' | 'seal';

function simulate(arch: Archetype, track: Track, seedInit: number) {
  let seed = seedInit;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  setBattleRandom(rand);
  const clock = simulationClock(new Date(2026, 11, 1, 12).getTime());
  const epoch = clock.now();
  const sv = () => useSaveStore.getState();
  const st = () => useBattleStore.getState();

  useSaveStore.setState({
    ...structuredClone(initialSave),
    character: DEFAULT_CHARACTER,
    settings: { ...initialSave.settings, showLessons: false, autoSpeak: false, volume: 0, musicVolume: 0, sfxVolume: 0 },
  });
  useUiStore.setState({ celebrations: [] });

  const skillExposure: Record<QuestionSkill, number> = { listening: 0, reading: 0, speaking: 0, writing: 0 };
  const wrongSeen = new Set<string>();
  const rightSeen = new Set<string>();
  let day = 0;
  let dayMs = 0;
  let totalAnswerMs = 0;
  let totalOpMs = 0;
  let totalAnswers = 0;
  let crossDayWins = 0;
  let timeouts = 0;
  let fails = 0;
  let holyForges = 0;
  let gradeUps = 0;
  let weaponUps = 0;
  let wishToWeapon = 0;
  let matPacksBought = 0;
  let wishExchanged = 0;
  let strictTrials = 0;
  let normalTrials = 0;
  let retakesUsed = 0;
  let retakesPassed = 0;
  let focusSsrId: string | null = null;
  let stoppedAt: string | null = null;
  let minGold = sv().gold;
  const maxDayLimit = 420;

  const trackGold = () => {
    const g = sv().gold;
    if (g < minGold) minGold = g;
  };

  const hasRecipeMaterialGap = () => {
    const s = sv();
    const ownC = crystalOf(DEFAULT_CHARACTER.element);
    for (const def of EQUIPMENT) {
      if ((def.requires?.regionsCleared ?? 0) > s.unlockedIndex) continue;
      if ((def.requires?.classTier ?? 0) > s.player.classPath.length) continue;
      if (s.equipment.some(e => e.defId === def.id)) continue;
      const mats = resolveCost(def, DEFAULT_CHARACTER.element);
      if ((mats.core ?? 0) > (s.materials.core ?? 0)) return true;
      if ((mats.dragon ?? 0) > (s.materials.dragon ?? 0)) return true;
      if ((mats[ownC] ?? 0) > (s.materials[ownC] ?? 0)) return true;
    }
    return false;
  };

  const maintenance = () => {
    sv().ensureDaily();
    for (const t of sv().daily?.tasks ?? []) sv().claimDaily(t.id);
    for (const t of sv().weekly?.tasks ?? []) sv().claimWeekly(t.id);
    for (const ms of claimableMilestones(sv().daily)) sv().claimStreak(ms.days);
    while (sv().wheelPending > 0) sv().spinWheel(rand);
    if (sv().shardQuizDay !== new Date().toDateString()) {
      let sqOk = 0;
      for (let i = 0; i < 5; i++) if (rand() < skillEff(TRIAL_SKILLS[i % 4])) sqOk++;
      sv().finishShardQuiz(sqOk);
    }

    for (const tier of [1, 2, 3, 4] as const) {
      if (sv().player.level < ADVANCE_REQ[tier].level) break;
      const opt = nextOptions(DEFAULT_CHARACTER.classId, sv().player.classPath)[0];
      if (opt) sv().advanceClass(opt.id);
    }
    while (sv().tickets >= 10) if (!sv().summonHeroes(10, rand)) break;
    while (sv().weaponTickets >= 10) if (!sv().summonWeapons(10, rand)) break;

    const ownedSsrs = sv().heroes.filter(id => heroDef(id).rarity === 'SSR');
    if (ownedSsrs.length > 0 && (!focusSsrId || (sv().heroTier[focusSsrId] ?? 0) >= 1)) {
      focusSsrId = ownedSsrs.find(id => (sv().heroTier[id] ?? 0) < 1) ?? focusSsrId;
    }
    if (focusSsrId && sv().summonCounter.spark >= SPARK_COST) sv().exchangeSpark(focusSsrId);
    if (focusSsrId && trialsDone(sv().trueName[focusSsrId]) < TIER_UP_TRIALS) {
      const idx = [0, 1, 2, 3, 4].find(i => !sv().trueName[focusSsrId!]?.[i]);
      if (idx !== undefined && rand() < 0.85) sv().completeTrial(focusSsrId, idx);
    }

    // 免費升階優先；先檢查並消耗已擁有的同名素材件
    for (const { id: slot } of SLOTS) {
      const cur = sv().equipment.find(e => e.uid === sv().equipped[slot]);
      if (!cur || gradeOf(cur) >= 3) continue;
      const equippedUids = Object.values(sv().equipped).filter((u): u is string => Boolean(u));
      if (gradeMaterial(cur, sv().equipment, equippedUids) && sv().gradeUp(cur.uid)) gradeUps++;
    }

    // 僅在金幣高於預留線 max(3000, 下一裝備價格) 時買券與補給包
    const goldReserve = 3000;
    while (sv().gold >= TICKET_GOLD_PRICE + goldReserve && sv().buyTicket()) { /* noop */ }
    while (sv().gold >= WEAPON_TICKET_GOLD_PRICE + goldReserve && sv().buyWeaponTicket()) { /* noop */ }
    if (sv().unlockedIndex >= MATERIAL_PACK.unlockRegion && hasRecipeMaterialGap()) {
      while (sv().gold >= MATERIAL_PACK.gold + goldReserve && sv().buyMaterialPack()) matPacksBought++;
    }

    // 溢出英雄碎片換願望碎片
    if (sv().wishShards < 150) {
      const week = sv().weekly?.week ?? '';
      let remain = Math.max(0, SHARD_EXCHANGE_WEEKLY_MAX - (sv().shardExchange.week === week ? sv().shardExchange.count : 0));
      if (remain > 0) {
        for (const id of sv().heroes) {
          if (remain <= 0 || sv().gold < goldReserve + 100) break;
          const can = exchangeableWishShards(id, true, sv().heroShards[id] ?? 0, sv().heroStars[id] ?? 0, sv().heroTier[id] ?? 0);
          if (can <= 0) continue;
          const take = Math.min(can, remain);
          if (sv().exchangeHeroShards(id, take)) { wishExchanged += take; remain -= take; }
        }
      }
    }

    // 已解鎖專武用願望碎片 1:1 補足升級（至少留 100 願望給 UR 主力晉升或 UR 達成後投入）
    const urCountNow = sv().heroes.filter(id => currentRarity(heroDef(id), sv().heroTier[id] ?? 0) === 'UR').length;
    for (const wp of ALL_WEAPONS) {
      const owned = sv().weapons[wp.id];
      if (!owned?.unlocked) continue;
      while (weaponUpgradeCost(sv().weapons[wp.id].level)) {
        if (sv().upgradeWeapon(wp.id)) { weaponUps++; continue; }
        const fill = wishForNextWeaponLevel(sv().weapons[wp.id].level, sv().weaponShards[wp.id] ?? 0, sv().wishShards);
        const keepWish = urCountNow >= 1 ? 0 : 120;
        if (fill.canFill && sv().wishShards - fill.need >= keepWish && sv().exchangeWishForWeaponShard(wp.id, fill.need)) {
          wishToWeapon += fill.need;
          if (sv().upgradeWeapon(wp.id)) weaponUps++;
          else break;
        } else break;
      }
    }

    if (sv().heroes.length > 0) {
      const owned = [...sv().heroes].sort((a, b) => {
        const ra = RARITIES.indexOf(currentRarity(heroDef(a), sv().heroTier[a] ?? 0));
        const rb = RARITIES.indexOf(currentRarity(heroDef(b), sv().heroTier[b] ?? 0));
        if (rb !== ra) return rb - ra;
        if (a === focusSsrId) return -1;
        if (b === focusSsrId) return 1;
        return (sv().heroLevel[b] ?? 1) - (sv().heroLevel[a] ?? 1);
      });
      const chosen = owned.slice(0, 3);
      const healer = owned.find(id => heroDef(id).classId === 'monk');
      if (healer && !chosen.includes(healer) && chosen.length === 3) chosen[2] = healer;
      useSaveStore.setState({ party: ['player', ...chosen] });

      for (const id of (focusSsrId ? [focusSsrId, ...chosen.filter(x => x !== focusSsrId)] : chosen)) {
        for (let i = 0; i < 4; i++) if (!sv().starUp(id)) break;
        sv().tierUp(id);
      }

      for (const { id: slot } of SLOTS) {
        let cur = sv().equipment.find(e => e.uid === sv().equipped[slot]);
        const score = cur ? strength(equipMods(cur) as Record<string, number | undefined>) : 0;
        const cands = EQUIPMENT.filter(
          d => d.slot === slot && strength(d.mods as Record<string, number | undefined>) > score
            && (d.requires?.regionsCleared ?? 0) <= sv().unlockedIndex
            && (d.requires?.classTier ?? 0) <= sv().player.classPath.length,
        ).sort((a, b) => strength(b.mods as Record<string, number | undefined>) - strength(a.mods as Record<string, number | undefined>));
        for (const d of cands) {
          if (!sv().forge(d.id)) continue;
          cur = sv().equipment.at(-1)!;
          sv().equip(cur.uid);
          break;
        }
        if (cur) {
          while ((sv().equipment.find(e => e.uid === cur!.uid)?.plus ?? 10) < 10) {
            const latest = sv().equipment.find(e => e.uid === cur!.uid)!;
            if (latest.plus >= 5 || !latest.blessed) {
              const avgSkill = (skillEff('listening') + skillEff('reading') + skillEff('speaking') + skillEff('writing')) / 4;
              if (rand() < Math.pow(avgSkill, 3)) {
                if (sv().enhance(latest.uid, true, rand) === 'ok') { holyForges++; continue; }
              }
            }
            if (!sv().enhance(latest.uid, false, rand)) break;
          }
        }
      }
      for (let round = 0; round < 100; round++) {
        let bought = false;
        for (const id of chosen) if (sv().trainHero(id)) bought = true;
        if (!bought) break;
      }
    }
    trackGold();
  };

  const advanceDay = () => {
    day++;
    dayMs = 0;
    clock.set(epoch + day * 86_400_000);
    maintenance();
  };

  const skillEff = (sk: QuestionSkill) => {
    const prog = 1 - Math.exp(-skillExposure[sk] * arch.learnRate * 4);
    const fatigued = dayMs > arch.fatigueAfterMin * 60_000 ? arch.fatiguePenalty : 0;
    return Math.min(0.98, Math.max(0.32, arch.baseAcc[sk] + (arch.ceilingAcc - arch.baseAcc[sk]) * prog - fatigued));
  };

  const answerQ = (q: Question, isBoss = false) => {
    const sk = questionSkill(q);
    const diff = questionDifficulty(q);
    const key = `${q.type}|${q.desc}`;
    const seenBonus = rightSeen.has(key) ? 0.05 : wrongSeen.has(key) ? 0.11 : 0;
    const acc = Math.min(0.99, Math.max(0.3, skillEff(sk) - 0.05 * (diff - 1) - (isBoss ? 0.04 : 0) + seenBonus));
    const ok = rand() < acc;
    skillExposure[sk] += ok ? 1 : 1.5;
    if (ok) rightSeen.add(key); else wrongSeen.add(key);
    const base = sk === 'reading' && q.type === 'choice'
      ? 3500 + (englishWordCount(q) / 3.2) * 1000
      : BASE_MS[sk] + 1400 * (diff - 1);
    const ms = base * arch.speedMult[sk] * (0.65 + rand() * 0.7);
    return { ok, ms, sk };
  };

  const playRange = (levelKey: string, from: number, to: number) => {
    st().startLevel(levelKey, undefined, from);
    const tries: Record<number, number> = {};
    for (let iter = 0; iter < 15000; iter++) {
      if (dayMs >= arch.dailyMinutes * 60_000) advanceDay();
      const s = st();
      if (s.phase === 'lesson') s.startBattle();
      else if (s.phase === 'answering') {
        if (s.modChoice) s.chooseModSkill(s.modChoice[0]);
        const idx = s.party.findIndex(p => p.hp > 0 && p.energy >= p.energyMax);
        if (idx >= 0) {
          s.requestSkill(idx);
          if (st().phase === 'casting') st().confirmSkill();
          if (st().phase !== 'answering') continue;
        }
        const s0 = st();
        const q = s0.question!;
        const res = answerQ(q, Boolean(s0.isBossQuestion));
        dayMs += res.ms + 2000; totalAnswerMs += res.ms; totalOpMs += 2000;
        advanceAnswerTime(st, res.ms);
        if (st().phase !== 'answering') { timeouts++; continue; }
        totalAnswers++;
        if (res.ok) {
          if (q.type === 'choice') st().chooseOption(q.ans);
          else if (q.type === 'voice') st().submitVoice(q.ans);
          else { q.ans.slice(st().typed.length).split('').forEach(c => st().inputLetter(c)); st().submitTyped(); }
        } else {
          if (q.type === 'choice') st().chooseOption(['A', 'B', 'C', 'D'].find(l => l !== q.ans)!);
          else if (q.type === 'voice') st().submitVoice('zzzz');
          else { st().inputLetter('Q'); st().submitTyped(); }
        }
        trackGold();
      } else if (s.phase === 'feedback') s.continueAfterFeedback();
      else if (s.phase === 'monsterDown' || s.phase === 'summary' || s.phase === 'levelClear') {
        if (s.stageIdx >= to || s.phase === 'levelClear') return true;
        s.nextStage();
      } else if (s.phase === 'gameOver') {
        fails++;
        const stg = s.stageIdx;
        tries[stg] = (tries[stg] ?? 0) + 1;
        if (tries[stg] > 12) return false;
        maintenance();
        st().retryLevel();
      } else if (s.phase === 'casting') s.confirmSkill();
    }
    return false;
  };

  const reviewRegionSeal = (regionIdx: number) => {
    const idx = regionIndex(regionIdx);
    const now = clock.now();
    const entries = [...idx.entries()].filter(([k]) => k.startsWith('w:') || k.startsWith('g:'));
    for (const [k, qs] of entries) {
      if (dayMs >= arch.dailyMinutes * 60_000) break;
      const rec = sv().knowledge[k];
      const needsLearn = !rec || rec.wins.length === 0;
      const needsDue = rec && rec.wins.length < 3 && rec.dueAt <= now;
      const needsGap = rec && rec.wins.length < 3 && rec.wins.length > 0 && (now - rec.wins[rec.wins.length - 1] >= 20 * 3600_000);
      const needsGrammarItem = k.startsWith('g:') && rec && new Set(rec.items ?? []).size < 2;
      if (!needsLearn && !needsDue && !needsGap && !needsGrammarItem) continue;
      const q = needsGrammarItem
        ? (qs.find(cand => !(rec?.items ?? []).includes(questionKey(cand))) ?? qs[Math.floor(rand() * qs.length)])
        : qs[Math.floor(rand() * qs.length)];
      const res = answerQ(q, false);
      dayMs += res.ms + 1200; totalAnswerMs += res.ms; totalOpMs += 1200;
      totalAnswers++;
      if (sv().recordAnswer(q, res.ok, true, true)) crossDayWins++;
    }
  };

  const passGateTrial = (r: number) => {
    let guidedToSeal = track === 'seal';
    let strictFailsHere = 0;
    for (let attempt = 0; attempt < 220; attempt++) {
      if (day >= maxDayLimit) { stoppedAt = `day-cap-at-r${r}`; return false; }
      const mastery = regionMastery(r, sv().knowledge, clock.now());
      if (guidedToSeal && !mastery.sealMet) {
        reviewRegionSeal(r);
        advanceDay();
        continue;
      }
      const strict = !sv().bossDown.includes(r) || !mastery.sealMet;
      if (strict && strictTrialWait(sv().strictTrials[r], clock.now()) > 0) {
        advanceDay();
        continue;
      }
      const batch = trialQuestions(r, q => Boolean(sv().codex[knowledgeKey(q)]), rand, strict);
      if (!completeTrial(batch, strict)) { stoppedAt = `incomplete-trial-r${r}`; return false; }
      if (strict) {
        if (!sv().recordStrictTrial(r, clock.now())) { advanceDay(); continue; }
        strictTrials++;
      } else {
        normalTrials++;
      }
      const score = emptyTrialScore();
      for (const q of batch) {
        const res = answerQ(q, true);
        dayMs += res.ms + 1200; totalAnswerMs += res.ms; totalOpMs += 1200;
        totalAnswers++;
        if (sv().recordAnswer(q, res.ok, true, true)) crossDayWins++;
        const sk = questionSkill(q);
        score[sk].total++;
        if (res.ok) score[sk].correct++;
      }
      if (trialPassed(score, strict)) {
        sv().skipRegions(r + 1);
        return true;
      }
      if (strict) {
        strictFailsHere++;
        if (shouldRecommendSeal(score, true, strictFailsHere)) guidedToSeal = true;
      }
      const weak = eligibleRetakeSkill(score, strict);
      if (weak) {
        const excluded = [...new Set(batch.map(knowledgeKey))];
        const practice = retakeQuestions(r, weak, excluded, TRIAL_RETAKE_PRACTICE, rand);
        if (completeRetakeSet(practice, weak, TRIAL_RETAKE_PRACTICE, excluded)) {
          for (const q of practice) {
            const res = answerQ(q, false);
            dayMs += res.ms + 1200; totalAnswerMs += res.ms; totalOpMs += 1200;
            totalAnswers++;
            if (sv().recordAnswer(q, res.ok, true, true)) crossDayWins++;
          }
          const excluded2 = [...excluded, ...practice.map(knowledgeKey)];
          const retakeBatch = retakeQuestions(r, weak, excluded2, TRIAL_PASS.perSkill, rand);
          if (completeRetakeSet(retakeBatch, weak, TRIAL_PASS.perSkill, excluded2)) {
            retakesUsed++;
            let okCnt = 0;
            for (const q of retakeBatch) {
              const res = answerQ(q, true);
              dayMs += res.ms + 1200; totalAnswerMs += res.ms; totalOpMs += 1200;
              totalAnswers++;
              if (sv().recordAnswer(q, res.ok, true, true)) crossDayWins++;
              if (res.ok) okCnt++;
            }
            const out = applyRetakeScore({ score, weakSkill: weak, excludedKeys: excluded2, speakingVerified: true, createdAt: clock.now(), expiresAt: clock.now() + 86_400_000, status: 'consumed' }, okCnt, TRIAL_PASS.perSkill);
            if (out.passed) {
              retakesPassed++;
              sv().skipRegions(r + 1);
              return true;
            }
          }
        }
      }
      advanceDay();
    }
    stoppedAt = `trial-loop-r${r}`;
    return false;
  };

  maintenance();
  if (!playRange(PROLOGUE_KEY, 0, PROLOGUE_STAGES - 1)) return { arch: arch.id, track, cleared: false, stoppedAt: 'prologue' };
  sv().finishPrologue();

  for (let r = 0; r < LEVELS.length; r++) {
    maintenance();
    const lv = LEVELS[r];
    for (let c = 0; c < chapterCount(r); c++) {
      if (!playRange(lv, c * MAP_SIZE, c * MAP_SIZE + MAP_SIZE - 1)) {
        stoppedAt = `battle-${lv}-m${c}`;
        break;
      }
      sv().claimMapMastery(r, c);
      maintenance();
    }
    if (stoppedAt) break;
    const finalIdx = regionStageCount(r) - 1;
    if (!playRange(lv, finalIdx, finalIdx)) { stoppedAt = `boss-${lv}`; break; }
    sv().defeatRegionBoss(r);
    maintenance();

    if (r < LEVELS.length - 1) {
      if (!passGateTrial(r)) break;
    } else if (track === 'seal') {
      while (!regionMastery(r, sv().knowledge, clock.now()).sealMet && day < maxDayLimit) {
        reviewRegionSeal(r);
        advanceDay();
      }
      if (!regionMastery(r, sv().knowledge, clock.now()).sealMet) stoppedAt = 'seal-c2-cap';
    }
    maintenance();
  }

  const urCount = sv().heroes.filter(id => currentRarity(heroDef(id), sv().heroTier[id] ?? 0) === 'UR').length;
  const totalHours = Number(((totalAnswerMs + totalOpMs) / 3_600_000).toFixed(1));
  const avgDailyMin = Number((((totalAnswerMs + totalOpMs) / 60_000) / Math.max(1, day + 1)).toFixed(1));
  return {
    arch: arch.id,
    track,
    cleared: !stoppedAt,
    stoppedAt,
    days: day + 1,
    totalHours,
    avgDailyMin,
    answers: totalAnswers,
    crossDayWins,
    timeouts,
    fails,
    urCount,
    endGold: sv().gold,
    minGold,
    holyForges,
    gradeUps,
    weaponUps,
    wishToWeapon,
    matPacksBought,
    wishExchanged,
    strictTrials,
    normalTrials,
    retakesUsed,
    retakesPassed,
  };
}

for (const track of ['guided', 'seal'] as Track[]) {
  for (const arch of ARCHETYPES) {
    const r = simulate(arch, track, 20261219);
    console.log(
      `[${track}] ${arch.id}: ok=${r.cleared} d=${r.days} h=${r.totalHours} (${r.avgDailyMin}m/d) q=${r.answers} xDay=${r.crossDayWins} to=${r.timeouts} UR=${r.urCount} g=${r.endGold} grade=${r.gradeUps} wpUp=${r.weaponUps}(w=${r.wishToWeapon}) pack=${r.matPacksBought} exW=${r.wishExchanged} tr(n=${r.normalTrials}/s=${r.strictTrials}/rt=${r.retakesPassed}/${r.retakesUsed})`,
    );
  }
}
