# 計劃：補齊 poly 的 32-bit 風格 3D 與 2D 效果

狀態（2026-12-13）：P1–P7 完成（分支 `poly-engine`）。待決事項照建議處理：模型與貼圖轉換放在 `PolyImport`（只吃 RGBA，PNG 解碼交給呼叫端），霧的 `mix` 有做，`scene.light` 直接改成 `scene.lights`，VirtualGpu 不做。

## 背景

`@rosie-engine/poly`（實驗版）已經有 32-bit 風格 3D 的核心樣子：

- 4.12 整數幾何，頂點取整數像素；
- affine 貼圖、16 色 CLUT、4×4 抖動、15-bit 畫面；
- ordering table（沒有 Z-buffer）；
- 兩種單色半透明；
- 每面一個光照，加上霧；
- three.js 式的 `Scene`、`Mesh`、`Camera`、`PolyRenderer`。

和 PS1 的常見效果相比，3D 大約做了七成，2D 大約一兩成，音效還沒開始。這份計劃補上缺的部分，順序是先做遊戲最常用、又不會動到架構的項目。

## 目標與非目標

目標：

- 補上常見的畫面效果：有貼圖的半透明、2D sprite 和線條、每頂點光照、256 色和 15-bit 貼圖、近平面處理、裁切區域、關鍵影格動畫、render to texture。
- 每一項都維持 ROSIE 的保證：整數運算、每台機器像素相同、可以在 Node 用畫面 hash 測試。
- Harbor Night 的 M3（光照、霧、HUD）直接用這些功能做。

非目標：

- 模擬 PS1 硬體。這裡做的是「32-bit 風格」：沒有實機可以逐像素比對，所以測試鎖住的是 poly 自己的結果。
- FMV（MDEC）、CD-XA 串流。
- 完整的 VirtualGpu（1 MB VRAM、GPU 指令、VRAM snapshot）。這是 `PLAN-poly-3d.md` 的 Phase 1，P7 結束時再決定要不要做。
- SPU 音效。這是 `PLAN-poly-3d.md` 的 Phase 5，另外排。

## 分期

| 期  | 內容                                                          | 粗估   | 依賴 |
| --- | ------------------------------------------------------------- | ------ | ---- |
| P1  | 半透明補齊：四種混色、有貼圖的半透明、每個 texel 的半透明位元 | 2 天   | —    |
| P2  | 2D：sprite、線條、billboard；和 render2d 組合的範例           | 2–3 天 | P1   |
| P3  | 光照：頂點法線、每頂點光照、最多 3 盞平行光、霧的漸變選項     | 3 天   | —    |
| P4  | 貼圖：256 色和 15-bit 貼圖、texture window（圖集內重複）      | 2 天   | —    |
| P5  | 近平面切細或裁切、繪圖區域（viewport）裁切                    | 2 天   | —    |
| P6  | 關鍵影格動畫、模型匯入工具                                    | 1 週   | —    |
| P7  | render to texture（輕量版）                                   | 3–4 天 | P4   |

P1–P5 合計約 2.5 週，做完 3D 和 2D 的常見效果大致齊全。加上 P6、P7 約 4.5 週。P3、P4、P5 彼此沒有依賴，可以換順序。

### P1：半透明補齊（2 天）

- `Material.blending` 擴充成四種，名稱照混色公式：
  - `'blend'`：B/2 + F/2（已有）
  - `'add'`：B + F（已有）
  - `'subtract'`：B − F
  - `'quarter'`：B + F/4
- 有貼圖的半透明：`map` 加上 `blending` 時，貼圖照混色模式疊上去，亮度也照頂點色調整。目前 `blending` 只能單色。
- 每個 texel 的半透明位元：`polyTexture(w, h, texels, colors, { semi: [3, 4] })` 指定哪些顏色索引是半透明的，存在 CLUT 項目的第 15 位元。有開 `blending` 的 mesh，只有這些 texel 會混色，其他照常不透明。用來做有框的玻璃、邊緣半透明的煙。
- raster：加 subtract 和 quarter 的 span 函式，以及「貼圖 + 混色」的 span 函式。`PolyRaster.ts` 會超過 500 行，所以把 span 函式拆到 `PolySpans.ts`，`PolyRaster.ts` 只留邊緣步進和分派。
- 測試：每種混色模式的像素都算到確切數值；STP texel 混色，其他 texel 不混；索引 0 依舊透明。
- Harbor Night：水面改成有貼圖的半透明；探照燈加一道 `quarter` 的光柱。

### P2：2D（2–3 天）

- 直接畫進畫面的 2D 函式，在 `renderer.render` 之後呼叫：
  - `sprite(fb, tex, x, y, { u, v, w, h, flipX, flipY, color, blending })`：有貼圖的矩形，不縮放，和 PS1 的 sprite 一樣。
  - `line(fb, x0, y0, x1, y1, colorA, colorB?, { blending })`：單色或 gouraud 線，有抖動。
  - `fb.rect` 已有。
- 場景裡的 `Billboard`：永遠面向鏡頭、有貼圖的四邊形，大小用世界單位，依深度進 ordering table。用來做樹、火花、雨、2.5D 角色。
- 和 render2d 組合：poly 不能 import render2d（分層規則是 poly → core），所以只寫範例和測試，在 `tests/synthetic` 裡把 `PolyScreen` 交給 `Stage.output` 畫，上面再疊 render2d 的 HUD。README 寫明這種組合方式。
- 測試：sprite 的翻轉、裁切和混色；線條的端點和抖動；billboard 在任何鏡頭角度下都面向鏡頭；Stage 組合後的畫面 hash。
- Harbor Night：HUD 的圖示（貨單）改成 sprite；守衛被驚動時頭上的符號用 billboard。符號要原創，不能用驚嘆號，見 `PLAN-harbor-demo.md` 的原創性清單。

### P3：光照（3 天）

- `Geometry.normals`：每個角落一條法線（可選）。有的話，每個頂點各算一次光照，畫成 gouraud 或 texture-shaded；沒有就照現在每面算一次。
- `computeVertexNormals(geometry)`：把相鄰面的法線平均，用整數算。
- 新的形狀：`cylinderGeometry`、`sphereGeometry`，用來測試和展示圓滑的光照。
- `scene.lights`：最多 3 盞平行光，取代單一的 `scene.light`，對應 GTE 的 light matrix。API 是 experimental，可以直接改；Harbor Night 一起更新。
- 霧：預設照硬體的方式，有貼圖的面變暗。另外加一個 `fog.mode: 'mix'` 的選項，讓有貼圖的面也漸變成霧的顏色。這不是硬體做得到的效果（每個像素要多做一次加法），文件裡要註明。
- 測試：平面在有、沒有頂點法線兩種情況下的像素差異；3 盞燈的疊加和上限；`computeVertexNormals` 的結果；`mix` 霧在中間深度的顏色。
- Harbor Night：碼頭的燈籠改成第二盞光源；人物身體改用頂點法線。

### P4：貼圖（2 天）

- `polyTexture` 加 `depth` 選項：
  - `4`：16 色（現在的做法）
  - `8`：256 色
  - `15`：直接色，texel 是 `Uint16Array`
- texture window：`subTexture(tex, x, y, w, h)` 回傳一個共用同一份 texel 的貼圖，只在圖集的子區塊內重複（子區塊的邊長是 2 的次方）。這樣一張圖集可以放好幾種會重複的表面。
- raster：每種色深一組 span 函式，熱迴圈裡不加判斷。
- 測試：三種色深各自的像素；子區塊重複的邊界；子區塊超出圖集時丟出錯誤。
- 效能：在 bench 裡比較三種色深的速度。

### P5：近平面與繪圖區域（2 天）

- `PolyRenderer` 加 `near` 選項：
  - `'drop'`：整個面丟掉（現在的做法）
  - `'subdivide'`：大的面或跨過近平面的面切成四塊，遞迴到指定層數，還在近平面後面的小塊才丟掉。這是當時遊戲的做法，也能順便減輕 affine 貼圖的扭曲。
  - `'clip'`：真正把面裁到近平面上。這不是當時的做法，但最穩。
- `renderer.render(scene, camera, fb, { viewport: { x, y, w, h } })`：只畫在畫面的一塊矩形內，投影中心也移到那塊的中央。raster 的裁切從整張畫面改成一個矩形。用來做分割畫面、小地圖、子畫面。
- 測試：鏡頭貼著牆時三種模式各自的結果；切細後貼圖扭曲變小（用一張棋盤貼圖比較像素）；viewport 外面的像素不受影響。
- 效能：`subdivide` 的面數上限要設好，bench 裡量最壞的情況。

### P6：動畫與模型（1 週）

- `AnimationClip`：每條 track 指定物件名稱、屬性（例如 `rotation.x`、`position.y`）和關鍵影格 `[frame, value]`，用整數線性內插。`clip.apply(root, frame)` 把姿勢套到場景上。播放到第幾格由 game state 決定，所以 replay 會一樣。
- 模型匯入：一個 build 時用的工具，把 OBJ（以後可能加 glTF 的子集）轉成整數的 positions、faces、uv 和 normals，輸出成 JSON 或 JS 模組。執行時不用解析浮點數。
- 貼圖轉換：PNG 轉成 CLUT 貼圖（減色成 16 或 256 色）。這需要 PNG 解碼器，而 render2d 已經有 `decodePng`，見待決事項 2。
- 測試：內插的邊界和循環播放；同一個 frame 套出來的姿勢相同；用一個小的 OBJ 檔轉出確定的結果。
- Harbor Night：守衛和主角的走路、蹲下改成 clip，取代 `models.mjs` 裡手寫的擺動。

### P7：render to texture（3–4 天）

- 輕量版：`RenderTarget` 是一張可以當 15-bit 貼圖用的 `Framebuffer15`。先 `renderer.render(scene2, camera2, target)`，再把 `material.map = target.texture`。用來做鏡子、監視器畫面、水面倒影。
- 不建立 VRAM 模型。貼圖和畫面分開存，和現在一樣不進 snapshot。
- 測試：畫進 target 再貼到面上的畫面 hash；target 尺寸必須是 2 的次方。
- 這一期結束時決定要不要做完整的 VirtualGpu，見待決事項 1。

## 每一期都要做的事

- 新的 API 加進 `scripts/api-report.mjs` 的 `EXPERIMENTAL`，跑 `npm run api`，寫 CHANGELOG「Unreleased」，更新 README 的 poly 表格。
- 測試放在 `tests/synthetic/poly*.test.mjs`，只用 synthetic 資料，每一期至少一個畫面 hash。`poly.test.mjs` 超過 800 行時，依主題拆檔（例如 `poly-raster`、`poly-scene`、`poly-2d`）。
- coverage 維持 lines 95%、branches 90% 以上。
- Harbor Night 的畫面 hash 只在刻意改變時才重錄，並在 commit 裡寫原因；state hash 不能變。
- 檔案和函式長度照 CLAUDE.md：熱迴圈只能按「每一列」或「每一段」拆，不能按「每個像素」拆。
- 效能：在 `bench/` 加一個 poly 的基準（Harbor Night 一幀，以及 800 個貼圖箱子的壓力場景），每一期比較前後。Harbor Night 每幀維持在 2 ms 以下。

## 涉及改動

| 範圍                                 | 改動                                                                                                                                                                 |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/poly/src`                  | 新檔：`PolySpans.ts`（P1）、`Draw2d.ts`（P2）、`Billboard.ts`（P2）、`Animation.ts`（P6）、`RenderTarget.ts`（P7）；修改 raster、renderer、geometry、scene、material |
| `packages/poly/bin` 或 `scripts/`    | 模型和貼圖轉換工具（P6；位置見待決事項 2）                                                                                                                           |
| `tests/synthetic`                    | poly 測試拆檔、render2d 組合測試（P2）                                                                                                                               |
| `bench/`                             | poly 基準                                                                                                                                                            |
| `demos/harbor-night`                 | M3 用上 P1–P3、P6 的功能                                                                                                                                             |
| `api/poly.api.md`、README、CHANGELOG | 每一期更新                                                                                                                                                           |

不會改的：core、render2d、nes、snes、web 的 API，以及其他遊戲的 golden tape。

## 風險

| 風險                                      | 影響                         | 對策                                                                |
| ----------------------------------------- | ---------------------------- | ------------------------------------------------------------------- |
| span 函式的組合變多（模式 × 色深 × 混色） | 程式碼膨脹，或熱迴圈變慢     | 常用的組合寫專門的函式，少用的走一條較慢的通用路徑；在 bench 裡盯著 |
| `subdivide` 讓面數暴增                    | 效能下降                     | 限制遞迴層數和每幀的總面數                                          |
| 沒有實機可以比對                          | 「像不像 PS1」只能靠眼睛判斷 | 定位寫成「32-bit 風格」；測試鎖住 poly 自己的結果                   |
| 每頂點光照讓 Harbor Night 的畫面改變      | 畫面 hash 要重錄             | 每次重錄都附前後比較圖，在 commit 裡寫原因                          |
| 模型工具需要 PNG 解碼，可能違反分層規則   | 架構不乾淨                   | 見待決事項 2                                                        |

## 待決事項

1. **P7 之後要不要做完整的 VirtualGpu。** 建議先停在輕量版的 render target，等有遊戲真的需要 VRAM 的行為（例如畫面撕裂、VRAM 裡的貼圖動畫）再做。
2. **模型和貼圖轉換工具放在哪裡。** 選項：
   - (a) 放在 `scripts/`，可以 import render2d 的 `decodePng`，但不隨 package 發布；
   - (b) 放在 poly 的 `bin/`，在 clean-source 測試裡允許 bin 可以 import render2d；
   - (c) poly 自己帶一個小的 PNG 解碼器，但會和 render2d 重複。
     建議 (a)。
3. **`fog.mode: 'mix'` 要不要做。** 它不是硬體做得到的效果。建議做，但文件寫明，預設維持 `'darken'`。
4. **`scene.light` 改成 `scene.lights` 時要不要保留舊名稱。** 建議不保留：API 是 experimental，目前只有 Harbor Night 在用。

## 之後：demo 回報的缺口（2026-12-13）

三個 demo（Lantern Duel、Cinder Tide、Moonlit Gallery）寫的時候自己繞過了一些缺口，之後補進引擎：

- 已補：`transformSprite`（旋轉縮放 sprite）、`sprite` 的 `fill`（單色剪影，做影子和受擊閃白）、`semiTexture`（整張貼圖都混色）、`Material.fog: false`（網格和 billboard 不受霧影響）、renderer 的 `backFaces` / `nearFaces` / `offPicture` 計數、renderer 選項和 `Camera.focal` / `near` 可在兩次 render 之間更改、`Framebuffer15.dim` 可指定矩形、`resetCounts()`（viewport 渲染不清畫面，計數會累加，每幀自己歸零）、`FONT_3X5` 補標點、`AnimationClip.apply` 記住物件、說明負的 scale 可以鏡像。
- core 新增 `seedRandom` / `nextRandom` / `randomBelow`（xorshift32），Lantern Duel 和 Cinder Tide 改用它，數字完全相同，tape 不變。
- 未做：sub-pixel 頂點選項、斜裁切平面、`subdivide` 的 T 形接縫裂縫。這三項會改變光柵器或裁切的核心行為，留待之後另外規劃。
- 平滑字型（2026-12-13）：新增 `VectorFont`，用原創的筆畫字形 `SANS_STROKES`，依指定大小以 4×4 取樣光柵化；邊緣像素用 50% 半透明混色，就像當年 32-bit 遊戲柔化字體的做法。結果是決定性的，仍算在畫面 hash 裡。四個 demo 的文字都改用它，`PixelFont` 保留給想要像素風格的遊戲。
