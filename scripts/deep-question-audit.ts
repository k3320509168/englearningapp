import { readFileSync } from 'node:fs';
import type { Question } from '../src/game/types';

// 補充正式區域題庫的結構與靜態品質規則。語意、答案合理性與分級由內容審核處理。
console.log('=== 正式區域題庫結構檢查 ===');

const META_LEAK_RE = /\b(?:Wait,|incorrect based on|loop pattern|assign ans|must be chosen|Oops)\b|選項調整|為符合順序|此處答案為|FIXME|TODO/i;
const DUP_WORD_RE = /\b([A-Za-z]{2,})\s+\1\b/i;
const ALLOWED_DUP_WORDS = new Set(['had', 'that', 'zero', 'can']);
const DOUBLE_CJK_PUNCT_RE = /。。|，，|：：/;
const EXPLAIN_CLAIM_RES = [
  /(?:正確答案|答案)(?:為|是)?\s*[（(]?([A-D])(?![A-Za-z0-9])[）)]?/g,
  /(?:故選|因此選|所以選|應選)\s*[（(]?([A-D])(?![A-Za-z0-9])[）)]?/g,
  /選項\s*[（(]?([A-D])[）)]?(?=\s*「[^」]*」\s*(?:最符合|最合理|最適合)|（[^）]*）\s*(?:完全相符|最符合|最合理|最適合)|為正確|為正解|才是)/g,
];
const EXPLANATORY_PAREN_RE = /\([^)]{4,}\)|（[^）]{2,}）/;
const ALLOWED_SLASH_TERMS = new Set(['a/m', 'power/knowledge']);

function hasDisallowedSlashTell(corr: string, others: string[]): boolean {
  if (!/[／/]/.test(corr) || others.some(o => /[／/]/.test(o))) return false;
  const cleaned = corr.replace(/\b(?:a\/M|power\/knowledge)\b/gi, '');
  if (!/[／/]/.test(cleaned)) return false;
  // 僅針對唯一包含斜線且屬於中文或詞義並列提示的正確選項報錯
  return !ALLOWED_SLASH_TERMS.has(corr.toLowerCase());
}

let totalCount = 0;
const errors: string[] = [];
const seenKeys = new Set<string>();

function auditQuestion(q: Question, loc: string, checkUnique: boolean) {
  // 1. 去重鍵檢查
  if (checkUnique) {
    const key = `${q.type}|${q.desc}|${q.speak || ''}`;
    if (seenKeys.has(key)) {
      errors.push(`${loc}: 重複題目 -> ${key}`);
    } else {
      seenKeys.add(key);
    }
  }

  // 2. 解析完整度
  if (!q.explain || q.explain.trim() === '') {
    errors.push(`${loc}: 缺少 explain 解析`);
  }

  // 3. 題幹基本檢查
  if (!q.desc || q.desc.trim() === '') {
    errors.push(`${loc}: 題幹 desc 為空`);
  }

  // 3b. AI 思維洩漏、連續重複英文單字與雙重中文標點檢查
  const textFields: [string, string][] = [
    ['desc', q.desc],
    ['speak', q.speak],
    ['explain', q.explain],
    ...(Array.isArray(q.options) ? q.options.map((o: string, idx: number) => [`option[${idx}]`, o] as [string, string]) : []),
  ].filter((pair): pair is [string, string] => typeof pair[1] === 'string' && pair[1].length > 0);

  for (const [fieldName, value] of textFields) {
    const leak = value.match(META_LEAK_RE);
    if (leak) errors.push(`${loc} (${fieldName}): 疑似 AI 草稿註記外洩 -> ${leak[0]}`);
    const dup = value.match(DUP_WORD_RE);
    if (dup && !ALLOWED_DUP_WORDS.has(dup[1].toLowerCase())) {
      errors.push(`${loc} (${fieldName}): 重複英文單字 -> ${dup[0]}`);
    }
    if (DOUBLE_CJK_PUNCT_RE.test(value) && !value.includes('...')) {
      errors.push(`${loc} (${fieldName}): 重複中文標點 -> ${value.slice(0, 60)}`);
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
}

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
    auditQuestion(q, `r${r}[${idx}](${q.type}, ${q.ans || q.speak})`, true);
  }
}

// 同步檢查診斷測驗題庫 (diag.json) 的文字外洩、重複詞與選項破綻
try {
  const diag = JSON.parse(readFileSync('src/game/questions/bank/diag.json', 'utf-8')) as Record<string, unknown>;
  for (const [level, list] of Object.entries(diag)) {
    if (!Array.isArray(list)) continue;
    (list as Question[]).forEach((q, idx) => auditQuestion(q, `diag[${level}][${idx}](${q.type}, ${q.ans || q.speak})`, false));
  }
} catch (e: unknown) {
  errors.push(`diag.json: 無法讀取診斷題庫檔案 ${e instanceof Error ? e.message : String(e)}`);
}

console.log(`已檢查 ${totalCount} 道正式區域題目。`);
console.log(`發現重大錯誤: ${errors.length} 項`);

if (errors.length > 0) {
  console.log('錯誤範例 (前 10 項):');
  errors.slice(0, 10).forEach(e => console.log('  ❌', e));
  process.exit(1);
} else {
  console.log('正式區域題庫結構檢查通過。');
}
