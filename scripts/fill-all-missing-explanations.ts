import { readFileSync, writeFileSync } from 'node:fs';
import type { Question, VocabEntry } from '../src/game/types';

type BankData = { normal?: Question[]; boss?: Question[] };

// 收集全專案字彙庫
const globalVocab = new Map<string, VocabEntry>();

function readJsonIfExists<T>(filePath: string): T | null {
  try {
    return JSON.parse(readFileSync(filePath, 'utf-8')) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
    throw err;
  }
}

// 1. 讀取 generated-vocab.json（鍵值對物件格式）
const gv = readJsonIfExists<Record<string, VocabEntry>>('src/game/questions/generated-vocab.json');
if (gv) {
  for (const [key, item] of Object.entries(gv)) {
    const canonical = (item.word || key).replace(/^R\d+:/, '').toUpperCase();
    globalVocab.set(canonical, item);
  }
}

// 2. 讀取 vocab-r0 ~ vocab-r8
for (let r = 0; r <= 8; r++) {
  const vr = readJsonIfExists<Record<string, VocabEntry>>(`src/game/questions/bank/vocab-r${r}.json`);
  if (!vr) continue;
  for (const [key, item] of Object.entries(vr)) {
    const canonical = key.replace(/^R\d+:/, '').toUpperCase();
    if (!globalVocab.has(canonical)) {
      globalVocab.set(canonical, item);
    }
  }
}

console.log(`Global vocabulary indexed: ${globalVocab.size} entries.`);

let totalEnriched = 0;

for (let r = 0; r <= 8; r++) {
  const path = `src/game/questions/bank/r${r}.json`;
  const data = readJsonIfExists<BankData>(path);
  if (!data) continue;

  let enrichedInRegion = 0;
  for (const group of ['normal', 'boss'] as const) {
    for (const q of data[group] || []) {
      if (q.explain && q.explain.trim() !== '') continue;

      if (q.type === 'spell') {
        const word = (q.ans || '').trim().toUpperCase();
        const v = globalVocab.get(word);
        const match = q.desc?.match(/請拼出[：:](.+?)[（(]/);
        const meaning = match ? match[1].trim() : (v?.meaning || q.desc);

        const pos = v?.pos || 'n.';
        const ex = v?.example || v?.senses?.[0]?.examples?.[0]?.en;
        const exZh = v?.exampleZh || v?.senses?.[0]?.examples?.[0]?.zh;

        if (ex && exZh) {
          q.explain = `${word} (${pos})：${meaning}。例句：${ex}（${exZh}）`;
        } else {
          q.explain = `${word} (${pos})：${meaning}。`;
        }
        enrichedInRegion++;
      } else if (q.type === 'fill') {
        const fullWord = (q.speak || '').trim().toUpperCase();
        const v = globalVocab.get(fullWord);
        const match = q.desc?.match(/[(（](.+?)[)）]$/);
        const meaning = match ? match[1].trim() : (v?.meaning || q.desc);

        const pos = v?.pos || 'n.';
        const ex = v?.example || v?.senses?.[0]?.examples?.[0]?.en;
        const exZh = v?.exampleZh || v?.senses?.[0]?.examples?.[0]?.zh;

        if (ex && exZh) {
          q.explain = `${fullWord} (${pos})：${meaning}。填空答案為「${q.ans}」。例句：${ex}（${exZh}）`;
        } else {
          q.explain = `${fullWord} (${pos})：${meaning}。填空答案為「${q.ans}」。`;
        }
        enrichedInRegion++;
      } else if (q.type === 'voice') {
        const phrase = (q.ans || q.speak || '').trim().toUpperCase();
        const v = globalVocab.get(phrase);
        const match = q.desc?.match(/請唸出(?:單字)?[：:](.+)$/);
        const meaning = match ? match[1].trim() : (v?.meaning || q.desc);

        const pos = v?.pos || (phrase.includes(' ') ? 'phr.' : 'n.');
        const ex = v?.example || v?.senses?.[0]?.examples?.[0]?.en;
        const exZh = v?.exampleZh || v?.senses?.[0]?.examples?.[0]?.zh;

        if (ex && exZh) {
          q.explain = `口說表達「${phrase}」(${pos})：${meaning}。例句：${ex}（${exZh}）`;
        } else {
          q.explain = `口說表達「${phrase}」(${pos})：${meaning}。`;
        }
        enrichedInRegion++;
      } else if (q.type === 'choice') {
        q.explain = `正確解答為 ${q.ans}。`;
        enrichedInRegion++;
      }
    }
  }

  if (enrichedInRegion > 0) {
    writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
    console.log(`r${r}: enriched ${enrichedInRegion} questions with explanations.`);
    totalEnriched += enrichedInRegion;
  }
}

console.log(`Total explanations enriched: ${totalEnriched}`);
