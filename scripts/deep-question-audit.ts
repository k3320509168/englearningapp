import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Question, VocabEntry } from '../src/game/types';

// 補充正式區域題庫的結構與靜態品質規則。語意、答案合理性與分級由內容審核處理。

const TEMPLATE_VOCAB_EX_RE = /frequently used in practical English|commonly used in everyday English|important expression in English|useful English (?:word|phrase|expression)|This example demonstrates|focus on the usage of|is a useful word|in daily communication|^The word is |🎧|空格中應填入|最適合的回應是|關於\s+[A-Z]+\s+的短文閱讀|閱讀「[^」]+」後/i;
const CJK_LEAD_EX_RE = /^[\u4e00-\u9fff「『（【]/;
const QUESTION_VOCAB_MEANING_RE = /[?？]|是什麼|怎麼說|怎麼拼|如何表達|什麼意思/;
const QUIZ_META_VOCAB_MEANING_RE = /此題測試|測試.*理解|空格中|最適合的回應|聽力原文|繁體中文解說|^選\s*[A-D]$|^(?:的|引|被|有|示|標|稱|真|球|出|單數|主動|被動|原句|唯一正確選項)$|(?:有\s*than|than\s*提示|the\s*[+＋]|the\s*提示|合乎文法的選項|正確選項|最佳回應|一個假設語氣|開頭，\d+\s*個字母)/;
const PURE_GRAMMAR_TERM_MAP: ReadonlyArray<[string, ReadonlySet<string>]> = [
  ['不定詞', new Set(['INFINITIVE', 'INFINITIVES', 'TO_INFINITIVE'])],
  ['動名詞', new Set(['GERUND', 'GERUNDS'])],
  ['比較級', new Set(['COMPARATIVE', 'COMPARATIVES', 'COMPARATIVE_DEGREE'])],
  ['最高級', new Set(['SUPERLATIVE', 'SUPERLATIVES', 'SUPERLATIVE_DEGREE'])],
  ['被動語態', new Set(['PASSIVE', 'PASSIVE_VOICE'])],
  ['現在完成式', new Set(['PRESENT_PERFECT', 'PRESENT_PERFECT_TENSE'])],
  ['過去完成式', new Set(['PAST_PERFECT', 'PAST_PERFECT_TENSE'])],
  ['未來完成式', new Set(['FUTURE_PERFECT', 'FUTURE_PERFECT_TENSE'])],
  ['現在進行式', new Set(['PRESENT_CONTINUOUS', 'PRESENT_PROGRESSIVE'])],
  ['過去進行式', new Set(['PAST_CONTINUOUS', 'PAST_PROGRESSIVE'])],
  ['關係代名詞', new Set(['RELATIVE_PRONOUN', 'RELATIVE_PRONOUNS'])],
  ['假設語氣', new Set(['SUBJUNCTIVE', 'SUBJUNCTIVE_MOOD', 'CONDITIONAL'])],
];
const PURE_GRAMMAR_TERM_BY_MEANING = new Map<string, ReadonlySet<string>>(PURE_GRAMMAR_TERM_MAP);
const BROKEN_REGION_PREFIX_KEY_RE = /^R[0-8][A-Z_]/;

const META_LEAK_RE = /\bWait\s*,|\b(?:incorrect based on|loop pattern|assign ans|must be chosen|Oops)\b|選項調整|為符合順序|此處答案為|FIXME|TODO/i;
const DUP_WORD_RE = /\b([A-Za-z]{2,})\s+\1\b/gi;
const ALLOWED_DUP_WORDS = new Set(['had', 'that', 'zero', 'can']);
const DOUBLE_CJK_PUNCT_RE = /。。|，，|：：/g;
const EXPLAIN_CLAIM_RES = [
  /(?:正確答案|答案)(?:為|是)?\s*[（(]?([A-D])(?![A-Za-z0-9])[）)]?/g,
  /(?:故選|因此選|所以選|應選)\s*[（(]?([A-D])(?![A-Za-z0-9])[）)]?/g,
  /選項\s*[（(]?([A-D])[）)]?(?=\s*(?:「[^」]*」\s*(?:最符合|最合理|最適合)|（[^）]*）\s*(?:完全相符|最符合|最合理|最適合)|為?正確|為正解|才是))/g,
];
const EXPLANATORY_PAREN_RE = /\([^)]{4,}\)|（[^）]{2,}）/;
const ALLOWED_SLASH_RE = /\b(?:a\/M|power\/knowledge|and\/or|either\/or)\b/gi;

function hasDisallowedSlashTell(corr: string, others: string[]): boolean {
  if (!/[／/]/.test(corr) || others.some(o => /[／/]/.test(o))) return false;
  const cleaned = corr.replace(ALLOWED_SLASH_RE, '');
  return /[／/]/.test(cleaned);
}

export interface AuditOptions {
  seenKeys?: Set<string>;
  requireExplain?: boolean;
}

export function auditQuestion(q: Question, loc: string, options: AuditOptions = {}): string[] {
  const { seenKeys, requireExplain = true } = options;
  const errors: string[] = [];

  // 1. 去重鍵檢查
  if (seenKeys) {
    const key = `${q.type}|${q.desc}|${q.speak || ''}`;
    if (seenKeys.has(key)) {
      errors.push(`${loc}: 重複題目 -> ${key}`);
    } else {
      seenKeys.add(key);
    }
  }

  // 2. 解析完整度（診斷測驗 diag.json 的口說／拼寫／填空不呈現解析，允許省略）
  if (requireExplain && (!q.explain || q.explain.trim() === '')) {
    errors.push(`${loc}: 缺少 explain 解析`);
  }

  // 3. 題幹基本檢查
  if (!q.desc || q.desc.trim() === '') {
    errors.push(`${loc}: 題幹 desc 為空`);
  }

  // 3b. AI 思維洩漏、連續重複英文單字與雙重中文標點檢查（逐一比對所有命中，不因前方合法項豁免後方錯誤）
  const textFields: [string, string][] = [
    ['desc', q.desc],
    ['speak', q.speak],
    ['explain', q.explain],
    ...(Array.isArray(q.options) ? q.options.map((o: string, idx: number) => [`option[${idx}]`, o] as [string, string]) : []),
  ].filter((pair): pair is [string, string] => typeof pair[1] === 'string' && pair[1].length > 0);

  for (const [fieldName, value] of textFields) {
    const leak = value.match(META_LEAK_RE);
    if (leak) errors.push(`${loc} (${fieldName}): 疑似 AI 草稿註記外洩 -> ${leak[0]}`);
    for (const dup of value.matchAll(DUP_WORD_RE)) {
      if (!ALLOWED_DUP_WORDS.has(dup[1].toLowerCase())) {
        errors.push(`${loc} (${fieldName}): 重複英文單字 -> ${dup[0]}`);
      }
    }
    for (const punct of value.matchAll(DOUBLE_CJK_PUNCT_RE)) {
      errors.push(`${loc} (${fieldName}): 重複中文標點 -> ${punct[0]} (${value.slice(Math.max(0, (punct.index ?? 0) - 10), (punct.index ?? 0) + 16)})`);
    }
  }

  // 4. 題型專屬嚴格校驗
  if (q.type === 'choice') {
    if (!Array.isArray(q.options) || q.options.length !== 4) {
      errors.push(`${loc}: 選擇題選項數量不為 4 (實際: ${q.options?.length})`);
    } else {
      const texts = q.options.map((o: string) => o.slice(3).trim());
      const uniq = new Set(texts);
      if (uniq.size !== 4) {
        errors.push(`${loc}: 選擇題選項內容重複 -> ${texts.join(' | ')}`);
      }
      const ansIdx = ['A', 'B', 'C', 'D'].indexOf(q.ans);
      if (ansIdx >= 0) {
        const corr = texts[ansIdx];
        const others = texts.filter((_: string, i: number) => i !== ansIdx);
        if (hasDisallowedSlashTell(corr, others)) {
          errors.push(`${loc}: 正確選項獨有斜線提示破綻 -> ${corr}`);
        }
        if (EXPLANATORY_PAREN_RE.test(corr) && others.every((o: string) => !/[（(].*[）)]/.test(o))) {
          errors.push(`${loc}: 正確選項獨有括號註解破綻 -> ${corr}`);
        }
      }
    }
    if (!['A', 'B', 'C', 'D'].includes(q.ans)) {
      errors.push(`${loc}: 選擇題答案不在 ABCD 範圍內 -> ${q.ans}`);
    } else if (typeof q.explain === 'string') {
      for (const re of EXPLAIN_CLAIM_RES) {
        re.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(q.explain)) !== null) {
          if (m[1] !== q.ans) {
            errors.push(`${loc}: explain 宣稱答案為 ${m[1]}，但實際 ans 為 ${q.ans} -> ${m[0]}`);
            break;
          }
        }
      }
    }
  } else if (q.type === 'spell') {
    if (!/^[A-Z]+$/.test(q.ans)) {
      errors.push(`${loc}: 拼寫題答案包含非大寫英文字母 -> ${q.ans}`);
    }
    // 檢查提示的首字母與長度
    const m = q.desc.match(/（([A-Z]) 開頭，(\d+) 個字母/);
    if (m) {
      const expectedLetter = m[1];
      const expectedLen = parseInt(m[2], 10);
      if (q.ans[0] !== expectedLetter) {
        errors.push(`${loc}: 首字母不符 (提示 ${expectedLetter}, 實際 ${q.ans[0]})`);
      }
      if (q.ans.length !== expectedLen && !q.spellAccept) {
        errors.push(`${loc}: 字母數不符 (提示 ${expectedLen}, 實際 ${q.ans.length})`);
      }
    }
  } else if (q.type === 'fill') {
    if (!q.speak || q.speak.trim() === '') {
      errors.push(`${loc}: 填空題缺少 speak 完整詞彙`);
    }
  } else if (q.type === 'voice') {
    if (!q.speak || q.speak.trim() === '') {
      errors.push(`${loc}: 口說題缺少 speak 辨識詞彙`);
    }
    if (/[^\w\s']/.test(q.ans)) {
      errors.push(`${loc}: 口說題答案包含非法標點 -> ${q.ans}`);
    }
  }

  return errors;
}

export function auditVocabEntry(key: string, entry: VocabEntry, loc: string): string[] {
  const errors: string[] = [];
  if (BROKEN_REGION_PREFIX_KEY_RE.test(key)) {
    errors.push(`${loc}: 詞庫鍵名含異常分區前綴粘連 -> ${key}`);
  }
  const checkExample = (ex: string | undefined, tag: string) => {
    if (!ex) return;
    if (TEMPLATE_VOCAB_EX_RE.test(ex) || CJK_LEAD_EX_RE.test(ex.trim())) {
      errors.push(`${loc} (${tag}): 詞庫例句含機械範本或題幹殘留 -> ${ex.slice(0, 60)}`);
    }
  };
  const bareKey = key.replace(/^R\d+:/, '').trim().replace(/\s+/g, '_').toUpperCase();
  const checkMeaningText = (m: string | undefined, tag: string) => {
    if (!m) return;
    const trimmed = m.trim();
    const allowedGrammarKeys = PURE_GRAMMAR_TERM_BY_MEANING.get(trimmed);
    if (QUESTION_VOCAB_MEANING_RE.test(trimmed)) {
      errors.push(`${loc} (${tag}): 詞庫字義為問句而非釋義 -> ${trimmed}`);
    } else if (
      QUIZ_META_VOCAB_MEANING_RE.test(trimmed) ||
      (allowedGrammarKeys && !allowedGrammarKeys.has(bareKey))
    ) {
      errors.push(`${loc} (${tag}): 詞庫字義含題庫註記或截斷殘字 -> ${trimmed}`);
    }
  };

  checkExample(entry.example, 'example');
  checkMeaningText(entry.meaning, `meaning:${key}`);
  for (const [si, sense] of (entry.senses ?? []).entries()) {
    checkMeaningText(sense.meaning, `senses[${si}].meaning`);
    for (const [ei, ex] of (sense.examples ?? []).entries()) {
      checkExample(ex.en, `senses[${si}].examples[${ei}].en`);
    }
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log('=== 正式區域與診斷題庫結構檢查 ===');
  let totalCount = 0;
  let diagCount = 0;
  const errors: string[] = [];
  const seenKeys = new Set<string>();

  for (let r = 0; r <= 8; r++) {
    const p = `src/game/questions/bank/r${r}.json`;
    let data: { normal?: Question[]; boss?: Question[] };
    try {
      data = JSON.parse(readFileSync(p, 'utf-8')) as { normal?: Question[]; boss?: Question[] };
    } catch (e: unknown) {
      errors.push(`r${r}: 無法讀取題庫檔案 ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }

    const all = [...(data.normal || []), ...(data.boss || [])];
    for (let idx = 0; idx < all.length; idx++) {
      const q = all[idx];
      totalCount++;
      errors.push(...auditQuestion(q, `r${r}[${idx}](${q.type}, ${q.ans || q.speak})`, { seenKeys }));
    }
  }

  // 同步檢查診斷測驗題庫 (diag.json：陣列結構)；僅允許非選擇題（voice/spell/fill）依設計省略 explain，choice 仍強制檢查
  try {
    const diag = JSON.parse(readFileSync('src/game/questions/bank/diag.json', 'utf-8')) as unknown;
    if (!Array.isArray(diag)) {
      errors.push('diag.json: 預期為題目陣列');
    } else {
      (diag as Question[]).forEach((q, idx) => {
        diagCount++;
        errors.push(...auditQuestion(q, `diag[${idx}](${q.type}, ${q.ans || q.speak})`, { requireExplain: q.type === 'choice' }));
      });
    }
  } catch (e: unknown) {
    errors.push(`diag.json: 無法讀取診斷題庫檔案 ${e instanceof Error ? e.message : String(e)}`);
  }

  console.log(`已檢查 ${totalCount} 道正式區域題目，以及 ${diagCount} 道診斷測驗題目。`);

  // 檢查全九區詞庫（vocab-r0..vocab-r8）與 generated-vocab：禁止機械範本例句、問句字義、文法/題幹殘留與前綴粘連鍵名。
  let vocabCount = 0;
  for (let r = 0; r <= 8; r++) {
    const vp = `src/game/questions/bank/vocab-r${r}.json`;
    try {
      const vocab = JSON.parse(readFileSync(vp, 'utf-8')) as Record<string, VocabEntry>;
      for (const [key, entry] of Object.entries(vocab)) {
        vocabCount++;
        errors.push(...auditVocabEntry(key, entry, `vocab-r${r}[${key}]`));
      }
    } catch (e: unknown) {
      errors.push(`vocab-r${r}: 無法讀取詞庫檔案 ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  try {
    const gv = JSON.parse(readFileSync('src/game/questions/generated-vocab.json', 'utf-8')) as Record<string, VocabEntry>;
    for (const [key, entry] of Object.entries(gv)) {
      vocabCount++;
      errors.push(...auditVocabEntry(key, entry, `generated-vocab[${key}]`));
    }
  } catch (e: unknown) {
    errors.push(`generated-vocab: 無法讀取詞庫檔案 ${e instanceof Error ? e.message : String(e)}`);
  }

  console.log(`已檢查 ${vocabCount} 筆詞庫條目（vocab-r0..r8 與 generated-vocab）。`);
  console.log(`發現重大錯誤: ${errors.length} 項`);

  if (errors.length > 0) {
    console.log('錯誤範例 (前 10 項):');
    errors.slice(0, 10).forEach(e => console.log('  ❌', e));
    process.exit(1);
  } else {
    console.log('正式區域與診斷題庫結構檢查通過。');
  }
}
