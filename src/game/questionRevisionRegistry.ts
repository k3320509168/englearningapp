import type { Question } from './types';

export interface QuestionRevisionPatcher {
  revisedQuestion: (q: Question) => Question;
  revisedLexicalKeys: ReadonlyArray<readonly [string, string]>;
}

let activePatcher: QuestionRevisionPatcher | null = null;

/** 註冊題庫修訂補丁，使舊存檔遷移與背景修訂能共用同一份修訂邏輯而不強制將龐大補丁包進首屏程式包。 */
export function registerQuestionRevisions(patcher: QuestionRevisionPatcher): void {
  activePatcher = patcher;
}

/** 取得已載入的題庫修訂補丁；若尚未載入則回傳 null，等待背景或按需載入後再修訂。 */
export function getQuestionRevisions(): QuestionRevisionPatcher | null {
  return activePatcher;
}

/** 判斷存檔狀態物件中是否帶有已記錄的題目（圖鑑、錯題或知識點）。 */
export function hasSavedQuestionRecords(state: unknown): boolean {
  if (!state || typeof state !== 'object') return false;
  const s = state as Record<string, unknown>;
  return ['codex', 'mistakes', 'knowledge'].some(
    k => s[k] && typeof s[k] === 'object' && Object.keys(s[k] as object).length > 0,
  );
}
