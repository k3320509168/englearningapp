// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  LEARNING_EVIDENCE_KEY, MAX_LEARNING_EVIDENCE, appendLearningEvidenceList, clearLearningEvidence,
  evidenceContextFor, readLearningEvidence, recordLearningEvidence, sanitizeLearningEvidence,
} from './learningEvidence';
import type { LearningEvidence } from './learningEvidence';
import { SAVE_VERSION, initialSave, migrateSave, useSaveStore } from '../store/saveStore';
import { exportSaveCode, parseSaveCode } from '../cloud/cloudSave';
const sample = (id: number): LearningEvidence => ({
  attemptId: `run:${id}`, runId: 'run', itemId: 'item', at: id, task: 'fixed-answer', skill: 'speaking',
  mode: 'typed', outcome: 'correct', source: 'quiz', voiceFallback: true,
  modelAudioRequested: true, listeningPlaysRequested: 0, slowAudioRequested: false, context: 'unknown',
});
beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());
it('限定300筆、同一attempt僅寫一次，不會把固定作答升格為自由產出或CEFR', () => {
  for (let i = 0; i < 305; i++) expect(recordLearningEvidence(sample(i))).toBe(true);
  expect(recordLearningEvidence(sample(304))).toBe(false);
  const entries = readLearningEvidence().entries;
  expect(entries).toHaveLength(MAX_LEARNING_EVIDENCE);
  expect(entries[0].at).toBe(5);
  expect(entries.every(e => e.task === 'fixed-answer' && e.context === 'unknown')).toBe(true);
});
it('舊版、較新版、損壞資料不補造或升格歷史證據', () => {
  for (const data of ['broken', JSON.stringify({ version: 0, entries: [sample(1)] }), JSON.stringify({ version: 2, entries: [sample(1)] })]) {
    localStorage.setItem(LEARNING_EVIDENCE_KEY, data);
    expect(readLearningEvidence().entries).toEqual([]);
  }
  localStorage.setItem(LEARNING_EVIDENCE_KEY, JSON.stringify({ version: 1, entries: [null, { ...sample(1), mode: 'skipped', outcome: 'correct' }, sample(2)] }));
  expect(readLearningEvidence().entries).toEqual([sample(2)]);
});
it('不儲存意外夾帶的逐字稿或姓名欄位，並提供本機清除入口', () => {
  recordLearningEvidence({ ...sample(1), transcript: 'private words', name: 'private name' } as LearningEvidence);
  expect(localStorage.getItem(LEARNING_EVIDENCE_KEY)).not.toContain('private');
  clearLearningEvidence();
  expect(readLearningEvidence().entries).toEqual([]);
});
it('儲存被停用不阻止遊戲作答', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  expect(recordLearningEvidence(sample(1))).toBe(false);
  expect(() => clearLearningEvidence()).not.toThrow();
});
it('對照已審查情境輸出 objective/family/context，未審查題保持 unknown', () => {
  expect(evidenceContextFor({
    type: 'choice', skill: 'reading',
    desc: '【職場文法】David ___ an engineer at a tech company in Taipei.',
    options: ['A. is', 'B. am'], ans: 'A',
  })).toEqual({ context: 'work', objective: 'g:be_verb', family: 'occupation' });
  expect(evidenceContextFor({
    type: 'choice', skill: 'reading', desc: 'Unreviewed question stem', options: ['A. one', 'B. two'], ans: 'A',
  })).toEqual({ context: 'unknown' });
});
it('v28 存檔遷移與匯入匯出保留經清理的學習證據，舊版不從戰績補造', () => {
  const reviewed: LearningEvidence = { ...sample(9), context: 'work', objective: 'g:be_verb', family: 'occupation' };
  const dirty = { ...reviewed, transcript: 'leaky words', name: 'Student Name' };
  const badSkipped = { ...sample(10), mode: 'skipped', outcome: 'correct' };
  expect(sanitizeLearningEvidence([dirty, dirty, badSkipped])).toEqual([reviewed]);

  let list: LearningEvidence[] = [];
  for (let i = 0; i < 305; i++) list = appendLearningEvidenceList(list, sample(i));
  expect(list).toHaveLength(MAX_LEARNING_EVIDENCE);

  // 舊版存檔即使有圖鑑/知識紀錄，也不補造學習證據
  const legacy = migrateSave({
    ...initialSave,
    codex: { k1: { question: { type: 'choice', desc: 'Old', options: ['A. a', 'B. b'], ans: 'A' }, correct: 10, wrong: 0, firstSeenAt: 1, lastSeenAt: 2 } },
    knowledge: { k1: { wins: [1, 2], dueAt: 3 } },
  }, 27);
  expect(legacy.learningEvidence).toEqual([]);

  // 主存檔可攜：匯出再解析後能經 migrateSave 保留學習證據且不外洩額外欄位
  useSaveStore.setState({ ...structuredClone(initialSave), learningEvidence: [reviewed] });
  const parsed = parseSaveCode(exportSaveCode());
  expect(parsed?.version).toBe(SAVE_VERSION);
  const restored = migrateSave(parsed!.state, parsed!.version);
  expect(restored.learningEvidence).toEqual([reviewed]);
});
