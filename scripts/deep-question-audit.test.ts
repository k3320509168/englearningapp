import { describe, expect, it } from 'vitest';
import { auditQuestion, auditVocabEntry } from './deep-question-audit';
import type { Question, VocabEntry } from '../src/game/types';

describe('deep-question-audit rules', () => {
  const baseChoice: Question = {
    type: 'choice',
    skill: 'reading',
    desc: 'Pick the best option.',
    options: ['A. Alpha', 'B. Beta', 'C. Gamma', 'D. Delta'],
    ans: 'A',
    explain: '說明清楚且不含任何矛盾。',
  };

  it('catches duplicate English words even when preceded by an allowlisted pair', () => {
    const q: Question = {
      ...baseChoice,
      desc: 'He said had had, and then saw the the cat.',
    };
    const errs = auditQuestion(q, 'case-dup');
    expect(errs.some(e => e.includes('重複英文單字') && e.includes('the the'))).toBe(true);
  });

  it('catches double Chinese punctuation even when ASCII ellipsis appears earlier', () => {
    const q: Question = {
      ...baseChoice,
      explain: '前面...，結尾有錯誤。。',
    };
    const errs = auditQuestion(q, 'case-punct');
    expect(errs.some(e => e.includes('重複中文標點'))).toBe(true);
  });

  it('allows legitimate technical/conjunction slashes and short symbols, while flagging asymmetric gloss tells', () => {
    const allowedSlash: Question = {
      ...baseChoice,
      options: ['A. Read and/or write clearly', 'B. Skip the form', 'C. Close the office', 'D. Delay the trip'],
    };
    expect(auditQuestion(allowedSlash, 'case-andor')).toEqual([]);

    const allowedParen: Question = {
      ...baseChoice,
      options: ['A. Both plus (+) and cross (x) modes', 'B. Scalar modes', 'C. Acoustic waves', 'D. Radio waves'],
    };
    expect(auditQuestion(allowedParen, 'case-symbol')).toEqual([]);

    const badSlash: Question = {
      ...baseChoice,
      options: ['A. 辦理登記／入住', 'B. 結帳退房', 'C. 登機起飛', 'D. 詢問價格'],
    };
    expect(auditQuestion(badSlash, 'case-slash').some(e => e.includes('斜線提示破綻'))).toBe(true);

    const badParen: Question = {
      ...baseChoice,
      options: ['A. 當地設施被授權處理（丟棄）貨物', 'B. 當地設施拒絕收貨', 'C. 貨物被重新出售', 'D. 貨物保存在倉庫'],
    };
    expect(auditQuestion(badParen, 'case-paren').some(e => e.includes('括號註解破綻'))).toBe(true);
  });

  it('catches LLM CoT leaks and mismatched explain answer letters', () => {
    const badLeak: Question = {
      ...baseChoice,
      explain: '選項 C 正確，Wait, I need to fix this。',
    };
    const errs = auditQuestion(badLeak, 'case-leak');
    expect(errs.some(e => e.includes('AI 草稿註記外洩'))).toBe(true);
    expect(errs.some(e => e.includes('explain 宣稱答案為 C'))).toBe(true);
  });

  it('allows omitted explain only when requireExplain is false while still requiring it for choice questions', () => {
    const diagVoice: Question = { type: 'voice', desc: '請唸出單字：家人', ans: 'FAMILY', speak: 'family' };
    expect(auditQuestion(diagVoice, 'diag-ok', { requireExplain: diagVoice.type === 'choice' })).toEqual([]);
    expect(auditQuestion({ ...diagVoice, desc: '請唸出：family family' }, 'diag-dup', { requireExplain: diagVoice.type === 'choice' })
      .some(e => e.includes('重複英文單字'))).toBe(true);

    const diagMissingChoiceExplain: Question = { ...baseChoice, explain: '' };
    expect(
      auditQuestion(diagMissingChoiceExplain, 'diag-choice-no-explain', { requireExplain: diagMissingChoiceExplain.type === 'choice' })
        .some(e => e.includes('缺少 explain 解析')),
    ).toBe(true);
  });

  it('catches template examples, prompt-leaked examples, and question meanings in vocab entries', () => {
    const clean: VocabEntry = {
      pos: 'num.',
      meaning: '數字 2；兩個',
      example: 'She has two brothers.',
      exampleZh: '她有兩個哥哥。',
    };
    expect(auditVocabEntry('TWO', clean, 'vocab-clean')).toEqual([]);

    const tpl: VocabEntry = {
      ...clean,
      meaning: '數字 2 的英文是什麼？',
      example: 'The phrase "two" is frequently used in practical English communication.',
    };
    const errs = auditVocabEntry('TWO', tpl, 'vocab-tpl');
    expect(errs.some(e => e.includes('機械範本'))).toBe(true);
    expect(errs.some(e => e.includes('問句而非釋義'))).toBe(true);

    const promptLeak: VocabEntry = {
      ...clean,
      meaning: '此題測試短文理解',
      example: '🎧 聽到這句話，最適合的回應是？',
    };
    const leakErrs = auditVocabEntry('DRIVE', promptLeak, 'vocab-leak');
    expect(leakErrs.some(e => e.includes('機械範本'))).toBe(true);
    expect(leakErrs.some(e => e.includes('題庫註記'))).toBe(true);

    const readingLeak: VocabEntry = {
      ...clean,
      meaning: '有 than 用比較級',
      example: '關於 INTERVIEW 的短文閱讀',
    };
    const readingErrs = auditVocabEntry('R7PREREQUISITE', readingLeak, 'vocab-extra');
    expect(readingErrs.some(e => e.includes('異常分區前綴粘連'))).toBe(true);
    expect(readingErrs.some(e => e.includes('題庫註記'))).toBe(true);
    expect(readingErrs.some(e => e.includes('機械範本'))).toBe(true);

    const rawNoteErrs = auditVocabEntry('TEST_NOTE', { ...clean, meaning: '原句' }, 'vocab-note');
    expect(rawNoteErrs.some(e => e.includes('題庫註記'))).toBe(true);
    expect(auditVocabEntry('R7:PREREQUISITE', clean, 'vocab-colon-ok')).toEqual([]);

    expect(auditVocabEntry('GERUND', { ...clean, meaning: '動名詞' }, 'vocab-gerund')).toEqual([]);
    expect(auditVocabEntry('COMPARATIVE', { ...clean, meaning: '比較級' }, 'vocab-comp')).toEqual([]);
    expect(auditVocabEntry('PASSIVE_VOICE', { ...clean, meaning: '被動語態' }, 'vocab-passive')).toEqual([]);
    expect(auditVocabEntry('LIVE', { ...clean, meaning: '不定詞' }, 'vocab-live-leak').some(e => e.includes('題庫註記'))).toBe(true);
    expect(auditVocabEntry('HAS_ANNOUNCED', { ...clean, meaning: '被動語態' }, 'vocab-has-leak').some(e => e.includes('題庫註記'))).toBe(true);
  });
});
