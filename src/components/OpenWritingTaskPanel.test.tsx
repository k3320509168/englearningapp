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
  onResult: null as null | ((r: string[]) => void),
  onError: null as null | ((e: string) => void),
}));

vi.mock('../game/speech', () => ({
  isSpeechRecognitionSupported: () => mock.supported,
  recognitionErrorText: (e: string) => `ASR error: ${e}`,
  createRecognizer: (h: { onResult: (r: string[]) => void; onError: (e: string) => void }) => {
    mock.onResult = h.onResult;
    mock.onError = h.onError;
    return { start: vi.fn(), stop: vi.fn() };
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
  mock.onResult = null;
  mock.onError = null;
  useSaveStore.setState({ ...structuredClone(initialSave), character: { ...DEFAULT_CHARACTER } });
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
});

afterEach(async () => {
  await act(async () => root.unmount());
});

it('LE-06 UI：兩輪互動推進、ASR 失敗標 unassessed、鍵盤備援改計文字且存檔不含原文', async () => {
  await act(async () => root.render(<OpenWritingTaskPanel />));
  // 展開 details 並完成第 1 輪
  await typeText('We should take the forest road because our 2.8 tons wagon exceeds the 2.5 bridge limit.');
  await click('送出評估');
  expect(document.body.textContent).toContain('達標（保守規準）');

  // 推進至第 2 輪（NPC 更新條件），改用鍵盤備援提交（不冒充口說）
  await click('進入第二輪');
  await click('改用鍵盤備援');
  await typeText('Take the forest road since 2.8 exceeds the bridge limit and call the client before 4 p.m.');
  await click('送出（口說改鍵盤）');
  expect(document.body.textContent).toContain('鍵盤備援文字');

  // 模擬語音辨識失敗 -> 自動標為未評量（不冒充口說達標）
  await click('🎙️ 語音作答');
  await act(async () => { mock.onError?.('no-speech'); });
  expect(document.body.textContent).toContain('未評量');

  const stored = useSaveStore.getState().openAssessments;
  expect(stored).toHaveLength(3);
  expect(stored.map(s => [s.turn, s.channel, s.verdict])).toEqual([
    [1, 'writing', 'met'],
    [2, 'keyboard_fallback', 'met'],
    [2, 'speech_transcript', 'unassessed'],
  ]);
  expect(JSON.stringify(stored)).not.toContain('wagon');

  // 成長頁同步顯示試點次數，且維持不代表 CEFR 認證聲明
  await act(async () => root.render(<LearningGrowthPanel />));
  expect(document.body.textContent).toContain('互動說寫試點：達標 2 次、未達 0 次、未評 1 次（可信語音達標 0 次，鍵盤備援改計文字 1 次）');
  expect(document.body.textContent).toContain('自由說寫程度尚未評量');
  expect(document.body.textContent).toContain('不代表 CEFR 認證');
});
