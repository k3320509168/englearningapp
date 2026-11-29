// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import OpenWritingTaskPanel from '../components/OpenWritingTaskPanel';
import LearningGrowthPanel from '../components/LearningGrowthPanel';
import { initialSave, useSaveStore } from '../store/saveStore';
import { DEFAULT_CHARACTER } from '../game/character';

const mock = vi.hoisted(() => ({
  supported: true,
  callbacks: [] as Array<{
    onStart?: () => void;
    onResult: (r: string[]) => void;
    onError: (e: string) => void;
    onEnd?: () => void;
    stop: ReturnType<typeof vi.fn>;
  }>,
}));

vi.mock('../game/speech', () => ({
  isSpeechRecognitionSupported: () => mock.supported,
  recognitionErrorText: (e: string) => `ASR error: ${e}`,
  createRecognizer: (h: {
    onStart?: () => void;
    onResult: (r: string[]) => void;
    onError: (e: string) => void;
    onEnd?: () => void;
  }) => {
    const stop = vi.fn();
    mock.callbacks.push({ ...h, stop });
    return { start: vi.fn(), stop };
  },
}));

let root: Root;

async function click(text: string) {
  const button = [...document.querySelectorAll('button')].find(b => b.textContent?.includes(text));
  expect(button, `button matching "${text}"`).toBeTruthy();
  await act(async () => button!.click());
}

async function typeText(value: string) {
  const ta = document.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, value);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  mock.supported = true;
  mock.callbacks = [];
  useSaveStore.setState({ ...structuredClone(initialSave), character: { ...DEFAULT_CHARACTER } });
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
});

afterEach(async () => {
  await act(async () => root.unmount());
});

it('LE-06 UI：兩輪互動推進、切換任務時忽略過期 ASR 回呼、鍵盤備援且不冒充語音可信度', async () => {
  await act(async () => root.render(<OpenWritingTaskPanel />));
  await typeText('We should take the forest road because our 2.8 tons wagon exceeds the 2.5 bridge limit.');
  await click('送出評估');
  expect(document.body.textContent).toContain('達標（保守規準）');

  // 推進至第 2 輪，改用鍵盤備援提交（不冒充口說）
  await click('進入第二輪');
  await click('改用鍵盤備援');
  await typeText('Take the forest road since 2.8 exceeds the bridge limit and call the client before 4 p.m.');
  await click('送出（口說改鍵盤）');
  expect(document.body.textContent).toContain('鍵盤備援文字');

  // 啟動 ASR 後模擬真實錯誤 -> 記為 speech_transcript unassessed
  await click('🎙️ 語音作答');
  const firstAsr = mock.callbacks[0];
  await act(async () => { firstAsr.onError('no-speech'); });
  expect(document.body.textContent).toContain('未評量');

  // 再啟動 ASR，未等結果就切換任務 -> 舊 ASR 的延遲 onResult 不得寫入新任務結果或草稿
  await click('🎙️ 語音作答');
  const staleAsr = mock.callbacks[1];
  await click('館藏檔案雙份補件');
  expect(staleAsr.stop).toHaveBeenCalled();
  await act(async () => {
    staleAsr.onResult(['We should take the forest road because our 2.8 tons wagon exceeds the 2.5 bridge limit.']);
  });
  expect((document.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
  expect(useSaveStore.getState().openAssessments).toHaveLength(3);

  const stored = useSaveStore.getState().openAssessments;
  expect(stored.map(s => [s.turn, s.channel, s.verdict])).toEqual([
    [1, 'writing', 'met'],
    [2, 'keyboard_fallback', 'met'],
    [2, 'speech_transcript', 'unassessed'],
  ]);
  expect(JSON.stringify(stored)).not.toContain('wagon');

  // 成長頁同步顯示語音轉錄未驗證可信度提醒與不代表 CEFR 認證聲明
  await act(async () => root.render(<LearningGrowthPanel />));
  expect(document.body.textContent).toContain('互動說寫試點：達標 2 次、未達 0 次、未評 1 次（語音轉錄達標 0 次，尚未驗證發音／環境可信度；鍵盤備援改計文字 1 次）');
  expect(document.body.textContent).toContain('自由說寫程度尚未評量');
  expect(document.body.textContent).toContain('不代表 CEFR 認證');
});
