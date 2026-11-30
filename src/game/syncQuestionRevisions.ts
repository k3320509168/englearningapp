import { useSaveStore } from '../store/saveStore';
import { getQuestionRevisions, hasSavedQuestionRecords } from './questionRevisionRegistry';

let inflight: Promise<unknown> | null = null;

/**
 * 若目前存檔帶有既有題目紀錄，則按需載入修訂補丁並就地同步圖鑑、錯題與知識點；
 * 全新玩家不需下載修訂包，且重複或並行呼叫只會觸發一次載入。
 */
export async function syncSavedQuestionRevisions(loadPatcher: () => Promise<unknown> = () => import('./questionRevisions')): Promise<void> {
  if (!hasSavedQuestionRecords(useSaveStore.getState())) return;
  if (!getQuestionRevisions()) {
    inflight ??= loadPatcher().finally(() => { inflight = null; });
    await inflight;
  }
  useSaveStore.getState().reconcileRevisions();
}
