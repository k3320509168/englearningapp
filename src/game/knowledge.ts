import type { Question, QuestionSkill } from './types';
import { LEVELS, QUESTION_POOL, questionDifficulty, questionSkill } from './QuestionData';
import { questionKey, shuffleArray } from './battle';
import { GRAMMAR_STABLE_RATIO, GRAMMAR_TAGS, MIN_GRAMMAR_ITEMS, primaryGrammar } from './grammar';

// 知識點追蹤（和 ChatGPT 第四輪定案，見 docs/STAGE_PLAN.md 第 5、6 節）：
// 記錄的是「知識點」在哪幾天無提示答對，不是某一題答對幾次。
// apple 的聽力題今天答對、明天拼寫題答對、後天口說題答對，三次都算同一個知識點的跨日成功。
// - 已學：至少一次無提示答對。
// - 跨日穩定：三次無提示答對，每次間隔至少 20 小時（同一天答對 10 次也只算一次）。
// 看完正確答案後的重答不算；答錯不扣掉已有的紀錄，只是讓它早點再出現。

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
export const STABLE_GAP = 20 * HOUR;
export const STABLE_WINS = 3;
// 第 1 次答對後隔天（Day 1）、第 2 次後再 2 天（Day 3）、第 3 次後再 4 天（Day 7）；穩定之後 14 天巡一次
const REVIEW_AFTER = [0, STABLE_GAP, 2 * DAY, 4 * DAY, 14 * DAY];
const MAX_WINS = 5;

export interface KnowledgeRecord {
  wins: number[]; // 算數的成功時間（彼此間隔 ≥ 20 小時）
  dueAt: number;  // 下一次該複習的時間
  items?: string[]; // 文法：每次成功是哪一題（穩定要至少 2 道不同的題）
}

// 知識點（第八輪）：
// - w:單字——拼寫、口說、填空、聽單字都算同一個字（列入封印）。
// - g:文法——已審核的文法題依主要考點（例如 g:be_verb，列入封印）。
// - q:其他——句子、對話、短文題每題各自記錄，但不列入封印（不然 100 道句子題就變成 100 個知識點）。
const WORD = /^[A-Za-z][A-Za-z' -]*$/;
export function knowledgeKey(q: Question): string {
  const grammar = primaryGrammar(q);
  if (grammar) return `g:${grammar}`;
  const speak = q.speak?.trim();
  if (q.knowledgeType === 'discourse') return `q:${questionKey(q)}`;
  if (q.knowledgeType === 'lexical') {
    const target = speak || q.ans;
    return `w:${target.toLowerCase().replace(/\s+/g, ' ').trim()}`;
  }
  const word = speak && WORD.test(speak) && speak.split(/\s+/).length <= 3 ? speak
    : (q.type === 'spell' || q.type === 'voice') ? q.ans : null;
  return word ? `w:${word.toLowerCase().replace(/\s+/g, ' ')}` : `q:${questionKey(q)}`;
}

export function validStableWins(wins: readonly number[]): number[] {
  const kept: number[] = [];
  for (const t of wins) {
    if (!Number.isInteger(t) || t < 0) continue;
    if (kept.length === 0 || t - kept[kept.length - 1] >= STABLE_GAP) {
      kept.push(t);
    }
  }
  return kept.slice(-MAX_WINS);
}

export function sanitizeKnowledgeRecord(key: string, r: KnowledgeRecord): KnowledgeRecord {
  const wins = validStableWins(r.wins);
  const dueAt = Number.isInteger(r.dueAt) && r.dueAt >= 0 ? r.dueAt : 0;
  const items = Array.isArray(r.items)
    ? [...new Set(r.items.filter(i => typeof i === 'string' && i.length > 0))].slice(-MAX_WINS)
    : (key.startsWith('g:') ? [] : undefined);
  return items !== undefined ? { wins, dueAt, items } : { wins, dueAt };
}

export const isLearned = (r?: KnowledgeRecord) => !!r && r.wins.some(t => Number.isInteger(t) && t >= 0);
// 文法要至少 2 道不同的題（避免只背熟同一題）；跨日成功必須彼此間隔 >= STABLE_GAP
export function isStable(r?: KnowledgeRecord, key?: string): boolean {
  if (!r) return false;
  if (validStableWins(r.wins).length < STABLE_WINS) return false;
  const requiresTwoItems = key?.startsWith('g:') || r.items !== undefined;
  return !requiresTwoItems || new Set(r.items ?? []).size >= 2;
}

// 作答後更新知識點；回傳 null 表示沒有變化。crossDay：這次是「跨日成功」（第 2 次以後算數的答對），給封印能量
// item：文法題傳入這一題的 key，記錄成功來自哪些題
export function updateKnowledge(prev: KnowledgeRecord | undefined, correct: boolean, counted: boolean, now: number, item?: string): { rec: KnowledgeRecord; crossDay: boolean } | null {
  const wins = prev?.wins ?? [];
  const last = wins[wins.length - 1];
  if (!correct) {
    if (!prev || !wins.length) return null;
    // 答錯：等可以再算數的時候（離上次成功 20 小時）就排進複習
    return { rec: { ...prev, dueAt: Math.min(prev.dueAt, last + STABLE_GAP) }, crossDay: false };
  }
  // 文法紀錄去重後再截斷，避免連續重複答對同一題把另一道不同題擠掉而退回未穩定
  const appendUniqueItem = (list: string[] | undefined, nextItem: string) =>
    [...(list ?? []).filter(k => k !== nextItem), nextItem].slice(-MAX_WINS);
  // 文法：今天已經算過一次，但換了一道沒成功過的題，也記下來（之後才湊得到 2 道不同的題）
  if (item && prev && last !== undefined && now - last < STABLE_GAP && counted && !(prev.items ?? []).includes(item)) {
    return { rec: { ...prev, items: appendUniqueItem(prev.items, item) }, crossDay: false };
  }
  if (!counted || (last !== undefined && now - last < STABLE_GAP)) return null;
  const next = [...wins, now].slice(-MAX_WINS);
  const items = item ? appendUniqueItem(prev?.items, item) : prev?.items;
  return { rec: { wins: next, dueAt: now + REVIEW_AFTER[Math.min(next.length, REVIEW_AFTER.length - 1)], ...(items ? { items } : {}) }, crossDay: next.length >= 2 };
}

// 到期的知識點：先過濾可出題候選再排序與截斷（避免不可用鍵值壓住當區缺口）
export function dueKnowledge(
  knowledge: Record<string, KnowledgeRecord>,
  now: number,
  limit = 40,
  eligible?: (key: string) => boolean,
): string[] {
  return Object.entries(knowledge)
    .filter(([k, r]) => r.wins.length > 0 && r.dueAt <= now && (!eligible || eligible(k)))
    .sort(([, a], [, b]) => a.wins.length - b.wins.length || a.dueAt - b.dueAt)
    .slice(0, limit)
    .map(([k]) => k);
}

// 一個區域題庫裡的知識點與題目（只看這區自己的題庫；題庫還沒出的區域是空的）
const indexCache = new Map<number, { size: number; index: Map<string, Question[]> }>();
export function regionIndex(levelIdx: number): Map<string, Question[]> {
  const pool = QUESTION_POOL[LEVELS[levelIdx]];
  const all = pool ? [...pool.normal, ...pool.boss] : [];
  const cached = indexCache.get(levelIdx);
  if (cached && cached.size === all.length) return cached.index;
  const index = new Map<string, Question[]>();
  for (const q of all) {
    const k = knowledgeKey(q);
    const list = index.get(k);
    if (list) list.push(q); else index.set(k, [q]);
  }
  indexCache.set(levelIdx, { size: all.length, index });
  return index;
}

// ---------- 守門人封印 ----------
// 單字：A1 已學 360、跨日穩定 300（約 400 個單字的 90%／75%）；之後每區多 40 個已學。題庫比較小時改用題庫的 90%／75%
export function sealTargets(levelIdx: number, poolSize: number) {
  const learn = Math.min(Math.round(poolSize * 0.9), 360 + 40 * levelIdx);
  return { learn, stable: Math.round(learn * 5 / 6) };
}

// 文法：這一區的核心標籤裡，題目夠多（≥ 6 題）的才列入；全部已學、至少 80% 穩定
export interface GrammarProgress { id: string; items: number; learned: boolean; stable: boolean; counted: boolean }

export function regionGrammar(levelIdx: number, knowledge: Record<string, KnowledgeRecord>): GrammarProgress[] {
  const index = regionIndex(levelIdx);
  return (GRAMMAR_TAGS[levelIdx] ?? []).filter(t => t.core).map(t => {
    const key = `g:${t.id}`;
    const r = knowledge[key];
    const items = index.get(key)?.length ?? 0;
    return { id: t.id, items, learned: isLearned(r), stable: isStable(r, key), counted: items >= MIN_GRAMMAR_ITEMS };
  });
}

export interface RegionMastery {
  pool: number;          // 這區的單字數
  learned: number;
  stable: number;
  due: number;           // 到期該複習的（單字＋文法）
  learnTarget: number;
  stableTarget: number;
  grammar: GrammarProgress[];
  grammarLearned: number;
  grammarStable: number;
  grammarTotal: number;      // 列入封印的核心文法數
  grammarStableTarget: number;
  sealMet: boolean;
}

export function regionMastery(levelIdx: number, knowledge: Record<string, KnowledgeRecord>, now: number): RegionMastery {
  const index = regionIndex(levelIdx);
  let pool = 0, learned = 0, stable = 0, due = 0;
  for (const k of index.keys()) {
    const r = knowledge[k];
    if (k.startsWith('g:') && isLearned(r) && !isStable(r, k) && r.dueAt <= now) due++;
    if (!k.startsWith('w:')) continue;
    pool++;
    if (!isLearned(r)) continue;
    learned++;
    if (isStable(r, k)) stable++;
    else if (r.dueAt <= now) due++;
  }
  const { learn, stable: stableTarget } = sealTargets(levelIdx, pool);
  const grammar = regionGrammar(levelIdx, knowledge);
  const counted = grammar.filter(g => g.counted);
  const grammarLearned = counted.filter(g => g.learned).length;
  const grammarStable = counted.filter(g => g.stable).length;
  const grammarStableTarget = Math.ceil(counted.length * GRAMMAR_STABLE_RATIO);
  return {
    pool, learned, stable, due, learnTarget: learn, stableTarget,
    grammar, grammarLearned, grammarStable, grammarTotal: counted.length, grammarStableTarget,
    sealMet: learned >= learn && stable >= stableTarget && grammarLearned >= counted.length && grammarStable >= grammarStableTarget,
  };
}

// 這個區域要不要守門人封印：最後一區（王城）有主線結局；題庫還沒出的區域先不擋
export const needsSeal = (levelIdx: number) => levelIdx < LEVELS.length - 1 && regionIndex(levelIdx).size > 0;

// ---------- 區域試煉 ----------
// 普通試煉：24 題，聽讀說寫各 6 題；封印完成後開啟，總分 ≥ 18 且每項 ≥ 4。
// 高標準試煉（正式版）：40 題，聽讀說寫各 10 題；封印未完成硬闖或跳級，總分 ≥ 36 且每項 ≥ 8。
// 每種能力由難度 1、2、3 輪流抽取，同段內沒看過的優先，同知識點不重複。
export const TRIAL_SKILLS: QuestionSkill[] = ['listening', 'reading', 'speaking', 'writing'];
export const TRIAL_PER_SKILL = 6;
export const TRIAL_STRICT_PER_SKILL = 10;
export const TRIAL_PASS = { total: 18, each: 4, perSkill: TRIAL_PER_SKILL };
export const TRIAL_STRICT = { total: 36, each: 8, perSkill: TRIAL_STRICT_PER_SKILL };
// 高標準試煉每區 24 小時內最多 2 次：要測真正的能力，不能一直重刷到運氣好（第七輪）
export const STRICT_TRIALS_PER_DAY = 2;
export function strictTrialWait(tries: number[] | undefined, now: number): number {
  const recent = (tries ?? []).filter(t => now - t < DAY);
  return recent.length < STRICT_TRIALS_PER_DAY ? 0 : Math.min(...recent) + DAY - now;
}

export function trialQuestions(
  levelIdx: number,
  seen: (q: Question) => boolean,
  rand: () => number = Math.random,
  strict = false,
): Question[] {
  const index = regionIndex(levelIdx);
  const all = [...index.values()].flat();
  const out: Question[] = [];
  const perSkill = strict ? TRIAL_STRICT.perSkill : TRIAL_PASS.perSkill;
  for (const skill of TRIAL_SKILLS) {
    const list = all.filter(q => questionSkill(q) === skill);
    // 輪流從難度 1、2、3 各拿一題，沒看過的排前面（同一組裡隨機）
    const tiers = ([1, 2, 3] as const).map(d => shuffleArray(list.filter(q => questionDifficulty(q) === d), rand).sort((a, b) => Number(seen(a)) - Number(seen(b))));
    const used = new Set<string>();
    let picked = 0;
    while (picked < perSkill && tiers.some(t => t.length)) {
      for (const tier of tiers) {
        if (picked >= perSkill) break;
        while (tier.length) {
          const q = tier.shift()!;
          const k = knowledgeKey(q);
          if (used.has(k)) continue;
          used.add(k);
          out.push(q);
          picked++;
          break;
        }
      }
    }
  }
  return shuffleArray(out, rand);
}

export type TrialScore = Record<QuestionSkill, { correct: number; total: number }>;
export const emptyTrialScore = (): TrialScore =>
  Object.fromEntries(TRIAL_SKILLS.map(s => [s, { correct: 0, total: 0 }])) as TrialScore;

// 抽題不足時不可把缺少的能力視為已測完，也不以降低門檻替代完整測驗。
export function completeTrial(questions: Question[], strict = false): boolean {
  const perSkill = strict ? TRIAL_STRICT.perSkill : TRIAL_PASS.perSkill;
  return questions.length === TRIAL_SKILLS.length * perSkill
    && TRIAL_SKILLS.every(skill => {
      const group = questions.filter(q => questionSkill(q) === skill);
      return group.length === perSkill
        && new Set(group.map(knowledgeKey)).size === perSkill;
    });
}

export function trialPassed(score: TrialScore, strict: boolean): boolean {
  const rule = strict ? TRIAL_STRICT : TRIAL_PASS;
  if (!TRIAL_SKILLS.every(skill => {
    const item = score[skill];
    return item && item.total === rule.perSkill
      && Number.isInteger(item.correct) && item.correct >= 0 && item.correct <= item.total;
  })) return false;
  return TRIAL_SKILLS.reduce((sum, skill) => sum + score[skill].correct, 0) >= rule.total
    && TRIAL_SKILLS.every(skill => score[skill].correct >= rule.each);
}

// ---------- 守門試煉：針對練習 → 單項補考 ----------
// 僅限普通 24 題試煉：完整作答、總分 >= 18、恰有一項分數為 2/6 或 3/6、其餘皆 >= 4/6。
// 先無損練習 3 題，再整組替換該項的 6 題（難度 1/2/3 各 2 題，排除原試卷與練習知識點）重新呼叫 trialPassed(next, false)。
// 每區滾動 24 小時最多一次；進入補考前原子消耗資格，重載不可重抽。
export const TRIAL_RETAKE_PRACTICE = 3;
export const TRIAL_RETAKE_WINDOW_MS = DAY;

export type TrialRetakeStatus = 'eligible' | 'practiced' | 'consumed';

export interface TrialRetakeRecord {
  score: TrialScore;
  weakSkill: QuestionSkill;
  excludedKeys: string[];
  speakingVerified: boolean;
  createdAt: number;
  expiresAt: number;
  status: TrialRetakeStatus;
  usedAt?: number;
}

export function eligibleRetakeSkill(score: TrialScore, strict: boolean): QuestionSkill | null {
  if (strict) return null;
  if (!TRIAL_SKILLS.every(s => {
    const it = score[s];
    return it && it.total === TRIAL_PASS.perSkill
      && Number.isInteger(it.correct) && it.correct >= 0 && it.correct <= it.total;
  })) return null;
  const total = TRIAL_SKILLS.reduce((sum, s) => sum + score[s].correct, 0);
  if (total < TRIAL_PASS.total) return null;
  const failing = TRIAL_SKILLS.filter(s => score[s].correct < TRIAL_PASS.each);
  if (failing.length !== 1) return null;
  const weak = failing[0];
  return score[weak].correct >= 2 && score[weak].correct <= 3 ? weak : null;
}

export function canIssueRetake(prev: TrialRetakeRecord | undefined, at: number): boolean {
  if (!prev) return true;
  if (prev.status === 'consumed') {
    const cooldownEnd = (prev.usedAt ?? prev.createdAt) + TRIAL_RETAKE_WINDOW_MS;
    return at >= cooldownEnd;
  }
  return at >= prev.expiresAt;
}

export function retakeAvailable(rec: TrialRetakeRecord | undefined, now: number): boolean {
  if (!rec) return false;
  if (rec.status === 'consumed') return false;
  return now < rec.expiresAt;
}

export function retakeQuestions(
  levelIdx: number,
  skill: QuestionSkill,
  excludedKeys: readonly string[],
  count: number,
  rand: () => number = Math.random,
): Question[] {
  const excluded = new Set(excludedKeys);
  const index = regionIndex(levelIdx);
  const list = [...index.values()].flat().filter(q => questionSkill(q) === skill && !excluded.has(knowledgeKey(q)));
  const tiers = ([1, 2, 3] as const).map(d => shuffleArray(list.filter(q => questionDifficulty(q) === d), rand));
  const used = new Set<string>();
  const out: Question[] = [];
  while (out.length < count && tiers.some(t => t.length > 0)) {
    for (const tier of tiers) {
      if (out.length >= count) break;
      while (tier.length > 0) {
        const q = tier.shift()!;
        const k = knowledgeKey(q);
        if (used.has(k)) continue;
        used.add(k);
        out.push(q);
        break;
      }
    }
  }
  return shuffleArray(out, rand);
}

export function completeRetakeSet(questions: readonly Question[], skill: QuestionSkill, count: number, excludedKeys: readonly string[]): boolean {
  if (questions.length !== count) return false;
  const excluded = new Set(excludedKeys);
  const keys = new Set<string>();
  for (const q of questions) {
    if (questionSkill(q) !== skill) return false;
    const k = knowledgeKey(q);
    if (excluded.has(k) || keys.has(k)) return false;
    keys.add(k);
  }
  return true;
}

export function applyRetakeScore(rec: TrialRetakeRecord, correct: number, total: number): { score: TrialScore; passed: boolean } {
  const next: TrialScore = {
    ...rec.score,
    [rec.weakSkill]: { correct, total },
  };
  return { score: next, passed: trialPassed(next, false) };
}

// 高標試煉智慧導流：高標準未通過時，若總分 <= 32、任一項 <= 6/10 或近期連續失敗 >= 2 次，
// 優先推薦修復封印改走 24 題普通試煉（保留玩家自行重考高標權限，不降標準、不加冷卻）。
export function shouldRecommendSeal(score: TrialScore, strict: boolean, recentStrictFails = 0): boolean {
  if (!strict) return false;
  if (recentStrictFails >= 2) return true;
  const total = TRIAL_SKILLS.reduce((sum, s) => sum + (score[s]?.correct ?? 0), 0);
  if (total <= 32) return true;
  return TRIAL_SKILLS.some(s => (score[s]?.correct ?? 0) <= 6);
}

// 當區封印缺口練習：直接選出此區「未學、到期、缺雙題文法或已達跨日間隔」之知識點題目
export function sealPracticeQuestions(
  levelIdx: number,
  knowledge: Record<string, KnowledgeRecord>,
  now: number,
  count = 10,
  rand: () => number = Math.random,
): Question[] {
  const index = regionIndex(levelIdx);
  const buckets: Question[][] = [[], [], [], []];
  for (const [k, qs] of index.entries()) {
    if (!k.startsWith('w:') && !k.startsWith('g:')) continue;
    if (qs.length === 0) continue;
    const rec = knowledge[k];
    if (!rec || rec.wins.length === 0) {
      buckets[0].push(qs[Math.floor(rand() * qs.length)]);
    } else if (k.startsWith('g:') && new Set(rec.items ?? []).size < 2) {
      const seenItems = new Set(rec.items ?? []);
      const fresh = qs.filter(q => !seenItems.has(questionKey(q)));
      if (fresh.length > 0) buckets[1].push(fresh[Math.floor(rand() * fresh.length)]);
    } else if (!isStable(rec, k) && rec.dueAt <= now) {
      buckets[2].push(qs[Math.floor(rand() * qs.length)]);
    } else if (!isStable(rec, k) && (now - rec.wins[rec.wins.length - 1] >= STABLE_GAP)) {
      buckets[3].push(qs[Math.floor(rand() * qs.length)]);
    }
  }
  const out: Question[] = [];
  for (const bucket of buckets) {
    for (const q of shuffleArray(bucket, rand)) {
      if (out.length >= count) return out;
      out.push(q);
    }
  }
  return out;
}

// 單機卡關救援與記憶遠征（經 Monte Carlo A/B/C 實測＋Codex 01a28fea 審查）：
// - 弱點遠征：4 題弱項＋2 題同區跨技能情境題（絕不改寫 trialPassed / sealMet 旗標）
// - 記憶遠征：6 題串起閱讀／聽力／書寫／口說跨情境複習
// - 獎勵上限：單次金幣 <= 450、礦石 <= 1，且同卡點／每日遠征在 saveStore 鎖定每日最多領取一次，避免故意刷敗
export const EXPEDITION_SIZE = 6;
export const EXPEDITION_REWARD_GOLD_CAP = 450;
export const EXPEDITION_REWARD_ORE_CAP = 1;

export function rescueRewardFor(okCount: number): { gold: number; ore: number } {
  const safeOk = Number.isFinite(okCount) ? Math.max(0, Math.min(EXPEDITION_SIZE, Math.floor(okCount))) : 0;
  return {
    gold: Math.min(EXPEDITION_REWARD_GOLD_CAP, 150 + safeOk * 35),
    ore: Math.min(EXPEDITION_REWARD_ORE_CAP, 1),
  };
}

export function weaknessExpeditionQuestions(
  levelIdx: number,
  weakSkill: QuestionSkill,
  count = EXPEDITION_SIZE,
  rand: () => number = Math.random,
): Question[] {
  const all = [...regionIndex(levelIdx).values()].flat();
  if (all.length === 0) return [];
  const weakPool = shuffleArray(all.filter(q => questionSkill(q) === weakSkill), rand);
  const crossPool = shuffleArray(all.filter(q => questionSkill(q) !== weakSkill), rand);
  const used = new Set<string>();
  const out: Question[] = [];
  const pickFrom = (pool: Question[], limit: number) => {
    for (const q of pool) {
      if (out.length >= limit) break;
      const k = knowledgeKey(q);
      if (used.has(k)) continue;
      used.add(k);
      out.push(q);
    }
  };
  const weakTarget = Math.min(count, Math.max(1, count - 2));
  pickFrom(weakPool, weakTarget);
  pickFrom(crossPool, count);
  pickFrom(weakPool, count);
  pickFrom(shuffleArray(all, rand), count);
  return out;
}

export function memoryExpeditionQuestions(
  levelIdx: number,
  rand: () => number = Math.random,
): Question[] {
  const all = [...regionIndex(levelIdx).values()].flat();
  if (all.length === 0) return [];
  const order: QuestionSkill[] = ['reading', 'listening', 'writing', 'speaking', 'listening', 'reading'];
  const pools = new Map<QuestionSkill, Question[]>();
  for (const sk of TRIAL_SKILLS) pools.set(sk, shuffleArray(all.filter(q => questionSkill(q) === sk), rand));
  const used = new Set<string>();
  const out: Question[] = [];
  for (const sk of order) {
    const src = pools.get(sk) ?? [];
    const pick = src.find(q => !used.has(knowledgeKey(q))) ?? all.find(q => !used.has(knowledgeKey(q)));
    if (!pick) continue;
    used.add(knowledgeKey(pick));
    out.push(pick);
  }
  return out;
}
