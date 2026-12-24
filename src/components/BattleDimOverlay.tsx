import { useEffect, useRef } from 'react';
import { clearBattleDim, subscribeBattleDim } from '../game/battleDim';
import { useBattleStore } from '../store/battleStore';

/** 全框戰場暗化層：位於 .game-canvas 背景與 Phaser 畫布之間，同步壓暗 FIT 外圍延伸區避免露亮邊。 */
export default function BattleDimOverlay() {
  const elRef = useRef<HTMLDivElement>(null);
  const active = useBattleStore(s => s.active);
  const stageIdx = useBattleStore(s => s.stageIdx);

  useEffect(() => {
    let holdTimer: number | null = null;
    let fadeTimer: number | null = null;
    const clearTimers = () => {
      if (holdTimer !== null) { window.clearTimeout(holdTimer); holdTimer = null; }
      if (fadeTimer !== null) { window.clearTimeout(fadeTimer); fadeTimer = null; }
    };
    const reset = () => {
      clearTimers();
      const el = elRef.current;
      if (!el) return;
      el.style.transition = 'opacity 80ms linear';
      el.style.opacity = '0';
    };
    const unsub = subscribeBattleDim(msg => {
      if (msg === 'clear') { reset(); return; }
      const el = elRef.current;
      if (!el) return;
      clearTimers();
      el.style.backgroundColor = msg.color;
      el.style.transition = `opacity ${msg.fadeInMs}ms linear`;
      el.style.opacity = String(msg.alpha);
      holdTimer = window.setTimeout(() => {
        holdTimer = null;
        if (!elRef.current) return;
        elRef.current.style.transition = `opacity ${msg.fadeOutMs}ms linear`;
        elRef.current.style.opacity = '0';
        fadeTimer = window.setTimeout(() => { fadeTimer = null; }, msg.fadeOutMs + 20);
      }, msg.fadeInMs + msg.holdMs);
    });
    const onVis = () => { if (document.hidden) clearBattleDim(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVis);
      clearTimers();
    };
  }, []);

  useEffect(() => { clearBattleDim(); }, [active, stageIdx]);

  return <div ref={elRef} className="game-canvas-dim" aria-hidden="true" />;
}
