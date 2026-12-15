# 計劃：Harbor Night，一個 32-bit 風格的 3D 潛入 demo

狀態（2026-12-12）：M1、M2 完成；繪圖和格子碰撞已改用實驗版 `@rosie-engine/poly`。工作名稱 `harbor-night`。

- M1：地圖、移動與碰撞、跟隨鏡頭、程式產生的貼圖、主角的分件模型（含走路擺動）、標題與結算畫面、bot replay 測試（`demos/harbor-night/test/replay.test.mjs`，跟著 `--games` 一起跑）。Node 一幀約 1 ms。`npm run build:harbor` 產生 `demos/harbor-night/dist-web/index.html`。
- M2：三個守衛（巡邏、張望、查看、搜索、追趕）、扇形視野（木箱只在蹲下時擋得住）、懷疑值、腳步聲、兩盞探照燈、貨單與兩個檢查點、被抓後回到檢查點、結算評等（GHOST、SHADOW、LOUD）。地上的半透明視野扇形（`B/2 + F/2`）和探照燈光斑（`B + F`）提前在 M2 做了，因為沒有它們就沒辦法玩。bot 會先在狀態副本上模擬每一段路，安全才走，不安全就等或退回，全程不觸發警戒地通關；規則另有 `test/rules.test.mjs` 逐項測試。
- 改用 poly（`poly-engine` 分支）：`render3d/`、`present/view.mjs` 和 `content/font.mjs` 刪掉，改用 package 的 `PolyView`、`prism`、`fan`、`drawRig`、`GridMap`、`PixelFont` 和 `PolyScreen`。state hash 不變。畫面 hash 改了一次：地上的三角形原本只有第一個角有顏色，而單色模式取的是最上面那個角的顏色，所以頂點在下方的扇形變暗、光斑只畫出下半圈。現在三個角都上色，`test/expected.json` 已重錄。
- 之後畫面層再改用 poly 的 three.js 式 API：場景（關卡、扇形、光斑、人物）只建一次，每幀從 state 更新位置再 `renderer.render`。手寫的每面亮度改成場景的環境光、平行光和霧，畫面 hash 因此再重錄一次；state hash 不變。
- 下一步：M3（頂點光照、霧、HUD 收尾、音效）。

## 定位

- 一個**可以在瀏覽器直接玩的原創 demo**：夜間港口倉庫，俯視斜角的 3D 潛入，約 3 分鐘可以玩完。
- 借用的是**類型**（俯視鏡頭的 3D 潛入、32-bit 時代的低多邊形畫面），不是任何一款既有遊戲。
- 在 Phase 0 spike（`spikes/poly-phase0`，已移除，見 commit `e532eda`）上延伸，用純 JS 寫成**獨立 demo**，放在 `demos/harbor-night/`。
  - M1、M2 時不開 package。M2 之後，demo 裡通用的部分抽成實驗版 `packages/poly`（TypeScript），demo 改用它；遊戲規則和內容仍留在 demo。
- 照樣守住 ROSIE 的承諾：pure `step`、fixed-point 狀態、tape replay、state hash，Node 和瀏覽器跑出相同的畫面 hash。

### 原創性：不能出現的東西

既有作品的角色、名稱、地名、台詞；紙箱躲藏；無線電通訊畫面；雷達小地圖；被發現時頭上冒出的驚嘆號和它的音效；任何仿照的 logo 或 UI 版面。

主角、守衛、倉庫和美術全部原創；貼圖用程式產生，跟 spike 的箱子一樣。

## 玩法

| 項目   | 內容                                                                                                              |
| ------ | ----------------------------------------------------------------------------------------------------------------- |
| 目標   | 從碼頭這一端潛入倉庫，拿到一份貨單，再走到另一端的出口                                                            |
| 地圖   | 一個區域，約 24×16 格（一格 64 單位）：貨櫃、木箱堆、牆、兩盞探照燈                                               |
| 操作   | 方向鍵移動；按住蹲下（慢、無聲、視野判定距離變短）；放開就走路（有腳步聲半徑）；可選類比搖桿（`FrameInput.axes`） |
| 守衛   | 3 個，沿 waypoint 巡邏，會停下來轉頭張望                                                                          |
| 視野   | 扇形：角度、距離，被箱子和牆擋住（格子上的整數 raycast）。蹲下時距離打折                                          |
| 聲音   | 走路的腳步聲半徑內，守衛會轉向聲音來源去查看                                                                      |
| 探照燈 | 沿固定路徑掃過地面，照到就直接進入警戒                                                                            |
| 狀態   | 巡邏 → 懷疑（查看）→ 警戒（追趕）→ 回到巡邏。懷疑有計量條，在視野裡停越久漲越快                                   |
| 失敗   | 被追到就從最近的檢查點重來（兩個檢查點）                                                                          |
| 結算   | 過關時間、被發現次數、評等                                                                                        |

## 畫面

- 320×240、BGR555、4×4 dithering，沿用 spike 的 raster 與 ordering table。
- **鏡頭**：俯視斜角，跟著主角平移，不旋轉。地圖切成幾個鏡頭區，進入新區域時鏡頭平滑移過去。俯視鏡頭幾乎不會碰到 near plane，直接剔除就可以。
- **光照**：每個頂點的顏色由附近的燈加總（整數），倉庫內暗、燈下亮；depth cue 霧往遠處漸暗成深藍。
- **視野扇形**：畫在地面上的半透明三角扇，顏色跟著狀態變（巡邏、懷疑、警戒）。raster 要新增一種半透明模式（`B/2 + F/2` 或加法）。
- **角色**：分件剛體模型（頭、身體、手臂、腿），每個部位一個矩陣，走路時擺動。主角約 60 個三角形，守衛約 60 個。
- **看得出的 32-bit 特徵**：affine 貼圖扭曲（靠近鏡頭的大貨櫃側面）、頂點抖動、ordering table 的排序穿插。
- 預算：整幀 1,000 個三角形以內，留很多餘裕給中階筆電和手機。

## 架構

跟 games/ 的分層一樣，只是改成 `.mjs`：

```
demos/harbor-night/
  index.html  build.mjs  README.md
  src/
    content/   地圖格子、waypoint、模型頂點、貼圖產生器、tuning（只有資料，不 import）
    sim/       state、step、player、guards、vision、noise、searchlight（fixed-point，pure）
    render3d/  gte、raster、ordering table（從 spike 複製並擴充；spike 保持原樣當紀錄）
    present/   scene、camera、lighting、models、hud
    host/      main：canvas、DomInput、ChipAudioSink、重來與 tape 下載
  test/
    replay.test.mjs   bot 從頭玩到尾，比對 state hash 與畫面 hash chain
    expected.json
```

- 遊戲是 core 的 `GameModule`，跑在 `GameHarness` 上，所以 tape、snapshot、`firstDivergence` 全部直接能用。
- sim 只用整數：座標以 1/16 格為單位，角度是 core 的 `ANGLE_UNITS`（4096 = 一圈），三角函數用 `fixedSin` / `fixedCos` / `fixedAtan2`，距離用 `isqrt`。
- 音效走 `AudioSync` → `ChipAudioSink`：腳步、懷疑、警戒、環境的海浪聲和一段簡短的背景音樂。
- lint：在 `eslint.config.mjs` 把 `demos/harbor-night/src/sim/**` 加進 `DETERMINISM_RULES` 的 `files`。

## 里程碑

| 里程碑 | 內容                                                                 | 粗估   |
| ------ | -------------------------------------------------------------------- | ------ |
| M1     | 地圖、主角移動與碰撞（格子 AABB）、跟隨鏡頭、地圖幾何和貼圖          | 3–4 天 |
| M2     | 守衛巡邏、視野 raycast、聲音、懷疑與警戒狀態機、探照燈、檢查點與結算 | 4–5 天 |
| M3     | 頂點光照、霧、半透明視野扇形、分件角色動畫、HUD、音效                | 3–4 天 |
| M4     | bot 和 replay 測試、`build:harbor`、README 段落和截圖或 GIF、部署    | 2–3 天 |

合計約 2.5–3 週。每個里程碑結束時都要能玩，並在瀏覽器裡驗證過。

## 驗收

1. 從頭到尾可以玩完，約 3 分鐘；被發現和重來的流程順暢。
2. bot tape 在 Node 跑出的 state hash 和畫面 hash chain，跟 Chromium、Firefox、Safari 相同（順便補上 Phase 0 缺的 Firefox 和 Safari 驗證）。
3. 在 M1 Pro 上整幀低於 4 ms；在一台中階裝置上維持 60 fps。
4. 截圖看得出 affine 扭曲、頂點抖動、排序穿插。
5. `npm run check` 照樣通過，現有遊戲的 golden 不變。

## 不做的事

- 不開 package、不改 core 和 console package 的 API。
- 不做第二個區域、躲藏點、道具、戰鬥或擊倒守衛。
- 不做 near-plane subdivision、Z-buffer 或透視校正。
- 部署（GitHub Pages 或 itch.io）屬於對外發布，到 M4 再由你決定。

## 風險

| 風險                                 | 應對                                                            |
| ------------------------------------ | --------------------------------------------------------------- |
| 視野、聲音、追趕的 AI 調起來很花時間 | 守衛只有 waypoint 和直線追趕，不做尋路；追丟就回最近的 waypoint |
| 純 JS 沒有型別，demo 變大後難維護    | 檔案照 CLAUDE.md 的長度規則切；`// @ts-check` 加 JSDoc 型別     |
| 俯視鏡頭讓 32-bit 的特徵不明顯       | 安排一個鏡頭區貼近大貨櫃，刻意讓 affine 扭曲看得到              |
| 太像某款既有遊戲                     | 照〈原創性〉清單檢查 UI 和美術；評審時只描述類型，不提作品名稱  |
