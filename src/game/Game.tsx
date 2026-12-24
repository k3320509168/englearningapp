import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { LazyAdventureModal, LazyCaravanModal } from '../components/preloadableModals';
import type Phaser from 'phaser';
import { resolveUiTheme, themeCssVars } from './regionTheme';
import { useBattleStore } from '../store/battleStore';
import MapToolbar from '../components/MapToolbar';
import MapLevelBar from '../components/MapLevelBar';
import { loadBank } from './questions/bank/loader';
import { syncSavedQuestionRevisions } from './syncQuestionRevisions';
import CelebrationOverlay from '../components/CelebrationOverlay';
import TicketWheel from '../components/TicketWheel';
import BattleDimOverlay from '../components/BattleDimOverlay';
import { CloudConflict } from '../components/CloudSave';
import SaveRecoveryNotice from '../components/SaveRecoveryNotice';
import { initCloud } from '../cloud/cloudSave';
import { backfillMainTitle } from './startLevel';
import { useSaveStore } from '../store/saveStore';
import { useUiStore } from '../store/uiStore';
import { setSfxVolume } from './sfx';
import { stopSpeaking } from './speech';
import { playMusic, setMusicVolume, unlockMusic } from './music';
import { musicTrackFor, regionMusic } from './musicData';
import { isPrologue, stageInMap } from './stageLayout';
import { TOWER_FLOORS, towerRegion } from './modes';
import { useDailyRefresh } from '../components/useDailyRefresh';
import { useLearningEvidenceLifecycle } from '../components/useLearningEvidenceLifecycle';

// 首屏不直接開啟的彈窗與戰鬥介面採按需載入，縮減手機弱網首次下載與解析時間
const BattleHUD = lazy(() => import('../components/BattleHUD'));
const TransferModal = lazy(() => import('../components/TransferModal'));
const SettingsModal = lazy(() => import('../components/SettingsModal'));
const StoryLogModal = lazy(() => import('../components/StoryLogModal'));
const AdventureModal = LazyAdventureModal;
const TutorialModal = lazy(() => import('../components/TutorialModal'));
const ShopModal = lazy(() => import('../components/ShopModal'));
const HeroModal = lazy(() => import('../components/HeroModal'));
const CodexModal = lazy(() => import('../components/CodexModal'));
const MicPermissionModal = lazy(() => import('../components/MicPermissionModal'));
const CharacterModal = lazy(() => import('../components/CharacterModal'));
const SummonModal = lazy(() => import('../components/SummonModal'));
const RegionModal = lazy(() => import('../components/RegionModal'));
const StoryModal = lazy(() => import('../components/StoryModal'));
const GrowthModal = lazy(() => import('../components/GrowthModal'));
const TrueNameModal = lazy(() => import('../components/TrueNameModal'));
const GoldenModal = lazy(() => import('../components/GoldenModal'));
const DailyModal = lazy(() => import('../components/DailyModal'));
const LoginRewardModal = lazy(() => import('../components/LoginRewardModal'));
const SkillBossModal = lazy(() => import('../components/SkillBossModal'));
const ReviewModal = lazy(() => import('../components/ReviewModal'));
const WordStudy = lazy(() => import('../components/WordStudy'));
const PlacementModal = lazy(() => import('../components/PlacementModal'));
const GateTrialModal = lazy(() => import('../components/GateTrialModal'));
const ShardQuizModal = lazy(() => import('../components/ShardQuizModal'));
const HolyForgeModal = lazy(() => import('../components/HolyForgeModal'));
const RushModal = lazy(() => import('../components/RushModal'));
const TowerModal = lazy(() => import('../components/TowerModal'));
const WorldBossModal = lazy(() => import('../components/WorldBossModal'));
const CaravanModal = LazyCaravanModal;

// 遊戲畫布固定 800x480 的邏輯座標，由 Phaser 依容器大小等比縮放（RWD）
export const GAME_WIDTH = 800;
export const GAME_HEIGHT = 480;

export default function Game() {
  useLearningEvidenceLifecycle();
  const gameRef = useRef<HTMLDivElement>(null);
  const inBattle = useBattleStore(s => s.active);
  const battleMode = useBattleStore(s => s.mode);
  const battleLevelKey = useBattleStore(s => s.levelKey);
  const battleLevelIdx = useBattleStore(s => s.levelIdx);
  const battleStageIdx = useBattleStore(s => s.stageIdx);
  const battleRegion = battleMode === 'normal' ? battleLevelIdx : 8;
  const mapRegion = useSaveStore(s => s.unlockedIndex);
  const prologueDone = useSaveStore(s => s.prologueDone);
  const reduceMotion = useSaveStore(s => s.settings.reduceMotion);
  const uiTheme = resolveUiTheme({
    inBattle,
    battleMode,
    battleLevelKey,
    battleLevelIdx,
    battleStageIdx,
    mapRegionIdx: mapRegion,
    prologueDone,
  });
  const modal = useUiStore(s => s.modal);
  const studyWord = useUiStore(s => s.studyWord);
  const [engineState, setEngineState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [engineRetry, setEngineRetry] = useState(0);
  useEffect(() => {
    const parent = gameRef.current;
    if (!parent) return;
    let cancelled = false;
    void import('./art/backgrounds').then(({ backgroundBackdrop }) => {
      if (cancelled) return;
      parent.style.backgroundImage = `url("${backgroundBackdrop(inBattle ? battleRegion : mapRegion, parent.clientWidth / Math.max(1, parent.clientHeight))}")`;
    }, () => { /* 引擎或背景分塊載入失敗時保留底色，不抛出未捕獲例外 */ });
    return () => { cancelled = true; };
  }, [inBattle, battleRegion, mapRegion, engineRetry]);

  // 地圖與戰鬥切換時回到頁面頂端，避免畫面上方（關卡名稱）被捲出畫面
  useEffect(() => { window.scrollTo(0, 0); }, [inBattle]);
  // 地圖只預載目前前線題庫與當區詞庫；全域詞庫延後至圖鑑、複習、快答等跨區查詞場景再載入。
  useEffect(() => { void loadBank(useSaveStore.getState().unlockedIndex); }, []);
  // 開啟戰鬥類視窗或區域選單時在背景預載戰鬥介面與劇情視窗，避免進入首題拼寫或頭目戰開場劇情時仍等待分塊載入。
  useEffect(() => {
    if (modal && ['gateTrial', 'skillBoss', 'rush', 'tower', 'worldBoss', 'golden', 'review', 'placement', 'shardQuiz', 'region'].includes(modal)) {
      void import('../components/BattleHUD').catch(() => {});
    }
    if (modal === 'region' || inBattle) {
      void import('../components/StoryModal').catch(() => {});
    }
  }, [modal, inBattle]);

  // 切到別的 App 或分頁時停止英文發音（音樂與音效在各自的模組裡暫停）
  useEffect(() => {
    const onHide = () => { if (document.hidden) stopSpeaking(); };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  // 第一次進入遊戲：建立主角 → 序章，然後直接開始冒險。
  // 操作說明改成戰鬥中的情境提示，麥克風等第一次遇到口說題時才詢問
  useEffect(() => {
    const loginFailed = initCloud();
    // 同時開好幾個分頁：別的分頁存檔時，這裡跟著讀取最新的存檔，避免互相覆蓋（英雄消失、召喚券被刷回來）
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'english-rpg-save') return;
      void Promise.resolve(useSaveStore.persist.rehydrate()).then(() => syncSavedQuestionRevisions()).catch(() => {});
    };
    window.addEventListener('storage', onStorage);
    backfillMainTitle();
    useSaveStore.getState().ensureDaily();
    const { character, tutorialDone } = useSaveStore.getState();
    void syncSavedQuestionRevisions().catch(() => {});
    if (!character) useUiStore.getState().openModal('character');
    // 從失敗的登入連結回來：直接打開設定，顯示原因與重新寄送
    else if (loginFailed) useUiStore.getState().openModal('settings');
    else if (!tutorialDone) useSaveStore.getState().setTutorialDone(true);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // 保持畫面開著時也更新登入日期，背景分頁回來立即補刷新。
  useDailyRefresh();

  // 音效與背景音樂的音量、文字大小、減少動態效果跟著設定走
  useEffect(() => {
    const apply = () => {
      const { sfxVolume, musicVolume, textScale, reduceMotion } = useSaveStore.getState().settings;
      setSfxVolume(sfxVolume);
      setMusicVolume(musicVolume);
      const root = document.documentElement;
      root.style.setProperty('--text-scale', String(textScale ?? 1));
      root.dataset.textScale = (textScale ?? 1) > 1 ? 'large' : 'normal';
      if (reduceMotion) root.dataset.reduceMotion = 'true';
      else delete root.dataset.reduceMotion;
    };
    apply();
    return useSaveStore.subscribe(apply);
  }, []);

  // 背景音樂（第二十一輪）：世界地圖一首；打開區域地圖播該區的曲子；一般戰鬥是該區曲子的戰鬥變奏；
  // 第 15 關小 BOSS、第 20 關大 BOSS、區域魔王、沉默君王、副本（時空之塔、素材本、程度測驗）各有專屬曲。
  useEffect(() => {
    const pick = () => {
      const s = useBattleStore.getState();
      const ui = useUiStore.getState();
      const save = useSaveStore.getState();

      // 1. 副本獨立挑戰音樂（時空之塔、每日素材本、自適應測驗）
      if (ui.modal === 'tower') {
        const floor = Math.min(TOWER_FLOORS, save.towerFloor + 1);
        if (floor % 5 === 0) return playMusic('boss-big');
        return playMusic(musicTrackFor(regionMusic(towerRegion(floor)), 'normal'));
      }
      if (ui.modal === 'rush') {
        return playMusic(musicTrackFor(regionMusic(ui.regionIdx), 'normal'));
      }
      if (ui.modal === 'placement') {
        return playMusic('map-pre');
      }

      // 2. 主線與特殊戰鬥模式音樂
      if (s.active) {
        if (s.mode === 'golden') return playMusic('boss-big');
        if (s.mode === 'skill') return playMusic('boss-big');
        const stage = s.stages[s.stageIdx];
        const region = isPrologue(s.levelKey) ? 'pre' : regionMusic(s.levelIdx);
        if (!stage?.bossMode || stage.revenge) return playMusic(musicTrackFor(region, 'normal'));
        const final = s.mode === 'normal' && (stage.kind === 'final' || (s.stageIdx === s.stages.length - 1 && stage.kind !== 'gate'));
        if (final) return playMusic(musicTrackFor(region, 'region'));
        return playMusic(musicTrackFor(region, isPrologue(s.levelKey) || stageInMap(s.stageIdx) === 20 ? 'big' : 'mini'));
      }

      // 3. 區域地圖或在該區域開啟相關彈窗（工坊、隊伍、背包、轉盤等）時保持該區音樂，不跳回 world
      if (ui.modal === 'region') {
        return playMusic(musicTrackFor(regionMusic(ui.regionIdx), 'map'));
      }

      // 預設大地圖風之詩篇
      return playMusic('world');
    };
    pick();
    const unsubscribeBattle = useBattleStore.subscribe((s, prev) => {
      if (s.active !== prev.active || s.stageIdx !== prev.stageIdx || s.mode !== prev.mode) pick();
    });
    const unsubscribeUi = useUiStore.subscribe((s, prev) => {
      if (s.modal !== prev.modal || s.regionIdx !== prev.regionIdx) pick();
    });
    const unsubscribeSave = useSaveStore.subscribe((s, prev) => {
      if (s.towerFloor !== prev.towerFloor) pick();
    });
    const unlock = () => unlockMusic();
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      unsubscribeBattle();
      unsubscribeUi();
      unsubscribeSave();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    const parent = gameRef.current;
    if (!parent) return;
    let game: Phaser.Game | null = null;
    let observer: ResizeObserver | null = null;
    let cancelled = false;

    // 先載入像素字型與畫布引擎，避免首屏主包阻塞 UI 顯示，也避免 Phaser 用預設字型畫出文字
    Promise.all([
      Promise.all([
        document.fonts.load('700 20px "Pixelify Sans"'),
        document.fonts.load('400 20px "Pixelify Sans"'),
        document.fonts.load('400 20px "Press Start 2P"'),
      ]).catch(() => undefined),
      import('phaser'),
      import('./MapScene'),
      import('./MainScene'),
      import('./art/backgrounds'),
    ]).then(([, { default: Phaser }, { default: MapScene }, { default: MainScene }, { backgroundBackdrop }]) => {
      if (cancelled) return;
      const g = new Phaser.Game({
        type: Phaser.AUTO,
        parent,
        backgroundColor: '#14152b',
        // 不用 pixelArt 全域設定：它會讓整個畫布以硬邊縮放，畫面縮小時文字會糊掉。
        // 像素圖改在註冊貼圖時個別設定最近鄰濾鏡。
        antialias: true,
        roundPixels: true,
        scale: {
          mode: Phaser.Scale.FIT,
          autoCenter: Phaser.Scale.CENTER_BOTH,
          width: GAME_WIDTH,
          height: GAME_HEIGHT,
        },
        scene: [MapScene, MainScene],
        // 遊戲的音樂與音效都自己用 Web Audio 合成，不用 Phaser 的音訊（少開一個音訊環境，避免和發音、麥克風互相干擾）
        audio: { noAudio: true },
      });
      game = g;
      // 開發模式下開放給瀏覽器 console 偵錯用
      if (import.meta.env.DEV) Object.assign(window, { __game: g, __battle: useBattleStore, __save: useSaveStore, __ui: useUiStore });
      // 地圖與戰鬥的容器大小不同（CSS 決定），容器尺寸變化時通知 Phaser 重新計算縮放
      // 注意：Phaser 的 refresh() 只用快取的父層尺寸，必須先 getParentBounds() 重新量測
      observer = new ResizeObserver(() => {
        g.scale.getParentBounds();
        g.scale.refresh();
        const b = useBattleStore.getState();
        const r = b.active ? (b.mode === 'normal' ? b.levelIdx : 8) : useSaveStore.getState().unlockedIndex;
        parent.style.backgroundImage = `url("${backgroundBackdrop(r, parent.clientWidth / Math.max(1, parent.clientHeight))}")`;
      });
      observer.observe(parent);
      if (!cancelled) setEngineState('ready');
    }).catch(() => {
      if (!cancelled) setEngineState('error');
    });

    return () => {
      cancelled = true;
      observer?.disconnect();
      game?.destroy(true);
    };
  }, [engineRetry]);

  return (
    <div
      className={`game-shell ${inBattle ? 'is-battle' : 'is-map'}`}
      data-region-theme={uiTheme.id}
      data-reduce-motion={reduceMotion ? 'true' : undefined}
      style={themeCssVars(uiTheme) as CSSProperties}
    >
      {!inBattle && <MapToolbar />}
      <div ref={gameRef} className="game-canvas">
        <BattleDimOverlay />
      </div>
      {engineState === 'error' && (
        <div className="panel muted" role="alert">
          場景畫面載入失敗（下方功能與題目仍可操作）。{' '}
          <button type="button" className="btn btn-small" onClick={() => { setEngineState('loading'); setEngineRetry(r => r + 1); }}>重新載入畫面</button>
        </div>
      )}
      {inBattle ? (
        <Suspense fallback={<div className="panel muted" role="status">載入戰鬥介面中…</div>}>
          <BattleHUD />
        </Suspense>
      ) : (
        <MapLevelBar />
      )}
      <Suspense fallback={null}>
        {modal === 'settings' && <SettingsModal />}
        {modal === 'storyLog' && <StoryLogModal />}
        {modal === 'adventure' && <AdventureModal />}
        {modal === 'tutorial' && <TutorialModal />}
        {modal === 'shop' && <ShopModal />}
        {modal === 'heroes' && <HeroModal />}
        {modal === 'codex' && <CodexModal />}
        {modal === 'mic' && <MicPermissionModal />}
        {modal === 'character' && <CharacterModal />}
        {modal === 'summon' && <SummonModal />}
        {modal === 'region' && <RegionModal />}
        {modal === 'story' && <StoryModal />}
        {modal === 'growth' && <GrowthModal />}
        {modal === 'trueName' && <TrueNameModal />}
        {modal === 'golden' && <GoldenModal />}
        {modal === 'daily' && <DailyModal />}
        {modal === 'loginReward' && <LoginRewardModal />}
        {modal === 'review' && <ReviewModal />}
        {modal === 'placement' && <PlacementModal />}
        {modal === 'gateTrial' && <GateTrialModal />}
        {modal === 'shardQuiz' && <ShardQuizModal />}
        {modal === 'holyForge' && <HolyForgeModal />}
        {modal === 'rush' && <RushModal />}
        {modal === 'tower' && <TowerModal />}
        {modal === 'worldBoss' && <WorldBossModal />}
        {modal === 'caravan' && <CaravanModal />}
        {modal === 'transfer' && <TransferModal />}
        {modal === 'skillBoss' && <SkillBossModal />}
        {studyWord && <WordStudy />}
      </Suspense>
      <CelebrationOverlay />
      <TicketWheel />
      <CloudConflict />
      <SaveRecoveryNotice />
    </div>
  );
}
