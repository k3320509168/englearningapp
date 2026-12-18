import { describe, expect, it, vi } from 'vitest';
import { GOLDEN_CLEAR_TICKETS, GOLDEN_STAGE_COUNT, GOLDEN_TITLE, MAIN_TITLE, createGoldenDecks, generateGoldenStages, goldenTier } from './golden';
import { LEVELS, addBank, generateStages } from './QuestionData';
import { REGIONS } from './regions';
import c1 from './questions/bank/r7.json';
import c2 from './questions/bank/r8.json';
import { STORIES } from './story';
import { initialSave, useSaveStore } from '../store/saveStore';
import { setBattleRandom, useBattleStore } from '../store/battleStore';
import { DEFAULT_CHARACTER } from './character';
import { finishRegion } from './startLevel';

const st = () => useBattleStore.getState();
const answer = () => {
  const q = st().question!;
  if (q.type === 'choice') st().chooseOption(q.ans);
  else if (q.type === 'voice') st().submitVoice(q.ans);
  else { q.ans.slice(st().typed.length).split('').forEach(c => st().inputLetter(c)); st().submitTyped(); }
};
const wrong = () => {
  const q = st().question!;
  if (q.type === 'choice') st().chooseOption(['A', 'B', 'C', 'D'].find(l => l !== q.ans)!);
  else if (q.type === 'voice') st().submitVoice('banana');
  else { st().inputLetter(q.ans[st().typed.length] === 'Q' ? 'Z' : 'Q'); st().submitTyped(); }
};

describe('final region', () => {
  it('adds the castle region with C2 questions and the Silent Demon Lord at the end', () => {
    expect(LEVELS).toHaveLength(9);
    expect(REGIONS[8].name).toBe('王城');
    const stages = generateStages(LEVELS[8]);
    expect(stages[stages.length - 1].kind).toBe('final');
    const c1 = generateStages(LEVELS[7]);
    expect(c1[c1.length - 1].kind).toBeUndefined();
    expect(STORIES['region-5'].length).toBeGreaterThan(0);
    expect(STORIES['clear-5'].length).toBeGreaterThan(0);
  });

  it('clearing the last region grants the main title', () => {
    useSaveStore.setState({ ...initialSave });
    finishRegion(LEVELS.length - 1);
    expect(useSaveStore.getState().titles).toContain(MAIN_TITLE);
  });
});

describe('golden road', () => {
  const start = (patch = {}) => {
    setBattleRandom(() => 0.99);
    useSaveStore.setState({ ...initialSave, character: DEFAULT_CHARACTER, settings: { ...initialSave.settings, showLessons: false }, ...patch });
    st().startGoldenRoad();
  };

  it('has nine tiers of five stages each, ending with the Demon Lord', () => {
    const stages = generateGoldenStages(createGoldenDecks());
    expect(stages).toHaveLength(GOLDEN_STAGE_COUNT);
    expect(stages[4].bossMode).toBe(true);
    expect(stages.at(-1)!.kind).toBe('final');
    expect(goldenTier(GOLDEN_STAGE_COUNT - 1)).toBe(8);
  });

  it('uses the base protagonist only, ignoring levels, equipment, heroes and upgrades', () => {
    start({ player: { level: 40, xp: 0, classPath: ['elementalist'] }, upgrades: { hp: 5, atk: 5, combo: 3, gold: 3 } });
    expect(st().party.map(m => m.id)).toEqual(['player']);
    expect(st().party[0].maxHp).toBe(100);
    expect(st().party[0].atk).toBe(50);
  });

  it('ends on the first mistake and records the best stage, without giving EXP', () => {
    start();
    for (let i = 0; i < 300 && st().stageIdx < 6; i++) { if (st().phase === 'monsterDown') st().nextStage(); else answer(); }
    const combo = st().combo;
    expect(combo).toBeGreaterThan(5); // combo 不會在換區域時重置
    wrong();
    expect(st().phase).toBe('gameOver');
    expect(useSaveStore.getState().goldenBest).toBe(6);
    expect(useSaveStore.getState().player.xp).toBe(0);
  });

  it('a timeout also ends the run (no lenient stages)', () => {
    start();
    st().tick(st().questionLimit + 1);
    expect(st().phase).toBe('gameOver');
  });

  it('perfect runs earn the title and tickets only on the first clear', () => {
    addBank(7, c1 as Parameters<typeof addBank>[1]);
    addBank(8, c2 as Parameters<typeof addBank>[1]);
    let seed = 20261116;
    const rng = vi.spyOn(Math, 'random').mockImplementation(() => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    });
    try {
      start();
    } finally {
      rng.mockRestore();
    }
    const verifiedReadingTiers = new Set<number>();
    let answers = 0;
    for (let i = 0; i < 3000 && st().phase !== 'levelClear'; i++) {
      if (st().phase === 'monsterDown') st().nextStage();
      else {
        const { stageIdx, question, questionLimit } = st();
        const tier = goldenTier(stageIdx);
        if (tier >= 7 && question?.skill === 'reading' && questionLimit > 20_000 && !verifiedReadingTiers.has(tier)) {
          st().tick(2_000);
          st().openLesson();
          st().tick(5_000);
          st().startBattle();
          expect(st().questionLeft).toBe(questionLimit - 2_000);
          verifiedReadingTiers.add(tier);
        }
        answer();
        answers++;
      }
    }
    expect(st().phase).toBe('levelClear');
    expect(useSaveStore.getState().titles).toContain(GOLDEN_TITLE);
    expect(useSaveStore.getState().goldenBest).toBe(GOLDEN_STAGE_COUNT);
    // 平衡檢查：完美通關不該需要太多題
    expect(answers).toBeLessThan(150);
    expect([...verifiedReadingTiers]).toEqual([7, 8]);
    const tickets = initialSave.tickets + GOLDEN_CLEAR_TICKETS + 4; // 4 個里程碑（第 5/15/25/35 關）各 +1 券
    expect(useSaveStore.getState().tickets).toBe(tickets);

    st().startGoldenRoad();
    for (let i = 0; i < 3000 && st().phase !== 'levelClear'; i++) {
      if (st().phase === 'monsterDown') st().nextStage();
      else answer();
    }
    expect(st().phase).toBe('levelClear');
    expect(useSaveStore.getState().tickets).toBe(tickets);
    expect(useSaveStore.getState().titles.filter(title => title === GOLDEN_TITLE)).toHaveLength(1);
  });
});
