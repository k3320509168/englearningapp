import { afterEach, expect, it } from 'vitest';
import { questionKey } from '../game/battle';
import type { Question } from '../game/types';
import { DEFAULT_CHARACTER } from '../game/character';
import { addBank, LEVELS } from '../game/QuestionData';
import r0 from '../game/questions/bank/r0.json';
import r7 from '../game/questions/bank/r7.json';
import type { BankFile } from '../game/questions/bank';
import { crossContextStats, preferReviewContext, REVIEW_CONTEXTS } from '../game/reviewContexts';
import { setBattleRandom, useBattleStore } from './battleStore';
import { initialSave, useSaveStore } from './saveStore';

const tagged = REVIEW_CONTEXTS.filter(entry => entry.objective === 'g:be_verb').map(entry => (r0 as BankFile).normal.find(q => questionKey(q) === entry.key)!);
const [work, school, home] = tagged;
const history = (correct: number, wrong = 0) => ({ correct, wrong });
afterEach(() => setBattleRandom(() => 0.99));

it('優先換情境，答錯過的題也算已見', () => {
  expect(preferReviewContext('g:be_verb', tagged, {
    [questionKey(work)]: history(1),
    [questionKey(school)]: history(0, 1),
  })).toEqual([home]);
});

it('沒有已答對的情境或關卡的可用題已看過時，保留既有抽題池', () => {
  expect(preferReviewContext('g:be_verb', tagged, { [questionKey(work)]: history(0, 1) })).toBe(tagged);
  const allowed = [work];
  expect(preferReviewContext('g:be_verb', allowed, { [questionKey(work)]: history(1) })).toBe(allowed);
});

it('主線作答後，到期複習實際抽到另一個正式情境', () => {
  addBank(0, { normal: tagged, boss: [] });
  const battle = () => useBattleStore.getState();
  setBattleRandom(() => 0.99);
  useSaveStore.setState({
    ...structuredClone(initialSave),
    character: DEFAULT_CHARACTER,
    codex: { [questionKey(work)]: { question: work, ...history(1), firstSeenAt: 0 } },
    knowledge: { 'g:be_verb': { wins: [0], dueAt: 0 } },
    settings: { ...initialSave.settings, showLessons: false },
    hintsSeen: ['boss', 'skill'],
  });
  // 用一般關卡，避開首領優先題型和新手抽題限制。
  battle().startLevel(LEVELS[0], undefined, 5);
  const starter = { type: 'choice', desc: 'Which word means 貓?', ans: 'A', options: ['A. cat', 'B. dog'] };
  useBattleStore.setState({ monsterHp: 1e9, monsterMaxHp: 1e9, question: starter, original: starter });
  setBattleRandom(() => 0);
  battle().chooseOption('A');
  expect([questionKey(school), questionKey(home)]).toContain(questionKey(battle().original!));
});

it('C1 正式題考點到期後，從稽核場景移到分配或訂位場景', () => {
  const objective = 'g:restricted_inversion';
  const candidates = REVIEW_CONTEXTS.filter(entry => entry.objective === objective)
    .map(entry => (r7 as BankFile).normal.find(q => questionKey(q) === entry.key)!);
  const [audit, allocation, booking] = candidates;
  addBank(7, { normal: candidates, boss: [] });
  const battle = () => useBattleStore.getState();
  setBattleRandom(() => 0.99);
  useSaveStore.setState({
    ...structuredClone(initialSave), unlockedIndex: 7, character: DEFAULT_CHARACTER,
    codex: { [questionKey(audit)]: { question: audit, ...history(1), firstSeenAt: 0 } },
    knowledge: { [objective]: { wins: [0], dueAt: 0 } },
    settings: { ...initialSave.settings, showLessons: false },
    hintsSeen: ['boss', 'skill'],
  });
  battle().startLevel(LEVELS[7], undefined, 5);
  const starter = { type: 'choice', desc: 'Which word means 貓?', ans: 'A', options: ['A. cat', 'B. dog'] };
  useBattleStore.setState({ monsterHp: 1e9, monsterMaxHp: 1e9, question: starter, original: starter });
  setBattleRandom(() => 0);
  battle().chooseOption('A');
  expect([questionKey(allocation), questionKey(booking)]).toContain(questionKey(battle().original!));
});

it('LE-04：同題重刷不假報遷移；全數看過或無變式考點正常降級回既有抽題且不卡住主線', () => {
  expect(crossContextStats({ [questionKey(work)]: history(10) })).toEqual({ trackedObjectives: 1, shiftedObjectives: 0 });
  expect(crossContextStats({
    [questionKey(work)]: history(1),
    [questionKey(school)]: history(1),
  })).toEqual({ trackedObjectives: 1, shiftedObjectives: 1 });

  // 所有情境都已見過時：降級回原候選清單
  const allSeen = preferReviewContext('g:be_verb', tagged, {
    [questionKey(work)]: history(1),
    [questionKey(school)]: history(1),
    [questionKey(home)]: history(1),
  });
  expect(allSeen).toBe(tagged);

  // 未列入 REVIEW_CONTEXTS 的一般知識點到期時，主線戰鬥正常出題不卡關
  const plain: Question = { type: 'choice', desc: 'Which word means 鋯石?', ans: 'A', options: ['A. zirconium', 'B. diamond'], speak: 'zirconium' };
  addBank(0, { normal: [plain], boss: [] });
  useSaveStore.setState({
    ...structuredClone(initialSave),
    character: DEFAULT_CHARACTER,
    codex: { [questionKey(plain)]: { question: plain, ...history(1), firstSeenAt: 0 } },
    knowledge: { 'w:zirconium': { wins: [0], dueAt: 0 } },
    settings: { ...initialSave.settings, showLessons: false },
    hintsSeen: ['boss', 'skill'],
  });
  const battle = () => useBattleStore.getState();
  setBattleRandom(() => 0.99);
  battle().startLevel(LEVELS[0], undefined, 5);
  useBattleStore.setState({ monsterHp: 1e9, monsterMaxHp: 1e9, question: plain, original: plain });
  setBattleRandom(() => 0);
  const starter: Question = { type: 'choice', desc: 'Which word means 火?', ans: 'A', options: ['A. fire', 'B. water'] };
  useBattleStore.setState({ question: starter, original: starter });
  battle().chooseOption('A');
  expect(questionKey(battle().original!)).toBe(questionKey(plain));
});
