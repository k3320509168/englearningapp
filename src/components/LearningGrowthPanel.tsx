import { useState } from 'react';
import { useSaveStore } from '../store/saveStore';
import { MAX_LEARNING_EVIDENCE } from '../game/learningEvidence';
import { isLearned, isStable } from '../game/knowledge';
import { isPlacementReviewDue } from '../game/placementTest';
import { crossContextStats } from '../game/reviewContexts';
import { firstCheckAnswer, practiceFlag, reopenedFlag, TRANSFER_PRACTICE_ITEMS } from '../game/transferPractice';

export default function LearningGrowthPanel() {
  const seen = useSaveStore(s => s.storySeen);
  const entries = useSaveStore(s => s.learningEvidence);
  const openAssessments = useSaveStore(s => s.openAssessments);
  const knowledge = useSaveStore(s => s.knowledge);
  const codex = useSaveStore(s => s.codex);
  const placement = useSaveStore(s => s.placement);
  const practiced = TRANSFER_PRACTICE_ITEMS.filter(item => seen.includes(practiceFlag(item.id, item.contentVersion))).length;
  const speaking = entries.filter(entry => entry.skill === 'speaking' && entry.mode === 'speech' && !entry.voiceFallback);
  const fallback = entries.filter(entry => entry.voiceFallback && entry.mode === 'typed').length;
  const skipped = entries.filter(entry => entry.mode === 'skipped').length;
  const reviewed = entries.filter(entry => entry.context !== 'unknown');
  const uniqueContexts = new Set(reviewed.map(entry => entry.context));
  const uniqueFamilies = new Set(reviewed.map(entry => `${entry.objective ?? ''}::${entry.family ?? ''}`).filter(v => !v.endsWith('::')));
  const uniqueObjectives = new Set(reviewed.map(entry => entry.objective).filter((value): value is string => Boolean(value)));
  const knowledgeList = Object.values(knowledge);
  const learnedCount = knowledgeList.filter(isLearned).length;
  const crossDayCount = knowledgeList.filter(record => record.wins.length >= 2).length;
  const stableCount = Object.entries(knowledge).filter(([k, r]) => isStable(r, k)).length;
  const { trackedObjectives, shiftedObjectives } = crossContextStats(codex);
  const openMet = openAssessments.filter(a => a.verdict === 'met').length;
  const openNotMet = openAssessments.filter(a => a.verdict === 'not_met').length;
  const openUnassessed = openAssessments.filter(a => a.verdict === 'unassessed').length;
  const openSpeech = openAssessments.filter(a => a.channel === 'speech_transcript' && a.verdict === 'met').length;
  const openFallback = openAssessments.filter(a => a.channel === 'keyboard_fallback').length;
  // 已完成檢核才載入成績內容，成長頁在等待期間也不曝光題面。
  const [checks, setChecks] = useState<readonly import('../game/transferPractice').TransferItem[]>([]);
  const [parallelChecks, setParallelChecks] = useState<readonly import('../game/transferPractice').TransferItem[]>([]);
  const answered = seen.filter(flag => /^scenario:transfer:v1:check:[a-z0-9-]+:\d+$/.test(flag)).length;
  const parallelAnswered = parallelChecks.filter(item => firstCheckAnswer(seen, item) !== undefined).length;

  return <section role="tabpanel" aria-label="英文練習" className="caravan-scenario">
    <h3>跨日記住與延後複測</h3>
    <p>已接觸知識點 {learnedCount} 項；跨日（≥20 小時）再次答對 {crossDayCount} 項，穩定記憶 {stableCount} 項。</p>
    {placement && (
      <p>
        {placement.reviewPassed
          ? '7 天跳級延後複測：已通過鎖定。'
          : isPlacementReviewDue(placement)
            ? '7 天跳級延後複測：已到期，可至程度測驗檢核。'
            : !placement.verified
              ? '7 天跳級延後複測：待通過目前區域試煉後開始計時。'
              : '7 天跳級延後複測：冷卻等待期，到期後開啟回顧檢查。'}
      </p>
    )}
    <h3>固定答案作答與換情境</h3>
    {entries.length > 0 ? <>
      <p>固定答案練習 {entries.length} 次，其中 {entries.filter(entry => entry.outcome === 'correct').length} 次答對。</p>
      <p>指定表達語音作答 {speaking.length} 次，口說改鍵盤 {fallback} 次，跳過 {skipped} 次。</p>
      {reviewed.length > 0 && <p>已涵蓋 {uniqueContexts.size} 個經審查情境、{uniqueFamilies.size} 組情境家族（{uniqueObjectives.size} 項學習目標，共 {reviewed.length} 次）。</p>}
      <p>此處僅統計測驗／複習／盲測與新情境視窗最近 {MAX_LEARNING_EVIDENCE} 筆固定作答，已納入存檔與備份。</p>
    </> : <p>還沒有可驗證的固定答案答題紀錄。</p>}
    {shiftedObjectives > 0 && <p>圖鑑不同情境題曾答對：{shiftedObjectives} / {trackedObjectives} 項考點（含複習或一般關卡累計；非單一首次陌生檢核）。</p>}
    <h3>新情境挑戰與互動評估</h3>
    <p>練習完成 {practiced} / {TRANSFER_PRACTICE_ITEMS.length} 個情境。</p>
    {openAssessments.length > 0 && (
      <p>互動說寫試點：達標 {openMet} 次、未達 {openNotMet} 次、未評 {openUnassessed} 次（語音轉錄達標 {openSpeech} 次，尚未驗證發音／環境可信度；鍵盤備援改計文字 {openFallback} 次）。</p>
    )}
    {answered > 0 && checks.length === 0 && <button type="button" className="btn"
      onClick={() => void import('../game/transferCheckItems').then(module => {
        setChecks(module.TRANSFER_CHECK_ITEMS);
        setParallelChecks(module.TRANSFER_PARALLEL_CHECK_ITEMS);
      }).catch(() => { setChecks([]); setParallelChecks([]); })}>
      查看檢核進度
    </button>}
    {checks.length > 0 && (() => {
      const freshChecks = checks.filter(item => !seen.includes(reopenedFlag(item.id, item.contentVersion)));
      const reopenedCount = checks.length - freshChecks.length;
      if (checks.every(item => firstCheckAnswer(seen, item) !== undefined)) {
        if (reopenedCount === 0) {
          return <p>陌生情境檢核，首次答對 {checks.filter(item => firstCheckAnswer(seen, item) === item.answer).length} / {checks.length} 題。</p>;
        }
        return freshChecks.length > 0
          ? <p>陌生情境檢核，首次答對 {freshChecks.filter(item => firstCheckAnswer(seen, item) === item.answer).length} / {freshChecks.length} 題（另 {reopenedCount} 題曾曝光重開不計分）。</p>
          : <p>陌生情境檢核皆為曝光後重開練習，不計入首次陌生檢核計分。</p>;
      }
      return <p>陌生情境檢核已做 {checks.filter(item => firstCheckAnswer(seen, item) !== undefined).length} / {checks.length} 題。</p>;
    })()}
    {parallelAnswered > 0 && (() => {
      const freshParallel = parallelChecks.filter(item => !seen.includes(reopenedFlag(item.id, item.contentVersion)));
      const reopenedParallel = parallelChecks.length - freshParallel.length;
      if (parallelChecks.every(item => firstCheckAnswer(seen, item) !== undefined)) {
        if (reopenedParallel === 0) {
          return <p>平行加測檢核，首次答對 {parallelChecks.filter(item => firstCheckAnswer(seen, item) === item.answer).length} / {parallelChecks.length} 題。</p>;
        }
        return freshParallel.length > 0
          ? <p>平行加測檢核，首次答對 {freshParallel.filter(item => firstCheckAnswer(seen, item) === item.answer).length} / {freshParallel.length} 題（另 {reopenedParallel} 題曾曝光重開不計分）。</p>
          : <p>平行加測檢核皆為曝光後重開練習，不計入首次陌生檢核計分。</p>;
      }
      return <p>平行加測檢核已做 {parallelAnswered} / {parallelChecks.length} 題。</p>;
    })()}
    <p className="muted">尚未評量：未納入規準之自由口說、長篇寫作與即興對話（自由說寫程度尚未評量；本頁紀錄不代表 CEFR 認證）。</p>
  </section>;
}
