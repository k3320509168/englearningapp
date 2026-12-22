import { useEffect } from 'react';
import { openClassAdvance } from './openClassAdvance';
import { LazyAdventureModal } from './preloadableModals';
import { classAdvanceMessage } from '../game/growth';
import { useSaveStore } from '../store/saveStore';
import { PROLOGUE, REGIONS } from '../game/regions';
import { useUiStore } from '../store/uiStore';
import { continueJourney } from '../game/startLevel';
import { continueTarget, nextStep } from '../game/notices';
import { useNotices } from './useNotices';
import { dailyDef } from '../game/daily';
import { mapName, stageLabel } from '../game/regions';
import { keepFocus } from './keepFocus';
import { CARAVAN_PREFIX } from '../game/caravanScenario';
import { isPlacementReviewDue } from '../game/placementTest';
import { SKIPPABLE_REGIONS } from '../game/placement';
import { PixelIcon } from './ui/PixelIcon';

// 地圖下方（第二十一輪 E4）：大大的「繼續征途」＋一行下一步提示，第二列是一排小按鈕
// （今天的冒險、副本與挑戰、程度測驗、轉盤）。副本收進「副本與挑戰」視窗，不用往下捲。
export default function MapLevelBar() {
  const unlockedIndex = useSaveStore(s => s.unlockedIndex);
  const progress = useSaveStore(s => s.levelProgress);
  const storySeen = useSaveStore(s => s.storySeen);
  const prologueDone = useSaveStore(s => s.prologueDone);
  const notices = useNotices();
  const levelLoading = useUiStore(s => s.levelLoading);
  const classHint = useSaveStore(s => classAdvanceMessage(s.character?.classId, s.player, s.classPaths, s.homeClass, s.classBadges));
  const daily = useSaveStore(s => s.daily);
  const tasksDone = daily?.tasks.filter(t => t.claimed || t.progress >= (dailyDef(t.id)?.goal ?? Infinity)).length ?? 0;
  const target = continueTarget({ unlockedIndex, prologueDone, levelProgress: progress, storySeen });
  // 最前線的魔王已經打倒、下一區還沒開：主按鈕帶玩家去找守門人（封印進度、區域試煉、回去複習）
  const atGate = useSaveStore(s => s.bossDown.includes(unlockedIndex)) && unlockedIndex < SKIPPABLE_REGIONS;
  const wheelPending = useSaveStore(s => s.wheelPending);
  const reviewDue = useSaveStore(s => isPlacementReviewDue(s.placement));
  const caravanUnstarted = !storySeen.some(id => id.startsWith(CARAVAN_PREFIX));
  const step = nextStep(notices, target);
  const { openModal, openGrowth } = useUiStore.getState();
  // 首屏繪製後背景預載副本選單（僅約 2 kB gzip），避免點擊「副本與挑戰」觸發 Suspense 延遲
  useEffect(() => {
    void LazyAdventureModal.preload().catch(() => {});
  }, []);
  // 下一步建議的按鈕：鍛造直接打開鍛造坊分頁
  const doStep = () => {
    if (classHint) return openClassAdvance();
    if (step.action === 'continue') return continueJourney();
    if (step.action === 'growth') return openGrowth(notices.classAdvance ? 'hero' : notices.forge ? 'forge' : 'gear');
    openModal(step.action);
  };

  return (
    <section className="level-bar" aria-label="選擇區域開始冒險">
      <div className="journey">
        {atGate ? (
          <button className="btn btn-primary journey-btn" onMouseDown={keepFocus} onClick={() => useUiStore.getState().openRegion(unlockedIndex)}>
            <b><PixelIcon name="seal" /> 守門人的考驗</b>
            <small>重建封印、挑戰區域試煉，前往「{REGIONS[unlockedIndex + 1]?.name}」</small>
          </button>
        ) : (
          <button className="btn btn-primary journey-btn" onMouseDown={keepFocus} onClick={continueJourney} disabled={levelLoading}>
            <b><PixelIcon name="play" /> {levelLoading ? '載入區域題庫…' : target.kind === 'golden' ? '挑戰黃金之路' : target.stage > 0 ? '繼續征途' : '踏上征途'}</b>
            <small>{target.kind === 'golden' ? '主線已通關，向沉默魔王證明你的英文'
              : target.kind === 'prologue' ? `${PROLOGUE.name}・${PROLOGUE.maps[0]}・第 P-${target.stage + 1} 關`
              : `${REGIONS[target.regionIdx].name}・${mapName(REGIONS[target.regionIdx].id, target.stage)}・第 ${stageLabel(target.stage, target.regionIdx)} 關`}</small>
          </button>
        )}
        {/* 下一步：只佔一行的提示，點了直接去做（新手 P-1 前顯示引導前往踏上征途） */}
        {(classHint || step.action !== 'continue' || (target.kind === 'prologue' && target.stage === 0)) && (
          <button className="next-step" onMouseDown={keepFocus} onClick={doStep}>
            <PixelIcon name={classHint ? 'seal' : step.action === 'review' ? 'pin' : step.action === 'summon' ? 'summon' : 'sword'} />
            <small>下一步</small><span>{classHint ?? step.text}</span>
          </button>
        )}
      </div>
      {/* 第二列：今天的冒險、副本與挑戰、程度測驗、轉盤，一列小按鈕，不用往下捲 */}
      <div className="quick-row">
        {daily && (
          <>
            <button className="today-chip" onMouseDown={keepFocus} onClick={() => openModal('daily')} title="今天的冒險（約 5 分鐘）">
              <PixelIcon name="calendar" /> 任務 <b>{tasksDone}/{daily.tasks.length}</b>
            </button>
            <button className="today-chip" onMouseDown={keepFocus} onClick={() => openModal('review')} title="今天該複習的錯題">
              <PixelIcon name="pin" /> 複習 <b>{notices.dueMistakes}</b>
            </button>
            <button className="today-chip" onMouseDown={keepFocus} onClick={() => openModal('loginReward')} title={`連續登入 ${daily.streak} 天・每日簽到與全勤獎勵`}>
              <PixelIcon name="flame" /> 簽到 <b>{daily.streak}</b>天
            </button>
          </>
        )}
        <button className="today-chip is-adventure" onMouseDown={keepFocus} onClick={() => openModal('adventure')}>
          <PixelIcon name="sword" /> 副本與挑戰{caravanUnstarted && <span className="chip-sub">商隊支線</span>}
        </button>
        {/* 前 20 關都可以做程度測驗：英文好的玩家隨時可以跳到後面的區域 */}
        {(
          <button className="today-chip is-placement" onMouseDown={keepFocus} onClick={() => openModal('placement')} title="英文不錯？直接跳到適合你的區域">
            <PixelIcon name="compass" /> {reviewDue ? '7 天回顧到期' : '程度測驗'}
          </button>
        )}
        {wheelPending > 0 && (
          <button className="today-chip is-wheel" onMouseDown={keepFocus} onClick={() => useUiStore.getState().setWheelHidden(false)}>
            🎡 轉盤 <b>×{wheelPending}</b>
          </button>
        )}
      </div>
    </section>
  );
}
