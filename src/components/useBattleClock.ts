import { answerTiming } from '../game/answerTiming';
import { useEffect } from 'react';
import { useBattleStore } from '../store/battleStore';
import { useUiStore } from '../store/uiStore';

const TICK_MS = 50;

// 依真實經過的時間推進戰鬥計時（畫面卡頓也不會讓時間變慢）。
// 開著設定等視窗、戰鬥提示還沒按「知道了」、祝福等說明還沒點掉、或分頁切到背景時暫停，回來後從暫停處繼續。
export function useBattleClock() {
  useEffect(() => {
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      const ui = useUiStore.getState();
      // 首領的題型反射（M05）等玩家選題型時、獎勵轉盤開啟中也暫停
      if (document.hidden || ui.modal || ui.studyWord || ui.hintOpen || ui.retreatAsk || ui.wheelActive || ui.celebrations[0]?.blocking || useBattleStore.getState().modChoice) return;
      // 電腦休眠等極端情況，最多只算 1 秒
      const b = useBattleStore.getState();
      const ms = Math.min(1000, dt);
      const waits = b.phase === 'answering' ? answerTiming(b.question, b.questionSeq).step(ms) : { systemPauseMs: 0, activePauseMs: 0 };
      b.tick(ms, waits.systemPauseMs, waits.activePauseMs);
    }, TICK_MS);
    return () => window.clearInterval(id);
  }, []);
}
