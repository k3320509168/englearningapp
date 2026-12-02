// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SummonModal from './SummonModal';
import { initialSave, useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { DEFAULT_CHARACTER } from '../game/character';

vi.mock('../game/art/sprites', () => ({
  heroDataUrl: () => 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
}));

let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.clear();
  Element.prototype.scrollTo = vi.fn();
  useSaveStore.setState({
    ...structuredClone(initialSave),
    character: { ...DEFAULT_CHARACTER },
    tickets: 10,
    settings: { ...initialSave.settings, reduceMotion: false, volume: 0, sfxVolume: 0, musicVolume: 0 },
  });
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
});

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root.unmount());
});

it('settles summon once, lets click skip the <=850ms ritual without double-pulling, and honors reduceMotion', async () => {
  await act(async () => root.render(<SummonModal />));

  const singleBtn = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('召喚 ×1'))!;
  await act(async () => singleBtn.click());
  expect(useSaveStore.getState().tickets).toBe(9);
  expect(document.querySelector('.summon-ritual-stage')).toBeTruthy();

  // 點擊儀式舞台只略過動畫，不可重複扣券
  await act(async () => document.querySelector<HTMLElement>('.summon-ritual-stage')!.click());
  expect(document.querySelector('.summon-ritual-stage')).toBeNull();
  expect(document.querySelectorAll('.summon-results .summon-card')).toHaveLength(1);
  expect(useSaveStore.getState().tickets).toBe(9);

  // 開啟減動畫後應零儀式直接顯示結果
  await act(async () => {
    useSaveStore.setState(s => ({ ...s, settings: { ...s.settings, reduceMotion: true } }));
  });
  const singleBtn2 = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('召喚 ×1'))!;
  await act(async () => singleBtn2.click());
  expect(document.querySelector('.summon-ritual-stage')).toBeNull();
  expect(useSaveStore.getState().tickets).toBe(8);

  // 儀式演出期間按 Esc 只可略過儀式，不可關閉召喚視窗或重抽；略過後再按 Esc 才關閉
  await act(async () => {
    useUiStore.setState({ modal: 'summon' });
    useSaveStore.setState(s => ({ ...s, settings: { ...s.settings, reduceMotion: false } }));
  });
  const singleBtn3 = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('召喚 ×1'))!;
  await act(async () => singleBtn3.click());
  expect(document.querySelector('.summon-ritual-stage')).toBeTruthy();
  expect(useSaveStore.getState().tickets).toBe(7);

  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  expect(document.querySelector('.summon-ritual-stage')).toBeNull();
  expect(useUiStore.getState().modal).toBe('summon');
  expect(useSaveStore.getState().tickets).toBe(7);

  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  expect(useUiStore.getState().modal).toBeNull();
});
