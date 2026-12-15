# 計劃：一般用途的 2D renderer，可選用 NES / SNES 風格規則

狀態（2026-12-11）：Phase 0 spike 已完成，結果在 `spikes/render2d-phase0/RESULTS.md`（已移除，見 commit `e532eda`）：決定性通過（Node 和 Chromium 的 hash chain 一致），效能遠超預期（1280×720 加 4,000 個 sprite，每幀 Node 8.3 ms、Chromium 7.1 ms）。Firefox 和 Safari 還沒驗。

Phase 1–5 已完成。Phase 1：`@rosie-engine/render2d`（experimental），`Stage` 最大 1280×720，有 image、tilemap、rect、line、text、clip 和 layer。決定：解析度上限 1280×720；`present` 只收整數；`Stage` 不需要 snapshot。 Phase 2：素材包（`AssetPack`、`.r2d`）、建置時的風格檢查和 `rosie-pack` 命令。Phase 3：`stage.view` 世界座標、`Camera2d`、tilemap 視差和單軸重複。Phase 4：風格規則（`new Stage(256, 240, STYLE_NES)`）和 `stage.violations` 報告。Phase 5：範例遊戲 `games/glowmoth-hollow`。

相關計劃：

- `PLAN-limits.md`：NES / SNES PPU 的可選硬體限制。那份處理「正統模式」，這份處理「自由模式加風格規則」。
- `PLAN-poly-3d.md`：3D 的 virtual console。它跟這份一樣是「在 core 上面加一種 output」。

## 方向

ROSIE 定位為**有決定性、replay 和 netplay 的 web game engine，可以選用 NES / SNES 的限制來做懷舊風格**：

- 不想受限的遊戲用 `render2d`：任意解析度、RGBA 圖片、旋轉縮放、半透明。
- 想要懷舊風格的遊戲，在 `render2d` 上逐項打開風格規則，例如解析度、色盤、每行 sprite 數。
- 想要正統感的遊戲照舊用 `nes` / `snes` 的 PPU。

懷舊風格有兩種做法，兩種都保留：

| 做法        | 用什麼畫                                   | 優點                 | 缺點                                     |
| ----------- | ------------------------------------------ | -------------------- | ---------------------------------------- |
| A. 結構限制 | `nes` / `snes` 的 PPU（tile、調色盤、OAM） | 正統，一定符合硬體   | 美術要照規則準備                         |
| B. 風格規則 | `render2d`，加上可以逐項打開的規則         | 容易上手，素材限制少 | attribute 染色這類結構上的特徵模仿不出來 |

## 目標與非目標

**目標**

- 一個一般用途、決定性友善的 2D renderer，遊戲照樣寫 `init` / `step` / `present`。
- 風格規則可以逐項選擇，每項有三段：關閉、只檢查、強制套用。
- 軟體 renderer 的輸出逐 pixel 一致，可以跨瀏覽器做 golden 圖片測試。
- 現有的 `nes`、`snes`、遊戲、tape 和 golden 完全不受影響。

**非目標**

- 不跟 Phaser、PixiJS 比功能多寡。不做物理引擎、場景編輯器、UI 框架。
- 不在 `render2d` 裡重做 PPU。要正統的 tile 和調色盤行為就用 `nes` / `snes`。
- 不改 core 的公開 API（目前看起來不需要）。

## 現有架構可以直接沿用的部分

| 現有                                                                            | 用途                                                                  |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `GameModule` / `GameHarness` / `ReplaySession` / `RollbackSession` / `TapeFile` | 完全不變。replay、rewind、存檔和 netplay 對 `render2d` 的遊戲一樣有效 |
| `RasterOutput`                                                                  | `Stage` 實作它，`web` 的 `ConsoleCanvas` 不用改就能畫                 |
| `SnapshottableOutput`                                                           | 不需要：`Stage` 每幀重畫（見〈設計〉），沒有要存的畫面狀態            |
| `DeterministicMath`（`fixedSin`、`fixedCos`、`ANGLE_UNITS`）                    | 旋轉用，讓軟體 renderer 的結果逐 pixel 一致                           |
| `ScrollCamera`                                                                  | camera 跟隨和捲動                                                     |
| `Animation`、`ObjectTable`、`SlotPool`                                          | 動畫和物件管理，本來就和硬體無關                                      |
| `AudioSink` / `AudioSync` / `ChipAudioSink`                                     | 音效沿用 command model                                                |
| `core/lint` 的 `DETERMINISM_RULES`                                              | 繼續保護模擬程式碼                                                    |
| `web` 的 `DebugOverlay`、`SaveSlots`、`broadcastLink`                           | 直接用；風格檢查的結果也顯示在 overlay                                |

依賴規則：`render2d` 只 import `core`。

## 設計

### 架構

```
game step()   ──(整數 state)──▶ snapshot / hash（不受畫面影響）
game present() ─▶ Stage（每幀重建 draw list）
                   ├─ 素材：atlas、bitmap font、tileset（在 prepare 載入，之後不變）
                   ├─ draw list：image、rect、line、tilemap、text，各自屬於某個 layer
                   ├─ 風格規則：解析度、色盤、座標對齊、旋轉、半透明、每行 sprite…
                   ├─ 軟體 renderer → RGBA（RasterOutput.render），逐 pixel 一致
                   └─ 之後：WebGL 後端（較快，但不保證逐 pixel 一致）
```

### Immediate mode：每幀重畫

`present` 每幀把要畫的東西全部重新加進 draw list，`Stage` 不保留上一幀的狀態。

- 好處：沒有畫面狀態要 snapshot，rewind 和讀檔之後的第一幀一定正確。
- 跟 NES 的 OAM 一樣：sprite 本來就是每幀重建。
- 代價：每幀都要重建 draw list。物件不多的 2D 遊戲不構成問題，Phase 0 會量。

### 繪圖指令（初稿）

```ts
stage.image(atlas.frame('hero-run', 2), x, y, {
  flipX,
  flipY,
  angle, // ANGLE_UNITS（4096 = 一圈），整數
  scale, // 8.8 fixed point，256 = 1 倍
  alpha, // 0..16
  tint, // RGBA 或 undefined
  layer, // 數字小的先畫
});
stage.tilemap(tileset, map, { scrollX, scrollY, layer });
stage.text(font, 'SCORE 000100', x, y, { layer });
stage.rect(x, y, w, h, color, { layer });
stage.line(x0, y0, x1, y1, color, { layer });
stage.clip(x, y, w, h); // 之後的指令只畫在這個範圍內
```

所有座標和參數都是整數。`present` 本身不影響 state，但軟體 renderer 要逐 pixel 一致，輸入就得是整數。

### 素材

PNG 在瀏覽器裡解碼可能套用色彩管理和 premultiplied alpha，不同瀏覽器的結果不保證一樣。所以：

- 在建置時用腳本把 PNG 轉成 ROSIE 自己的格式（RGBA 或索引色，加上 atlas 的位置資料）。遊戲在 `prepare` 讀的是轉好的檔案，Node 測試也能直接讀。
- 同一支腳本也是做風格檢查的好地方，例如「這張圖用了 5 種顏色，NES 風格最多 3 色加透明」。這就是 `PLAN-limits.md` 提到的「素材轉換工具」。

### 風格規則

每條規則有三段：

- `off`：不管。
- `check`：照畫，但記下違反的地方，在 debug overlay 和測試裡看得到。
- `enforce`：renderer 直接套用，例如把顏色量化到色盤、超出每行上限的 sprite 不畫。

| 規則                 | NES 風格     | SNES 風格                     | `enforce` 時的行為                                        |
| -------------------- | ------------ | ----------------------------- | --------------------------------------------------------- |
| `resolution`         | 256×240      | 256×224 或 256×239            | 尺寸不符時 Stage 建不起來；可以列多個尺寸，或只限制寬或高 |
| `palette`            | NES 的 64 色 | BGR555                        | 素材和 `tint` 量化到色盤                                  |
| `colorsPerSprite`    | 3 色加透明   | 15 色加透明                   | 只在建置時檢查，不在執行時改圖                            |
| `rotation` / `scale` | 不允許       | 只在 Mode 7 風格的 layer 允許 | 忽略角度和縮放                                            |
| `alpha`              | 不允許       | 只有 50% 和相加               | 改成最接近的允許值                                        |
| `spritesPerLine`     | 8            | 32                            | 超出的不畫；可以選擇輪流閃爍                              |
| `tileSize`           | 8×8          | 8×8 或 16×16                  | tilemap 只接受這個尺寸                                    |
| `pixelSnap`          | 開           | 開                            | 座標和捲動都對齊整數 pixel                                |

常用組合做成 preset：`STYLE_FREE`（全部關閉）、`STYLE_NES`、`STYLE_SNES`、`STYLE_NES_LOOSE`（NES 的色盤、240 行高、寬度不限，不限制 sprite 數量）。`resolution` 可以寫 `width` / `height`（少寫一邊就是那邊不限）和 `sizes`（多個 `[寬, 高]`），符合任一個就算通過。render2d 本身不認識任何主機：`STYLE_FREE` 留在 render2d，NES 的 preset 和 `NES_COLORS` 放在 `@rosie-engine/nes/render2d`，SNES 的放在 `@rosie-engine/snes/render2d`（用 `PPU_WIDTH`、`SCROLL_PLANE_WIDTH`、`SNES_HEIGHT` 這些常數組成）。

**畫面以外的硬體限制（已完成，測試在 `tests/synthetic/render2d-style-limits.test.mjs`）：** 開發者可以從自由的一端開始，逐條加上限制，階梯是 `STYLE_FREE → STYLE_NES_LOOSE → STYLE_NES → STYLE_NES_STRICT`（SNES 同理）。

| 規則               | NES（`STYLE_NES_STRICT`）     | SNES（`STYLE_SNES_STRICT`）            | enforce 時                                 |
| ------------------ | ----------------------------- | -------------------------------------- | ------------------------------------------ |
| `spritesPerFrame`  | 64                            | 128                                    | 後面超出的圖不畫（前面的先算）             |
| `spriteSizes`      | 8×8、8×16                     | 8×8、16×16、32×32、64×64、16×32、32×64 | 其他尺寸的圖不畫                           |
| `tileCount`        | 每個 tileset 每幀 256 種 tile | 1024 種                                | 只能 `check`：要捨棄哪些 tile 是遊戲的選擇 |
| `paletteBlock`     | 16×16 共用一個色盤號碼        | 不需要（每 tile 一個）                 | 用區塊第一個非空格子的色盤                 |
| `backgroundLayers` | 1 個 map                      | 4 個 map                               | 超出的 map 不畫；同一個 map 再畫算同一層   |
| `effects`          | 只允許 `lineScroll`           | 全部允許                               | 不允許的效果被拿掉                         |

`effects` 可以列的效果：`lineScroll`、`paletteLines`、`lineBackground`、`affine`、`colorMath`（含 sub screen）、`brightness`、`mosaic`、`window`。

NES / SNES 的翻譯層（Phase 13）畫出的每一幀都符合自己的 STRICT 新規則：隨機狀態比對時同時檢查（NES 30 個、SNES 40 個），也就是「console 畫得出來的，STRICT 都允許」。反方向也做了：`stageToNes(stage)`（`packages/nes/src/StageToNes.ts`，測試在 `tests/synthetic/stage-to-nes.test.mjs`）把一幀 render2d 畫面轉成 `VirtualPpu` 狀態（CHR、四個 nametable、attribute、palette RAM、OAM、捲動和 split），再用舊的 `PpuRenderer` 畫出來逐 pixel 比對。60 個符合 STRICT 的隨機畫面（背景加 lineScroll、翻轉、包裝或不包裝的 map、最多 80 個 sprite、前後層、左 8 遮罩）全部轉換成功且 pixel 相同；被 sprite 上限丟掉的也丟得一樣。例外是 NES 的顏色 line writes（palette、greyscale、emphasis，見 `PLAN-nes-fidelity.md` F3）：翻譯成 `paletteLines`，STRICT 會回報，所以這樣的一幀在 STRICT 之外；圖層、左 8 遮罩和 pattern table 的 line writes 仍在 STRICT 之內。

舊 NES 遊戲的素材可以直接沿用：`nesTileset`、`chrTileset`、`tileFrame`、`nesPalette`（`packages/nes/src/NesAssets.ts`，測試在 `tests/synthetic/nes-assets.test.mjs`）把 `setTile` 的 tile 列、CHR 位元組和 `PaletteSet` 轉成 render2d 的 tileset 和 32 色 `Palette`。用它們在 Stage 上畫背景和 sprite，和 `PpuRenderer` 畫同一份資料逐 pixel 相同。

轉不了時會說原因。這些原因找出的缺口已經補成規則，加進 `STYLE_NES_STRICT`：

| 規則                                  | 管什麼                                       | NES（STRICT）            | enforce 時     |
| ------------------------------------- | -------------------------------------------- | ------------------------ | -------------- |
| `draws`                               | 允許哪幾種畫法                               | 只有 `tilemap`、`sprite` | 其他的不畫     |
| `indexedArt`                          | 圖和 tileset 要是 indexed、index 0 透明      | 開                       | 不畫           |
| `tint`                                | 染色                                         | 不允許                   | 不染色         |
| `spriteArea`                          | sprite 的左上角範圍                          | x ≥ 0、y ≥ 1             | 不畫           |
| `spriteSizes.oneSize`                 | 一幀只用一種 sprite 尺寸                     | 開                       | 其他尺寸不畫   |
| `tileCount.countEmpty`                | 空格也算一種 tile                            | 開                       | （只能 check） |
| `effects` 的 `frontLayer`、`tileFlip` | tile 的前後層、翻轉                          | 不允許                   | 拿掉           |
| `onePalette`                          | 一幀共用一份色盤                             | 開                       | 只能 check     |
| `paletteRanges`                       | tilemap / sprite 能用的色號                  | 0–15 / 16–31             | 只能 check     |
| `scrollPlane`                         | 顯示的格子要放得進捲動平面，區塊色盤對齊平面 | 512×480、16              | 只能 check     |
| `clip`                                | clip 只能是整個畫面或左邊遮 8                | 0 或 8                   | 只能 check     |

顏色不另立規則：轉換先套用 frame 的色盤規則（和 Stage 的畫面一樣，最接近的 NES 顏色），所以任何顏色都行。

**保證：** `STYLE_NES_STRICT` 的規則大多是 enforce（自動修正），五條只能 check（`tileCount`、`onePalette`、`paletteRanges`、`scrollPlane`、`clip`）。只要這五條沒有報告，畫面就一定能轉成 `VirtualPpu`，而且 `PpuRenderer` 畫出一樣的 pixel。測試用 200 個故意加了各種違規的隨機畫面驗證這件事（`stage-to-nes.test.mjs`）：171 個符合條件，全部轉換成功並逐 pixel 相同，其中 50 個完全沒有違規。翻譯層的 sprite 畫成整張平面（`sprite: false`），所以 sprite 的規則由 `nesSpriteLine` / `snesSpriteLine` 本身保證，不經過風格規則。

規則的名稱和 `PLAN-limits.md` 的 `limits` 盡量一致，讓「正統模式」和「風格模式」用同一套詞。

### 和 NES / SNES PPU 合用（之後）

`Stage` 可以把任何 `RasterOutput`（例如 `NesConsole`）當成一個 layer 畫進來。例如：

- 遊戲畫面用 NES PPU 畫，暫停選單和對話框用 `render2d` 畫在上面。
- 3D 計劃的 `PolyConsole` 也可以用同樣的方式加上 2D 的 HUD。

## 分期

時間都是粗估，Phase 0 之後再修正。

### Phase 0：Spike（1 週）——已完成，見 `spikes/render2d-phase0/RESULTS.md`

- 軟體 renderer 原型：在 640×360 和 1280×720 下畫 N 個 sprite，包括旋轉、縮放和半透明。
- 在 Node 和 Chromium 量每幀時間，比對兩邊 600 幀的畫面 hash chain。
- 產出：軟體 renderer 可以撐到多大的解析度、多少個 sprite，結果寫在 `spikes/render2d-phase0/RESULTS.md`。
- 如果 1280×720 撐不住，Phase 1 的上限就設在 640×360，大畫面等 Phase 6 的 WebGL。
- 結果：1280×720 撐得住（M1 Pro 上 4,000 個 sprite 約 7–8 ms），Phase 1 的上限建議開到 1280×720；手機還沒量。

### Phase 1：`Stage` 和繪圖指令（2–3 週）——已完成：`packages/render2d`，測試在 `tests/synthetic/render2d.test.mjs`

- `Stage`：實作 `RasterOutput`，提供 image、rect、line、text、clip、layer。
- 軟體 renderer，整數運算，逐 pixel 一致。
- 測試：每種指令的 golden 圖片，以及 rewind 和讀檔之後畫面正確。

### Phase 2：素材流程（2 週）——已完成：`AssetPack`、`buildAssetPack`、`rosie-pack`、`decodePng`，測試在 `tests/synthetic/render2d-assets.test.mjs`

做法和原計劃的差別：

- **不把多張圖拼成一張 atlas。** 每張 PNG 各自是一個 `Image2d`，「atlas」只是素材包裡具名的 frame。軟體 renderer 不在乎來源是幾張圖，拼圖只對 GPU 有好處，等 Phase 6 的 WebGL 真的需要再加。
- **PNG 解碼器是自己寫的純 TypeScript**（包括 inflate），不依賴 Node 或瀏覽器。這樣建置工具可以在任何環境跑，而且保證沒有色彩管理。
- **素材包是一個二進位檔**（`.r2d`）：JSON 標頭加 pixel 資料；不超過 256 色的圖存成索引色。

- 建置腳本：PNG → atlas、bitmap font、tileset。
- 執行時的讀取 API，在 `prepare` 用。
- 建置時的風格檢查（`colorsPerSprite`、`tileSize`），錯誤訊息要指出是哪張圖、哪個位置。

### Phase 3：Tilemap 和 camera（1–2 週）——已完成，測試在 `tests/synthetic/render2d-camera.test.mjs`

做法和原計劃的差別：

- **2026-12-15：`Camera2d` 已移到 `@rosie-engine/core/world2d`**，render2d 保留原本的匯出；碰撞（`moveBox`、`boxesOverlap`）也在那裡。物理引擎仍是非目標。
- **沒有用 core 的 `ScrollCamera`。** 那是照 NES 遊戲寫的（一個畫面一段、到 pivot 才捲、16 位元繞回），一般 2D 遊戲要的是 dead zone、平滑跟隨和世界邊界。所以另外寫 `Camera2d`：純資料、整數，放在遊戲 state 裡，跟其他 state 一樣可以 snapshot 和重播。
- **視差不必自己算每層的捲動量**：`stage.view(x, y)` 之後的指令都用世界座標，tilemap 的 `parallax`（8.8）決定這一層跟鏡頭移動的比例。
- **tilemap 可以只沿一個軸重複**（`wrap: 'x'`）：視差背景通常只左右重複，上下不重複。
- 4096×2048 tile 的地圖每格只畫看得到的部分；`tileAt` / `setTile` 給 `step` 做碰撞和改地圖。

- `stage.tilemap`：大地圖只畫看得到的部分。
- 搭配 `ScrollCamera`，視差捲動用多個 layer 各自的捲動量。

### Phase 4：風格規則（2 週）——已完成，測試在 `tests/synthetic/render2d-style.test.mjs`

做法和原計劃的差別：

- **兩段，不是三段**：規則不寫就是 `off`，寫了就是 `'check'` 或 `'enforce'`。`checkOnly(STYLE_NES)` 把 preset 全部改成只報告，用來看某個風格會改掉什麼。
- **`colorsPerSprite` 只在建置時檢查**（Phase 2 的 `AssetSpec.style`）。執行時圖片已經轉過、縮放過、染過色，數顏色意義不大。圖片內的半透明 pixel 也一樣在建置時檢查；執行時的 `alpha` 規則只管 `alpha` 選項。
- **沒有 `pixelSnap`**：座標本來就只收整數。
- **`palette` 套在整張完成的畫面上**，所以混色和 `tint` 的結果也會被量化。最近色用 RGB 平方距離，同距離取色盤裡較前的顏色。SNES 是 `'bgr555'`：每個 channel 5 bits，用 SNES 的方式展開回 8 bits。
- **`spritesPerLine` 從最前面的圖片開始算**（最後畫的最先算，跟 NES 的 OAM 0 在最前面一樣）。超出的只是那幾行不畫，不是整張不畫。`flicker: true` 時依 `begin(background, frame)` 的 frame 輪流，每張圖都有機會出現。文字和 `sprite: false` 的圖片不算。
- **報告**：`stage.violations` 每條規則一筆（`rule`、`count`、`message`、第一個位置），測試可以直接斷言 `[]`；`styleReport()` 轉成文字行，給 `DebugOverlay` 的 `extra` 用（render2d 不依賴 web）。這個格式之後也給 `PLAN-limits.md` 的硬體檢查模式用；兩邊都做好後，再決定要不要搬進 core。
- **Mode 7 風格的 layer**（SNES 只在特定 layer 允許旋轉）還沒做，`STYLE_SNES` 目前不限制旋轉和縮放。

- 上面表格的規則和 preset，`off` / `check` / `enforce` 三段。
- 檢查結果的報告格式，在 `DebugOverlay` 顯示，也可以在測試裡斷言「strict 模式下沒有任何違反」。
- 這份報告和 `PLAN-limits.md` 的「硬體檢查模式」用同一個格式。

### Phase 5：範例遊戲（2–3 週）——已完成：`games/glowmoth-hollow`

一個原創的小平台遊戲，用 `STYLE_NES_LOOSE`。bot 從標題玩到出口（約 1,260 幀，死一次），整段每一幀都沒有風格違反；golden 測試記錄兩卷 tape 每一幀的畫面 hash 和事件。用到了 `Camera2d`、兩層視差、`tileAt` 碰撞、`BitmapFont`、`visible` 和 `checkOnly(STYLE_NES)`（debug panel 顯示嚴格 NES 規則會反對什麼：只有標題放大的字）。

做的過程中發現的 API 問題，留給之後處理：

- **render2d 沒有聲音。** `AudioSync` 吃的是 console 的 `audio` 狀態，`Stage` 沒有，所以範例遊戲沒有聲音。要嘛 render2d 加一個跟 console 一樣的音效指令狀態，要嘛把音效指令從 console 拆出來變成獨立的 output。（Phase 13 加了 `StageOutput`。）
- **`text` 不能縮放。** 標題要逐字用 `image` 加 `scale` 畫，還要自己算「從中心縮放」的位移。可以給 `text` 加 `scale`，或給 `image` 加一個從左上角縮放的選項。
- **`tint` 只有在原色是純白（255）時才得到剛好的顏色。** NES 白（#FCFCFC）染成金色會偏一點點，`palette` 規則就會報告。範例遊戲改用純白字型；文件要寫清楚，或讓 `tint` 對 255 以外的值也精確。
- **半透明遮罩會離開色盤**，`STYLE_NES_LOOSE` 下會被量化並報告。範例改用不透明的底。這是規則的本意，但 preset 的說明可以提醒。
- **範例沒用到 `AssetPack`**：美術寫成文字放在 content 裡（content 不能 import），在 present 轉成 `Image2d`。小遊戲這樣就夠；素材包要等有真的 PNG 美術的遊戲再驗證。
- **按鍵的「按下」**：`FrameInput.edges` 只有 `InputMapper` 會填，bot 和測試只給 `held`，所以遊戲自己記上一幀的按鍵來判斷按下。這是 core 本來的設計，不是 render2d 的問題，但新遊戲很容易踩到。

- 一個小型原創遊戲，用 `STYLE_NES_LOOSE`，包含 golden 測試和 bot 玩到結尾的測試。
- 目的是驗證 API 好不好用，不是做大遊戲。

### Phase 6：WebGL 後端（3–4 週，可以延後）——已完成：`StageGl`，測試在 `tests/synthetic/render2d-gl.test.mjs`，比較頁在 `demos/render2d-webgl`

做法和結果：

- **放在 render2d，不放 web。** `StageGl` 只用瀏覽器內建的 WebGL2，不需要 web 套件；這樣 web 不用依賴 render2d。不能用 GPU 時 `create` 回傳 null，遊戲照舊用 `ConsoleCanvas`。
- **分兩層。** `stage.frame()` 給排好序、已套用風格規則（除了 palette）的 draw list；`planFrame` 是純函式，把它變成 GPU 操作（同圖同 clip 的 image 合成一次 instanced draw、被 `spritesPerLine` 丟掉的列切成多段 scissor、line 展開成和軟體一樣的 Bresenham pixel）。這層在 Node 測；`StageGl` 本身用假的 WebGL2 context 記錄呼叫來測。
- **Tilemap 在 shader 裡查表**：map 存成 R16UI 貼圖，一個 tilemap 一次全畫面 draw。
- **Palette 在顯示時套用**，shader 逐色找最近的顏色，規則和軟體一樣（平方距離、同距取前面的）。原本想用 64 階的 lookup 貼圖，但量化會讓少數 pixel 選錯色，就改成直接比。
- **tint 和 alpha 在 shader 裡照軟體的整數步驟算**。和軟體比對（M1 Pro、Chrome）：平移、翻轉、tilemap、rect、line、clip、palette 幾乎完全一樣，差別只在半透明混色的最後一位（最多差 1）；旋轉和縮放邊緣有少數 pixel 取樣不同。
- **速度**：1280×720、4,000 個旋轉縮放半透明 sprite 加一層 tilemap，軟體約 40 ms，WebGL 約 3 ms（含建 draw list）。
- **沒做的**：圖片不拼 atlas（同一張圖本來就會合批）；style 的違規報告只在軟體 renderer 產生。

- 同一套 draw list 的 WebGL 版本，處理大解析度和大量物件。
- WebGL 不保證逐 pixel 一致，所以 golden 圖片測試只跑軟體 renderer。state hash 和 replay 不受影響。

### Phase 7：和 NES / SNES / poly 合用（1 週，可以延後）——已完成：`stage.output`，測試在 `tests/synthetic/render2d-output.test.mjs`

- `stage.output(nesConsole, x, y, { layer })`：把其他 `RasterOutput` 當成 layer 畫進來。

做法：

- **當成一張圖畫。** `output` 在呼叫時讀來源的 `render()`，複製到 Stage 為每個來源保留的 `Image2d`，再當成一般 image 指令。所以 image 的選項（layer、scale、alpha、翻轉、旋轉）和風格規則全部適用，軟體和 WebGL 兩個後端都不用另寫畫法。不縮放、不透明時逐 pixel 和來源相同。
- **預設不算 sprite**：一整個畫面不該被 `spritesPerLine` 算進去；要算就給 `sprite: true`。
- **在呼叫時讀畫面**：來源要先 present。同一幀畫同一個來源兩次，兩次都是同一張畫面。
- **WebGL**：這種圖每幀會變，`planFrame` 標成 `live`，`StageGl` 每幀重新上傳一次（同一張圖在同一幀只傳一次）。
- **沒做的**：poly（3D）還沒有 `RasterOutput` 可以試；core 的 audio 仍然由各 console 自己管，Stage 不混音。

## 第二部分：讓 render2d 取代 NES / SNES 的畫法，不失去任何效果

Phase 0–7 之後，render2d 做得到「看起來像 NES / SNES」，但硬體的幾種技巧還做不到：換色盤、逐行捲動（NES 的捲動分割、SNES 的 HDMA）、Mode 7、color math、亮度、mosaic、window，還有聲音。現在要完全一樣的效果，只能用 `stage.output()` 把 `NesConsole` / `SnesConsole` 當成一層。

### 目標

- render2d 補上**通用**的能力，任何 2D 遊戲都能用，不是 NES / SNES 專用的功能。
- `nes`、`snes` 套件保留「硬體狀態」：VRAM、CHR、nametable、CGRAM、OAM、暫存器、HDMA 和 scroll split、snapshot。它們的 renderer 改成「把硬體狀態翻譯成 Stage 指令」，由 render2d 畫。
- 硬體限制由 `Style` 規則補回來，和現在一樣每條可以選 `check` 或 `enforce`。

### 驗收方式：不能少任何效果

- `games/lumen-spire`、`games/saltwind-saga` 的 tape 和 golden 逐 pixel 不變。
- 新增比對測試：同一個 PPU 狀態，現有的 `PpuRenderer` / `SnesRenderer` 和「翻譯成 Stage 再畫」兩條路，畫出的 RGBA 必須相同。涵蓋 NES 的捲動分割、8×16 sprite、優先權、每行 sprite 上限；SNES 的 mode 0/1/3/7、HDMA 每一種目標、color math、亮度、mosaic、window。
- 只比軟體 renderer。WebGL 照 Phase 6 的原則，只要求接近。
- 舊 renderer 一直留著當對照組，直到 Phase 13 結束後才決定要不要移除。

### 原則

- **效果是資料，不是 callback。** 逐行參數是陣列，存在指令裡，這樣才能 snapshot、雜湊，WebGL 也能把它上傳成貼圖。
- **整數運算。** 和 Phase 1 一樣，同樣的指令在每個 engine 都畫出同樣的 pixel。
- **不用的人不付代價。** 沒有用到新能力的指令，畫法和速度都和現在一樣。

### Phase 8：索引色圖片和色盤（2–3 週）——已完成，測試在 `tests/synthetic/render2d-palette.test.mjs`

- `IndexedImage`：每個 pixel 存色盤索引（8 位元），0 號可以設成透明。
- `Palette`：一組顏色，可以在 `present` 裡每幀改；圖片和 tilemap 畫的時候才查色盤。
- 圖片指令加 `palette` 和 `paletteOffset`（例如 NES 的 4 組 sub-palette、SNES 的 8 組 16 色）。
- tilemap 的每一格加欄位：色盤號碼、水平和垂直翻轉、優先權。優先權讓一張 tilemap 可以分成「在 sprite 後面」和「在 sprite 前面」兩層畫。
- `AssetPack` 可以存 `IndexedImage`（現在 256 色以內已經是存索引，只是讀出來時展開成 RGBA）。
- WebGL：索引圖存成 R8 貼圖，色盤存成一列貼圖，在 shader 裡查。
- Style：`colorsPerTile`、`subPalettes`（例如 NES 背景 4 組、每組 3 色加共用的背景色），在執行時檢查。
- 驗收：色盤循環、同一張圖換色、受傷閃色的範例；NES 色盤 RAM 的「0x10 / 0x00 共用」規則可以用 Style 表達。

做法：

- **指令保留加入時的顏色**：`Palette` 是 copy-on-write，指令拿的是當下的顏色快照，同一幀裡改色盤，前後兩個指令各用各的顏色（之後逐行換色也靠這個）。
- **每格屬性放在 `map.attrs`**（另一個 `Uint8Array`），不擠進 tile 編號：低 4 位元是色盤號碼，再來是左右翻轉、上下翻轉、front。
- **front 由 `frontLayer` 決定**：給了 `frontLayer`，同一張 map 會變成兩個指令，一個畫一般格子、一個畫 front 格子。
- **enforce 的做法照硬體**：超過 `colorsPerTile` 的索引取餘數（像多的位元不存在），色盤 offset 往下對齊到一組、超過組數就繞回。RGBA 圖片照舊只在建置時檢查顏色數。
- **NES 的共用背景色**：index 0 透明，露出 Stage 的背景色，就是 NES 的 0x3F00 / 0x3F10 共用；不需要另一條規則。
- WebGL 和軟體在比較頁上 99.9% 相同，其餘只差 1。

### Phase 9：逐行參數（2–3 週）——已完成，測試在 `tests/synthetic/render2d-lines.test.mjs`

- tilemap 指令可以給每一行的捲動值（`lineScrollX`、`lineScrollY`，長度等於畫面高度的陣列）。
- 整個畫面或一組 layer 可以給每一行的背景色、色盤顏色覆寫、亮度。
- 對應：NES 的 `setScrollSplits`、SNES HDMA 的捲動、固定色、亮度、CGRAM 寫入。
- WebGL：每一行的參數存成 1 × 高度的貼圖。
- 驗收：狀態列分割、波浪水面、天空漸層、視差帶的範例，和 NES / SNES 的翻譯比對。

做法：

- `lineScrollX` / `lineScrollY`：每行一個值，加在 tilemap 的捲動上；加入指令時複製。任何「這一行顯示世界的哪一行」都能用它表達，所以 NES 的捲動分割和 SNES 的 HDMA 捲動都是它的特例。
- `paletteLines`：從某一行往下改某個色盤顏色，同一行的改動依加入順序。給到哪些指令，就只影響那些指令（SNES 的 CGRAM HDMA 會影響全部，翻譯層把同一份給每個指令）。
- `lineBackground`：每行一個背景色（天空漸層、SNES 固定色的漸層）。
- 亮度放到 Phase 11 一起做（它本來就要支援逐行）。
- 測試的驗收方式：同一張畫面，用「每行一個 clip、各自的捲動和顏色」逐行畫出來，必須逐 pixel 相同。
- WebGL：逐行捲動用一張 1×高度 的貼圖，背景用每行一個 rect；有 `paletteLines` 的幀改用軟體畫，再交給 GPU 顯示（`StageFrame.software`），所以一定相同，速度和軟體一樣。比較頁：逐行捲動和背景在 GPU 上只差 1。

### Phase 10：仿射 tilemap（Mode 7）（2 週）——已完成，測試在 `tests/synthetic/render2d-affine.test.mjs`

- tilemap 指令加 2×2 矩陣、中心點和平移；加上逐行矩陣（由 Phase 9 提供），就能做透視地板。
- 超出 map 範圍時：重複、透明或填一個 tile，對應 SNES 的三種設定。
- 運算照 SNES 的定點數規則，讓翻譯結果逐 pixel 相同。
- 驗收：賽車和地圖旋轉的範例；SNES mode 7 翻譯比對。

做法：

- `affine: {a, b, c, d, centerX, centerY, outside, flipX, flipY, flipHeight}`，矩陣是 8.8 定點數；`affineLines` 給每行一個矩陣。捲動照用 `scrollX` / `scrollY`（也可加 `lineScrollX` / `Y`）。
- 整數步驟和 SNES 的 Mode 7 完全相同（乘積先捨到 64 的倍數），測試直接拿 `SnesRenderer` 的 Mode 7 輸出來比：旋轉、縮放、三種超出模式、左右 / 上下翻轉、HDMA 逐行矩陣，逐 pixel 相同。
- 樣式規則：轉了報 `rotation`、縮放報 `scale`（enforce 時照不轉不縮畫）；顏色規則檢查整張 map 的每一格（65536 格以下）。
- WebGL：同一套整數運算寫在 tilemap shader 裡，逐行矩陣用 1×高度 的貼圖；數值大到可能超出 32 位元時改用軟體畫。比較頁兩個場景都只差 1。
- 順便修了 tilemap shader 的 sampler 都預設在 unit 0 的問題（不同種類的 sampler 不能共用一個 unit，有些驅動會讓整個 draw 失敗）。

### Phase 11：混色、合成、亮度、mosaic（2–3 週）——已完成，測試在 `tests/synthetic/render2d-composite.test.mjs`

- 混色模式：`normal`（現在的 alpha）、`add`、`subtract`，各自可加「減半」。
- **合成組**：幾個 layer 先畫成一張，再和另一組混合。這對應 SNES 的 main screen / sub screen，也讓一般遊戲可以做「整組半透明」。
- 整體亮度（0–15 級，對應 SNES 的 master brightness）和固定色混合。
- mosaic：每個 layer 可設方塊大小。
- 驗收：SNES color math 的每種組合、淡入淡出、半透明水面；翻譯比對。

做法：

- 每個指令可加 `screen`（`main` / `sub` / `both`）、`math`（參與混色）、`mosaic`（1–16）。
- `stage.composite({ math, brightness, bits })` 設定整幀：`math` 是 add / subtract、可減半，對象是 sub screen 或固定色（`fixedLines` 可逐行），`background: true` 讓背景也參與；`brightness` 0–15，可逐行；`bits: 5` 用 SNES 的精度計算（取每個 channel 的高 5 位元，算完再照 SNES 的方式展開），所以 Phase 13 的翻譯可以逐 pixel 相同。
- SNES 的細節照做：sub screen 沒東西的地方用固定色，而且那裡不減半；亮度 0 是全黑；混色在亮度之前。
- 「整組半透明」不另做合成組：把那幾層畫進另一個 Stage，再用 `stage.output` 加 alpha 畫上來（Phase 7 已有）。
- 實作：每個指令畫的時候在一張 per-pixel 標記表記下「最前面的 pixel 要不要混色」；sub screen 另畫一張，附覆蓋表；mosaic 先畫進暫存再按方塊取樣。不用這些功能時，軟體速度不變（比較頁 4,000 sprites 42.6 ms，之前 40.8 ms，在誤差內）。
- WebGL：用到這些的幀改用軟體畫再交給 GPU 顯示（和 Phase 9 的 `paletteLines` 一樣）。亮度和 mosaic 之後可以移到 GPU，屬於效能優化，不影響結果。

### Phase 12：遮罩（1–2 週）——已完成，測試在 `tests/synthetic/render2d-windows.test.mjs`

- 每一行最多兩段水平範圍，用 OR / AND / XOR / XNOR 組合，決定哪些 layer 顯示、哪些地方做混色。範圍可以逐行改（Phase 9）。
- 對應 SNES 的 window 1 / 2 和 `window.main`、`window.sub`、`window.color`。一般遊戲可以拿來做聚光燈、圓形轉場、分割畫面。
- 驗收：SNES window 翻譯比對；聚光燈範例。

做法：

- `stage.windowSpans(w1, w2)`：兩個欄範圍（left..right，含兩端，left > right 是空的），固定或每行一個（SNES 的 HDMA 視窗）。
- 指令的 `window: { w1, w2, logic }`：`inside` 是範圍內、`outside` 是範圍外，兩個都用時以 or / and / xor / xnor 合併；被蓋住的地方不畫。SNES「某層只在 main screen 上被視窗遮」由翻譯層把指令分成 main 和 sub 兩個指令表達。
- `composite({ colorWindow: { w1, w2, logic, clip, prevent } })`：`clip` 讓 main pixel 在混色前變黑，`prevent` 讓那裡不混色，四種模式 never / inside / outside / always，和 SNES 相同。
- 實作沿用 mosaic 的暫存畫法；用到視窗的幀，GPU 改用軟體畫。
- 測試：33 種視窗組合逐 pixel 對照參考算式，加上逐行範圍、和 mosaic / 混色 / sub screen 一起用、color window 的每種模式。

### Phase 13：把 NES / SNES 的畫法換到 render2d 上，加上聲音（3–4 週）——已完成，測試在 `tests/synthetic/render2d-nes.test.mjs`、`render2d-snes.test.mjs`、`render2d-sound.test.mjs`

- `NesConsole.drawTo(stage)` / `SnesConsole.drawTo(stage)`：把 PPU 狀態翻譯成 Stage 指令。CHR 和 VRAM 改變時才更新對應的 `IndexedImage`（用現有的 revision 計數）。
- 兩個現有遊戲加一個選項，改用新路徑畫，跑完全部 tape 和 golden。
- 聲音：`VirtualApu` 和 `VirtualSnesAudio` 抽成不依附 console 的聲音模組，render2d 的遊戲也能用。多個效果音同時播放要配合 `PLAN-limits.md` 的 N11 / S11 一起做。
- 驗收：上面「驗收方式」的全部項目。通過之後再決定：`PpuRenderer` / `SnesRenderer` 是保留當對照組，還是移除。

做法和結果：

- `NesConsole.drawTo(stage)` / `SnesConsole.drawTo(stage)`（`NesStage.ts` / `SnesStage.ts`）把 PPU 狀態翻譯成 Stage 指令。`nes`、`snes` 因此依賴 `render2d`（render2d 不依賴它們，所以分層是 core → render2d → console；`clean-source` 測試的允許清單同步更新）。
- NES：背景是一個整張捲動平面的 tilemap，捲動分割變成 `lineScrollX` / `Y`，左 8 pixel 遮罩變成 clip；sprite 由翻譯層逐行挑選（每行上限、低 OAM 編號優先、背景後的 sprite 也會擋住後面的 sprite），畫成兩張 indexed 圖（背景前 / 背景後）。sprite-0 hit 在挑選 sprite 時一起算：拿 tilemap 畫的同一份 tile 和捲動判斷背景是否不透明，規則和 `PpuRenderer` 相同（`stageDraw.sprite0Hit`；`NesConsole.sprite0Hit` 回報最後畫的那條路）。
- SNES：每個 BG 一個 tilemap（16×16 tile 拆成四格，優先權位元用 `frontLayer`），Mode 7 用 affine tilemap；sprite 依優先權和「色盤 4–7 才參與混色」分成最多 8 張圖；main / sub screen、color math（5 位元）、固定色、亮度、force blank、mosaic、window、color window 都用 Phase 11–12 的選項；HDMA 每一種目標都翻成逐行資料，main / sub 的逐行改變把指令切成幾段列（clip）。
- sprite 的挑選規則從 `PpuRenderer` / `SnesRenderer` 抽成共用函式（`nesSpriteLine` / `snesSpriteLine`），兩條路用同一份，不會分岔。
- 比對測試：NES 30 個隨機狀態（五種 mirroring、捲動分割、8×16、上限、左邊遮罩、寬畫面），SNES 50 個隨機狀態（mode 0/1/3/7、大 tile、各種 map 大小、HDMA 每種目標、color math、亮度、mosaic、window、寬和高的畫面），全部逐 pixel 相同，丟掉的 sprite 數也相同。
- 遊戲：`useNesRender2d` / `useSnesRender2d` 讓 `render()` 改經過 Stage。翻譯層放在獨立入口 `@rosie-engine/nes/render2d`、`@rosie-engine/snes/render2d`，主入口不 import render2d，所以只用舊 renderer 的遊戲不會打包 render2d（之前直接放在 console 裡時，lumen-spire 從 92 KB 變 141 KB，saltwind-saga 從 163 KB 變 214 KB；分開後回到 92 / 163 KB，`clean-source` 測試會檢查）。host 不再提供 `?render2d`，因為那會把 render2d 打包回去。`golden-render2d.test.mjs` 用同一份 golden 跑全部 tape：lumen-spire 16,000 幀、saltwind-saga 6,000 幀，全部相同。速度：每幀多約 0.45–0.5 ms（Node，含模擬）。

後來 NES 翻譯改成「有變才重算」（參考一款 NES 風格遊戲自己的 Canvas 畫法）：背景每個 nametable 頁解碼成一張圖快取起來，只有頁的內容、CHR 或背景 pattern table 變了才重算，每段捲動區只下幾個圖片指令；sprite 在沒有單行超量、也沒有「背景後的 sprite 擋住前面的 sprite」時，每個 sprite 一個 8×8 圖片指令。逐行捲動效果（超過 16 段）和上述 sprite 特例仍走原本的 tilemap 與逐行挑選，畫面一樣逐 pixel 相同。lumen-spire 的實際畫面上，`useNesRender2d` 每幀從 840 µs 降到 230 µs，比 `PpuRenderer` 的 290 µs 還快（Node，只算 `render()`）。StageGl 在畫面沒變時不再上傳任何貼圖，shader 也在同一個 WebGL context 內共用。

- 已知差異（寫在 `SnesStage.ts`）：mosaic 方塊之內如果 HDMA 改了那一層的捲動、Mode 7 矩陣或 main / sub，結果可能不同。隨機測試避開了這種組合。
- 聲音：`VirtualApu` / `VirtualSnesAudio` 本來就只依賴 core，不需要 console。新增 `StageOutput(stage, audio)`：render2d 遊戲 present 到它，聲音狀態進 snapshot（倒帶、replay 都對），host 照樣用 `AudioSync.apply(output.audio)` 播。同時播多個效果音仍然要等 `PLAN-limits.md` 的 N11 / S11。`glowmoth-hollow` 還沒有加聲音（需要音效素材）。

### 第二部分的風險

| 風險                                 | 影響                              | 應對                                                                  |
| ------------------------------------ | --------------------------------- | --------------------------------------------------------------------- |
| 逐行效果在大畫面上的軟體效能不夠     | 1280×720 加逐行效果可能掉幀       | 每個 Phase 量一次；大畫面走 WebGL，軟體 renderer 負責 golden          |
| API 變複雜（逐行參數、合成組、遮罩） | render2d 不再「簡單」             | 新能力全部是選填；先用一個 SNES 範例場景試用，再定 API                |
| 翻譯結果和舊 renderer 有細微差異     | golden 失敗，或為了相同而扭曲 API | 比對測試從 Phase 8 就開始寫，差異一出現就處理；必要時翻譯層多做一點事 |
| WebGL 的混色和逐行效果難以完全一致   | GPU 畫面和軟體有差                | 照 Phase 6：golden 只跑軟體；比較頁列出差異                           |
| 硬體狀態和 render2d 各有一份資料     | 記憶體和同步成本                  | 用 revision 計數只更新改過的部分                                      |

## 時程總覽

| Phase | 內容                | 粗估   | 可以延後 |
| ----- | ------------------- | ------ | -------- |
| 0     | Spike               | 1 週   |          |
| 1     | `Stage` 和繪圖指令  | 2–3 週 |          |
| 2     | 素材流程            | 2 週   |          |
| 3     | Tilemap 和 camera   | 1–2 週 |          |
| 4     | 風格規則            | 2 週   |          |
| 5     | 範例遊戲            | 2–3 週 |          |
| 6     | WebGL 後端          | 3–4 週 | 是       |
| 7     | 和其他 output 合用  | 1 週   | 是       |
| 8     | 索引色圖片和色盤    | 2–3 週 |          |
| 9     | 逐行參數            | 2–3 週 |          |
| 10    | 仿射 tilemap        | 2 週   | 是       |
| 11    | 混色、合成、亮度    | 2–3 週 |          |
| 12    | 遮罩                | 1–2 週 | 是       |
| 13    | 換到 render2d、聲音 | 3–4 週 |          |

不含 Phase 6、7 大約 10–13 週（Phase 0–7 已完成）。第二部分（Phase 8–13）大約 12–17 週；Phase 8、9、11 是取代 NES / SNES 的必要條件，10 和 12 只有 SNES 需要。Phase 8–13 也已完成。

## 涉及改動

### 新 package 的登記

和其他 package 一樣：

- 根目錄 `package.json` 的 workspaces、`tsconfig` 的 references。
- `scripts/api-report.mjs`：新增 `render2d` 的報告，所有模組先放進 `EXPERIMENTAL`。
- `clean-source` 測試：每個原始檔都要從 `index.ts` 匯出。
- 測試放在 `tests/synthetic/render2d-*.test.mjs`，只用 package 名稱 import。
- coverage 門檻照舊（lines 95%、branches 90%、functions 90%）。
- README 的 package 表格和 CHANGELOG。

### 不會改的東西

- `packages/core`：公開 API 不變。如果 Phase 1 發現需要改，必須是新增的選填欄位。
- `packages/nes`、`packages/snes`：Phase 0–12 完全不動。Phase 13 才加 `drawTo(stage)`，現有的 renderer 和 API 保留。
- `games/lumen-spire`、`games/saltwind-saga`：原始碼、tape、golden 不變。
- `packages/web`：`ConsoleCanvas` 已經能畫任何 `RasterOutput`。只有 Phase 4 會在 `DebugOverlay` 加風格檢查的顯示。

## 主要風險

| 風險                                        | 影響                          | 應對                                                      |
| ------------------------------------------- | ----------------------------- | --------------------------------------------------------- |
| 範圍不斷擴大，變成什麼都做的通用 engine     | 做不完，也比不過現有的 engine | 嚴守非目標；新功能先問「沒有它，範例遊戲做不出來嗎？」    |
| 軟體 renderer 太慢                          | 大解析度只能等 WebGL          | Phase 0 已量：桌機 1280×720 沒問題；手機要在 Phase 1 補量 |
| PNG 解碼在不同瀏覽器結果不同                | golden 圖片測試跨瀏覽器失敗   | 建置時轉檔，執行時不解碼 PNG                              |
| `present` 裡的浮點數流進 state              | replay 分岔                   | `present` 的 API 只收整數；lint 規則繼續套在模擬程式碼上  |
| 風格規則和 PPU 的正統限制，命名和行為不一致 | 使用者混淆                    | 兩份計劃共用一套名稱，檢查報告共用格式                    |

## 待決事項

1. **名稱**：`render2d`、`Stage` 都是工作名稱。
2. **優先順序**：這份、`PLAN-limits.md`、`PLAN-poly-3d.md` 先做哪一個？`PLAN-limits.md` 的硬體檢查模式和這裡的 Phase 4 可以一起做。
3. **解析度上限**：已決定 1280×720（`STAGE_MAX_WIDTH` / `STAGE_MAX_HEIGHT`）。手機還沒量。
4. **`present` 要不要接受浮點數座標**：Phase 1 先只收整數（非整數會丟 RangeError）。只收整數可以保證逐 pixel 一致，但寫起來比較不方便。另一個選項是接受浮點數，在進 renderer 前就取整。
5. **第二部分要不要做到底**：Phase 13 通過後，`PpuRenderer` / `SnesRenderer` 要保留當對照組，還是移除，讓 render2d 成為唯一的畫法？現況：兩條路逐 pixel 相同；舊 renderer 每幀快約 0.5 ms，而且提供 sprite-0 hit 和 `colors`（BGR555）輸出。**已決定：保留舊 renderer** 當預設和對照組，`renderPath: 'render2d'` 讓遊戲選用。sprite-0 hit 已翻譯到 render2d；`colors`（BGR555）輸出仍只有舊 renderer 有。
6. **音效**：`render2d` 的遊戲會想同時播多個效果音，這要先做 `PLAN-limits.md` 的 N11 / S11（一般化的音效 command model）。Phase 13 做了 `StageOutput`（一個效果音，和 console 一樣）；多個效果音仍然等 N11 / S11。
