# Lantern Duel 計畫

## 定位

`demos/lantern-duel/`：用實驗性的 `@rosie-engine/poly` 做的原創 32 位元風格 3D 格鬥 demo。
玩家操作 KESH（壯碩的點燈人，琥珀色背心、紅腰帶），對手是 CPU 操作的 VORA（青綠長大衣、
白髮辮子的渡船駕駛）。三戰兩勝、每回合 60 秒、血條、KO、回合與比賽結果畫面、標題畫面。
角色與招式全部原創，不模仿任何既有格鬥遊戲。

## 操作

| 按鍵 | 動作 |
| --- | --- |
| Enter | 開始 |
| 方向鍵 / WASD | 前後走、上跳、下蹲 |
| Z / J | 拳（蹲下時為下段拳） |
| X / K | 踢（蹲下時為掃腿、空中為跳踢） |
| 按住後方 | 防禦；掃腿要蹲防、跳踢要站防 |
| ↓ ↘ → + 拳 | 丟出飛行道具（同時只能有一顆） |

手把：X / Y 拳、A / B 踢。

## 用到的 poly 功能

- `Scene.lights` 三盞平行光（暖色主光、冷色輪廓光、低處暖色反光）＋ 環境光。
- `cylinderGeometry` / `sphereGeometry` 的角落法線（平滑光照），靴子用 `computeVertexNormals`。
- 關節是具名 `Group`，姿勢由 `AnimationClip` 依 state 裡的動作影格套用（idle、walk、punch、
  kick、lowPunch、sweep、airKick、special、block、hit、KO、win 等）。朝左時整個角色 `scale.x = -ONE` 鏡像。
- 地板與牆面是貼圖方格，霧 `mode: 'mix'`；renderer `near: 'clip'`。
- 光暈和火花的貼圖用 `semiTexture` 讓每個 texel 都混色；燈籠、飛行道具的光暈和火花設 `fog: false`，不被霧調暗。
- 影子是 `discGeometry` 以 `'subtract'` 混合的 ground mesh；打擊火花是 `'add'` 的 `Billboard`；
  飛行道具是帶半透明 texel（`polyTexture(..., { semi })`）的 `'blend'` billboard 加上 `'add'` 光暈；燈籠光暈也是 `'add'`。
- HUD：`fb.rect` 血條（含延遲下降的紅色部分）、`PixelFont` 文字、`sprite` 頭像、`fb.dim()` 標題與結果畫面。
- 攝影機以兩人中點為目標，距離隨兩人間距拉遠拉近（`Camera.orbit`）。

## 架構

- `src/content`：純資料。`tuning`（數值）、`moves`（每招的 startup/active/recovery、判定框、傷害、硬直、
  上中下段）、`fighters`（體型與配色）、`poses`（姿勢與動畫片段）、`textures`（程式產生的貼圖）。
- `src/sim`：規則，確定性（只用整數、無亂數／時鐘）。`state`（整個狀態）、`fighter`（指令→動作、
  移動、跳躍、指令輸入判定、推擠框）、`combat`（攻擊框／受擊框、防禦、傷害、擊退、飛行道具、火花）、
  `cpu`（依距離與 state 內的 core `randomBelow` 種子亂數決定計畫，會防禦與反擊）、`step`（標題→開場→戰鬥→回合結束→結果）。
- `src/present`：場景只建一次，每格從 state 擺姿勢、移動特效、對準攝影機後繪製；不寫入 state。
- `src/host/main.mjs`：瀏覽器端（鍵盤、手把、重播與確定性驗證按鈕）。`build.mjs` 打包成單一 `dist-web/index.html`（約 70 kB）。
- `test/bot.mjs`：1P 機器人（會用真正的 ↓↘→＋拳 指令）。`test/replay.test.mjs`：打完整場比賽，
  比對 state 與畫面 hash 鏈與 `expected.json`，並用錄下的輸入重播驗證一致。`test/rules.test.mjs`：44 項規則檢查。

## 狀態

- 可玩：完整比賽流程、七種攻擊、防禦（含上下段）、飛行道具、推擠與牆邊擊退轉移、hitstop。
- 測試：`replay.test.mjs`、`rules.test.mjs` 通過；Node 上每格約 3 ms（全畫面貼圖地板與牆面最花時間）。
- 尚未做：音效、雙人對戰、角色選擇、投技、連段計數。
