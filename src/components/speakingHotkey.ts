import { useUiStore } from '../store/uiStore';

/**
 * 判斷目前鍵盤 Enter 是否可以安全觸發語音開始錄音：
 * 1. 排除 defaultPrevented、Modifier 鍵與 IME 組字中事件（isComposing / keyCode 229）。
 * 2. 所屬容器必須仍掛載於 DOM，且未被上層視窗設為 inert 或 aria-hidden（避免穿透最上層彈窗啟動背景麥克風）。
 * 3. 若有阻擋性覆蓋層（studyWord、hintOpen、retreatAsk、celebrations[0]?.blocking、畫面上的 .celebrate）則不觸發。
 * 4. 焦點在輸入欄位、可編輯元素，或非 .mic-btn 的其他按鈕上時，交由控制項自行處理 Enter。
 */
export function canStartSpeakingByEnter(e: KeyboardEvent, containerEl?: HTMLElement | null): boolean {
  if (e.key !== 'Enter' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
  if (e.isComposing || e.keyCode === 229) return false;
  if (containerEl && (!containerEl.isConnected || containerEl.closest('[inert], [aria-hidden="true"]'))) return false;
  const ui = useUiStore.getState();
  if (ui.studyWord || ui.hintOpen || ui.retreatAsk || ui.celebrations[0]?.blocking) return false;
  if (typeof document !== 'undefined') {
    if (document.querySelector('.celebrate')) return false;
    const activeEl = document.activeElement;
    if (
      activeEl instanceof HTMLInputElement ||
      activeEl instanceof HTMLTextAreaElement ||
      activeEl instanceof HTMLSelectElement ||
      (activeEl instanceof HTMLElement && activeEl.isContentEditable)
    ) {
      return false;
    }
    if (activeEl?.tagName === 'BUTTON' && !activeEl.classList.contains('mic-btn')) return false;
  }
  return true;
}
