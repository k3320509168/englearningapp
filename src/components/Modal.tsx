import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { keepFocus } from './keepFocus';

// 疊在一起的視窗（例如圖鑑上再開單字學習、或設定上跳出雲端衝突）：Esc、Tab 焦點圈限與背景隔離只由最上層視窗處理
const stack: symbol[] = [];
const modalBackdrops = new Map<symbol, HTMLElement>();
const inertedByModal = new Set<HTMLElement>();
const listeners = new Set<() => void>();

function notifyStack() {
  for (const fn of listeners) fn();
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const STAGE_SHELL_CLASSES = ['map-toolbar', 'game-canvas', 'level-bar', 'hud', 'battle-hud'] as const;

function clearStageInert() {
  for (const el of inertedByModal) {
    el.inert = false;
  }
  inertedByModal.clear();
}

function syncStageInert(shell: HTMLElement | null | undefined, topBackdrop: HTMLElement | undefined) {
  clearStageInert();
  if (!shell || !topBackdrop) return;
  const ancestors = new Set<HTMLElement>();
  for (let cur: HTMLElement | null = topBackdrop; cur && cur !== shell; cur = cur.parentElement) {
    ancestors.add(cur);
  }
  for (const child of [...shell.children]) {
    if (!(child instanceof HTMLElement)) continue;
    if (!STAGE_SHELL_CLASSES.some(cls => child.classList.contains(cls))) continue;
    if (!ancestors.has(child)) {
      child.inert = true;
      inertedByModal.add(child);
    } else {
      // CastConfirm／DefeatModal 等直接掛在 .hud 內時：只隔離不含目前 modal 的手足與上層 .game-canvas，不可將 .hud 本身設為 inert
      let walk: HTMLElement | null = child;
      while (walk && walk !== topBackdrop) {
        let nextWalk: HTMLElement | null = null;
        for (const sub of [...walk.children]) {
          if (!(sub instanceof HTMLElement)) continue;
          if (ancestors.has(sub)) {
            nextWalk = sub;
          } else {
            sub.inert = true;
            inertedByModal.add(sub);
          }
        }
        walk = nextWalk;
      }
    }
  }
}

function isElementVisibleForFocus(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.hasAttribute('hidden')) return false;
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  for (let cur: HTMLElement | null = el; cur; cur = cur.parentElement) {
    const style = getComputedStyle(cur);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(isElementVisibleForFocus);
}

// 共用彈出視窗：具備 Esc 堆疊、Tab 焦點圈限、關閉後焦點還原與下層背景互動隔離。
export default function Modal({
  title,
  ariaLabel: explicitAriaLabel,
  onClose,
  children,
  footer,
  closable = true,
  wide = false,
  variant = 'slate',
}: {
  title: ReactNode;
  ariaLabel?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  closable?: boolean;
  wide?: boolean;
  variant?: 'slate' | 'vellum' | 'astral';
}) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const closableRef = useRef(closable);
  useEffect(() => {
    onCloseRef.current = onClose;
    closableRef.current = closable;
  }, [onClose, closable]);

  useEffect(() => {
    const id = Symbol('modal');
    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdropEl = backdropRef.current;
    const shell = backdropEl?.closest('.game-shell') as HTMLElement | null;
    if (backdropEl) modalBackdrops.set(id, backdropEl);
    stack.push(id);

    const syncTopLayerInert = () => {
      const topId = stack[stack.length - 1];
      const top = topId === id;
      const backdrop = backdropRef.current;
      if (!backdrop) return;
      backdrop.inert = !top;
      if (top) backdrop.removeAttribute('aria-hidden');
      else backdrop.setAttribute('aria-hidden', 'true');

      if (top) {
        syncStageInert(shell ?? (backdrop.closest('.game-shell') as HTMLElement | null), backdrop);
      }
    };
    listeners.add(syncTopLayerInert);
    notifyStack();

    const dialog = dialogRef.current;
    if (dialog && !dialog.contains(document.activeElement)) {
      const first = getFocusableElements(dialog)[0] ?? dialog;
      first.focus({ preventScroll: true });
    }

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== id) return;
      if (e.key === 'Escape') {
        if (
          document.querySelector('.celebrate') ||
          dialogRef.current?.querySelector('.codex-popup-overlay') ||
          dialogRef.current?.querySelector('.summon-ritual-stage')
        ) {
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation();
        if (closableRef.current) onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        if (dialogRef.current.querySelector('.codex-popup-overlay')) return;
        const focusables = getFocusableElements(dialogRef.current);
        if (focusables.length === 0) {
          e.preventDefault();
          dialogRef.current.focus({ preventScroll: true });
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else if (active === last || !dialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };

    // capture：比戰鬥介面的鍵盤處理先收到，避免 Esc 同時讓玩家撤退
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      listeners.delete(syncTopLayerInert);
      modalBackdrops.delete(id);
      const idx = stack.indexOf(id);
      if (idx >= 0) stack.splice(idx, 1);
      if (stack.length === 0) {
        clearStageInert();
      }
      notifyStack();
      if (prevFocused && prevFocused.isConnected) {
        prevFocused.focus({ preventScroll: true });
      }
    };
  }, []);

  const ariaLabel = explicitAriaLabel ?? (typeof title === 'string' ? title : undefined);
  const variantClass = variant === 'slate' ? '' : `surface-${variant}`;

  return (
    <div ref={backdropRef} className="modal-backdrop" onClick={closable ? onClose : undefined}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`modal ${wide ? 'modal-wide' : ''} ${variantClass}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : titleId}
        onClick={e => e.stopPropagation()}
      >
        <header className="modal-head">
          <h2 id={titleId}>{title}</h2>
          {closable && (
            <button className="btn btn-ghost btn-small" onMouseDown={keepFocus} onClick={onClose} aria-label="關閉">
              ✕
            </button>
          )}
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}
