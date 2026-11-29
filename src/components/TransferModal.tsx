import { useEffect, useState } from 'react';
import Modal from './Modal';
import { useSaveStore, didLastSavePersist } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { recordLearningEvidence } from '../game/learningEvidence';
import {
  checkFlag, exposureFlag, firstCheckAnswer, practiceFlag, reopenedFlag, startFlag,
  TRANSFER_PRACTICE_ITEMS, transferDueAt, transferEvidenceEntry,
} from '../game/transferPractice';
import type { TransferItem } from '../game/transferPractice';
import type { LearningEvidence } from '../game/learningEvidence';

const practice = TRANSFER_PRACTICE_ITEMS;

function commitTransfer(flags: readonly string[], evidence?: LearningEvidence): boolean {
  try {
    useSaveStore.getState().recordTransferProgress(flags, evidence);
  } catch {
    return false;
  }
  if (!didLastSavePersist()) return false;
  if (evidence) {
    try { recordLearningEvidence(evidence); } catch { /* sidecar 失敗不影響主存檔 */ }
  }
  return true;
}

export default function TransferModal() {
  const seen = useSaveStore(s => s.storySeen);
  const open = useUiStore(s => s.openModal);
  const [feedback, setFeedback] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [checks, setChecks] = useState<readonly TransferItem[]>([]);
  const [parallelChecks, setParallelChecks] = useState<readonly TransferItem[]>([]);
  const [parallelOpen, setParallelOpen] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  // 記錄開啟視窗前已曝光過且未作答的旗標，防止看完題重開／查資料後再答仍拿首次陌生檢核證據
  const [priorSeenSnapshot] = useState<ReadonlySet<string>>(() => new Set(useSaveStore.getState().storySeen));

  const due = transferDueAt(seen);
  const unlocked = due !== null && now >= due;
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!unlocked) return;
    let active = true;
    void import('../game/transferCheckItems').then(
      module => {
        if (!active) return;
        setChecks(module.TRANSFER_CHECK_ITEMS);
        setParallelChecks(module.TRANSFER_PARALLEL_CHECK_ITEMS);
      },
      () => { if (active) setLoadError(true); },
    );
    return () => { active = false; };
  }, [unlocked, retry]);
  const remaining = practice.find(item => !seen.includes(practiceFlag(item.id, item.contentVersion)));
  const check = unlocked ? checks.find(item => firstCheckAnswer(seen, item) === undefined) : undefined;
  const parallelStarted = parallelChecks.some(item => seen.includes(exposureFlag(item.id, item.contentVersion)) || firstCheckAnswer(seen, item) !== undefined);
  const parallelCheck = unlocked && !check && (parallelOpen || parallelStarted)
    ? parallelChecks.find(item => firstCheckAnswer(seen, item) === undefined)
    : undefined;
  const item = remaining ?? check ?? parallelCheck;
  const itemExposureKey = item ? exposureFlag(item.id, item.contentVersion) : '';
  const reopenedAfterExposure = Boolean(item?.role === 'check' && priorSeenSnapshot.has(itemExposureKey));

  // 獨立檢核題一經顯示即記下曝光標記，防止重覆重整或同家族重複算遷移證據
  useEffect(() => {
    if (item?.role !== 'check') return;
    let active = true;
    const key = exposureFlag(item.id, item.contentVersion);
    if (!useSaveStore.getState().storySeen.includes(key) && !commitTransfer([key])) {
      queueMicrotask(() => {
        if (active) setFeedback('儲存空間不足，曝光紀錄只暫存於目前畫面，重整後可能遺失。');
      });
    }
    return () => { active = false; };
  }, [item]);

  const parallelDone = parallelChecks.length > 0 && parallelChecks.every(entry => firstCheckAnswer(seen, entry) !== undefined);
  const freshChecks = checks.filter(entry => !seen.includes(reopenedFlag(entry.id, entry.contentVersion)));
  const reopenedCheckCount = checks.length - freshChecks.length;
  const freshParallelChecks = parallelChecks.filter(entry => !seen.includes(reopenedFlag(entry.id, entry.contentVersion)));
  const reopenedParallelCount = parallelChecks.length - freshParallelChecks.length;

  return <Modal title="📜 新情境挑戰" onClose={() => open('caravan')}>
    <div className="caravan-scenario">
      {item ? <>
        <h3>{item.context}</h3>
        <p lang="en">{item.source}</p>
        <p>選出最符合新條件的安排。</p>
        {reopenedAfterExposure && (
          <p className="muted" role="status">此題先前已曝光過題面，本次作答僅供練習，不記入首次陌生檢核證據。</p>
        )}
        {item.options.map((option, index) => <button type="button" className="btn" lang="en" key={option}
          style={{ height: 'auto', whiteSpace: 'normal', textAlign: 'left' }}
          onClick={() => {
            const current = useSaveStore.getState();
            if (item.role === 'check') {
              const availableAt = transferDueAt(current.storySeen);
              if (availableAt === null || Date.now() < availableAt || firstCheckAnswer(current.storySeen, item) !== undefined) return;
              const flag = checkFlag(item.id, index, item.contentVersion);
              const flags = reopenedAfterExposure ? [flag, reopenedFlag(item.id, item.contentVersion)] : [flag];
              const evidence = reopenedAfterExposure ? undefined : transferEvidenceEntry(item, index === item.answer);
              if (!commitTransfer(flags, evidence)) {
                setFeedback('儲存空間不足，未能永久寫入此次檢核結果（重整後可能遺失）。');
              }
              return;
            }
            if (current.storySeen.includes(practiceFlag(item.id, item.contentVersion))) return;
            const correct = index === item.answer;
            const flag = practiceFlag(item.id, item.contentVersion);
            const allDone = correct && practice.every(entry => entry.id === item.id || current.storySeen.includes(practiceFlag(entry.id, entry.contentVersion)));
            const flags = correct ? (allDone ? [flag, startFlag(Date.now(), item.contentVersion)] : [flag]) : [];
            // 僅首次點擊該練習題時寫入 first-attempt 證據（同題 attemptId 去重，不會被重試答對覆寫）
            const evidence = transferEvidenceEntry(item, correct);
            if (!commitTransfer(flags, evidence)) {
              setFeedback('儲存空間不足，未能保存此次練習進度。');
              return;
            }
            setFeedback(correct ? item.explanation : '再讀一次條件，找出能同時滿足限制的安排。');
          }}>{option}</button>)}
        {item.role === 'check' && <p>檢核會保存每題第一次作答，全題完成後查看解析。</p>}
      </> : due !== null && !unlocked ? <>
        <h3>三種情境練習完成</h3>
        <p>新的檢核題將於 {new Date(due).toLocaleString('zh-TW')} 開放。</p>
        <p>屆時會以陌生情境確認你是否還能根據限制調整安排。</p>
      </> : checks.length === 0 || !unlocked ? <p role="status">{loadError ? <button className="btn" onClick={() => { setLoadError(false); setRetry(retry + 1); }}>題目載入失敗，重試</button> : '正在準備檢核題…'}</p> : <>
        <h3>延後檢核完成</h3>
        {reopenedCheckCount === 0 ? (
          <>
            <p>首次作答答對 {checks.filter(entry => firstCheckAnswer(seen, entry) === entry.answer).length} / {checks.length} 題。</p>
            <p>這份結果反映你在兩道陌生閱讀題的表現。</p>
          </>
        ) : freshChecks.length > 0 ? (
          <p>首次陌生檢核答對 {freshChecks.filter(entry => firstCheckAnswer(seen, entry) === entry.answer).length} / {freshChecks.length} 題（另 {reopenedCheckCount} 題曾曝光題面重開，不計入陌生檢核成績）。</p>
        ) : (
          <p>此組 {checks.length} 題皆為曝光題面後重開練習，不計入首次陌生檢核計分。</p>
        )}
        {checks.map(entry => <p key={entry.id}>{entry.context}：{entry.explanation}</p>)}
        {!parallelDone && parallelChecks.length > 0 && (
          <button type="button" className="btn" onClick={() => setParallelOpen(true)}>
            加測平行情境（{parallelChecks.length} 題未曝光題）
          </button>
        )}
        {parallelDone && <>
          {reopenedParallelCount === 0 ? (
            <p>平行加測首次答對 {parallelChecks.filter(entry => firstCheckAnswer(seen, entry) === entry.answer).length} / {parallelChecks.length} 題。</p>
          ) : freshParallelChecks.length > 0 ? (
            <p>平行加測首次陌生檢核答對 {freshParallelChecks.filter(entry => firstCheckAnswer(seen, entry) === entry.answer).length} / {freshParallelChecks.length} 題（另 {reopenedParallelCount} 題曾曝光重開，不計入陌生檢核計分）。</p>
          ) : (
            <p>平行加測 {parallelChecks.length} 題皆為曝光後重開練習，不計入首次陌生檢核計分。</p>
          )}
          {parallelChecks.map(entry => <p key={entry.id}>{entry.context}：{entry.explanation}</p>)}
          <p className="muted">目前所有未曝光的平行檢核題皆已完成，沒有更多新題可測；重做同一題組不會增加異情境證據。</p>
        </>}
      </>}
      {feedback && <p role="status">{feedback}</p>}
    </div>
  </Modal>;
}
