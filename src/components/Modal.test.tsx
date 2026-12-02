// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Modal from './Modal';

let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  document.body.innerHTML = '<div id="root"></div>';
  root = createRoot(document.getElementById('root')!);
});

afterEach(async () => {
  await act(async () => root.unmount());
});

it('traps Tab focus, keeps parent below nested modal even when onClose changes, and restores focus on close', async () => {
  const onParentClose = vi.fn();
  const onChildClose = vi.fn();

  function Harness() {
    const [openParent, setOpenParent] = useState(false);
    const [openChild, setOpenChild] = useState(false);
    const [tick, setTick] = useState(0);
    return (
      <div className="game-shell">
        <button id="opener" onClick={() => setOpenParent(true)}>開啟</button>
        {openParent && (
          <Modal
            title={`父視窗 ${tick}`}
            onClose={() => {
              onParentClose();
              setOpenParent(false);
            }}
          >
            <button id="rerender-parent" onClick={() => setTick(t => t + 1)}>重繪</button>
            <button id="open-child" onClick={() => setOpenChild(true)}>開子層</button>
            {openChild && (
              <Modal
                title="子視窗"
                onClose={() => {
                  onChildClose();
                  setOpenChild(false);
                }}
              >
                <button id="child-btn">子按鈕</button>
              </Modal>
            )}
          </Modal>
        )}
      </div>
    );
  }

  await act(async () => root.render(<Harness />));
  const opener = document.getElementById('opener')!;
  opener.focus();
  await act(async () => opener.click());

  const dialogsAfterParent = document.querySelectorAll('[role="dialog"]');
  expect(dialogsAfterParent).toHaveLength(1);
  expect(dialogsAfterParent[0].contains(document.activeElement)).toBe(true);

  await act(async () => document.getElementById('open-child')!.click());
  expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(2);

  // 父層重繪改變 onClose closure，仍不得把父層插回堆疊頂端
  await act(async () => document.getElementById('rerender-parent')!.click());
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  expect(onChildClose).toHaveBeenCalledTimes(1);
  expect(onParentClose).not.toHaveBeenCalled();

  // Tab 在父視窗可聚焦控制項內循環
  const closeParentBtn = document.querySelector('[role="dialog"] [aria-label="關閉"]') as HTMLElement;
  const openChildBtn = document.getElementById('open-child')!;
  openChildBtn.focus();
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  });
  expect(document.activeElement).toBe(closeParentBtn);

  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  expect(onParentClose).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(opener);
});

it('ignores hidden/display-none controls in focus trap and isolates nested .hud modals without locking alerts', async () => {
  function HudHarness() {
    const [openHudModal, setOpenHudModal] = useState(false);
    return (
      <div className="game-shell">
        <div className="game-canvas" />
        <section className="hud">
          <button id="hud-trigger" onClick={() => setOpenHudModal(true)}>發動技能</button>
          {openHudModal && (
            <Modal title="施放技能" onClose={() => setOpenHudModal(false)}>
              <button id="visible-last">確定</button>
              <input id="hidden-input" type="file" hidden />
              <div style={{ display: 'none' }}><button id="css-hidden">隱藏</button></div>
            </Modal>
          )}
        </section>
        <div className="celebrate" role="alert"><button id="toast-ok">確定</button></div>
      </div>
    );
  }

  await act(async () => root.render(<HudHarness />));
  const canvas = document.querySelector<HTMLElement>('.game-canvas')!;
  const hud = document.querySelector<HTMLElement>('.hud')!;
  const hudBtn = document.getElementById('hud-trigger')!;
  const celebrate = document.querySelector<HTMLElement>('.celebrate')!;

  await act(async () => hudBtn.click());
  expect(canvas.inert).toBe(true);
  expect(Boolean(hud.inert)).toBe(false);
  expect(hudBtn.inert).toBe(true);
  expect(Boolean(celebrate.inert)).toBe(false);

  const visibleLast = document.getElementById('visible-last')!;
  const closeBtn = document.querySelector('[aria-label="關閉"]') as HTMLElement;
  visibleLast.focus();
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  });
  // 應跳過 hidden input 與 display:none 按鈕，直接循環回關閉鈕
  expect(document.activeElement).toBe(closeBtn);

  await act(async () => closeBtn.click());
  expect(canvas.inert).toBe(false);
  expect(hudBtn.inert).toBe(false);
});

it('keeps keyboard focus inside top CloudConflict modal even when Codex word popup is open underneath', async () => {
  function StackHarness() {
    const [showConflict, setShowConflict] = useState(false);
    return (
      <div className="game-shell">
        <Modal title="圖鑑" onClose={() => {}}>
          <div className="codex-popup-overlay" role="dialog" aria-modal="true">
            <button id="codex-audio">播放發音</button>
          </div>
          <button id="open-conflict" onClick={() => setShowConflict(true)}>觸發衝突</button>
        </Modal>
        {showConflict && (
          <Modal title="選擇要保留的存檔" closable={false} onClose={() => {}}>
            <button id="conflict-cloud">雲端的存檔</button>
            <button id="conflict-local">這台裝置的存檔</button>
          </Modal>
        )}
      </div>
    );
  }

  await act(async () => root.render(<StackHarness />));
  await act(async () => document.getElementById('open-conflict')!.click());

  const localBtn = document.getElementById('conflict-local')!;
  const cloudBtn = document.getElementById('conflict-cloud')!;
  localBtn.focus();
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  });
  expect(document.activeElement).toBe(cloudBtn);
  expect(document.activeElement).not.toBe(document.getElementById('codex-audio'));
});
