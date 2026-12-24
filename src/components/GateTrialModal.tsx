import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import Modal from './Modal';
import QuizRunner from './QuizRunner';
import { useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { REGIONS } from '../game/regions';
import { GATE_LEVEL, canChallengeGate } from '../game/placement';
import {
  STRICT_TRIALS_PER_DAY, TRIAL_PASS, TRIAL_RETAKE_PRACTICE, TRIAL_SKILLS, TRIAL_STRICT,
  applyRetakeScore, completeRetakeSet, completeTrial, eligibleRetakeSkill, emptyTrialScore,
  knowledgeKey, regionMastery, retakeAvailable, retakeQuestions, sealPracticeQuestions, shouldRecommendSeal, strictTrialWait, trialPassed, trialQuestions,
} from '../game/knowledge';
import type { TrialRetakeRecord, TrialScore } from '../game/knowledge';
import { questionSkill } from '../game/QuestionData';
import { questionKey } from '../game/battle';
import { useRegionBankReady } from './useRegionBankReady';
import type { Question, QuestionSkill } from '../game/types';
import { keepFocus } from './keepFocus';
import { grammarName } from '../game/grammar';

const SKILL_LABEL: Record<QuestionSkill, string> = { listening: '🎧 聽', reading: '📖 讀', speaking: '🗣️ 說', writing: '✍️ 寫' };

// 守門人：打倒區域魔王之後，重建封印（跨日穩定的知識點）並通過區域試煉，才開啟下一區。
// - 封印完成：試煉 24 題答對 18 題、每種能力至少 4 題。
// - 封印還沒完成，或還沒打倒魔王就想跳級（主角要到一定等級）：試煉 40 題答對 36 題、每種至少 8 題——用更好的表現證明實力。
// 沒有計時、不會受傷；沒通過沒有損失，可以再挑戰（每次換一批題目）。
export default function GateTrialModal() {
  const regionIdx = useUiStore(s => s.regionIdx);
  const { closeModal, openRegion, openModal, celebrate } = useUiStore.getState();
  const { level, knowledge, codex, bossDown, strictTries, retakeRec, skipRegions } = useSaveStore(useShallow(s => ({
    level: s.player.level,
    knowledge: s.knowledge,
    codex: s.codex,
    bossDown: s.bossDown,
    strictTries: s.strictTrials[regionIdx],
    retakeRec: s.trialRetakes[regionIdx],
    skipRegions: s.skipRegions,
  })));
  const region = REGIONS[regionIdx];
  const next = REGIONS[regionIdx + 1];
  const ready = useRegionBankReady(regionIdx);
  const [now, setNow] = useState(() => Date.now());
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [mode, setMode] = useState<'trial' | 'practice' | 'retake' | 'seal'>('trial');
  const [activeRetake, setActiveRetake] = useState<TrialRetakeRecord | null>(null);
  const [round, setRound] = useState(0);
  const [score, setScore] = useState<TrialScore>(emptyTrialScore);
  const [answered, setAnswered] = useState(0);
  const [incomplete, setIncomplete] = useState(false);
  const [retakeError, setRetakeError] = useState<string | null>(null);
  const [hasFallback, setHasFallback] = useState(false);
  const [attemptStrict, setAttemptStrict] = useState<boolean | null>(null);

  const beaten = bossDown.includes(regionIdx);
  const mastery = ready ? regionMastery(regionIdx, knowledge, now) : null;
  const strict = !beaten || !mastery?.sealMet;
  const activeStrict = questions === null ? strict : (attemptStrict ?? strict);
  const rule = activeStrict ? TRIAL_STRICT : TRIAL_PASS;
  const wait = strict ? strictTrialWait(strictTries, now) : 0;
  const eligible = beaten || canChallengeGate(regionIdx, level);
  const allowed = eligible && wait === 0;
  const canRetake = ready && !strict && retakeAvailable(retakeRec, now);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(wait, 60_000));
    return () => window.clearTimeout(timer);
  }, [now, wait]);
  const done = questions !== null && answered >= questions.length;
  const passed = mode === 'trial'
    ? done && trialPassed(score, activeStrict)
    : mode === 'retake' && activeRetake !== null && done
      ? applyRetakeScore(activeRetake, score[activeRetake.weakSkill].correct, score[activeRetake.weakSkill].total).passed
      : false;
  const correct = mode === 'trial'
    ? TRIAL_SKILLS.reduce((n, s) => n + score[s].correct, 0)
    : activeRetake
      ? score[activeRetake.weakSkill].correct
      : 0;
  const displayScore = mode === 'retake' && activeRetake
    ? applyRetakeScore(activeRetake, score[activeRetake.weakSkill].correct, score[activeRetake.weakSkill].total).score
    : score;
  const displayTotal = TRIAL_SKILLS.reduce((n, s) => n + displayScore[s].correct, 0);
  const recentStrictFails = (strictTries ?? []).filter(t => now - t < 86_400_000).length;
  const recommendSeal = !passed && activeStrict && shouldRecommendSeal(displayScore, activeStrict, recentStrictFails);

  const start = () => {
    if (!eligible) return;
    const at = Date.now();
    setNow(at);
    if (strict && strictTrialWait(useSaveStore.getState().strictTrials[regionIdx], at) > 0) return;
    const batch = trialQuestions(regionIdx, q => !!codex[questionKey(q)], Math.random, strict);
    if (!completeTrial(batch, strict)) {
      setIncomplete(true);
      return;
    }
    setIncomplete(false);
    setRetakeError(null);
    if (strict && !useSaveStore.getState().recordStrictTrial(regionIdx, at)) return;
    setMode('trial');
    setActiveRetake(null);
    setAttemptStrict(strict);
    setQuestions(batch);
    setScore(emptyTrialScore());
    setAnswered(0);
    setHasFallback(false);
    setRound(r => r + 1);
  };

  const startPractice = () => {
    const rec = useSaveStore.getState().trialRetakes[regionIdx];
    const at = Date.now();
    setNow(at);
    if (!rec || !retakeAvailable(rec, at) || rec.status !== 'eligible') return;
    const batch = retakeQuestions(regionIdx, rec.weakSkill, rec.excludedKeys, TRIAL_RETAKE_PRACTICE);
    if (!completeRetakeSet(batch, rec.weakSkill, TRIAL_RETAKE_PRACTICE, rec.excludedKeys)) {
      setRetakeError('這一項的全新練習題目不足，請直接重考完整試煉。');
      return;
    }
    setRetakeError(null);
    setMode('practice');
    setActiveRetake(rec);
    setAttemptStrict(false);
    setQuestions(batch);
    setScore(emptyTrialScore());
    setAnswered(0);
    setHasFallback(false);
    setRound(r => r + 1);
  };

  const startSealPractice = () => {
    const at = Date.now();
    setNow(at);
    const batch = sealPracticeQuestions(regionIdx, useSaveStore.getState().knowledge, at, 10);
    if (batch.length === 0) {
      closeModal();
      openModal('review');
      return;
    }
    setRetakeError(null);
    setMode('seal');
    setActiveRetake(null);
    setAttemptStrict(false);
    setQuestions(batch);
    setScore(emptyTrialScore());
    setAnswered(0);
    setHasFallback(false);
    setRound(r => r + 1);
  };

  const startRetake = () => {
    const rec = useSaveStore.getState().trialRetakes[regionIdx];
    const at = Date.now();
    setNow(at);
    if (!rec || !retakeAvailable(rec, at) || rec.status !== 'practiced') return;
    const batch = retakeQuestions(regionIdx, rec.weakSkill, rec.excludedKeys, TRIAL_PASS.perSkill);
    if (!completeRetakeSet(batch, rec.weakSkill, TRIAL_PASS.perSkill, rec.excludedKeys)) {
      setRetakeError('這一項的全新補考題目不足，請直接重考完整試煉（補考資格未消耗）。');
      return;
    }
    // 原子消耗資格後才開考：關閉或重載不可洗題重抽
    const consumed = useSaveStore.getState().consumeTrialRetake(regionIdx, at);
    if (!consumed) return;
    setRetakeError(null);
    setMode('retake');
    setActiveRetake(consumed);
    setAttemptStrict(false);
    setQuestions(batch);
    setScore(emptyTrialScore());
    setAnswered(0);
    setHasFallback(!consumed.speakingVerified);
    setRound(r => r + 1);
  };

  const onAnswer = (ok: boolean, viaSpelling?: boolean) => {
    if (!questions || answered >= questions.length) return;
    if (viaSpelling) setHasFallback(true);
    const skill = questionSkill(questions[answered]);
    const s = { ...score, [skill]: { correct: score[skill].correct + (ok ? 1 : 0), total: score[skill].total + 1 } };
    setScore(s);
    setAnswered(answered + 1);
    if (answered + 1 < questions.length) return;

    if (mode === 'seal') {
      return;
    }

    if (mode === 'practice' && activeRetake) {
      useSaveStore.getState().markRetakePracticed(regionIdx, questions.map(knowledgeKey));
      return;
    }

    if (mode === 'retake' && activeRetake) {
      const outcome = applyRetakeScore(activeRetake, s[activeRetake.weakSkill].correct, s[activeRetake.weakSkill].total);
      if (outcome.passed) {
        const verifiedSpeaking = activeRetake.speakingVerified && !hasFallback && !viaSpelling;
        useSaveStore.getState().clearTrialRetake(regionIdx);
        skipRegions(regionIdx + 1);
        useSaveStore.getState().verifyPlacement(regionIdx, verifiedSpeaking);
        celebrate({
          icon: '🗿',
          title: '單項補考通過！',
          sub: `守門人讓開了道路${verifiedSpeaking ? '' : '（口說未驗證）'}${next ? `，「${next.name}」已解鎖` : ''}`,
          color: '#ffcd4b',
        });
      }
      return;
    }

    if (trialPassed(s, activeStrict)) {
      const verifiedSpeaking = !hasFallback && !viaSpelling;
      useSaveStore.getState().clearTrialRetake(regionIdx);
      skipRegions(regionIdx + 1);
      useSaveStore.getState().verifyPlacement(regionIdx, verifiedSpeaking);
      celebrate({
        icon: '🗿',
        title: '區域試煉通過！',
        sub: `守門人讓開了道路${verifiedSpeaking ? '' : '（口說未驗證）'}${next ? `，「${next.name}」已解鎖` : ''}`,
        color: '#ffcd4b',
      });
    } else if (!activeStrict) {
      const weakSkill = eligibleRetakeSkill(s, false);
      if (weakSkill) {
        const at = Date.now();
        useSaveStore.getState().saveTrialRetake(regionIdx, {
          score: s,
          weakSkill,
          excludedKeys: [...new Set(questions.map(knowledgeKey))],
          speakingVerified: !hasFallback && !viaSpelling,
          createdAt: at,
          expiresAt: at + 86_400_000,
          status: 'eligible',
        });
      }
    }
  };

  return (
    <Modal title={`🗿 守門人：${region?.name ?? ''}`} onClose={closeModal}>
      {!ready ? <p>守門人正在醒來…</p> : questions === null ? (
        <>
          {mastery && mastery.pool > 0 && <SealPanel mastery={mastery} />}
          <p>
            {beaten
              ? (mastery?.sealMet ? '封印已經重建！通過區域試煉，證明你真的學會了，就能前往' : '封印還沒完成也可以直接挑戰高標準試煉（40題）。前往')
              : '覺得這個區域太簡單？通過高標準區域試煉（40題）就能直接跳過，前往'}
            「{next?.name}」。
          </p>
          <ul className="muted gate-rules">
            <li><b>兩條開區路徑：</b>① <b>高標準試煉</b>（{TRIAL_SKILLS.length * TRIAL_STRICT.perSkill} 題、答對 {TRIAL_STRICT.total}、每項 ≥ {TRIAL_STRICT.each}、每 24h 限 {STRICT_TRIALS_PER_DAY} 次）；② <b>完成封印後普通試煉</b>（{TRIAL_SKILLS.length * TRIAL_PASS.perSkill} 題、答對 {TRIAL_PASS.total}、每項 ≥ {TRIAL_PASS.each}、不限次數且支援單項補考）。</li>
            <li>目前適用：<b>{strict ? '高標準試煉' : '普通試煉'}</b>（聽、讀、說、寫各 {rule.perSkill} 題，答對 {rule.total} 題以上且每項至少 {rule.each} 題即通過）。</li>
            <li>沒有計時、不會受傷；沒通過也沒有損失，可以再挑戰{strict ? `（高標準每 24 小時最多 ${STRICT_TRIALS_PER_DAY} 次）` : ''}。</li>
            {!beaten && <li>跳過的區域之後隨時可以回來打，拿星星和召喚券。</li>}
          </ul>
          {wait > 0 && <p>高標準試煉每 24 小時最多挑戰 {STRICT_TRIALS_PER_DAY} 次，約 <b>{Math.ceil(wait / 3600000)}</b> 小時後可以再來；完成封印後就沒有這個限制，標準也比較低。</p>}
          {!beaten && !canChallengeGate(regionIdx, level) && <p>主角達到 <b>Lv {GATE_LEVEL[regionIdx]}</b> 才能跳級挑戰（目前 Lv {level}）；或打倒這一區的魔王後再來。</p>}
          {incomplete && <p role="alert">這一區目前無法湊齊四種能力的試煉題目，請稍後再試；這次沒有扣除挑戰次數。</p>}
          {canRetake && retakeRec && (
            <div className="codex-empty-tip" style={{ marginBottom: 10 }}>
              <b>🎯 單項補考資格保留中：</b>僅 <b>{SKILL_LABEL[retakeRec.weakSkill]}</b> 尚未達標（其餘三項與總分已達標）。
              <span className="muted"> 先完成 {TRIAL_RETAKE_PRACTICE} 題無損練習，再以全新 {TRIAL_PASS.perSkill} 題整組替換該項成績（每 24 小時限一次）。</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                {retakeRec.status === 'eligible'
                  ? <button className="btn btn-small btn-primary" onMouseDown={keepFocus} onClick={startPractice}>🎯 步驟 1：練習 {TRIAL_RETAKE_PRACTICE} 題</button>
                  : <button className="btn btn-small btn-primary" onMouseDown={keepFocus} onClick={startRetake}>🎯 步驟 2：開始單項補考（{TRIAL_PASS.perSkill} 題）</button>}
              </div>
            </div>
          )}
          {retakeError && <p role="alert">{retakeError}</p>}
          <div className="tutorial-actions">
            <button className="btn btn-ghost" onMouseDown={keepFocus} onClick={closeModal}>先不要</button>
            {mastery && mastery.pool > 0 && !mastery.sealMet && (
              <button className="btn" onMouseDown={keepFocus} onClick={startSealPractice}>🔮 練習封印缺口</button>
            )}
            <button className="btn btn-primary" onMouseDown={keepFocus} onClick={start} disabled={!allowed}>開始試煉</button>
          </div>
        </>
      ) : !done ? (
        <QuizRunner
          key={round}
          questions={questions}
          label={i => mode === 'practice'
            ? `弱項練習 ${i + 1} / ${questions.length}`
            : mode === 'seal'
              ? `封印缺口練習 ${i + 1} / ${questions.length}`
              : mode === 'retake'
                ? `單項補考 ${i + 1} / ${questions.length}・答對 ${correct}`
                : `第 ${i + 1} / ${questions.length} 題・答對 ${correct}`}
          onAnswer={onAnswer}
        />
      ) : mode === 'seal' ? (
        <>
          <p className="result-title">🔮 封印缺口練習完成（{TRIAL_SKILLS.reduce((n, s) => n + score[s].correct, 0)} / {questions.length}）</p>
          <p>本次練習已實際更新封印進度（同一個字或文法需在三個不同日子答對才算穩定）。</p>
          <div className="tutorial-actions">
            <button className="btn btn-ghost" onMouseDown={keepFocus} onClick={() => { setQuestions(null); setMode('trial'); }}>返回守門人</button>
            <button className="btn btn-primary" onMouseDown={keepFocus} onClick={startSealPractice}>再練 10 題缺口</button>
          </div>
        </>
      ) : mode === 'practice' && activeRetake ? (
        <>
          <p className="result-title">🎯 弱項練習完成（{score[activeRetake.weakSkill].correct} / {questions.length}）</p>
          <p>這 {questions.length} 題練習不計入補考成績，題目也不會重複出現在補考中。準備好就開始 <b>{SKILL_LABEL[activeRetake.weakSkill]}</b> 單項補考（{TRIAL_PASS.perSkill} 題須至少答對 {TRIAL_PASS.each} 題，且總分 ≥ {TRIAL_PASS.total}）。</p>
          {retakeError && <p role="alert">{retakeError}</p>}
          <div className="tutorial-actions">
            <button className="btn btn-ghost" onMouseDown={keepFocus} onClick={() => { setQuestions(null); setMode('trial'); }}>稍後再補考</button>
            <button className="btn btn-primary" onMouseDown={keepFocus} onClick={startRetake}>開始單項補考（{TRIAL_PASS.perSkill} 題）</button>
          </div>
        </>
      ) : (
        <>
          <p className="result-title">{passed ? (mode === 'retake' ? '🗿 補考通過！' : '🗿 試煉通過！') : (mode === 'retake' ? '補考未通過' : '試煉未通過')}</p>
          <p>答對 <b>{displayTotal}</b> / {TRIAL_SKILLS.length * rule.perSkill} 題（需要 {rule.total} 題、每種至少 {rule.each} 題）</p>
          <ul className="trial-skills">
            {TRIAL_SKILLS.map(s => (
              <li key={s} className={displayScore[s].total === rule.perSkill && displayScore[s].correct >= rule.each ? 'met' : ''}>
                {SKILL_LABEL[s]} {displayScore[s].correct} / {displayScore[s].total}
              </li>
            ))}
          </ul>
          {hasFallback && <p className="muted">本次使用拼寫備援，口說未驗證；通關與區域解鎖不受影響。</p>}
          <p>{passed ? `「${next?.name}」解鎖了！` : '答錯的字已記進錯題本。針對下方弱項練習後，再回來挑戰會更輕鬆！'}</p>
          {!passed && (
            <div className="codex-empty-tip" style={{ marginBottom: 10 }}>
              <b>弱項診斷：</b>
              {TRIAL_SKILLS.filter(s => displayScore[s].correct < rule.each).length > 0
                ? TRIAL_SKILLS.filter(s => displayScore[s].correct < rule.each)
                    .map(s => `${SKILL_LABEL[s]} 差 ${rule.each - displayScore[s].correct} 題達標`)
                    .join('、')
                : `四項皆達最低標，但總分差 ${rule.total - displayTotal} 題（建議優先補強分數最低的能力）`}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                {mode === 'trial' && canRetake && retakeRec?.status === 'eligible' && (
                  <button className="btn btn-small btn-primary" onMouseDown={keepFocus} onClick={startPractice}>
                    🎯 弱項練習→單項補考（{SKILL_LABEL[retakeRec.weakSkill]}）
                  </button>
                )}
                <button className="btn btn-small btn-ghost" onMouseDown={keepFocus} onClick={() => { closeModal(); openModal('review'); }}>
                  📚 去複習錯題
                </button>
                <button className="btn btn-small btn-ghost" onMouseDown={keepFocus} onClick={() => { closeModal(); openModal('skillBoss'); }}>
                  ⚔️ 去特訓弱項（領域魔王）
                </button>
              </div>
              {retakeError && <p role="alert" style={{ marginTop: 6 }}>{retakeError}</p>}
            </div>
          )}
          <div className="tutorial-actions">
            <button className="btn btn-ghost" onMouseDown={keepFocus} onClick={closeModal}>關閉</button>
            {passed
              ? <button className="btn btn-primary" onMouseDown={keepFocus} onClick={() => openRegion(regionIdx + 1)}>前往「{next?.name}」</button>
              : recommendSeal ? (
                <>
                  <button className="btn btn-ghost" onMouseDown={keepFocus} onClick={start} disabled={wait > 0}>{wait > 0 ? `${Math.ceil(wait / 3600000)} 小時後再試高標` : '再次挑戰高標'}</button>
                  <button className="btn btn-primary" onMouseDown={keepFocus} onClick={startSealPractice}>🔮 修復封印・練習缺口</button>
                </>
              )
              : <button className="btn btn-primary" onMouseDown={keepFocus} onClick={start} disabled={wait > 0}>{wait > 0 ? `${Math.ceil(wait / 3600000)} 小時後再挑戰` : '再挑戰一次'}</button>}
          </div>
        </>
      )}
    </Modal>
  );
}

// 封印進度：已學、跨日穩定（同一天答對很多次只算一次，要分不同天回來複習）
export function SealPanel({ mastery }: { mastery: ReturnType<typeof regionMastery> }) {
  const bar = (n: number, target: number) => <span className="seal-bar"><i style={{ width: `${Math.min(100, (n / Math.max(1, target)) * 100)}%` }} /></span>;
  return (
    <section className={`seal-panel ${mastery.sealMet ? 'is-done' : ''}`}>
      <p className="summary-label">🔮 守門人的封印{mastery.sealMet ? '：已重建 ✔' : ''}</p>
      <p>單字已學會 <b>{Math.min(mastery.learned, mastery.learnTarget)}</b> / {mastery.learnTarget}{bar(mastery.learned, mastery.learnTarget)}</p>
      <p>單字跨日穩定 <b>{Math.min(mastery.stable, mastery.stableTarget)}</b> / {mastery.stableTarget}{bar(mastery.stable, mastery.stableTarget)}</p>
      {mastery.grammarTotal > 0 && (
        <>
          <p>文法已學會 <b>{mastery.grammarLearned}</b> / {mastery.grammarTotal}{bar(mastery.grammarLearned, mastery.grammarTotal)}</p>
          <p>文法跨日穩定 <b>{Math.min(mastery.grammarStable, mastery.grammarStableTarget)}</b> / {mastery.grammarStableTarget}{bar(mastery.grammarStable, mastery.grammarStableTarget)}</p>
          <ul className="grammar-chips" aria-label="核心文法">
            {mastery.grammar.filter(g => g.counted).map(g => (
              <li key={g.id} className={g.stable ? 'is-stable' : g.learned ? 'is-learned' : ''} title={g.stable ? '跨日穩定' : g.learned ? '已學會' : '還沒學會'}>
                {g.stable ? '✔' : g.learned ? '◐' : '○'} {grammarName(g.id)}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="muted">
        同一個字（或文法）須相隔至少 <b>20 小時</b>、在三個不同日子無提示答對才算「穩定」（文法另需兩道不同題）。{mastery.due > 0 ? `今日已有 ${mastery.due} 個到期可複習：可按下方「練習封印缺口」或直接刷主線／複習累積封印能量 🔮。` : '今日到期項目已完成，可先練未學缺口或明天再回來穩定。'}
      </p>
    </section>
  );
}
