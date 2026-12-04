import { getPool, LEVELS } from './QuestionData';
import { vocabFor, vocabKey, vocabByKey, getRegionVocab } from './vocab';
import { completedSentence, questionAudio, questionKey, questionHint } from './battle';
import { masteryStars } from './progression';
import type { Question } from './types';
import { REVIEWED_POS } from './vocabMetadata';

// 圖鑑＝冒險圖鑑：將題庫 15,000+ 題整理成「單字」、「片語」與「文法」收藏，同一個字的不同題型合併計算熟練度

export interface CodexStats {
  correct: number;
  wrong: number;
}

export interface CodexItem {
  id: string;
  kind: 'word' | 'phrase' | 'grammar';
  title: string;
  subtitle: string;
  pos: string;
  example: string;
  audio: string;
  correct: number;
  wrong: number;
  seen: boolean;
  stars: number;
  needsReview: boolean;
  vocabKey?: string;
}

const VOICE_EXPLAIN_PREFIX_RE = /^口說表達[「『][^」』]+[」』](?:\s*\([^)]*\))?\s*[：:]\s*/;
const PROMPT_TAG_RE = /^【[^】]+】\s*/;
const PROMPT_MARKER_RE = /^(?:請先聽發音，?再?拼出(?:英文)?(?:（[^）]*）)?[：:]?\s*|請唸出(?:(?:單字|短句|數字|片語|句子|問句|日常對話|實用語)?[：:]?\s*)?|請拼出(?:單字|數字|片語)?[：:]?\s*|請選出[^：:]*?[：:]\s*)/;

function extractQuotedEnglish(text: string): string {
  for (const m of text.matchAll(/[「『]([^」』]+)[」』]/g)) {
    const inner = m[1].trim();
    if (/[A-Za-z]{2,}/.test(inner) && !/[\u4e00-\u9fa5]/.test(inner)) {
      return inner;
    }
  }
  return '';
}

function formatEnglishSentence(raw: string): string {
  const s = raw.trim();
  if (!s) return s;
  if (!/[a-z]/.test(s)) {
    const words = s.toLowerCase().split(/\s+/);
    return words
      .map((w, idx) => {
        if (w === 'i' || /^i['’]/.test(w)) return 'I' + w.slice(1);
        if (idx === 0) return w.charAt(0).toUpperCase() + w.slice(1);
        return w;
      })
      .join(' ');
  }
  return s.includes(' ') && /^[a-z]/.test(s) ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function stripPromptNoise(raw: string): string {
  let out = raw.trim();
  out = out.replace(VOICE_EXPLAIN_PREFIX_RE, '').trim();
  out = out.replace(/[：:]\s*[「『][A-Za-z0-9\s.,!?'"’()-]+[」』]?[。.]*$/, '').trim();
  out = out.replace(/[：:]\s*[「『][A-Za-z0-9\s.,!?'"’()-]*$/, '').trim();
  for (let i = 0; i < 4; i++) {
    const prev = out;
    out = out.replace(PROMPT_TAG_RE, '').trim();
    out = out.replace(PROMPT_MARKER_RE, '').trim();
    if (out === prev) break;
  }
  // 處理「減少」請選出適當的英文單字填入： 之類尾端指示
  out = out.replace(/^「([^」]+)」\s*請選出.*$/, '$1').trim();
  out = out.replace(/\s*請選出[^。]*[：:]?$/, '').trim();
  out = out.replace(/。+$/, '。');
  return out;
}

function grammarTitle(q: Question): string {
  const sentence = completedSentence(q);
  if (sentence) return sentence;
  const quoted = extractQuotedEnglish(q.desc);
  if (quoted) return quoted;
  const opt = q.options?.find(o => o.startsWith(`${q.ans}.`))?.replace(/^[A-D]\.\s*/, '').trim() ?? '';
  if (opt && /[A-Za-z]/.test(opt)) return opt;
  if (q.speak && /[A-Za-z]/.test(q.speak)) return formatEnglishSentence(q.speak);
  if (q.type !== 'choice' && q.ans && /[A-Za-z]/.test(q.ans)) return formatEnglishSentence(q.ans);
  return stripPromptNoise(q.desc) || q.desc;
}

function cleanCodexSubtitle(q: Question, title: string, vMeaning: string | undefined, kind: 'word' | 'phrase' | 'grammar'): string {
  let sub = vMeaning || (kind === 'grammar' ? (q.explain || q.desc) : questionHint(q)) || '';
  if (q.type === 'choice' && q.options && (!vMeaning || vMeaning === title)) {
    const correctOpt = q.options.find(o => o.startsWith(`${q.ans}.`))?.replace(/^[A-D]\.\s*/, '').trim();
    if (correctOpt && /^[\u4e00-\u9fa5\s；，、]+$/.test(correctOpt)) {
      sub = correctOpt;
    }
  }
  sub = stripPromptNoise(sub);
  if (!sub || sub.toLowerCase() === title.toLowerCase()) {
    const descFallback = stripPromptNoise(q.desc);
    if (descFallback && /[\u4e00-\u9fa5]/.test(descFallback)) return descFallback;
  }
  return sub;
}

function cleanCodexExample(q: Question, title: string, subtitle: string): string {
  const rawDesc = q.desc?.trim() ?? '';
  const descHasPromptNoise = /請唸出|請拼出|請選出/.test(rawDesc);
  const descClean = stripPromptNoise(rawDesc);
  const descIsPureMeta = /^關於\s+[A-Za-z0-9_\s'-]+\s*的短文閱讀$/.test(descClean);
  const completed = completedSentence(q).trim();
  const speak = q.speak && /[A-Za-z]/.test(q.speak) ? formatEnglishSentence(q.speak) : '';
  const descHasRealEn = !descHasPromptNoise && !descIsPureMeta && /[A-Za-z]/.test(descClean);
  const enLine = completed || speak || (descHasRealEn ? descClean : '');
  const zhLine =
    !descHasPromptNoise &&
    /[\u4e00-\u9fa5]/.test(descClean) &&
    descClean.toLowerCase() !== title.toLowerCase() &&
    descClean.toLowerCase() !== enLine.toLowerCase() &&
    descClean !== subtitle
      ? descClean
      : '';
  const lines: string[] = [];
  if (enLine && (zhLine || enLine.toLowerCase() !== title.toLowerCase())) lines.push(enLine);
  if (zhLine && !lines.some(line => line.toLowerCase() === zhLine.toLowerCase())) lines.push(zhLine);
  return lines.join('\n');
}


export function codexItems(
  levelKey: string,
  codex: Record<string, CodexStats>,
  mistakes: Record<string, unknown>,
): CodexItem[] {
  const pool = getPool(levelKey);
  const items = new Map<string, CodexItem>();

  for (const q of [...pool.normal, ...pool.boss]) {
    let word = vocabKey(q);
    let v = vocabFor(q);
    if (word) {
      // 題庫用帶區域前綴的詞條取釋義，圖鑑卡則用不帶前綴的單字識別。
      word = word.replace(/^R\d+:/, '');
      if (!/[A-Za-z]/.test(word)) { word = null; v = null; }
    }

    // 1. 若選擇題正確選項直接是英文單字/片語（例如 agenda, postpone, implement）
    if (!word && q.type === 'choice' && q.options) {
      const opt = q.options.find(o => o.startsWith(`${q.ans}.`));
      if (opt) {
        const candidate = opt.replace(/^[A-D]\.\s*/, '').trim();
        const candidateClean = candidate.replace(/[^A-Za-z0-9\s-_]/g, '').trim();
        if (/^[A-Za-z\s-_]+$/.test(candidateClean) && candidateClean.length >= 2 && candidateClean.length <= 40) {
          word = candidateClean.toUpperCase();
          const entry = vocabByKey(candidateClean);
          if (entry) v = entry;
        }
      }
    }

    // 2. 若為聽力/口說理解選擇題（q.speak 包含核心英文句子或短語）
    if (!word && q.speak && /^[A-Za-z\s.,!?'"()-]+$/.test(q.speak.trim())) {
      const spk = q.speak.trim();
      const spkTokens = spk.split(/\s+/).filter(Boolean);
      // 只有單字或 2~4 詞短片語才作為 word / phrase
      if (spkTokens.length <= 4) {
        word = spk.toUpperCase();
        const entry = vocabByKey(spk);
        if (entry) v = entry;
      }
    }

    // 分類判定：
    // 若為單一純英文單字（無空格、無連字符、詞性非 phr/sent）➔ word (單字)
    // 若為 2~4 詞之片語短語 ➔ phrase (片語)
    // 超過 4 詞的長句、文法挖空、時態 ➔ grammar (文法與句型)
    const tokenCount = word ? word.trim().split(/\s+/).filter(Boolean).length : 0;
    const isSingleWord = Boolean(
      word &&
      tokenCount === 1 &&
      !word.includes('-') &&
      !v?.pos?.toLowerCase().includes('phr') &&
      !v?.pos?.includes('片語') &&
      !v?.pos?.toLowerCase().includes('sent')
    );
    const isPhrase = Boolean(
      word &&
      !isSingleWord &&
      tokenCount >= 2 &&
      tokenCount <= 4
    );
    const kind: 'word' | 'phrase' | 'grammar' = isSingleWord ? 'word' : (isPhrase ? 'phrase' : 'grammar');
    const id = word && kind !== 'grammar' ? `${kind}:${word}` : `g:${q.desc}`;
    const stats = codex[questionKey(q)];

    // 標題與釋義健全提取
    const title = v?.display || (word ? (isSingleWord ? word.toLowerCase() : word) : grammarTitle(q));
    // 金額、時間等答案仍可出題與複習，圖鑑略過沒有英文字的純數值卡片。
    if (!v && q.type === 'choice' && /^[\p{N}\p{Sc}\s.,:;%+／/−-]+$/u.test(title.trim()) && /\p{N}/u.test(title)) continue;
    const subtitle = cleanCodexSubtitle(q, title, v?.meaning, kind);
    const cleanVZh = v?.exampleZh ? stripPromptNoise(v.exampleZh) : '';
    const vExample = v
      ? [v.example?.trim() ?? '', cleanVZh]
          .filter((line, idx, arr) => Boolean(line) && arr.findIndex(x => x.toLowerCase() === line.toLowerCase()) === idx)
          .join('\n')
      : '';
    const example = v ? vExample : cleanCodexExample(q, title, subtitle);

    const item = items.get(id) ?? {
      id,
      kind,
      title,
      subtitle,
      pos: REVIEWED_POS[title.toUpperCase()] ?? v?.pos ?? (kind === 'phrase' ? 'phr.' : kind === 'grammar' ? 'grammar' : ''),
      example,
      audio: v?.display ?? questionAudio(q) ?? title,
      correct: 0,
      wrong: 0,
      seen: false,
      stars: 0,
      needsReview: false,
      vocabKey: v?.key ?? (word || undefined),
    };

    item.correct += stats?.correct ?? 0;
    item.wrong += stats?.wrong ?? 0;
    item.seen ||= stats !== undefined;
    item.needsReview ||= questionKey(q) in mistakes;
    item.stars = masteryStars(item.correct);
    items.set(id, item);
  }

  // 注入該分區的完整 CEFR 詞庫：確保冒險圖鑑完整收錄該區域的所有考綱詞彙
  const regionIdx = LEVELS.indexOf(levelKey);
  if (regionIdx >= 0) {
    const regionVocab = getRegionVocab(regionIdx);
    if (regionVocab) {
      for (const [key, v] of Object.entries(regionVocab)) {
        const upper = key.toUpperCase().replace(/^R\d+:/, '');
        if (!/[A-Za-z]/.test(upper)) continue;
        const tokenCount = upper.trim().split(/\s+/).filter(Boolean).length;
        if (tokenCount > 4) continue; // 排除任何歷史遺留長句
        const isSingleWord = tokenCount === 1 && !upper.includes('-') && !v.pos?.toLowerCase().includes('phr') && !v.pos?.includes('片語');
        const kind: 'word' | 'phrase' = isSingleWord ? 'word' : 'phrase';
        const id = `${kind}:${upper}`;

        if (!items.has(id)) {
          const title = v.word || (isSingleWord ? key.toLowerCase() : key);
          const spellStats = codex[`spell:${upper}`];
          const voiceStats = codex[`voice:${upper}`];
          const correct = (spellStats?.correct ?? 0) + (voiceStats?.correct ?? 0);
          const wrong = (spellStats?.wrong ?? 0) + (voiceStats?.wrong ?? 0);
          const seen = spellStats !== undefined || voiceStats !== undefined;

          const cleanVZh = v.exampleZh ? stripPromptNoise(v.exampleZh) : '';
          const example = v.example
            ? [v.example.trim(), cleanVZh]
                .filter((line, idx, arr) => Boolean(line) && arr.findIndex(x => x.toLowerCase() === line.toLowerCase()) === idx)
                .join('\n')
            : '';
          const item: CodexItem = {
            id,
            kind,
            title,
            subtitle: v.meaning || '',
            pos: REVIEWED_POS[title.toUpperCase()] ?? (v.pos || (kind === 'phrase' ? 'phr.' : '')),
            example,
            audio: v.word || title,
            correct,
            wrong,
            seen,
            stars: masteryStars(correct),
            needsReview: (`spell:${upper}` in mistakes) || (`voice:${upper}` in mistakes),
            vocabKey: key,
          };
          items.set(id, item);
        }
      }
    }
  }

  return [...items.values()];
}
