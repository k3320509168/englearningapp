# UI/UX 設計系統與長期永續改造藍圖（Antigravity × Codex 共同定案）

> 日期：2026-12-02｜分支：`agy/round5`  
> 原則：好玩第一、爽度第二、英文第三；不影響遊戲平衡、不破壞既有學習資料，並經三尺寸（`375×812`、`1366×768`、`1920×1080`）實機截圖與功能驗證。

## 1. 核心視覺母題：《失落王國：古代咒語的勇者》

以「**語言復甦**」貫穿所有介面，讓遊戲一眼區別於一般深藍卡片題庫：
1. **失去的文字**：未解鎖詞條、拼寫空白格、真名星盤呈現「待補封印／未點亮銘文」。
2. **奪回的聲音**：聽力、發音與口說呈現短暫聲紋與共鳴微光（學習正文、單字與選項始終維持無紋理、`--font-word` 清晰無襯線字型）。
3. **重建的王國**：通關章印、地圖前進與圖鑑收錄映射既有探索／星級／真名資料（「語典修復」不新增額外必刷農度）。

## 2. 三大表面材質與夜間護眼對比規範

| 材質 | 適用介面 | 色彩／裝飾特徵 | 對比門檻 |
|---|---|---|---|
| **王國石板（Slate）** | 戰鬥 HUD、主地圖工具列、主要征途按鈕 | 階梯 pixel 切角、刻槽分隔線、薄古銅金屬扣件 | 正文 >= `4.5:1`，控制邊界與焦點框 >= `3:1` |
| **暗夜羊皮紙（Twilight Vellum）** | 圖鑑、單字學習卡、戰前情報、劇情對話 | 低飽和暖灰紫褐 `#232033`／內頁 `#2b2740`＋古銅飾邊＋暖米白墨字 `#f3ecdc`（無噪點紋理蓋住文字） | 正文 >= `4.5:1`（不採刺眼純白底，維持夜間護眼） |
| **真名星盤（Astral Astrolabe）** | 召喚儀式、主角創建、真名考驗 | 同心刻度圓環、符文角標、剪影浮現；動畫 `<= 1.1s`、任意點按／空白／Enter 一鍵略過，遵守 `reduceMotion` | 略過不可重複扣券或重發獎勵 |

## 3. 十區與各模式純資料主題分離契約（零 Phaser 相依）

- **禁止 UI 元件或樣式工具匯入含 `import Phaser` 的 `src/game/art/backgrounds.ts`**，避免將 357 kB `phaser.esm` 拉入首屏主包。
- 主題色統一定義於純資料模組 `src/game/regionTheme.ts`（`PRE` 失語邊境配專屬「灰霧破曉藍」，`R0..R8` 各自對應專屬 `--region-accent`／`--region-tint`／`--region-glow`，特殊模式如 `golden`、`tower`、`worldBoss`、`rush` 各自明列主題，圖鑑頁籤則設在自身容器局部作用域內而不污染背後戰鬥）。
- **狀態色隔離**：區域色僅能影響身份邊框、章印與環境微光；答對（`--good`）、答錯（`--bad`）、警告（`--accent`）、隊伍出手順序與英雄屬性色不得被區域主題覆蓋。

## 4. 永續 CSS 與元件分層架構

- **階段 ①（保序拆分）**：將原本 4,691 行 `src/index.css` 嚴格依原始行序切割為 `src/styles/01-tokens.css` → `02-core-ui.css` → `03-modes-story.css` → `04-layout-c8.css` → `05-codex-polish.css`，禁止混用部分 `@layer` 與無層級舊規則。
- **階段 ②（基底元件＋焦點治理＋微圖示）**：新增 `06-surfaces-themes.css`、`src/game/regionTheme.ts`、`src/components/ui/PixelIcon.tsx`（16×16 整數網格自訂像素 SVG，具 `aria-hidden`，取代混雜 OS Emoji）；補強 `Modal.tsx` focus trap、關閉後焦點還原與背景互動隔離。
- **階段 ③（主線辨識度）**：`MapToolbar` 品牌化為「失落王國」、對齊桌面 `1920×1080`／`1366×768` 與手機 `375×812` 區域框氛圍、`MapLevelBar` 與 `BattleHUD` 石板咒文區隔＋勝利章印結算＋統一 `--font-ui` 表格數字清晰度。
- **階段 ④（語典與儀式）**：`CodexModal` 與 `WordStudy` 套用 Twilight Vellum 暗夜羊皮紙頁與修復度／章印視覺、`SummonModal` 套用真名星盤與可略過 `<=1.1s` 揭示演出、`CharacterModal` 王國通行證視覺。
- **階段 ⑤（長期擴充平台）**：後續活動、新考包、公會與天梯一律沿用共用 Manifest 與語義 Surface／Controls，不把 feature CSS 或大型資料靜態引入首屏。

## 5. E2E 與無障礙契約（改版必檢清單）

- **保留結構選擇器**：`.answer-panel .option-btn`、`.q-desc`、`.summary`、`.result-title`、`.game-canvas canvas`、44×44 px 最小觸控目標、C8/C8b 三尺寸規則、`textScale` 四階縮放。
- **Emoji → 像素 SVG 遷移對照**：移除按鈕裝飾性 OS Emoji 時一律為 `<PixelIcon aria-hidden />`，並同步遷移仍有精確 Emoji 字串斷言的既有 E2E：
  - `⚙️ 設定` → `設定`（`e2e/caravan.spec.ts`、`e2e/mainline.spec.ts`）
  - 其餘既有模式標題／徽章若保留於 `aria-label` 或對話框標題者（如 `👑 黃金之路`、`護送商隊 🛒`），需與測試契約明確對齊或同步更新。
- **永久靜態檢查（納入 `npm run lint`）**：由 [scripts/lint-invariants.ts](../../scripts/lint-invariants.ts) 強制檢查 CSS 順序匯入與禁 `@layer`、UI 層零 `Phaser`／`backgrounds.ts` 匯入、CSS 對比率 >= `4.5:1`、Modal focus trap 契約與觸控基準。

## 6. 實機 Chrome 三尺寸驗收與修正紀錄（2026-12-02）

- **建置隔離實測**：`vite build` 產出報表 `index-*.js` gzip **`122.62 kB`**、`index-*.css` gzip **`44.71 kB`**，`phaser.esm`（`357.48 kB` gzip）持續獨立拆包零外洩。
- **Playwright E2E 回歸**：`caravan`、`date-rollover`、`lazy-recovery`、`mode-entrances`（含 `CloudConflict` 三尺寸）於最後 `Modal`/`CodexModal` 修改後重測 **42 / 42** 通過（此前含 `mainline` 71 項與 `placement-review` 3 項在內之 6 支合計 **116 / 116**）。
- **實機 Chrome 三尺寸實拍檢核（`375×812`、`1366×768`、`1920×1080`）與修正**：
  - 檢核地圖主畫面、Twilight Vellum 圖鑑與詞卡彈窗、Astral 召喚星盤與儀式／成果頁、BattleHUD，全數 **`0 pageerror`、`overflowX: false`**。
  - 由實機截圖立即揪出並修復三項窄螢幕版面細節：(1) 手機圖鑑 `.codex-card` 與 `.codex-card-btn` 雙重框線高度落差、長單字被壓斷成兩行與 `0 條` 統計換行；(2) 圖鑑單字詳情 `.codex-popup-pos` 雙層膠囊底；(3) 手機召喚成果開啟後 `.summon-banner` 因 flex 壓縮造成 `任選 SSR` 重疊 `.summon-actions-card`，改為 `flex: 0 0 auto` 並以 `scrollIntoView(..., { block: 'nearest' })` 保留頂部分頁。
