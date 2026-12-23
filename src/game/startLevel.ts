import { useBattleStore } from '../store/battleStore';
import { voiceFallback } from './battle';
import { useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { clearStoryId } from './story';
import { isBankLoaded, LEVELS } from './QuestionData';
import { GOLDEN_TITLE, MAIN_TITLE } from './golden';
import { PROLOGUE, REGIONS } from './regions';
import { PROLOGUE_CLEAR_STORY } from './story';
import { continueTarget } from './notices';
import { loadBank } from './questions/bank/loader';
import { getQuestionRevisions, hasSavedQuestionRecords } from './questionRevisionRegistry';
import { syncSavedQuestionRevisions } from './syncQuestionRevisions';

// 從地圖（Phaser 圓點或 React 按鈕）開始關卡的共用入口。
// 場景切換由 MapScene 訂閱 battleStore.active 處理，React 與 Phaser 不必互相呼叫。
// fromStage 未指定時從存檔進度繼續；傳 0 代表從第 1 關重新開始
// 只有在玩家主動在設定中勾選「暫時不用麥克風」時，才預先將口說題轉換為拼寫題；
// 其餘情況保持口說題，讓玩家正常嘗試語音，確定不能開啟時才在戰鬥中切換拼寫
function voiceTransform() {
  const noVoice = useSaveStore.getState().settings.voiceAsSpelling;
  return noVoice ? voiceFallback : undefined;
}

// 黃金之路入口完成題庫準備後開戰。
export function beginGoldenRoad() {
  useBattleStore.getState().startGoldenRoad(voiceTransform());
}

let cancelPendingLevel: (() => void) | undefined;

export function beginLevel(levelKey: string, fromStage?: number) {
  cancelPendingLevel?.();
  if (useBattleStore.getState().active) return;

  const start = () => useBattleStore.getState().startLevel(levelKey, voiceTransform(), fromStage);
  const region = Math.max(0, LEVELS.indexOf(levelKey));
  // 跨級螺旋抽題會從 0..region-1 抽取前區題目；跳級玩家開戰時同步補齊尚未載入的前幾區題庫。
  const missingBanks = levelKey === PROLOGUE.id
    ? []
    : Array.from({ length: region + 1 }, (_, i) => i).filter(i => !isBankLoaded(i));
  const needsBank = missingBanks.length > 0;
  const needsRevisions = !getQuestionRevisions() && hasSavedQuestionRecords(useSaveStore.getState());
  if (!needsBank && !needsRevisions) {
    start();
    return;
  }

  const setLoading = useUiStore.getState().setLevelLoading;
  let cancelled = false;
  const finish = () => {
    cancelled = true;
    stopWatchingUi();
    stopWatchingBattle();
    cancelPendingLevel = undefined;
    setLoading(false);
  };
  const stopWatchingUi = useUiStore.subscribe((state, previous) => {
    if (state.modal !== previous.modal || state.studyWord !== previous.studyWord) finish();
  });
  const stopWatchingBattle = useBattleStore.subscribe(state => {
    if (state.active) finish();
  });
  cancelPendingLevel = finish;
  setLoading(true);
  void Promise.all([
    ...missingBanks.map(idx => loadBank(idx)),
    needsRevisions ? syncSavedQuestionRevisions().catch(() => {}) : Promise.resolve(),
  ]).then(() => {
    if (cancelled) return;
    finish();
    start();
  });
}

// 區域通關：回到世界地圖，第一次通關時播放通關劇情
export function finishRegion(levelIdx: number) {
  useBattleStore.getState().exitToMap();
  // 通關最後一個區域：主線結局，獲得稱號
  if (levelIdx === LEVELS.length - 1) useSaveStore.getState().addTitle(MAIN_TITLE);
  const id = clearStoryId(levelIdx);
  if (!useSaveStore.getState().storySeen.includes(id)) useUiStore.getState().openStory(id);
}

// 黃金之路通關：回到地圖並播放特殊結局（稱號在戰鬥結算時已經給了）
export function finishGoldenRoad() {
  useBattleStore.getState().exitToMap();
  if (useSaveStore.getState().titles.includes(GOLDEN_TITLE)) useUiStore.getState().openStory('golden-ending');
}

// 「繼續征途」：回到最前線區域的目前關卡；第一次進入的區域先開區域地圖（會播開場劇情），全部通關後去黃金之路
export function continueJourney() {
  const target = continueTarget(useSaveStore.getState());
  if (target.kind === 'golden') return useUiStore.getState().openModal('golden');
  if (target.kind === 'prologue') return beginLevel(PROLOGUE.id, target.stage);
  if (target.needsStory) return useUiStore.getState().openRegion(target.regionIdx);
  beginLevel(REGIONS[target.regionIdx].id, target.stage);
}

// 結算畫面「回到世界地圖」：按鈕和 Enter 都走這裡，確保通關劇情、主線稱號、黃金之路結局不會被跳過
export function finishBattle() {
  const s = useBattleStore.getState();
  if (s.mode === 'golden') return finishGoldenRoad();
  if (s.mode === 'skill') return s.exitToMap();
  // 前置區域通關：播「通往草原的光」，看完前往翠綠草原
  if (s.levelKey === PROLOGUE.id) {
    s.exitToMap();
    if (!useSaveStore.getState().storySeen.includes(PROLOGUE_CLEAR_STORY)) return useUiStore.getState().openStory(PROLOGUE_CLEAR_STORY);
    return useUiStore.getState().openRegion(0);
  }
  const shouldOpenWheel = s.pendingWheel && useSaveStore.getState().wheelPending > 0;
  finishRegion(s.levelIdx);
  if (shouldOpenWheel) useUiStore.getState().setWheelHidden(false);
}

// 舊版本按 Enter 離開通關畫面會漏掉主線稱號：已經通關最後一個區域、卻沒有稱號的存檔補發
export function backfillMainTitle() {
  const save = useSaveStore.getState();
  if (save.unlockedIndex >= LEVELS.length && !save.titles.includes(MAIN_TITLE)) save.addTitle(MAIN_TITLE);
}
