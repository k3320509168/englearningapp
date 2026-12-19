import { useEffect, useMemo, useRef, useState } from 'react';
import Modal from './Modal';
import { dueMistakes, SWEEP_DAILY_MAX, SWEEP_PER_STREAK, SWEEP_STREAK, useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { VOCAB, loadGeneratedVocab, vocabKey } from '../game/vocab';
import { answerLabel } from '../game/answerLabel';
import { questionKey } from '../game/battle';
import { revisedQuestion } from '../game/questionRevisions';
import { continueJourney } from '../game/startLevel';
import { memoryExpeditionQuestions, rescueRewardFor } from '../game/knowledge';
import { loadBank } from '../game/questions/bank/loader';
import { LEVELS } from '../game/QuestionData';
import { useSpeak } from './useSpeak';
import QuizRunner from './QuizRunner';
import type { Question } from '../game/types';
import { sfx } from '../game/sfx';
import { keepFocus } from './keepFocus';

// 今日複習：到期的錯題清單。複習方式不變——這些字會在戰鬥中以困難題、復仇魔王出現；
// 這裡讓玩家先看一眼、聽一次發音，再一鍵出發。
export default function ReviewModal() {
  const closeModal = useUiStore(s => s.closeModal);
  const mistakes = useSaveStore(s => s.mistakes);
  const say = useSpeak();
  // 打開視窗當下的時間（同一次查看清單不會變動）
  const [now, setNow] = useState(() => Date.now());
  const due = useMemo(() => dueMistakes(mistakes, now, 50), [mistakes, now]);
  const total = Object.keys(mistakes).length;
  const sweepTickets = useSaveStore(s => s.sweepTickets);
  const [, setVocabTick] = useState(0);
  // 開啟複習視窗時才按需載入全域詞庫，確保跨區錯題可顯示「打開單字字典」按鈕；同時就地修訂可能剛從他處讀入的舊題鍵
  useEffect(() => {
    useSaveStore.getState().reconcileRevisions();
    let cancelled = false;
    void loadGeneratedVocab().then(() => {
      if (!cancelled) setVocabTick(v => v + 1);
    });
    return () => { cancelled = true; };
  }, []);
  // 修煉場：直接在這裡練錯題，連續答對 5 題送 3 張掃蕩券
  const [training, setTraining] = useState<Question[] | null>(null);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [round, setRound] = useState(0);
  const [trainDone, setTrainDone] = useState(false);
  const [trainStats, setTrainStats] = useState({ answered: 0, correct: 0 });
  // 每日記憶遠征（solC）：6 題跨技能連刷（閱讀→聽力→書寫→口說→聽力→閱讀），每日領獎上限 1 次
  const [expedition, setExpedition] = useState<Question[] | null>(null);
  const [expLoading, setExpLoading] = useState(false);
  const [expRound, setExpRound] = useState(0);
  const [expResult, setExpResult] = useState<{ ok: number; total: number; rewardText: string } | null>(null);
  const expIdxRef = useRef(0);
  const expOkRef = useRef(0);
  const expReqRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      expReqRef.current += 1;
    };
  }, []);

  const expeditionClaimedToday = useSaveStore(s => {
    const today = new Date().toDateString();
    return s.expeditionRewards.day === today && s.expeditionRewards.keys.includes('memory-exp');
  });

  const startExpedition = async () => {
    if (expLoading) return;
    const reqId = ++expReqRef.current;
    setExpLoading(true);
    try {
      const safeRegion = Math.max(0, Math.min(LEVELS.length - 1, useSaveStore.getState().unlockedIndex));
      await loadBank(safeRegion);
      if (!mountedRef.current || reqId !== expReqRef.current) return;
      const qs = memoryExpeditionQuestions(safeRegion);
      if (!qs.length) return;
      expIdxRef.current = 0;
      expOkRef.current = 0;
      setExpRound(n => n + 1);
      setExpResult(null);
      setExpedition(qs);
    } finally {
      if (mountedRef.current && reqId === expReqRef.current) setExpLoading(false);
    }
  };

  const onExpeditionAnswer = (correct: boolean) => {
    if (correct) expOkRef.current += 1;
    expIdxRef.current += 1;
    if (!expedition || expIdxRef.current < expedition.length) return;
    const ok = expOkRef.current;
    const total = expedition.length;
    const rw = rescueRewardFor(ok);
    const granted = useSaveStore.getState().claimExpeditionReward('memory-exp', rw.gold, rw.ore);
    setExpResult({
      ok,
      total,
      rewardText: granted
        ? `獲得今日遠征寶箱：🪙 ${rw.gold}、⛏️ 礦石×${rw.ore}！`
        : '今天的遠征寶箱已領取，自由複習不限次！',
    });
    sfx.victory();
  };

  const startTraining = () => {
    expReqRef.current += 1;
    setExpLoading(false);
    const currentTime = Date.now();
    const currentMistakes = useSaveStore.getState().mistakes;
    const currentDue = dueMistakes(currentMistakes, currentTime, 10);
    const list = (currentDue.length ? currentDue : Object.values(currentMistakes)).slice(0, 10);
    setNow(currentTime);
    if (!list.length) {
      setTraining(null);
      return;
    }
    setTraining(list.map(m => revisedQuestion(m.question)));
    setStreak(0);
    setBestStreak(0);
    setRound(n => n + 1);
    setTrainDone(false);
    setTrainStats({ answered: 0, correct: 0 });
  };
  const onTrain = (correct: boolean) => {
    if (correct) useSaveStore.getState().earnTrainingGold();
    const next = correct ? streak + 1 : 0;
    setStreak(next);
    setBestStreak(best => Math.max(best, next));
    const newStats = { answered: trainStats.answered + 1, correct: trainStats.correct + (correct ? 1 : 0) };
    setTrainStats(newStats);

    if (next > 0 && next % SWEEP_STREAK === 0) {
      const got = useSaveStore.getState().earnSweepTickets();
      useUiStore.getState().celebrate(got > 0
        ? { icon: '🎟️', title: `掃蕩券 +${got}`, sub: '三星通關的地圖可以直接掃蕩領獎勵', color: '#ffcd4b' }
        : { icon: '🎟️', title: '今天的掃蕩券領滿了', sub: `每天最多 ${SWEEP_DAILY_MAX} 張，明天再來`, color: '#8a8494' });
    }
    if (training && newStats.answered >= training.length) {
      setTrainDone(true);
      setNow(Date.now());
      sfx.victory();
    }
  };

  const closeExpedition = () => {
    expReqRef.current += 1;
    setExpLoading(false);
    setExpedition(null);
  };

  if (expedition) {
    return (
      <Modal title="🧠 每日記憶遠征" onClose={closeModal}>
        {!expResult ? (
          <>
            <p className="muted">6 題依序練習「閱讀 → 聽力 → 書寫 → 口說 → 聽力 → 閱讀」，每天可領 1 次寶箱（自由練習不限次；不改試煉與封印標準）。</p>
            <QuizRunner key={`exp-${expRound}`} questions={expedition} label={i => `第 ${i + 1} / ${expedition.length} 題`} onAnswer={onExpeditionAnswer} lastLabel="開啟遠征寶箱" />
            <div className="tutorial-actions">
              <button className="btn btn-ghost" onMouseDown={keepFocus} onClick={closeExpedition}>返回今日複習</button>
            </div>
          </>
        ) : (
          <div className="tower-result-card">
            <div className="tower-result-header is-victory">
              <span className="tower-result-icon">🧠</span>
              <h3>記憶遠征完成！</h3>
              <p>本次作答：答對 {expResult.ok} / {expResult.total} 題</p>
            </div>
            <p className="muted" style={{ textAlign: 'center', margin: '8px 0' }}>{expResult.rewardText}</p>
            <div className="tower-actions-row">
              <button className="btn btn-primary" onMouseDown={keepFocus} disabled={expLoading} onClick={() => void startExpedition()}>
                🔄 再練一輪（6 題）
              </button>
              <button className="btn btn-secondary" onMouseDown={keepFocus} onClick={closeExpedition}>
                返回今日複習
              </button>
            </div>
          </div>
        )}
      </Modal>
    );
  }

  if (training) {
    return (
      <Modal title="🥋 錯題修煉場" onClose={closeModal}>
        {!trainDone ? (
          <>
            <p className="muted">每連對 {SWEEP_STREAK} 題最多得 {SWEEP_PER_STREAK} 張掃蕩券，每天上限 {SWEEP_DAILY_MAX} 張。<br />目前連對 {streak}・持有 🎟️ {sweepTickets}</p>
            <QuizRunner key={round} questions={training} review forceSpelling label={i => `第 ${i + 1} / ${training.length} 題`} onAnswer={onTrain} lastLabel="看結算" />
            <div className="tutorial-actions">
              <button className="btn btn-ghost" onMouseDown={keepFocus} onClick={() => { setNow(Date.now()); setTraining(null); }}>回到清單</button>
            </div>
          </>
        ) : (
          <div className="tower-result-card">
            <div className="tower-result-header is-victory">
              <span className="tower-result-icon">🥋</span>
              <h3>修煉完成！</h3>
              <p>本次作答：答對 {trainStats.correct} / {trainStats.answered} 題（最高連對 {bestStreak}）</p>
            </div>
            <p className="muted" style={{ textAlign: 'center', margin: '8px 0' }}>
              到期錯題答對後已安排下次複習；同一天的立即複習不當作跨日掌握。修煉金幣與掃蕩券依每日上限發放，口說題以拼寫練習、不作口說驗證。
            </p>
            {total > 0 && due.length === 0 && (
              <p className="muted">目前沒有到期題，再修煉會以錯題本中的題目練習。</p>
            )}
            <div className="tower-actions-row">
              {total > 0 && <button className="btn btn-primary" onMouseDown={keepFocus} onClick={startTraining}>
                🔄 再修煉一組（最多 10 題）
              </button>}
              <button className="btn btn-secondary" onMouseDown={keepFocus} onClick={() => { setNow(Date.now()); setTraining(null); }}>
                返回錯題清單
              </button>
            </div>
          </div>
        )}
      </Modal>
    );
  }

  return (
    <Modal title="📌 今日複習" onClose={closeModal}>
      {/* 頂部極簡引導與錯題修煉場按鈕 */}
      <div className="review-header-row">
        <p className="review-lead">💡 到期錯題可在這裡或戰鬥中複習；依間隔安排跨日答對，才算掌握。</p>
        <div className="review-header-actions">
          <button
            className="btn btn-primary btn-small review-train-btn"
            onMouseDown={keepFocus}
            disabled={expLoading}
            onClick={() => void startExpedition()}
            title="6 題跨技能連刷（閱讀→聽力→書寫→口說），每天可領 1 次寶箱"
          >
            {expLoading ? '載入中…' : expeditionClaimedToday ? '🧠 自由記憶遠征（6 題）' : '🧠 每日記憶遠征（領寶箱）'}
          </button>
          {total > 0 && (
            <button className="btn btn-secondary btn-small review-train-btn" onMouseDown={keepFocus} disabled={expLoading} onClick={startTraining} title={`每連對 ${SWEEP_STREAK} 題最多得 ${SWEEP_PER_STREAK} 張掃蕩券，每天上限 ${SWEEP_DAILY_MAX} 張`}>
              🥋 {due.length > 0 ? '進入修煉場' : '自由修煉錯題（最多 10 題）'}
            </button>
          )}
        </div>
      </div>

      {due.length === 0 ? (
        <div className="review-empty">
          <p>🎉 今天沒有到期的複習題目！</p>
          <span className="muted">{total > 0 ? `錯題本中尚有 ${total} 題，會在後續冒險中陸續安排溫習。` : '持續探索新區域，累積更多冒險詞彙吧！'}</span>
        </div>
      ) : (
        <div className="review-list-wrap">
          <div className="review-section-header">
            <span className="review-badge">待複習重點（{due.length}）</span>
            {sweepTickets > 0 && <span className="review-ticket-hint">持有掃蕩券 🎟️ {sweepTickets}</span>}
          </div>
          <ul className="mistake-list">
            {due.map(m => {
              const q = revisedQuestion(m.question);
              const l = answerLabel(q);
              const displayText = q.desc || l.text;
              const displayExplain = q.explain || l.meaning;
              const audioTarget = l.audio || q.speak || l.text;

              return (
                <li key={questionKey(q)} className="review-item-card">
                  <div className="review-item-top">
                    <button
                      className="btn btn-ghost btn-small review-sound-btn"
                      onMouseDown={keepFocus}
                      onClick={() => say(audioTarget)}
                      aria-label="播放發音"
                      disabled={!audioTarget}
                    >
                      🔊
                    </button>
                    <div className="review-item-text">
                      <p className="mistake-text">{displayText}</p>
                    </div>
                    {vocabKey(q) && VOCAB[vocabKey(q)!] && (
                      <button
                        className="btn btn-ghost btn-small review-book-btn"
                        onMouseDown={keepFocus}
                        onClick={() => useUiStore.getState().openStudy(vocabKey(q)!)}
                        aria-label="打開單字字典"
                        title="查看單字詳情"
                      >
                        📖
                      </button>
                    )}
                  </div>
                  {displayExplain && (
                    <div className="review-item-bottom">
                      <p className="mistake-explain">
                        {displayExplain}
                        {m.wrongCount > 1 && <span className="mistake-count-tag">（累計錯 {m.wrongCount} 次）</span>}
                      </p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="tutorial-actions review-actions">
        <button className="btn btn-ghost" onMouseDown={keepFocus} onClick={closeModal}>關閉</button>
        <button className="btn btn-primary" onMouseDown={keepFocus} onClick={() => { closeModal(); continueJourney(); }}>⚔️ 去戰鬥中複習</button>
      </div>
    </Modal>
  );
}
