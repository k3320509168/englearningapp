import type { Question, Stage } from './types';
import type { Decks } from './QuestionData';
import { LEVELS, createDecks, questionSkill } from './QuestionData';
import { BASE_DAMAGE, QUESTION_LIMIT } from './battle';
import { REGIONS } from './regions';

// 黃金之路：只用初始角色（Lv 1、沒有轉職、沒有裝備、沒有夥伴）挑戰。
// 題目從第一個區域一路升到最後一個區域，每個區域 5 關（最後一關是守門頭目），終點是沉默魔王。
// 不能答錯、不能超時；combo 一路累積、困難題 Bonus 讓 combo 翻倍，英文夠強才打得倒魔王。

export const GOLDEN_STAGES_PER_TIER = 5;
export const GOLDEN_TIERS = LEVELS.length;
export const GOLDEN_STAGE_COUNT = GOLDEN_STAGES_PER_TIER * GOLDEN_TIERS;
export const GOLDEN_LEVEL_KEY = 'golden-road';
export const GOLDEN_FINAL_HP = 50_000; // 沉默魔王：約 15 擊

// 英文詞數計算（共用於黃金之路、一般模式長閱讀與長聽力動態給時）
export function englishWordCount(question: Question): number {
  const text = [question.desc, ...(question.options ?? []).map(option => option.replace(/^[A-D][.)]\s*/, ''))].join(' ');
  return text.match(/[A-Za-z]+(?:['’–-][A-Za-z]+)*/g)?.length ?? 0;
}

function countWordsText(text: string): number {
  return text.match(/[A-Za-z]+(?:['’–-][A-Za-z]+)*/g)?.length ?? 0;
}

// 閱讀／聽力選擇題基礎給時：
// - golden：維持每秒 3 詞 + 8 秒（極限挑戰）
// - normal 閱讀：以對應等級程度普通（約 65～70% 通過率）EFL 學習者為基準，每秒 1.6 詞 + 14 秒、底限 25 秒
// - normal 聽力：納入音訊播放時間（speak 詞數 / 1.8）＋選項閱讀（option 詞數 / 2.2）＋思考緩衝 12 秒，底限 25 秒
export const NORMAL_READING_MIN_MS = 25_000;
export const NORMAL_READING_WPS = 1.6;
export const NORMAL_READING_BASE_SEC = 14;
export const NORMAL_LISTENING_SPEAK_WPS = 1.8;
export const NORMAL_LISTENING_OPT_WPS = 2.2;
export const NORMAL_LISTENING_BASE_SEC = 12;

export function listeningBaseLimit(question: Question): number {
  if (questionSkill(question) !== 'listening') return QUESTION_LIMIT;
  const speakWords = countWordsText(question.speak ?? '');
  const optWords = countWordsText((question.options ?? []).map(o => o.replace(/^[A-D][.)]\s*/, '')).join(' '));
  const sec = Math.ceil(speakWords / NORMAL_LISTENING_SPEAK_WPS) + Math.ceil(optWords / NORMAL_LISTENING_OPT_WPS) + NORMAL_LISTENING_BASE_SEC;
  return Math.max(NORMAL_READING_MIN_MS, sec * 1000);
}

export function readingBaseLimit(question: Question, mode: 'normal' | 'golden' | 'skill' = 'normal'): number {
  const sk = questionSkill(question);
  if (mode === 'skill') return QUESTION_LIMIT;
  if (sk === 'listening' && mode === 'normal') return listeningBaseLimit(question);
  if (question.type !== 'choice' || sk !== 'reading') return QUESTION_LIMIT;
  const words = englishWordCount(question);
  if (mode === 'golden') return Math.max(QUESTION_LIMIT, (Math.ceil(words / 3) + 8) * 1000);
  return Math.max(NORMAL_READING_MIN_MS, (Math.ceil(words / NORMAL_READING_WPS) + NORMAL_READING_BASE_SEC) * 1000);
}

// 主線閱讀／聽力題放寬給時後（超過標準 25s 的長題）同步放緩敵人行動條，避免聽讀負荷變成額外受擊
export function readingGaugeScale(question: Question | null | undefined, mode: 'normal' | 'golden' | 'skill'): number {
  if (!question || mode !== 'normal') return 1;
  const baseMs = readingBaseLimit(question, mode);
  return baseMs <= NORMAL_READING_MIN_MS ? 1 : Math.min(1, NORMAL_READING_MIN_MS / baseMs);
}

// 寬容節奏模式（可選，預設關閉、不減獎勵、僅適用主線 normal 模式）：
// 經 100 位基準 vs 30 位 solB 模擬實測（Codex 01a28fea 校準）：
// 給時 ×1.35 配敵人行動條 ×0.68（乘積 0.918 < 1），確保即使滿額等待也不增加總受擊期望；
// 銀髮學習者閱讀逾時次數 271→10（-96.3%、逾時率 0.53%）、聽力逾時 63.5→13（-79.5%、逾時率 0.40%）、戰敗 175→47（-73.1%）；黃金之路與守門試煉維持原標準。
export const GENTLE_PACE_TIME_MULT = 1.35;
export const GENTLE_PACE_GAUGE_MULT = 0.68;

export function applyGentlePaceLimit(limitMs: number, gentlePace: boolean | undefined, mode: 'normal' | 'golden' | 'skill'): number {
  if (!gentlePace || mode !== 'normal') return limitMs;
  return Math.round(limitMs * GENTLE_PACE_TIME_MULT);
}

export function applyGentlePaceGauge(scale: number, gentlePace: boolean | undefined, mode: 'normal' | 'golden' | 'skill'): number {
  if (!gentlePace || mode !== 'normal') return scale;
  return scale * GENTLE_PACE_GAUGE_MULT;
}

// 每秒 3 詞是配置計時的假設，另保留 8 秒判斷與送出。
export function goldenReadingLimit(question: Question): number {
  return readingBaseLimit(question, 'golden');
}

export const goldenTier = (stageIdx: number) => Math.min(GOLDEN_TIERS - 1, Math.floor(stageIdx / GOLDEN_STAGES_PER_TIER));

export function createGoldenDecks(): Decks[] {
  return LEVELS.map(level => createDecks(level));
}

export function generateGoldenStages(decks: Decks[]): Stage[] {
  const stages: Stage[] = [];
  for (let i = 0; i < GOLDEN_STAGE_COUNT; i++) {
    const tier = goldenTier(i);
    const d = decks[tier];
    const isGate = i % GOLDEN_STAGES_PER_TIER === GOLDEN_STAGES_PER_TIER - 1;
    const isFinal = i === GOLDEN_STAGE_COUNT - 1;
    const region = REGIONS[tier]?.name ?? '';
    if (isFinal) stages.push({ name: `第 ${i + 1} 關：沉默魔王`, bossMode: true, kind: 'final', questions: [d.boss()] });
    else if (isGate) stages.push({ name: `第 ${i + 1} 關：${region}守門者`, bossMode: true, questions: [d.boss()] });
    else stages.push({ name: `第 ${i + 1} 關：${region}試煉`, bossMode: false, questions: [d.normal()] });
  }
  return stages;
}

// 怪物血量：照「完美玩家打到這裡時一擊的傷害」設計（模擬約 100 → 3,300，combo 與困難題 Bonus 一路疊上去）。
// 一般關約 2 擊、守門者約 5 擊、沉默魔王約 15 擊，完美通關大約 120 題；中途 combo 斷掉就打不動
export const goldenHitDamage = (tier: number) => BASE_DAMAGE * (2 + 8 * tier);
export function goldenMonsterHp(stageIdx: number, stage: Stage): number {
  if (stage.kind === 'final') return GOLDEN_FINAL_HP;
  const hit = goldenHitDamage(goldenTier(stageIdx));
  return Math.round(stage.bossMode ? hit * 5 : hit * 1.5);
}

export const GOLDEN_TITLE = '掌握古代咒語的超時空勇者';
export const MAIN_TITLE = '語言守護者';
export const GOLDEN_CLEAR_TICKETS = 10;

// 黃金之路極限挑戰里程碑：保留一錯即死、不加存點；首達第 5/15/25/35 關發放徽章稱號與少量英雄券
export const GOLDEN_MILESTONES: readonly { stage: number; tickets: number; badge: string }[] = [
  { stage: 5, tickets: 1, badge: '黃金新星' },
  { stage: 15, tickets: 1, badge: '黃金先鋒' },
  { stage: 25, tickets: 1, badge: '黃金勇者' },
  { stage: 35, tickets: 1, badge: '黃金傳奇' },
];
export const GOLDEN_MAX_MILESTONE_TICKETS = GOLDEN_MILESTONES.reduce((sum, m) => sum + m.tickets, 0);

export function claimableGoldenMilestones(bestReached: number, claimed: readonly number[]) {
  const safeBest = Number.isFinite(bestReached) ? Math.max(0, Math.floor(bestReached)) : 0;
  const seen = new Set(claimed);
  return GOLDEN_MILESTONES.filter(m => safeBest >= m.stage && !seen.has(m.stage));
}
