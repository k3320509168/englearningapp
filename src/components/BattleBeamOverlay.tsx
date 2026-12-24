import { useEffect, useState } from 'react';
import { clearAnswerBeams, subscribeAnswerBeams, type BeamRequest } from '../game/battleBeam';
import { useBattleStore } from '../store/battleStore';

const MAX_CONCURRENT = 2;

/** 全域輕量光束覆蓋層：pointer-events:none、aria-hidden，最多同時 2 條，不影響作答輸入與計時 */
export default function BattleBeamOverlay() {
  const [beams, setBeams] = useState<BeamRequest[]>([]);
  const active = useBattleStore(s => s.active);
  const stageIdx = useBattleStore(s => s.stageIdx);

  useEffect(() => {
    const timers = new Set<number>();
    const unsub = subscribeAnswerBeams(msg => {
      if (msg === 'clear') {
        for (const t of timers) window.clearTimeout(t);
        timers.clear();
        setBeams([]);
        return;
      }
      setBeams(prev => [...prev.slice(-(MAX_CONCURRENT - 1)), msg]);
      const lifeMs = msg.calm ? 150 : msg.durationMs + 140;
      const t = window.setTimeout(() => {
        timers.delete(t);
        setBeams(prev => prev.filter(b => b.id !== msg.id));
      }, lifeMs);
      timers.add(t);
    });
    const onVis = () => { if (document.hidden) clearAnswerBeams(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onVis);
      for (const t of timers) window.clearTimeout(t);
      timers.clear();
    };
  }, []);

  // 換關或離場立即清除殘留光束
  useEffect(() => { clearAnswerBeams(); }, [active, stageIdx]);

  if (!active || beams.length === 0) return null;

  return (
    <div className="beam-overlay" aria-hidden="true">
      {beams.map(b => {
        const dx = b.toX - b.fromX;
        const dy = b.toY - b.fromY;
        const dist = Math.hypot(dx, dy);
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (b.calm) {
          return (
            <span
              key={b.id}
              className="beam-halo is-calm"
              style={{ left: b.toX, top: b.toY, borderColor: b.light }}
            />
          );
        }
        const trailCount = b.isMobile ? 4 : 6;
        return (
          <div key={b.id}>
            <span
              className="beam-streak"
              style={{
                left: b.fromX,
                top: b.fromY,
                width: Math.max(24, dist),
                transform: `rotate(${angle}deg)`,
                background: `linear-gradient(90deg, transparent, ${b.color}, ${b.light})`,
                boxShadow: `0 0 10px ${b.color}`,
                animationDuration: `${b.durationMs}ms`,
              }}
            />
            {Array.from({ length: trailCount }, (_, i) => {
              const p = (i + 1) / (trailCount + 1);
              return (
                <span
                  key={i}
                  className="beam-dot"
                  style={{
                    left: b.fromX + dx * p,
                    top: b.fromY + dy * p,
                    background: i % 2 === 0 ? b.light : b.color,
                    animationDelay: `${Math.round(p * b.durationMs * 0.6)}ms`,
                  }}
                />
              );
            })}
            <span
              className="beam-halo"
              style={{
                left: b.toX,
                top: b.toY,
                borderColor: b.light,
                animationDelay: `${Math.max(40, b.durationMs - 40)}ms`,
              }}
            />
          </div>
        );
      })}
    </div>
  );
}
