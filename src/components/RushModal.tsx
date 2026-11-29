import { useEffect, useMemo, useRef, useState } from 'react';
import Modal from './Modal';
import { RUSH_PER_DAY, RUSH_SECONDS, rushQuestions, rushReward } from '../game/modes';
import type { Question } from '../game/types';
import { checkQuizAnswer } from '../game/placement';
import { useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { useSpeak } from './useSpeak';
import { useRegionBankReady } from './useRegionBankReady';
import { sfx } from '../game/sfx';
import { keepFocus } from './keepFocus';
import { quickSpellingExtra } from '../game/questionHelp';
import { loadGeneratedVocab } from '../game/vocab';
import { answerLabel } from '../game/answerLabel';

// 每日素材本：60 秒狂熱快答。只出玩家學過（圖鑑裡）的題目，答完立刻下一題，練語感和反應速度；
// 依答對題數與最高連擊給金幣、經驗與礦石。一天 3 次。
export default function RushModal() {
  const closeModal = useUiStore(s => s.closeModal);
  const save = useSaveStore();
  const bankReady = useRegionBankReady(save.unlockedIndex);
  const today = new Date().toDateString();
  const runsLeft = RUSH_PER_DAY - (save.rushDay === today ? save.rushRuns : 0);
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [left, setLeft] = useState(RUSH_SECONDS * 1000);
  const [stats, setStats] = useState({ correct: 0, combo: 0, best: 0 });
  const [flash, setFlash] = useState<'ok' | 'ng' | null>(null);
  const [input, setInput] = useState('');
  const [lastMistake, setLastMistake] = useState<string | null>(null);
  const [done, setDone] = useState<ReturnType<ReturnType<typeof useSaveStore.getState>['grantRush']> | null>(null);
  const runRef = useRef<{ deadline: number; region: number; attempt: number; settled: boolean } | null>(null);
  const statsRef = useRef({ correct: 0, combo: 0, best: 0 });
  const inputRef = useRef<HTMLInputElement>(null);
  const say = useSpeak();
  const q = questions?.[idx % (questions?.length || 1)];
  const [, setVocabTick] = useState(0);
  // 打開快答挑戰時按需載入全域詞庫以補足跨區拼寫提示
  useEffect(() => {
    let cancelled = false;
    void loadGeneratedVocab().then(() => {
      if (!cancelled) setVocabTick(v => v + 1);
    });
    return () => { cancelled = true; };
  }, []);

  const start = () => {
    if (!bankReady || runRef.current) return;
    const deck = rushQuestions(save.codex, save.unlockedIndex);
    if (!deck.length) return;
    const attempt = save.startRush();
    if (attempt === null) return;
    runRef.current = { deadline: Date.now() + RUSH_SECONDS * 1000, region: save.unlockedIndex, attempt, settled: false };
    const initialStats = { correct: 0, combo: 0, best: 0 };
    statsRef.current = initialStats;
    setStats(initialStats);
    setQuestions(deck);
  };

  useEffect(() => {
    const run = runRef.current;
    if (!questions || !run || run.settled) return;
    const timer = window.setInterval(() => {
      const remain = Math.max(0, run.deadline - Date.now());
      setLeft(remain);
      if (remain > 0 || run.settled) return;
      run.settled = true;
      window.clearInterval(timer);
      const { correct, best } = statsRef.current;
      const reward = rushReward(correct, best, run.region, run.attempt);
      setDone(useSaveStore.getState().grantRush(reward));
      sfx.victory();
    }, 100);
    return () => window.clearInterval(timer);
  }, [questions]);

  // 聽力題自動播放；拼寫題自動聚焦
  useEffect(() => {
    if (!q) return;
    if (q.speak && q.desc.startsWith('🎧')) say(q.speak);
    inputRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, questions]);

  const answer = (given: string, submittedAt: number) => {
    const run = runRef.current;
    if (!q || !given.trim() || !run || run.settled || submittedAt >= run.deadline) return;
    const ok = checkQuizAnswer(q, given);
    save.recordAnswer(q, ok, false);
    const previous = statsRef.current;
    const combo = ok ? previous.combo + 1 : 0;
    const next = { correct: previous.correct + (ok ? 1 : 0), combo, best: Math.max(previous.best, combo) };
    statsRef.current = next;
    setStats(next);
    if (!ok) setLastMistake(`${q.desc} → ${answerLabel(q).text}`);
    setFlash(ok ? 'ok' : 'ng');
    window.setTimeout(() => setFlash(null), 250);
    if (ok) sfx.coin(); else sfx.wrong();
    setInput('');
    setIdx(i => i + 1);
  };

  const options = useMemo(() => q?.options ?? [], [q]);

  return (
    <Modal title="⚡ 每日素材本：60 秒狂熱快答" onClose={closeModal}>
      {!questions && (
        <>
          <p>優先出你學過的題目，題量不足時以當區基礎題補足。{RUSH_SECONDS} 秒內答越多越好！答錯不扣血，但會斷連擊。答對越多、連擊越高，金幣、經驗和礦石越多。</p>
          <p className="muted">口說題在快答模式以拼寫練習，不作口說驗證；前兩次至少獲得150金幣與1礦石。</p>
          <p className="muted">今天還可以挑戰 {Math.max(0, runsLeft)} / {RUSH_PER_DAY} 次</p>
          <button className="btn btn-primary" onMouseDown={keepFocus} disabled={runsLeft <= 0 || !bankReady} onClick={start}>{runsLeft <= 0 ? '今天的次數用完了' : bankReady ? '開始！' : '載入題庫中…'}</button>
        </>
      )}
      {questions && !done && q && (
        <div className={`rush ${flash ? `rush-${flash}` : ''}`}>
          <div className="rush-bar"><span style={{ width: `${(left / (RUSH_SECONDS * 1000)) * 100}%` }} /></div>
          <p className="rush-score">✔ {stats.correct}・🔥 {stats.combo} combo・⏱ {Math.ceil(left / 1000)} 秒</p>
          <p className="q-desc">{q.desc}</p>
          {quickSpellingExtra(q) && <p className="muted">{quickSpellingExtra(q)}</p>}
          {lastMistake && <p className="rush-correction" role="status">上一個錯題：{lastMistake}</p>}
          {q.speak && q.desc.startsWith('🎧') && <button className="btn btn-small" onMouseDown={keepFocus} onClick={() => say(q.speak)}>🔊 再聽一次</button>}
          {q.type === 'choice' ? (
            <div className="rush-options">
              {options.map(o => <button key={o} className="btn" onMouseDown={keepFocus} onClick={() => answer(o.slice(0, 1), Date.now())}>{o}</button>)}
            </div>
          ) : (
            <form className="trial-input" onSubmit={e => { e.preventDefault(); answer(input, Date.now()); }}>
              <input ref={inputRef} value={input} onChange={e => setInput(e.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false}
                aria-label="輸入答案" placeholder={q.type === 'fill' ? '填入空格的字母（或整個單字）' : '輸入英文單字'} />
              <button className="btn btn-primary" type="submit">確認 ⏎</button>
            </form>
          )}
        </div>
      )}
      {done && (
        <>
          <p>答對 <b>{stats.correct}</b> 題、最高 <b>{stats.best}</b> combo！</p>
          <p>得到 🪙 {done.gold}、⭐ 經驗 {done.xp}、🪨 礦石 {done.ore}</p>
          {done.bonus > 0 && <p>追趕祝福 +25%：已多得 {done.bonus} EXP</p>}
          {done.allowanceGold > 0 && <p>金幣包含修練津貼 {done.allowanceGold}</p>}
          <button className="btn btn-primary" onMouseDown={keepFocus} onClick={closeModal}>完成</button>
        </>
      )}
    </Modal>
  );
}
