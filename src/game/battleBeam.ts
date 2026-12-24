// 答題→戰場屬性光束事件匯流排（純瀏覽器 DOM 視覺層，不影響傷害、獎勵與計時）
import { BATTLE_LOGICAL_HEIGHT, BATTLE_LOGICAL_WIDTH, formationChestPoint } from './battleFormation';

export interface BeamRequest {
  id: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
  light: string;
  durationMs: number;
  isMobile: boolean;
  calm: boolean;
}

type BeamListener = (req: BeamRequest | 'clear') => void;

const listeners = new Set<BeamListener>();
let lastOrigin: { x: number; y: number; at: number } | null = null;
let beamSeq = 0;

/** 記錄本次作答觸發元件的螢幕中心（按鈕點擊或鍵盤 A~D / Enter 皆共用同一元素） */
export function recordBeamOrigin(el: Element | null | undefined): void {
  if (!el || typeof el.getBoundingClientRect !== 'function') return;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return;
  lastOrigin = { x: r.left + r.width / 2, y: r.top + r.height / 2, at: performance.now() };
}

/** 依目前 Phaser FIT 畫布實際矩形與共用固定隊形換算攻擊角色胸口座標 */
function fighterScreenPoint(partyIndex: number): { x: number; y: number } | null {
  const canvas = document.querySelector<HTMLCanvasElement>('.is-battle .game-canvas canvas');
  if (!canvas) return null;
  const r = canvas.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const pt = formationChestPoint(partyIndex);
  return {
    x: r.left + (pt.x / BATTLE_LOGICAL_WIDTH) * r.width,
    y: r.top + (pt.y / BATTLE_LOGICAL_HEIGHT) * r.height,
  };
}

/** 當 battleStore 已完成結算並產生 attack/shieldHit 事件時呼叫，僅播放視覺光束 */
export function fireAnswerBeam(opts: {
  color: string;
  light: string;
  partyIndex: number;
  partyCount?: number;
  calm: boolean;
}): void {
  if (listeners.size === 0) return;
  const target = fighterScreenPoint(opts.partyIndex);
  if (!target) return;
  const now = performance.now();
  const panel = document.querySelector('.is-battle .answer-panel');
  const fallbackRect = panel?.getBoundingClientRect();
  const origin = lastOrigin && now - lastOrigin.at <= 1200
    ? lastOrigin
    : fallbackRect
      ? { x: fallbackRect.left + fallbackRect.width / 2, y: fallbackRect.top + fallbackRect.height / 2 }
      : { x: target.x, y: target.y + 120 };
  lastOrigin = null;
  const isMobile = window.innerWidth <= 560;
  const req: BeamRequest = {
    id: ++beamSeq,
    fromX: origin.x,
    fromY: origin.y,
    toX: target.x,
    toY: target.y,
    color: opts.color,
    light: opts.light,
    durationMs: isMobile ? 150 : 170,
    isMobile,
    calm: opts.calm,
  };
  for (const fn of listeners) fn(req);
}

export function clearAnswerBeams(): void {
  lastOrigin = null;
  for (const fn of listeners) fn('clear');
}

export function subscribeAnswerBeams(fn: BeamListener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
