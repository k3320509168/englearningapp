import { openClassAdvance } from './openClassAdvance';
import { classAdvanceMessage } from '../game/growth';
import { BonusOffer } from './BattleHUD';
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useBattleStore } from '../store/battleStore';
import { summarize } from '../game/lesson';
import { questionKey } from '../game/battle';
import { answerLabel } from '../game/answerLabel';
import { useSpeak } from './useSpeak';
import { MAP_SIZE, REGIONS, mapIndexOf, regionOf } from '../game/regions';
import { isPrologue, stageInMap } from '../game/stageLayout';
import { needsSeal, rescueRewardFor, weaknessExpeditionQuestions } from '../game/knowledge';
import { starConditions } from '../game/stars';
import { finishBattle } from '../game/startLevel';
import { useSaveStore } from '../store/saveStore';
import { GOLDEN_CLEAR_TICKETS, GOLDEN_TITLE, MAIN_TITLE } from '../game/golden';
import { LEVELS, questionSkill } from '../game/QuestionData';
import type { Question, QuestionSkill } from '../game/types';
import QuizRunner from './QuizRunner';
import { skillBossDef } from '../game/skillBosses';
import { materialIcon, materialName } from '../game/equipment';
import { TEN_PULL } from '../game/heroes';
import { useUiStore } from '../store/uiStore';
import { keepFocus } from './keepFocus';

// 結算畫面：Boss 後（區段結算）、全區通關、體力耗盡時顯示
let gentlePromptDismissed = false;

export default function SummaryPanel() {
  const skillVoiceFallback = useBattleStore(s => s.skillVoiceFallback);
  const { phase, answers, stageIdx, stages, maxCombo, runGold, runRunes, mapResult, levelKey, levelIdx, runXp, runDrops, mode, mapStats, pendingWheel } = useBattleStore(useShallow(s => ({
    phase: s.phase, answers: s.answers, stageIdx: s.stageIdx, stages: s.stages, maxCombo: s.maxCombo, runGold: s.runGold, runRunes: s.runRunes,
    mapStats: s.mapStats, mapResult: s.mapResult, levelKey: s.levelKey, levelIdx: s.levelIdx, runXp: s.runXp, runDrops: s.runDrops, mode: s.mode,
    pendingWheel: s.pendingWheel,
  })));
  const wheelPendingCount = useSaveStore(s => s.wheelPending);
  const classHint = useSaveStore(s => classAdvanceMessage(s.character?.classId, s.player, s.classPaths, s.homeClass, s.classBadges));
  const goldenBest = useSaveStore(s => s.goldenBest);
  const titles = useSaveStore(s => s.titles);
  // 新手引導：第一次打完地圖、還沒召喚過，而且召喚券夠十連
  const tickets = useSaveStore(s => s.tickets);
  // 學習成果：圖鑑裡答對過的題目數，以及答對 5 次以上（熟練）的數量
  const learned = useSaveStore(useShallow(s => {
    const list = Object.values(s.codex);
    return { known: list.filter(c => c.correct > 0).length, mastered: list.filter(c => c.correct >= 5).length };
  }));
  const firstSummon = useSaveStore(s => s.summonCounter.spark === 0 && s.heroes.length <= 1) && tickets >= TEN_PULL;
  const golden = mode === 'golden';
  const unlockedNext = useSaveStore(s => s.unlockedIndex > levelIdx) || !needsSeal(levelIdx);
  const { nextStage, exitToMap, retryLevel } = useBattleStore.getState();
  const claimExpeditionReward = useSaveStore(s => s.claimExpeditionReward);
  const gentlePace = useSaveStore(s => Boolean(s.settings.gentlePace));
  const updateSettings = useSaveStore(s => s.updateSettings);
  const [gentleHidden, setGentleHidden] = useState(gentlePromptDismissed);
  const [rescueQs, setRescueQs] = useState<Question[] | null>(null);
  const [rescueDone, setRescueDone] = useState<{ ok: number; total: number; rewardText: string } | null>(null);
  const rescueIdxRef = useRef(0);
  const rescueOkRef = useRef(0);
  const say = useSpeak();

  const detectWeakSkill = (): QuestionSkill => {
    const counts: Record<QuestionSkill, { bad: number; total: number }> = {
      listening: { bad: 0, total: 0 },
      reading: { bad: 0, total: 0 },
      speaking: { bad: 0, total: 0 },
      writing: { bad: 0, total: 0 },
    };
    for (const a of answers) {
      const sk = questionSkill(a.question);
      counts[sk].total++;
      if (!a.correct) counts[sk].bad++;
    }
    return (['listening', 'reading', 'speaking', 'writing'] as QuestionSkill[])
      .sort((x, y) => (counts[y].bad / Math.max(1, counts[y].total)) - (counts[x].bad / Math.max(1, counts[x].total)))[0];
  };

  const startRescue = () => {
    const safeRegion = Math.max(0, Math.min(LEVELS.length - 1, levelIdx));
    const qs = weaknessExpeditionQuestions(safeRegion, detectWeakSkill(), 6);
    if (qs.length === 0) return;
    rescueIdxRef.current = 0;
    rescueOkRef.current = 0;
    setRescueDone(null);
    setRescueQs(qs);
  };
  const ref = useRef<HTMLDivElement>(null);
  // 結算出現時捲到畫面中，手機或小螢幕上才不會漏看。
  // 先等最後一擊與倒下動畫播完再捲，不然手機上會直接跳走、看不到打在 Boss 身上的那一下
  useEffect(() => {
    const t = window.setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 1600);
    return () => window.clearTimeout(t);
  }, [phase]);

  // 首領結算看這張三星關卡（1-1 起）；通關與失敗看整個區域
  const from = phase === 'summary' ? stageIdx - (stageIdx % MAP_SIZE) : 0;
  const summary = summarize(answers, from, stageIdx);

  const region = regionOf(levelKey);
  const prologue = isPrologue(levelKey);
  const map = region.maps[mapIndexOf(stageIdx)] ?? '';
  const revenge = stages[stageIdx]?.revenge;
  const chapterCleared = stageInMap(stageIdx) === MAP_SIZE;
  const bossName = revenge ? '😈 擊敗復仇魔王' : chapterCleared ? '🏆 擊敗關卡大 BOSS' : '⚔️ 擊敗小 BOSS';
  const bossResult = chapterCleared ? `「${map}」通關` : `「${map}」第 ${stageInMap(stageIdx)} 關`;
  const skillDef = mode === 'skill' ? skillBossDef(useBattleStore.getState().skillBoss ?? '') : undefined;
  const title = skillDef
    ? (phase === 'levelClear' ? `⚔️ 擊敗${skillDef.name}！` : `⚔️ ${skillDef.name}挑戰失敗`)
    : golden
    ? (phase === 'levelClear' ? `👑 黃金之路通關！你就是「${GOLDEN_TITLE}」` : `👑 黃金之路：在第 ${stageIdx + 1} / ${stages.length} 關止步`)
    : phase === 'summary' ? `${bossName}！${bossResult}`
    : prologue && phase === 'levelClear' ? '🏃 逃出失語邊境！'
    : phase === 'levelClear' ? (unlockedNext ? '🎉 區域完全通關！' : '👑 擊敗區域魔王！') : '💀 體力耗盡';

  return (
    <div ref={ref} className={`result summary ${phase === 'gameOver' ? 'is-fail' : ''}`}>
      <p className="result-title">{title}</p>
      <div className="stats">
        <div><b>{summary.accuracy}%</b><span>正確率</span></div>
        <div><b>{summary.correct}/{summary.total}</b><span>答對題數</span></div>
        <div><b>{maxCombo.toLocaleString()}</b><span>戰鬥 Combo</span></div>
        <div><b>🪙 {runGold}</b><span>本趟金幣</span></div>
        <div><b>+{runXp}</b><span>經驗值</span></div>
      </div>
      {Object.keys(runDrops).length > 0 && (
        <p className="drop-line">獲得素材：{Object.entries(runDrops).map(([k, v]) => `${materialIcon(k)}${materialName(k)}×${v}`).join('、')}</p>
      )}
      {classHint && <button className="btn btn-primary" onClick={openClassAdvance}>⚡ {classHint}</button>}
      {skillDef && phase === 'levelClear' && <p>{skillDef.id === 'speaking' && skillVoiceFallback
        ? '本次以拼寫備援通關，口說未驗證。召喚券僅於首勝發放。全程口說重打可補稱號「雄辯之聲」。'
        : <>你的{skillDef.skill}能力證明了自己！{titles.includes(skillDef.title) ? `稱號「${skillDef.title}」` : ''}</>}</p>}
      {phase === 'levelClear' && prologue && <p>追獵隊長倒下了！穿過邊境，前方就是翠綠草原。從這裡開始是正式的冒險：combo、敵人行動條、技能與召喚全部開放。</p>}
      {phase === 'levelClear' && !golden && !skillDef && !prologue && <p>{levelIdx === LEVELS.length - 1 ? `沉默魔王倒下了！你獲得了稱號「${MAIN_TITLE}」。` : unlockedNext ? '下一個區域已解鎖' : `魔王倒下了！回到區域地圖找「🗿 守門人」：重建封印、通過區域試煉，就能前往「${REGIONS[levelIdx + 1]?.name ?? ''}」。`}</p>}
      {runRunes > 0 && !golden && <p className="rune-gain">🔮 跨日複習答對 {runRunes} 個知識點：封印能量 +{runRunes}</p>}
      {pendingWheel && wheelPendingCount > 0 && phase !== 'gameOver' && <p className="rune-gain">🎡 本關獲得幸運轉盤！按下方繼續即可轉獎</p>}
      {golden && phase === 'gameOver' && <p>一次失誤就結束——這就是黃金之路。最佳紀錄：通過 {goldenBest} / {stages.length} 關。看看是哪一題，再挑戰一次吧！</p>}
      {golden && phase === 'levelClear' && <p>沒有夥伴、沒有裝備，只憑英文能力擊敗了沉默魔王。召喚券 🎫 ×{GOLDEN_CLEAR_TICKETS} 僅於首次通關發放。</p>}
      {mapResult && phase !== 'gameOver' && (
        <section className="star-result" aria-label="三星評價">
          <div className="star-row">
            {mapResult.stars.map((on, i) => <span key={i} className={`big-star ${on ? 'on' : ''}`} style={{ animationDelay: `${i * 0.25}s` }}>★</span>)}
          </div>
          {mapResult.gained > 0 && <p className="star-gain">新星星 +{mapResult.gained}，獲得召喚券 🎫 ×{mapResult.gained}！</p>}
          <details className="summary-star-details">
            <summary>查看三星條件（最高連對 {mapStats.maxStreak} 題）</summary>
            <ul>
              {starConditions(levelIdx, mapStats.answered, mapStats.earlyFinish).map((c, i) => (
                <li key={c.label} className={mapResult.stars[i] ? 'met' : ''}>{mapResult.stars[i] ? '✔' : '✘'} {c.label}</li>
              ))}
            </ul>
            {mapStats.earlyFinish && !mapResult.stars.every(Boolean) && (
              <p className="star-tip" style={{ fontSize: '0.82rem', color: '#ffcd4b', margin: '4px 0 0 0' }}>
                💡 處決提早結算未滿三星，可透過下方「繼續追擊」完成標準題量爭取滿星！
              </p>
            )}
          </details>
        </section>
      )}
      {firstSummon && mapResult && phase === 'summary' && (
        <div className="first-summon">
          <span aria-hidden>🔮</span>
          <p>你已經有 <b>{tickets}</b> 張召喚券了！做第一次十連召喚，找新夥伴加入隊伍吧。</p>
          <button className="btn btn-primary btn-small" onMouseDown={keepFocus} onClick={() => { exitToMap(); useUiStore.getState().openModal('summon'); }}>去召喚</button>
        </div>
      )}
      {phase === 'gameOver' && !golden && <p>別灰心！賺到的金幣都保留了，可以到商店升級。下面是這次要加強的字。</p>}
      {phase === 'gameOver' && !golden && !skillDef && !prologue && !gentlePace && !gentleHidden && !rescueQs && (
        <div className="gentle-pace-tip" role="note" aria-label="寬容節奏模式建議">
          <div className="gentle-pace-tip-head">
            <span aria-hidden>🐢</span>
            <p>想多一點思考時間嗎？開啟寬容節奏，答題時間更充裕、敵人行動更慢，獎勵不變（可隨時在設定切回）。</p>
          </div>
          <div className="gentle-pace-tip-actions">
            <button className="btn btn-primary btn-small" onMouseDown={keepFocus} onClick={() => updateSettings({ gentlePace: true })}>開啟寬容節奏</button>
            <button className="btn btn-ghost btn-small" onMouseDown={keepFocus} onClick={() => { gentlePromptDismissed = true; setGentleHidden(true); }}>暫不開啟</button>
          </div>
        </div>
      )}
      {stages[stageIdx]?.revenge && phase === 'summary' && <p>復仇成功！這些錯題的複習間隔已經拉長，下次會在幾天後再考你。</p>}

      {!golden && !skillDef && phase !== 'gameOver' && (
        <section className="learned-card" aria-label="學習成果">
          <div><b>{summary.mastered.length}</b><span>這趟學會</span></div>
          <div><b>{learned.known}</b><span>累積答對過的字詞</span></div>
          <div><b>{learned.mastered}</b><span>已熟練（答對 5 次）</span></div>
        </section>
      )}

      {summary.mastered.length > 0 && (
        <section className="summary-section">
          <p className="summary-label">🎓 這趟學會的單字（一次就答對，點一下聽發音）</p>
          <div className="chips">
            {summary.mastered.map(q => {
              const l = answerLabel(q);
              return <button key={questionKey(q)} className="chip" onMouseDown={keepFocus} onClick={() => say(l.audio)} title={l.meaning}>{l.text}</button>;
            })}
          </div>
        </section>
      )}

      {summary.mistakes.length > 0 && (
        <section className="summary-section">
          <p className="summary-label">📌 需要加強（已加入錯題本）</p>
          <ul className="mistake-list">
            {summary.mistakes.map(q => {
              const l = answerLabel(q);
              return (
                <li key={questionKey(q)}>
                  <button className="btn btn-ghost btn-small" onMouseDown={keepFocus} onClick={() => say(l.audio)} aria-label="播放發音" disabled={!l.audio}>🔊</button>
                  <span className="mistake-text">{l.text}</span>
                  <span className="mistake-meaning">{l.meaning}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {rescueQs && (
        <section className="summary-section" aria-label="弱點遠征補強">
          <p className="summary-label">🧭 6 題弱點遠征（4 弱項＋2 跨技能；不改試煉與封印標準）</p>
          <QuizRunner
            questions={rescueQs}
            label={i => `第 ${i + 1} / ${rescueQs.length} 題`}
            lastLabel="領取補給"
            onAnswer={ok => {
              if (ok) rescueOkRef.current += 1;
              rescueIdxRef.current += 1;
              if (rescueIdxRef.current < rescueQs.length) return;
              const finalOk = rescueOkRef.current;
              const total = rescueQs.length;
              const rw = rescueRewardFor(finalOk);
              const granted = claimExpeditionReward(`rescue:${levelKey}:${stageIdx}`, rw.gold, rw.ore);
              setRescueDone({
                ok: finalOk,
                total,
                rewardText: granted ? `獲得 🪙 ${rw.gold}、⛏️ 礦石×${rw.ore}，可以立即重新挑戰！` : '今日此關卡補給已領取（練習不限次），可以立即重新挑戰！',
              });
              setRescueQs(null);
            }}
          />
          <button className="btn btn-ghost btn-small" onMouseDown={keepFocus} onClick={() => setRescueQs(null)}>先結束練習</button>
        </section>
      )}
      {rescueDone && (
        <p className="rune-gain">🧭 弱點遠征完成：{rescueDone.ok}/{rescueDone.total}！{rescueDone.rewardText}</p>
      )}

      <div className="feedback-actions">
        {phase !== 'gameOver' && <BonusOffer />}
        {phase === 'summary' && <button className="btn btn-primary" onMouseDown={keepFocus} onClick={nextStage}>繼續冒險 ⏎</button>}
        {phase === 'levelClear' && <button className="btn btn-primary" onMouseDown={keepFocus} onClick={finishBattle}>回到世界地圖 ⏎</button>}
        {phase === 'gameOver' && (
          <>
            {!golden && !skillDef && !prologue && !rescueQs && (
              <button className="btn" onMouseDown={keepFocus} onClick={startRescue}>🧭 6 題弱點遠征</button>
            )}
            <button className="btn btn-primary" onMouseDown={keepFocus} onClick={retryLevel}>重新挑戰</button>
            <button className="btn" onMouseDown={keepFocus} onClick={exitToMap}>回地圖</button>
          </>
        )}
      </div>
    </div>
  );
}

