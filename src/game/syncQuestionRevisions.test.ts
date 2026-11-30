// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Question } from './types';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

const oldQ: Question = {
  type: 'choice',
  skill: 'reading',
  difficulty: 1,
  desc: '【舊題測試】Pick the right word.',
  options: ['A. alpha', 'B. beta', 'C. gamma', 'D. delta'],
  ans: 'A',
  explain: '舊版解析',
};

const fixedQ: Question = {
  ...oldQ,
  desc: '【新題測試】Pick the right word carefully.',
  explain: '新版解析',
};

const mockWrite = vi.fn();
const mockFetch = vi.fn();
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => ({
      insert: () => ({ eq: () => ({ select: () => ({ maybeSingle: mockWrite }) }) }),
      update: () => ({ eq: () => ({ select: () => ({ maybeSingle: mockWrite }) }) }),
      select: () => ({ eq: () => ({ maybeSingle: mockFetch }) }),
    }),
    auth: { onAuthStateChange: () => {} },
  }),
}));

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock('./questionRevisions');
  vi.restoreAllMocks();
});

it('全新玩家無題目紀錄時不下載修訂包；並可去重併發載入、於失敗後重試、並確保不觸發多餘訂閱通知', async () => {
  const { useSaveStore, initialSave } = await import('../store/saveStore');
  const { registerQuestionRevisions } = await import('./questionRevisionRegistry');
  const { syncSavedQuestionRevisions } = await import('./syncQuestionRevisions');
  const { questionKey } = await import('./battle');

  useSaveStore.setState({ ...structuredClone(initialSave) });
  const loader = vi.fn(async () => {});
  await syncSavedQuestionRevisions(loader);
  expect(loader).not.toHaveBeenCalled();

  useSaveStore.setState({
    ...structuredClone(initialSave),
    codex: { [questionKey(oldQ)]: { question: oldQ, correct: 2, wrong: 0, firstSeenAt: 1 } },
  });

  // 第一次載入失敗應清除 in-flight 狀態，允許後續重試成功
  const failWait = deferred<void>();
  const failLoader = vi.fn(() => failWait.promise);
  const firstAttempt = syncSavedQuestionRevisions(failLoader);
  failWait.reject(new Error('network error'));
  await expect(firstAttempt).rejects.toThrow('network error');

  // 兩次並行呼叫只會觸發一次載入 Promise
  const okWait = deferred<void>();
  const okLoader = vi.fn(async () => {
    await okWait.promise;
    registerQuestionRevisions({
      revisedQuestion: (q) => (q.desc === oldQ.desc ? fixedQ : q),
      revisedLexicalKeys: [],
    });
  });

  const p1 = syncSavedQuestionRevisions(okLoader);
  const p2 = syncSavedQuestionRevisions(okLoader);
  expect(okLoader).toHaveBeenCalledTimes(1);

  // 補丁載入完成前即使已有舊題作答物件傳入 recordAnswer，載入完成後也會就地整理並讓後續 recordAnswer 寫回新鍵
  okWait.resolve();
  await Promise.all([p1, p2]);

  expect(Object.keys(useSaveStore.getState().codex)).toEqual([questionKey(fixedQ)]);
  expect(useSaveStore.getState().codex[questionKey(fixedQ)].question).toEqual(fixedQ);

  // 無需再修訂時呼叫 reconcileRevisions 不應觸發狀態物件變更通知或 persist 寫入 localStorage
  const listener = vi.fn();
  const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
  const unsub = useSaveStore.subscribe(listener);
  useSaveStore.getState().reconcileRevisions();
  expect(listener).not.toHaveBeenCalled();
  expect(setItemSpy).not.toHaveBeenCalled();
  unsub();
  setItemSpy.mockRestore();

  // 以舊題物件呼叫 recordAnswer 時應自動對應修訂後新鍵累加成績
  useSaveStore.getState().recordAnswer(oldQ, true, true);
  expect(Object.keys(useSaveStore.getState().codex)).toEqual([questionKey(fixedQ)]);
  expect(useSaveStore.getState().codex[questionKey(fixedQ)].correct).toBe(3);
});

it('多頁籤經 localStorage rehydrate 後再觸發 syncSavedQuestionRevisions，仍能將舊版圖鑑／錯題補上修訂', async () => {
  const { useSaveStore, initialSave, SAVE_VERSION } = await import('../store/saveStore');
  const { registerQuestionRevisions } = await import('./questionRevisionRegistry');
  const { syncSavedQuestionRevisions } = await import('./syncQuestionRevisions');
  const { questionKey } = await import('./battle');

  const legacyState = {
    ...structuredClone(initialSave),
    codex: { [questionKey(oldQ)]: { question: oldQ, correct: 1, wrong: 1, firstSeenAt: 10 } },
    mistakes: { [questionKey(oldQ)]: { question: oldQ, wrongCount: 1, box: 0, dueAt: 50, lastWrongAt: 20 } },
  };
  localStorage.setItem('english-rpg-save', JSON.stringify({ state: legacyState, version: SAVE_VERSION - 1 }));
  await useSaveStore.persist.rehydrate();
  expect(Object.keys(useSaveStore.getState().codex)).toEqual([questionKey(oldQ)]);

  await syncSavedQuestionRevisions(async () => {
    registerQuestionRevisions({
      revisedQuestion: (q) => (q.desc === oldQ.desc ? fixedQ : q),
      revisedLexicalKeys: [],
    });
  });

  expect(Object.keys(useSaveStore.getState().codex)).toEqual([questionKey(fixedQ)]);
  expect(Object.keys(useSaveStore.getState().mistakes)).toEqual([questionKey(fixedQ)]);
});

it('雲端還原等待補丁下載期間若本機存檔有異動，應重新顯示衝突而不覆蓋本機資料', async () => {
  const wait = deferred<{ revisedQuestion: (q: Question) => Question; revisedLexicalKeys: [] }>();
  vi.doMock('./questionRevisions', async () => {
    const { registerQuestionRevisions } = await import('./questionRevisionRegistry');
    const resolved = await wait.promise;
    registerQuestionRevisions(resolved);
    return resolved;
  });
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');

  const { SAVE_KEY, applyCloud, useCloudStore } = await import('../cloud/cloudSave');
  const { SAVE_VERSION, initialSave } = await import('../store/saveStore');
  const { questionKey } = await import('./battle');

  const initialLocal = JSON.stringify({ state: { ...structuredClone(initialSave), gold: 100 }, version: SAVE_VERSION });
  localStorage.setItem(SAVE_KEY, initialLocal);
  useCloudStore.setState({ status: 'syncing', user: { id: 'u1' } as never, lastSync: null, error: '', loginError: '', conflict: null });

  const cloudSnapshot = {
    updatedAt: 'cloud-ts-1',
    data: {
      version: SAVE_VERSION,
      state: {
        ...structuredClone(initialSave),
        gold: 999,
        codex: { [questionKey(oldQ)]: { question: oldQ, correct: 1, wrong: 0, firstSeenAt: 1 } },
      },
    },
  };

  // 未明確傳入 expectedLocal（syncOnLogin 自動還原情境）也應於補丁載入後比對入口前之本地快照，防止覆寫本機新增進度
  const promise = applyCloud(cloudSnapshot);
  const newerLocal = JSON.stringify({ state: { ...structuredClone(initialSave), gold: 555 }, version: SAVE_VERSION });
  localStorage.setItem(SAVE_KEY, newerLocal);

  wait.resolve({
    revisedQuestion: (q) => (q.desc === oldQ.desc ? fixedQ : q),
    revisedLexicalKeys: [],
  });
  await promise;

  expect(localStorage.getItem(SAVE_KEY)).toBe(newerLocal);
  expect(useCloudStore.getState().status).toBe('conflict');
  expect(useCloudStore.getState().conflict?.notice).toContain('重新比較');
});
