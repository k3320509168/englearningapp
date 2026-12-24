// 全框戰場暗化事件匯流排：同步暗化 .game-canvas 容器與 FIT 外圍背景，確保 Bonus / 聚光 / 戰敗時不露亮邊。
export interface BattleDimRequest {
  color: string;
  alpha: number;
  fadeInMs: number;
  holdMs: number;
  fadeOutMs: number;
  seq: number;
}

type DimListener = (req: BattleDimRequest | 'clear') => void;

const listeners = new Set<DimListener>();
let dimSeq = 0;

export function triggerBattleDim(opts: {
  color?: string;
  alpha: number;
  fadeInMs: number;
  holdMs: number;
  fadeOutMs: number;
}): void {
  if (listeners.size === 0) return;
  const req: BattleDimRequest = {
    color: opts.color ?? '#09071a',
    alpha: Math.max(0, Math.min(1, opts.alpha)),
    fadeInMs: Math.max(0, opts.fadeInMs),
    holdMs: Math.max(0, opts.holdMs),
    fadeOutMs: Math.max(0, opts.fadeOutMs),
    seq: ++dimSeq,
  };
  for (const fn of listeners) fn(req);
}

export function clearBattleDim(): void {
  dimSeq++;
  for (const fn of listeners) fn('clear');
}

export function subscribeBattleDim(fn: DimListener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
