// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import TransferModal from '../components/TransferModal';
import { initialSave, useSaveStore } from '../store/saveStore';
import { DEFAULT_CHARACTER } from './character';
import {
  TRANSFER_DELAY, TRANSFER_PRACTICE_ITEMS, checkFlag, exposureFlag, practiceFlag, reopenedFlag, startFlag,
} from './transferPractice';

let root: Root;

async function click(text: string) {
  const button = [...document.querySelectorAll('button')].find(b => b.textContent?.includes(text));
  expect(button, `button matching "${text}"`).toBeTruthy();
  await act(async () => button!.click());
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
});

afterEach(async () => {
  await act(async () => root.unmount());
});

it('LE-03：練習、第一批延後檢核、第二批平行檢核、曝光與無重複累積證據', async () => {
  const eightDaysAgo = Date.now() - TRANSFER_DELAY - 60_000;
  useSaveStore.setState({
    ...structuredClone(initialSave),
    character: { ...DEFAULT_CHARACTER },
    storySeen: [
      ...TRANSFER_PRACTICE_ITEMS.map(item => practiceFlag(item.id)),
      startFlag(eightDaysAgo),
    ],
  });

  await act(async () => root.render(<TransferModal />));
  // 動態 import transferCheckItems 需要一個 microtask flush
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });

  // 第一批第一題：exhibit 已記錄曝光
  expect(document.body.textContent).toContain('展覽手冊');
  expect(useSaveStore.getState().storySeen).toContain(exposureFlag('exhibit'));
  await click('Remove the workplace before sending the layout to print.');

  // 第一批第二題：workshop 已記錄曝光
  await act(async () => { await new Promise(r => setTimeout(r, 10)); });
  expect(document.body.textContent).toContain('工作坊教材');
  expect(useSaveStore.getState().storySeen).toContain(exposureFlag('workshop'));
  await click('Share the exercise sheet alongside the recording');

  // 第一批完成：顯示兩題成績，並提供第二組平行加測入口
  expect(document.body.textContent).toContain('延後檢核完成');
  expect(document.body.textContent).toContain('首次作答答對 2 / 2 題。');
  await click('加測平行情境');

  // 第二批兩題：shuttle 與 clinic，家族與第一批及練習題不重疊
  expect(document.body.textContent).toContain('接駁車調度');
  expect(useSaveStore.getState().storySeen).toContain(exposureFlag('shuttle'));
  await click('Seat the two wheelchair users on the low-floor minibus');

  await act(async () => { await new Promise(r => setTimeout(r, 10)); });
  expect(document.body.textContent).toContain('疫苗領取站');
  expect(useSaveStore.getState().storySeen).toContain(exposureFlag('clinic'));
  await click('Schedule pickup right after the cooling log is signed at eight');

  // 全部平行檢核耗盡後顯示明確提示，且同題不可重複累積證據
  expect(document.body.textContent).toContain('平行加測首次答對 2 / 2 題。');
  expect(document.body.textContent).toContain('沒有更多新題可測');
  const evidenceBefore = useSaveStore.getState().learningEvidence;
  expect(evidenceBefore).toHaveLength(4);
  expect(new Set(evidenceBefore.map(e => e.family)).size).toBe(4);
});

it('LE-03 審查邊界：曝光後重開不計首次陌生證據、練習錯答保留首答紀錄、寫入異常不分裂狀態', async () => {
  const eightDaysAgo = Date.now() - TRANSFER_DELAY - 60_000;
  // 1) 練習首錯後再對：首答應為 incorrect，不應把重試誤報成一次就對
  useSaveStore.setState({
    ...structuredClone(initialSave),
    character: { ...DEFAULT_CHARACTER },
  });
  await act(async () => root.render(<TransferModal />));
  await click('Keep the reading room');
  await click('Move the meeting downstairs');
  expect(useSaveStore.getState().learningEvidence).toHaveLength(1);
  expect(useSaveStore.getState().learningEvidence[0]).toMatchObject({ itemId: 'transfer:library', outcome: 'incorrect' });
  expect(useSaveStore.getState().storySeen).toContain(practiceFlag('library'));

  // 2) 檢核題先前已曝光但未作答 -> 重開應提示僅供練習且不寫入首次陌生證據
  await act(async () => root.unmount());
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
  useSaveStore.setState({
    ...structuredClone(initialSave),
    character: { ...DEFAULT_CHARACTER },
    storySeen: [
      ...TRANSFER_PRACTICE_ITEMS.map(item => practiceFlag(item.id)),
      startFlag(eightDaysAgo),
      exposureFlag('exhibit'),
    ],
  });
  await act(async () => root.render(<TransferModal />));
  await act(async () => { await new Promise(r => setTimeout(r, 20)); });
  expect(document.body.textContent).toContain('此題先前已曝光過題面，本次作答僅供練習');
  await click('Remove the workplace before sending the layout to print.');
  expect(useSaveStore.getState().storySeen).toContain(checkFlag('exhibit', 1));
  expect(useSaveStore.getState().storySeen).toContain(reopenedFlag('exhibit'));
  expect(useSaveStore.getState().learningEvidence).toEqual([]);

  // 3) 若原子寫入拋錯，記憶體不殘留無證據的檢核旗標
  const spy = vi.spyOn(useSaveStore.getState(), 'recordTransferProgress').mockImplementation(() => {
    throw new Error('quota');
  });
  await act(async () => { await new Promise(r => setTimeout(r, 10)); });
  await click('Share the exercise sheet alongside the recording');
  expect(document.body.textContent).toContain('儲存空間不足');
  expect(useSaveStore.getState().storySeen).not.toContain(checkFlag('workshop', 2));
  spy.mockRestore();

  // 4) 若真實底層 localStorage.setItem 空間不足拋錯，commitTransfer 也必須偵測失敗並顯示警告，且不計入重開題分數
  const storageSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota');
  });
  await click('Share the exercise sheet alongside the recording');
  expect(document.body.textContent).toContain('儲存空間不足');
  expect(document.body.textContent).toContain('首次陌生檢核答對 1 / 1 題（另 1 題曾曝光題面重開');
  storageSpy.mockRestore();
});
