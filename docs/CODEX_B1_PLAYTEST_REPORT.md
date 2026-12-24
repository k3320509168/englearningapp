# Codex 獨立驗收總表與 Batch 1～3 修復紀錄（2026-12-24）

基準版本：`1080ae5`（`agy/round5`）。本文件彙整兩份完全獨立的 Codex 審查結論與本次依序完成的三批修復（Batch 1～3）。

## 一、兩份獨立 Codex 驗收摘要（`1080ae5` 全程唯讀）

1. **Terminal Codex（Run 1～4，`CODEX_FINAL_B1_REPORT.md`）**
   - `HEADED=1` 靜音獨立視窗、全新存檔，Run 4 共 `2,794` 題（DOM 940／store 1,854）、46 張截圖、`0` console/page/network/HTTP 錯誤、`0` 腳本錯誤。
   - **Pre-A1 → B1（454 關）全通**：Lv77、一轉 `squire`、`+8` 神聖鍛造裝備、永久升級 `11/11/6/6`、B1 區域魔王首勝實發 `+10` 專武券（`4 → 14`）。
   - **Gate R4（B1 黃金沙漠 → B1+ 赤岩峽谷）自然卡關**：4 份考卷（`34/40`、`34/40`、`33/40`、`32/40`）＋2 次冷卻阻擋。`7.26 小時 / 12 模擬日`（僅至 B1，不外推為 C2 必破時間）。
2. **桌面版 Codex（`codex-independent-1080ae5` / `CODEX_FINAL_REPORT.md`）**
   - 四條獨立路線合併覆蓋 **`1,239 / 1,239` 個不重複主線關卡**（1,834 次關卡勝利、11,293 筆題目決策紀錄、`0` 瀏覽器錯誤）。
   - 兩份 B1 長跑均打通 **B1+（595 關）** 並卡 `B1+ → B2` 守門試煉（`25～33/40`）。
   - 補測完成四階轉職（`squire → paladin → crusader_lord → crusader_lord_awake`，Lv171）、專武 10 抽（`weaponCounter 0→10`）、世界王首勝（`3,000g + 2` 專武券）、商隊、3 天簽到、記憶遠征 6/6、SSR 升星與真名 3/5。
   - **新抓出 P1**：程度測驗跳級 `C1 熔岩魔域 1-8`（兩人無裝）**答對 `31/31`（100%）仍戰死**。
   - **新抓出 P2**：手機 `375×812` 高階長題（B2/C2）選項掉出首屏。

## 二、已依序實作並寫入不變量的修復（Batch 1～3）

### Batch 1 — P1 視覺爽度核心＋`C1 1-8` 跳級起步保護（`4ba92a0`）
- **聚光燈淡出與相機所有權**（`src/game/MainScene.ts`）：拆開 `fadeIn` → `hold` → `fadeOut` 真正接線（`bossKill 35/95/110ms`、`ultTier 30/70/90ms`、`chain/skill 25/55/80ms`）；改用 `spotlightCamTween` 獨立管理，不再呼叫 `killTweensOf(cam)` 誤殺其他相機縮放；非擊殺冷卻 `1000 → 700ms`，減少動態邊框 `180ms`。
- **全框暗化同步**（`src/game/battleDim.ts`、`src/components/BattleDimOverlay.tsx`、`src/game/Game.tsx`、`src/styles/04-layout-c8.css`）：在 `.game-canvas` 背景與畫布之間掛載 `z-index: 1` 的全框暗化層，讓 `playSpotlight`、`bossBonusHit`、`playDefeat` 同步壓暗 FIT 外圍延伸區，消除亮邊。
- **擊殺微凍結對齊命中點＋主演出文字仲裁**（`src/game/MainScene.ts`）：`bossKill` `microFreezeSprite(85ms)` 與聚光移至 `impact()` 實際命中瞬間；`困難題 Bonus` 與 `處決！` 同擊合併成單一主橫幅並改用可讀無襯線 `labelStyle`；`playDefeat()` 與換關清理過期跳字與計時器；`bossIntro` 帶出敵名與威脅標示（`<=420ms`）。
- **場景級 `timeScale` 所有權**（`src/game/fx.ts`）：`hitStop` / `slowMo` 改用 `WeakMap` 持有權合併重疊倍率，避免提早復原並在 `SHUTDOWN` 全數清除。
- **不拖節奏光束與低連擊手感**（`src/game/battleBeam.ts`、`src/components/BattleBeamOverlay.tsx`、`src/styles/06-surfaces-themes.css`）：beam 調為桌 `170ms/6px`、手 `150ms/5px`，halo `42px/160ms`，生命期 `duration+140ms`；低連擊補局部命中色環（`36→64, 90ms`）且普通傷害字 `40→46`。
- **`C1 1-8` 跳級起步保護**（`src/store/battleStore.ts`）：未驗證跳級期間（`placementFloor(levelIdx) > 0`）給予非存檔臨時保護——敵人行動條 `×0.6` 與過關回復 `25%` 生命；答錯仍扣血陣亡。回歸測試已新增於 `src/game/placement.test.ts`。

### Batch 2 — 高階手機長題、結算聚焦、圖層層級與 Lv160 紅點（`c894a23`）
- **桌面空帶與手機小結算間距**（`src/styles/04-layout-c8.css`）：桌面 `.answer-panel` 移除 `safe center` 改為靠上舒適間距；手機非 summary 結算卡移除 `margin-block: auto`。
- **手機 `375×812` B2/C2 長題首屏**（`src/styles/04-layout-c8.css`、`src/styles/05-codex-polish.css`）：`.enemy-status` 收斂為單列緊湊條；長閱讀題畫布上限收斂並調整選項排距（維持 `>=44px` 熱區）。
- **結算首屏聚焦**（`src/components/SummaryPanel.tsx`、`src/styles/02-core-ui.css`）：統計格改置頂 5 欄（桌機）／3 欄（中）／2 欄（窄手機）並標示「戰鬥 Combo」，三星條件折疊進 `<details>`（顯示最高連對 `maxStreak`），避免 sticky 底欄首屏切半經驗值。
- **慶祝圖層層級**（`src/styles/03-modes-story.css`）：`.celebrate` `z-index: 50 → 140`，高於 `.modal-backdrop (100)`。
- **Lv160 第四階覺醒紅點**（`src/game/notices.ts`）：`tier <= 3` 修為 `tier <= 4`，補單元測試 `src/game/notices.test.ts`。

### Batch 3 — 守門導流、商店文案、批次轉盤與無音訊備援消歧
- **守門入口並列兩條路徑與常駐練習鈕**（`src/components/GateTrialModal.tsx`）：並列高標準（`40 題 / 36 過 / 每項 ≥ 8 / 24h 限 2 次`）與封印普通路徑（`24 題 / 18 過 / 每項 ≥ 4 / 不限次數與單項補考`），並常駐「練習封印缺口」按鈕與 `20h` 間隔說明。
- **商店文案與實際增益**（`src/components/ShopModal.tsx`）：`全區上限` 正名為 `全遊戲上限`，顯示 `本次 +...` 實際增量，買滿時引導至「成長→鍛造坊」或「隊伍→訓練」。
- **轉盤批次領獎**（`src/components/TicketWheel.tsx`）：新增「轉 10 次」與「全部轉完」，逐抽呼叫正式 `spinWheel()` 完整保留保底順序、持久化與防重領，並顯示彙總獎金與券數。
- **無音訊同提示消歧**（`src/game/questions/bank/r-pre.json`、`src/game/questions/bank/r2.json`）：區分 `GOOD JOB`（`做得好（日常簡短誇獎）`）與 `GREAT JOB`（`幹得好／太棒了（非常出色）`）。
- **新增永久 Lint 不變量**（`scripts/lint-invariants.ts`、`scripts/lint-invariants.test.ts`）：涵蓋 Batch 1（`fadeOut`、`killTweensOf(cam)`、`triggerBattleDim`、`bossKill` 時機、`placementGaugeMult`）、Batch 2（`checkBatch2UxInvariants`）與 Batch 3（`checkBatch3RetentionInvariants`）。

## 三、仍待人工／後續專項驗證項目
- 單一 B1 自然存檔一路通關至 C2（不依賴程度測驗跳級）。
- 四星 SSR → UR 實際 `tierUp`、五項真名全完成、英雄 50 抽／專武 30 抽保底與 100 點兌換。
- 封印全達標後的普通 24 題試煉與單項補考完整流程、黃金之路 45 關全通、時空之塔 30 層／無盡塔。
- 實機人工測試：Safari 語音與排版、實體手機觸控、真人口說／聽力收音、Supabase 跨裝置同步與 RLS、正式子路徑 `/englearningapp/` 與 SW 更新離線回歸。
