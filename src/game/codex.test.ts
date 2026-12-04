import { describe, expect, it } from 'vitest';
import { codexItems } from './codex';
import { addBank, getPool, LEVELS } from './QuestionData';
import a1Bank from './questions/bank/r0.json';
import a1Vocab from './questions/bank/vocab-r0.json';
import type { Question } from './types';
import { addBankVocab, getRegionVocab } from './vocab';

describe('冒險圖鑑（Codex）', () => {
  it('保留菜單價格題，但不把純金額答案當圖鑑卡片', () => {
    addBank(0, a1Bank as { normal: Question[]; boss: Question[] });
    addBankVocab(a1Vocab, 0);
    const pool = getPool(LEVELS[0]);
    expect([...pool.normal, ...pool.boss].some(q => q.options?.some(option => option === q.ans + '. $170.'))).toBe(true);
    const items = codexItems(LEVELS[0], {}, {});
    expect(items.some(item => item.title === '$170.')).toBe(false);
    expect(items.some(item => item.title.toLowerCase() === 'much')).toBe(true);
  });

  it('正確將分區 CEFR 詞庫納入該區域圖鑑，單字數量完整充足', () => {
    // 模擬載入 R4 (B1+ 赤岩峽谷) 詞庫
    const mockR4Vocab = {
      AGENDA: { pos: 'n.', meaning: '議程', example: 'The meeting agenda is ready.', exampleZh: '會議議程準備好了。' },
      POSTPONE: { pos: 'v.', meaning: '延期', example: 'We have to postpone the match.', exampleZh: '我們必須延期比賽。' },
      IMPLEMENT: { pos: 'v.', meaning: '實施；執行', example: 'We will implement the plan.', exampleZh: '我們將實施這項計畫。' },
      LOOK_FORWARD_TO: { pos: 'phr.', meaning: '期待', example: 'I look forward to seeing you.', exampleZh: '我期待見到你。' },
    };

    addBankVocab(mockR4Vocab, 4);
    expect(getRegionVocab(4)).toBeDefined();

    const r4Key = LEVELS[4];
    const items = codexItems(r4Key, {}, {});

    const agendaItem = items.find(it => it.vocabKey === 'AGENDA');
    expect(agendaItem).toBeDefined();
    expect(agendaItem?.title).toBe('agenda');
    expect(agendaItem?.kind).toBe('word');
    expect(agendaItem?.subtitle).toBe('議程');

    const phraseItem = items.find(it => it.vocabKey === 'LOOK_FORWARD_TO');
    expect(phraseItem).toBeDefined();
    expect(phraseItem?.kind).toBe('phrase');
  });

  it('正確累積戰鬥紀錄與解鎖星級', () => {
    addBankVocab({
      FOCUS: { pos: 'v.', meaning: '專注', example: 'Focus on your work.', exampleZh: '專注在你的工作上。' },
    }, 4);

    const r4Key = LEVELS[4];
    const mockCodex = {
      'spell:FOCUS': { correct: 5, wrong: 1 },
      'voice:FOCUS': { correct: 2, wrong: 0 },
    };

    const items = codexItems(r4Key, mockCodex, {});
    const focusItem = items.find(it => it.vocabKey === 'FOCUS');

    expect(focusItem).toBeDefined();
    expect(focusItem?.correct).toBe(7);
    expect(focusItem?.wrong).toBe(1);
    expect(focusItem?.seen).toBe(true);
    expect(focusItem?.stars).toBeGreaterThan(0);
  });

  it('將口說長句與出題提示剝除乾淨，不在圖鑑標題／釋義露出「請唸出」或題目標籤', () => {
    addBank(4, {
      normal: [
        {
          type: 'voice',
          desc: '【職場應對】請唸出向上級提出替代方案的俐落句：「I came up with an alternative solution for the bug.」',
          ans: 'I CAME UP WITH AN ALTERNATIVE SOLUTION FOR THE BUG',
          speak: 'I came up with an alternative solution for the bug.',
          explain: '口說表達「I CAME UP WITH AN ALTERNATIVE SOLUTION FOR THE BUG」(phr.)：【職場應對】請唸出向上級提出替代方案的俐落句：「I came up with an alternative solution for the bug.」。',
        },
      ],
      boss: [
        {
          type: 'voice',
          desc: '請唸出短句：請給我一杯水。',
          ans: 'A GLASS OF WATER PLEASE',
          speak: 'a glass of water please',
          explain: '口說表達「A GLASS OF WATER PLEASE」(phr.)：請唸出短句：請給我一杯水。',
        },
      ],
    });

    const items = codexItems(LEVELS[4], {}, {});
    const workplace = items.find(it => it.title === 'I came up with an alternative solution for the bug.');
    expect(workplace).toBeDefined();
    expect(workplace?.subtitle).toBe('向上級提出替代方案的俐落句');
    expect(workplace?.subtitle).not.toMatch(/請唸出|口說表達|【/);

    const water = items.find(it => it.title === 'A glass of water please');
    expect(water).toBeDefined();
    expect(water?.subtitle).toBe('請給我一杯水。');
    expect(water?.subtitle).not.toMatch(/請唸出|口說表達/);
  });

  it('帶有中文標籤的短文理解或短文題不重複輸出相同例句列', () => {
    addBank(5, {
      normal: [
        {
          type: 'choice',
          desc: '【短文理解】[商店招牌] Breakfast Set: Bread and milk for 50 dollars. Salad and tea for 60 dollars. Q: How much is the salad and tea?',
          options: ['A. 50 dollars', 'B. 60 dollars', 'C. 110 dollars', 'D. Free'],
          ans: 'B',
          explain: '沙拉和茶 60 元。',
        },
      ],
      boss: [
        {
          type: 'choice',
          desc: '【短文】關於 INTERVIEW 的短文閱讀',
          speak: 'She felt nervous before the interview.',
          options: ['A. 緊張的', 'B. 開心的', 'C. 飢餓的', 'D. 疲倦的'],
          ans: 'A',
          explain: '面試前她感到緊張。',
        },
      ],
    });

    const items = codexItems(LEVELS[5], {}, {});
    for (const item of items) {
      const lines = item.example.split('\n').map(s => s.trim().toLowerCase()).filter(Boolean);
      expect(new Set(lines).size).toBe(lines.length);
    }
    const shop = items.find(it => it.title === '60 dollars');
    expect(shop?.example).toBe('[商店招牌] Breakfast Set: Bread and milk for 50 dollars. Salad and tea for 60 dollars. Q: How much is the salad and tea?');
    const interview = items.find(it => it.title.includes('interview'));
    expect(interview?.example).toBe('She felt nervous before the interview.\n關於 INTERVIEW 的短文閱讀');
  });
});
