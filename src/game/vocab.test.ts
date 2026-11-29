import { describe, expect, it, vi } from 'vitest';
import { vocabSenses } from './vocab';

describe('單字學習：詞性與例句', () => {
  const base = { pos: 'v.', meaning: '跑', example: 'I run every day.', exampleZh: '我每天跑步。' };

  it('沒有完整資料時用主要意思與例句', () => {
    expect(vocabSenses(base)).toEqual([{ pos: 'v.', meaning: '跑', examples: [{ en: 'I run every day.', zh: '我每天跑步。' }] }]);
  });

  it('主要詞性排第一個，而且包含主要例句；不改動原本的資料', () => {
    const senses = [
      { pos: 'n.', meaning: '跑步', examples: [{ en: 'Let us go for a run.', zh: '我們去跑步吧。' }] },
      { pos: 'v.', meaning: '跑；經營', examples: [{ en: 'She runs a shop.', zh: '她經營一家店。' }] },
    ];
    const out = vocabSenses({ ...base, senses });
    expect(out.map(s => s.pos)).toEqual(['v.', 'n.']);
    expect(out[0].examples.map(e => e.en)).toEqual(['I run every day.', 'She runs a shop.']);
    expect(senses[1].examples).toHaveLength(1);
  });
});

describe('詞庫載入順序保護', () => {
  it('無論 generated-vocab 與分區詞庫誰先載入，精選分區詞條皆優先保留', async () => {
    const genEntry = { display: 'test', pos: 'n.', meaning: '全域舊釋義', example: 'Gen.', exampleZh: '全域' };
    const bankEntry = { display: 'test', pos: 'n.', meaning: '精選分區釋義', example: 'Bank.', exampleZh: '分區' };

    // 情境 A：先載入 generated-vocab，再載入 addBankVocab
    vi.resetModules();
    vi.doMock('./questions/generated-vocab.json', () => ({ default: { TEST_PRIORITY: genEntry } }));
    const modA = await import('./vocab');
    await modA.loadGeneratedVocab();
    expect(modA.VOCAB.TEST_PRIORITY?.meaning).toBe('全域舊釋義');
    modA.addBankVocab({ TEST_PRIORITY: bankEntry }, 0);
    expect(modA.VOCAB.TEST_PRIORITY?.meaning).toBe('精選分區釋義');

    // 情境 B：先載入 addBankVocab，再載入 generated-vocab
    vi.resetModules();
    vi.doMock('./questions/generated-vocab.json', () => ({ default: { TEST_PRIORITY: genEntry } }));
    const modB = await import('./vocab');
    modB.addBankVocab({ TEST_PRIORITY: bankEntry }, 0);
    await modB.loadGeneratedVocab();
    expect(modB.VOCAB.TEST_PRIORITY?.meaning).toBe('精選分區釋義');
    vi.doUnmock('./questions/generated-vocab.json');
  });
});
