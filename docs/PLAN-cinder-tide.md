# PLAN：Cinder Tide（32-bit 風格 2D 橫向射擊 demo）

## 定位

用 `@rosie-engine/poly` 的 2D 功能做一款原創橫向捲軸射擊遊戲，展示 32-bit 世代 2D 能做、
8/16-bit 做不到的事。玩家駕駛滑翔機「Wren」，在日落的鹽海上對抗機械艦隊。一個關卡約兩分鐘：
小兵波次、中頭目 Spindle（旋轉輪）、頭目 Tidewarden（圓頂機甲，兩隻可擊落的砲臂）。
有標題、分數、殘機、炸彈、武器等級、接關倒數、Game Over 與過關結算畫面。
畫面 320x240、BGR555；與 Harbor Night 一樣是純 JS（`// @ts-check`）的 demo，不是套件。

## 操作

| 鍵                    | 動作                   |
| --------------------- | ---------------------- |
| 方向鍵 / WASD         | 移動（八方向）         |
| Z / Space / J（按住） | 連射                   |
| X / K                 | 炸彈：消彈、全畫面傷害 |
| Enter                 | 開始、接關             |

手把：十字鍵移動、A/X 射擊、B 炸彈、Start。P 膠囊提升武器（四級，第四級多一道貫穿光束），
B 膠囊增加炸彈（上限 5）。

## 用到的 poly 功能

- 精靈數量無每行上限：子彈、射擊、爆炸同時上百個 `sprite`。
- 256 色貼圖：頭目、遠景台地、海面（`polyTexture` 超過 15 色自動成 8-bit）；小精靈 16 色。
- 逐行捲動：台地每行各自偏移（熱浪），海面每行速度隨深度遞增並加上波紋（`sprite` 的 `v`/`h: 1`
  與 `u` 包捲）。
- 半透明：雲層與上方霧用 `blend`，地平線霧帶用 `quarter`；射擊、爆炸、雷射、太陽與海面反光用
  `add`；陰影用 `subtract`（同形狀的單色半透明貼圖）。
- 旋轉與縮放：Spindle、Tidewarden 本體與砲臂、玩家機體傾斜、爆炸放大，都用兩個 `triangle`
  組成的貼圖四邊形；`texture-shaded` 做受擊閃白與爆炸淡出。
- gouraud 天空漸層，隨關卡進度由夕陽轉為黃昏。
- `fb.dim()` 做淡入淡出與暫停畫面，全畫面 `add` 做閃光；`PixelFont` 顯示文字。

## 架構

```
demos/cinder-tide/
  src/content/  tuning（數值）、stage（波次腳本）、sprites（手繪像素圖）、painted（程式繪製的 256 色圖）
  src/sim/      state、pad、player、foes、bosses、fire（子彈與爆炸）、collide、step（階段）
  src/present/  art（建貼圖）、draw（旋轉四邊形、混色矩形、漸層）、backdrop、actors、hud、present
  src/host/     main.mjs（ReplaySession、鍵盤與手把、重播與驗證按鈕）
  src/game.mjs  core GameModule
  test/         bot.mjs、replay.test.mjs、rules.test.mjs、expected.json
```

- 狀態全為整數（位置以 1/16 像素），亂數用 core 的 `nextRandom`（xorshift32，存在狀態中）；sim 只用 `fixedSin`、
  `fixedAtan2`、`fixedVector`。
- 旋轉縮放的 sprite 用 poly 的 `transformSprite`；影子是同一張 sprite 用 `fill` 畫成單色、壓扁一半、以 `'subtract'` 混入海面；受擊時整個 sprite 變成白色剪影。
- 關卡時鐘在頭目出場時停止，頭目被擊敗或逾時離開後繼續。
- bot 每幀在狀態副本上試九個方向（按住一會再停一會），排除會失去機體的方向，偏好對準目標、
  遠離子彈；全都會被擊中時放炸彈。

## 狀態

- 完成：完整關卡、兩個頭目、道具、炸彈、接關、結算、瀏覽器版（`node demos/cinder-tide/build.mjs`）。
- 測試：`rules.test.mjs`（碰撞、傷害、武器等級、道具上限、炸彈、接關、頭目、雷射、過關獎勵）；
  `replay.test.mjs`（bot 無接關過關，約 6,800 幀，狀態與畫面雜湊鏈對照 `expected.json`，
  並以錄下的輸入重播比對）。
- 待辦：音效；build script 由 lead 註冊。
