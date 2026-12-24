import { describe, expect, it } from 'vitest';
import { GATE_LEVEL, GATE_QUESTIONS, PLACEMENT_PER_LEVEL, SKIPPABLE_REGIONS, canChallengeGate, checkQuizAnswer, gateQuestions, placementQuestions } from './placement';
import { REGIONS, regionStageCount } from './regions';
import { clearStoryId, regionStoryId } from './story';
import { SAVE_VERSION, initialSave, migrateSave, useSaveStore } from '../store/saveStore';

describe('跳級：守門試煉與程度測驗', () => {
  it('守門試煉需要等級門檻，最後一個區域不能跳過', () => {
    expect(canChallengeGate(0, GATE_LEVEL[0] - 1)).toBe(false);
    expect(canChallengeGate(0, GATE_LEVEL[0])).toBe(true);
    expect(canChallengeGate(SKIPPABLE_REGIONS, 60)).toBe(false);
  });

  it('出題數正確，而且不會出需要麥克風的題目', () => {
    for (let r = 0; r < SKIPPABLE_REGIONS; r++) {
      const g = gateQuestions(r);
      expect(g).toHaveLength(GATE_QUESTIONS);
      expect(g.every(q => q.type !== 'voice')).toBe(true);
      expect(placementQuestions(r)).toHaveLength(PLACEMENT_PER_LEVEL);
    }
  });

  it('填空可以只填空格，也可以打完整個字', () => {
    const q = { type: 'fill', desc: '填空題：H _ U S E (房子)', ans: 'O', speak: 'house' };
    expect(checkQuizAnswer(q, 'o')).toBe(true);
    expect(checkQuizAnswer(q, 'House')).toBe(true);
    expect(checkQuizAnswer(q, 'a')).toBe(false);
    expect(checkQuizAnswer({ type: 'choice', desc: '', ans: 'B', options: [] }, 'B')).toBe(true);
  });

  it('跳級只開地圖，保留補打區域的劇情與首通', () => {
    useSaveStore.setState({ ...initialSave });
    useSaveStore.getState().skipRegions(2);
    const s = useSaveStore.getState();
    expect(s.unlockedIndex).toBe(2);
    expect(s.player.level).toBe(1);
    expect(s.bestStage[REGIONS[1].id]).toBe(regionStageCount(1) - 1);
    expect(s.storySeen).toEqual([]);
    expect(s.bossDown).toEqual([]);
    expect(s.firstClearXpClaimed).toEqual({});
    expect(s.mapStars).toEqual({});
    expect(s.claimStoryReward(clearStoryId(0))).toBeNull();
    useSaveStore.getState().skipRegions(1); // 不會倒退
    expect(useSaveStore.getState().unlockedIndex).toBe(2);
  });
});

it('舊跳級存檔只收回未擊倒魔王的通關劇情，保留曾領取的獎勵', () => {
  const seen = [regionStoryId(0), clearStoryId(0), regionStoryId(1), clearStoryId(1)];
  const current = migrateSave({
    ...initialSave, unlockedIndex: 2, bossDown: [1], storySeen: seen,
    storyRewardClaimed: [clearStoryId(0)], tickets: 42,
  }, SAVE_VERSION);
  expect(current.storySeen).toEqual([regionStoryId(0), regionStoryId(1), clearStoryId(1)]);
  expect(current.storyRewardClaimed).toEqual([clearStoryId(0)]);
  expect(current.tickets).toBe(42);
  useSaveStore.setState(current);
  const store = useSaveStore.getState();
  store.markStorySeen(clearStoryId(2));
  expect(store.claimStoryReward(clearStoryId(2))).toBeNull();
  expect(store.claimStoryReward(clearStoryId(1))).toEqual({ rewardType: 'ticket', amount: 1 });
  store.defeatRegionBoss(0);
  expect(store.claimStoryReward(clearStoryId(0))).toBeNull();
  expect(useSaveStore.getState().tickets).toBe(43);
  const beforeBossFlags = migrateSave({ ...initialSave, unlockedIndex: 1, storySeen: [clearStoryId(0)] }, 16);
  expect(beforeBossFlags.bossDown).toContain(0);
  expect(beforeBossFlags.storySeen).toContain(clearStoryId(0));
});

describe('程度測驗的上限', () => {
  it('最遠建議從熔岩魔域開始', async () => {
    const { PLACEMENT_MAX_START } = await import('./placement');
    expect(REGIONS[PLACEMENT_MAX_START].name).toBe('熔岩魔域');
  });
});

describe('測驗的同義寫法（M4）', () => {
  it('程度測驗、守門試煉和戰鬥用同一套判定', () => {
    const q = { type: 'spell', desc: '請拼出：謝謝', ans: 'THANK', spellAccept: ['THANKS'] };
    expect(checkQuizAnswer(q, 'thanks')).toBe(true);
    expect(checkQuizAnswer({ type: 'spell', desc: '請拼出：開始', ans: 'START' }, 'star')).toBe(false);
  });
});


it('正式重測保留既有試煉、回顧和前線，並可由 v27 存檔復原', () => {
  const placement = { level: 7, region: 6, at: 1, verified: true, verifiedAt: 2, speakingVerified: true,
    confidence: 'ok' as const, weak: [], lastReviewAt: 3, reviewPassed: true, placementQuestionKeys: ['old'] };
  const diagnostic = { level: 0, at: 4, speakingVerified: false, confidence: 'low' as const, weak: [], questionKeys: ['new'] };
  useSaveStore.setState({ ...initialSave, placement, unlockedIndex: 6 });
  useSaveStore.getState().recordPlacementDiagnostic(diagnostic);
  const saved = useSaveStore.persist.getOptions().partialize!(useSaveStore.getState());
  const restored = migrateSave(JSON.parse(JSON.stringify(saved)), SAVE_VERSION);
  expect(restored).toMatchObject({
    unlockedIndex: 6, placement: { ...placement, placementQuestionKeys: ['old', 'new'] }, lastPlacementTest: diagnostic,
  });
  expect(migrateSave({ placement }, 26).lastPlacementTest).toBeNull();
});

it('程度測驗跳級 C1 熔岩魔域（雙人無裝）全對可過 1-1～1-8，但半對半錯仍會戰敗', async () => {
  const { useBattleStore, placementFloor, placementGaugeMult } = await import('../store/battleStore');
  const { LEVELS } = await import('./QuestionData');
  const { DEFAULT_CHARACTER } = await import('./character');
  const { voiceFallback } = await import('./battle');
  const placement = { level: 7, region: 7, at: 1, verified: false, speakingVerified: false, confidence: 'ok' as const, weak: [], placementQuestionKeys: [] };
  // 1) 全對 8s/題（逐步 tick 50ms，貼近真實計時）：從 1-1 一路打通 1-8 不可陣亡
  useSaveStore.setState({ ...structuredClone(initialSave), character: DEFAULT_CHARACTER, unlockedIndex: 7, placement, heroes: ['knight'], party: ['player', 'knight'], settings: { ...initialSave.settings, showLessons: false } });
  expect(placementFloor(7)).toBeGreaterThan(0);
  expect(placementGaugeMult(7)).toBeLessThan(1);
  const bt = useBattleStore;
  bt.getState().startLevel(LEVELS[7], voiceFallback, 0);
  for (let stage = 0; stage < 8; stage++) {
    let guard = 0;
    while (guard++ < 80) {
      const s = bt.getState();
      if (s.phase === 'monsterDown' || s.phase === 'summary' || s.phase === 'levelClear') break;
      expect(s.phase, `stage ${stage + 1} 應存活`).not.toBe('gameOver');
      if (s.phase === 'answering' && s.question) {
        for (let t = 0; t < 160; t++) {
          if (bt.getState().phase !== 'answering') break;
          bt.getState().tick(50);
        }
        if (bt.getState().phase === 'answering') {
          const q = bt.getState().question!;
          if (q.type === 'choice') bt.getState().chooseOption(q.ans);
          else { for (const ch of q.ans) bt.getState().inputLetter(ch); bt.getState().submitTyped(); }
        }
      } else if (s.phase === 'feedback') {
        bt.getState().continueAfterFeedback();
      } else break;
    }
    expect(['monsterDown', 'summary', 'levelClear']).toContain(bt.getState().phase);
    if (stage < 7) bt.getState().nextStage();
  }
  // 2) 答錯一半：仍應明確掉血／可陣亡（保護不是無敵）
  useSaveStore.setState({ ...structuredClone(initialSave), character: DEFAULT_CHARACTER, unlockedIndex: 7, placement, heroes: ['knight'], party: ['player', 'knight'], settings: { ...initialSave.settings, showLessons: false } });
  bt.getState().startLevel(LEVELS[7], voiceFallback, 0);
  let i = 0;
  let maxLost = 0;
  while (i++ < 25) {
    const s = bt.getState();
    if (s.phase === 'gameOver') break;
    if (s.phase === 'monsterDown' || s.phase === 'summary') { bt.getState().nextStage(); continue; }
    if (s.phase === 'feedback') { bt.getState().continueAfterFeedback(); continue; }
    if (s.phase === 'answering' && s.question) {
      const q = s.question;
      const right = i % 2 === 0;
      if (q.type === 'choice') bt.getState().chooseOption(right ? q.ans : (['A', 'B', 'C', 'D'].find(x => x !== q.ans) ?? 'A'));
      else { for (const ch of (right ? q.ans : 'ZZZZZZ')) bt.getState().inputLetter(ch); bt.getState().submitTyped(); }
      maxLost = Math.max(maxLost, bt.getState().playerMaxHp - bt.getState().playerHp);
    }
  }
  expect(maxLost).toBeGreaterThan(0);
});

it('程度測驗跳級 B2 極光雪嶺（雙人無裝）全對可過 1-1～1-8', async () => {
  const { useBattleStore, placementFloor, placementGaugeMult } = await import('../store/battleStore');
  const { LEVELS } = await import('./QuestionData');
  const { DEFAULT_CHARACTER } = await import('./character');
  const { voiceFallback } = await import('./battle');
  const placement = { level: 5, region: 5, at: 1, verified: false, speakingVerified: false, confidence: 'ok' as const, weak: [], placementQuestionKeys: [] };
  useSaveStore.setState({ ...structuredClone(initialSave), character: DEFAULT_CHARACTER, unlockedIndex: 5, placement, heroes: ['knight'], party: ['player', 'knight'], settings: { ...initialSave.settings, showLessons: false } });
  expect(placementFloor(5)).toBeGreaterThan(0);
  expect(placementGaugeMult(5)).toBeLessThan(1);
  const bt = useBattleStore;
  bt.getState().startLevel(LEVELS[5], voiceFallback, 0);
  for (let stage = 0; stage < 8; stage++) {
    let guard = 0;
    while (guard++ < 80) {
      const s = bt.getState();
      if (s.phase === 'monsterDown' || s.phase === 'summary' || s.phase === 'levelClear') break;
      expect(s.phase, `B2 stage ${stage + 1} 應存活`).not.toBe('gameOver');
      if (s.phase === 'answering' && s.question) {
        for (let t = 0; t < 120; t++) {
          if (bt.getState().phase !== 'answering') break;
          bt.getState().tick(50);
        }
        if (bt.getState().phase === 'answering') {
          const q = bt.getState().question!;
          if (q.type === 'choice') bt.getState().chooseOption(q.ans);
          else { for (const ch of q.ans) bt.getState().inputLetter(ch); bt.getState().submitTyped(); }
        }
      } else if (s.phase === 'feedback') {
        bt.getState().continueAfterFeedback();
      } else break;
    }
    expect(['monsterDown', 'summary', 'levelClear']).toContain(bt.getState().phase);
    if (stage < 7) bt.getState().nextStage();
  }
});
