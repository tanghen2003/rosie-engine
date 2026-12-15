# 計劃：32-bit / 128-bit 時代風格的 3D virtual console（PS1、PS2 風格）

狀態（2026-12-10 更新）：

- Phase 0 spike 已完成，結果在 `spikes/poly-phase0/RESULTS.md`（已移除，見 commit `e532eda`）：效能及格（約 2,100 個貼圖三角形，Node 4.1 ms、Chromium 4.4 ms），Node 和 Chromium 的畫面 hash 一致。Firefox 和 Safari 還沒驗。
- Phase 4（類比輸入）已經在 0.14.0 做完（`a8235da`）：`FrameInput.axes`、tape version 4、web 的 `STANDARD_AXES`。
- 2026-12-12：`poly-engine` 分支開了實驗版 `packages/poly`（全部 API 標成 experimental），內容抽自 Harbor Night（`docs/PLAN-harbor-demo.md`）。它是**渲染器加工具**，不是 virtual console：沒有 VRAM、GPU 指令或 snapshot。API 仿 three.js：`Scene`、`Mesh`、`Camera`、`PolyRenderer.render`，scene graph 只放在 presenter，不進 game state。涵蓋 Phase 2 的一部分（4.12 矩陣、ordering table、任意方向的鏡頭、背面剔除、平行光與環境光、depth cue 霧）和 Phase 1 的繪圖部分（六種三角形模式、CLUT 貼圖、dithering、兩種半透明），另有格子地圖碰撞與 `gridMesh`、點陣字。Phase 1 的 VRAM 模型、texture page 和 mask bit，以及 Phase 2 的頂點光照（目前是每面一個光照）和 3D 碰撞都還沒做。
- 2026-12-13：補齊效果的計劃在 `docs/PLAN-poly-effects.md`（半透明、2D、光照、貼圖色深、近平面、動畫、render to texture）。
- 其他 phase 還沒開始。

## 目標與非目標

**目標**

- 讓 ROSIE 遊戲可以用「PS1 風格」做 3D，並保留現在的承諾：pure `step`、每幀 state hash、tape replay、`firstDivergence`、golden 測試。
- 跟 NES/SNES 一樣：模擬的是**硬體限制與畫面特徵**，不是模擬 CPU 或 BIOS。
- 之後在同一套 3D 核心上加「PS2 風格」profile。

**非目標**

- 不做模擬器，不讀取任何原廠 BIOS、光碟或格式。
- 不模擬 MIPS CPU、PS2 的 VU0/VU1 microcode、EE/IOP 時序。
- PS2 profile 不另外做一個引擎（理由見〈PS2 profile〉）。

## 命名

「PlayStation」、「PS1」、「PSX」都跟 Sony 的商標相關。對外 package 用中性名稱：

| 工作名稱                | 內容                                                                                          |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `@rosie-engine/poly`    | 3D 核心：fixed-point 幾何、virtual GPU（32-bit profile）、software rasterizer、ordering table |
| `@rosie-engine/poly-gl` | 128-bit profile 的 WebGL2 後端（Phase 7 才開始）                                              |

文件與 README 用「32-bit era」、「128-bit era」描述。名稱還要決定（見〈待決事項〉）。

## 現有架構可以直接沿用的部分

| 現有                                                        | 用途                                                                               |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `GameModule` / `GameHarness` / `ReplaySession` / `TapeFile` | 完全不變。3D 遊戲一樣是 `init` / `step` / `present`                                |
| `DeterministicMath`：`ANGLE_UNITS = 4096`                   | 剛好就是 PS1 GTE 的角度單位（4096 = 一圈）。`fixedSin`、`fixedCos`、`isqrt` 直接用 |
| `RasterOutput`、`SnapshottableOutput`                       | 新的 `PolyConsole` 實作這兩個，`web` 的 `CanvasOutput` 不用改就能畫                |
| `AudioSink` / `AudioSync`（command model）                  | SPU 風格的音效用同一個 command model                                               |
| `CycleBudget`、`estimateWorkload`                           | 用來做每幀多邊形、GPU 填充量的預算                                                 |
| `core/lint` 的 `DETERMINISM_RULES`                          | 繼續擋 `Math.sin` 這類函數，3D 遊戲更需要                                          |

依賴規則不變：`poly` 只 import `core`，`poly-gl` 只 import `core` 和 `poly`。

## 架構概覽

```
game step()  ──(fixed-point state)──▶ snapshot/hash  （不受渲染影響）
game present() ─▶ PolyConsole
                    ├─ gte:  fixed-point 矩陣、rotTransPers、光照、depth cue
                    ├─ ot:   ordering table（按 Z 分 bucket 的 primitive 串列）
                    ├─ gpu:  VirtualGpu — 1024×512×16-bit VRAM、CLUT、texture page、
                    │        primitive 指令、semi-transparency、dithering、draw/display area
                    ├─ raster: software rasterizer → RGBA（RasterOutput.render）
                    └─ spu:  VirtualSpu（command model → AudioSink）
```

重點：**遊戲狀態全用 fixed-point**，渲染只在 `present` 和 `render`。所以就算 PS2 profile 用 GPU 繪圖，state hash 和 replay 仍然是 deterministic 的；GPU 只影響 golden 圖片測試。

## 分期

估計以一個熟悉這個 repo 的開發者計算，數字很粗略，Phase 0 之後要重估。

### Phase 0：Spike，決定做不做（1–2 週）——已完成，見 `spikes/poly-phase0/RESULTS.md`

一個旋轉的貼圖立方體加一個地面，320×240，跑在 `FixedFrameClock` 上。

- 最小的 fixed-point 矩陣與 `rotTransPers`（4.12 格式，用 core 的 `fixedSin`/`fixedCos`）
- 最小的 software rasterizer：flat 和 textured 三角形、affine UV、整數頂點座標
- ordering table，不用 Z-buffer
- 4×4 dithering 到 15-bit 色彩

**驗收（決策關卡）**

1. 效能：在 Node（`npm run bench`）和中階筆電的瀏覽器上量「每幀能畫多少個貼圖三角形還維持 60fps」。目標是 2,000 以上，PS1 遊戲常見的量級。
2. 決定性：同一 tape 在 Node、Chrome、Firefox、Safari 跑出相同的 state hash 和相同的畫面 hash。
3. 畫面：看得出 affine 扭曲、頂點抖動、排序穿插。

任何一項不及格，就停下來重新評估（例如改成 WebGL 加 shader 來模擬）。

### Phase 1：VirtualGpu（3–4 週）

PS1 風格的「顯示晶片」，對應 `VirtualSnesPpu` 的角色。

- 1024×512 的 16-bit VRAM，framebuffer 也在 VRAM 內（double buffer = 兩塊 display area）
- 貼圖：4bpp/8bpp CLUT、15-bit direct；texture page 與 texture window
- Primitive：flat/gouraud 三角形與四邊形、textured 版本、2D sprite/rect、line
- 4 種 semi-transparency 模式、mask bit
- draw offset、clip area、dithering 開關
- `PolyConsole implements RasterOutput, SnapshottableOutput`

**難點**

- **snapshot 大小**：VRAM 有 1MB，每次 `snapshot()` 都完整複製太重。要做 dirty-region 追蹤或 run-length 壓縮。`SnapshotVersion` 從 1 開始。
- **near-plane clipping**：真正的硬體不會 clip，會畫出巨大的多邊形。要決定是重現這個問題、做 subdivision，還是直接剔除，並寫成選項。

測試：`tests/synthetic/poly-video.test.mjs`，每種 primitive、每種混色模式都有畫面 hash。

### Phase 2：幾何函式庫（GTE 風格）（2–3 週）

- `Mat3Fixed`、`Vec3Fixed`（4.12）、`rotTransPers`、`normalClip`（背面剔除）、平均 Z
- 光照：light matrix 與 color matrix、depth cue（霧）
- ordering table helper：bucket 數量、Z 縮放、「同一 bucket 內的順序」規則（決定性）
- 3D 鏡頭：跟隨、看向目標；可以參考 `ScrollCamera` 的 API 形狀
- **3D 碰撞**：fixed-point 的 AABB、球體、膠囊對三角網格，加網格空間分區。這是工作量最被低估的部分。

全部是 pure function，可在 `step` 用，納入 lint 規則。

### Phase 3：素材流程（3–4 週）

build-time 的 Node 工具，輸出 plain data，跟現有 `build.mjs` 的做法一致：

- glTF 匯入 → 頂點量化成 fixed-point、三角形和四邊形打包
- 貼圖 → 量化成 16 色或 256 色 CLUT（可加 dithering）
- texture page 打包器：把貼圖和 CLUT 塞進 1024×512 VRAM，超出就報錯，跟真實限制一樣
- 動畫：先做**分件剛體模型**（每個部位一個矩陣，PS1 最常見），skinning 留到之後
- 預算報告：每個模型的多邊形數、VRAM 用量

Blender 可以用來產生測試素材，但所有素材都要原創，不放受版權保護的模型。

### Phase 4：類比輸入（1 週，會動到 core）——已在 0.14.0 完成

- `FrameInput` 加可選欄位 `axes?: number[]`，值是 -128..127 的整數（量化後才記錄，保證 replay 一致）
- `web` 的 `DomInput` 讀取 gamepad axes 並量化；dead zone 在 host 端處理
- tape 格式升版，舊 tape 照常讀取
- 會修改 core 的公開 API：要寫 CHANGELOG 與遷移說明，跑 `npm run api`

### Phase 5：VirtualSpu（2 週）

- command model，跟 `VirtualApu`、`VirtualSnesAudio` 一樣接 `AudioSync` → `AudioSink`
- 24 個 voice 的限制、voice stealing 規則（可以參考 `SoundArbiter`）
- host 端：Web Audio 播放 sample。`ChipAudioSink` 在 0.14.0 已經能播取樣樂器（loop 點、音高）、加 echo，並依 `mutedChannels` 靜音 channel，可以直接拿來用；reverb 若要 ConvolverNode 再加。reverb 只在 host，不影響狀態
- 工具：WAV → 低取樣率 sample；512KB 音效記憶體預算報告

### Phase 6：範例遊戲（3–4 週）

像 `games/saltwind-saga` 一樣，一個原創的小型 3D 遊戲（例如一個區域的第三人稱探索加簡單戰鬥），要有：

- 一個 bot 在測試裡從頭玩到尾
- golden 畫面 hash
- 跨瀏覽器的 replay 驗證

這是驗證 API 是否好用的關鍵；不做這步，前面的 API 一定會有盲點。

### Phase 7：128-bit profile（PS2 風格）（4–6 週，可延後）

同一套 `poly` 幾何與素材流程，換一個後端：

- `poly-gl`：WebGL2，Z-buffer、透視校正、bilinear、mipmap
- 640×448，可選 interlace 與 field 混合的拖影
- 混色公式 `(A - B) * C + D`，alpha 以 `0x80` 為 1.0
- 預算放寬：4MB 顯示記憶體、更高的多邊形數
- 後處理：霧、bloom、frame-buffer feedback

**為什麼不獨立做一個引擎**：PS2 的硬體已經接近「低規格的現代 3D」，可以模擬的硬性限制很少，「味道」主要來自美術與後處理。獨立做的話，大部分都是在重寫 Phase 2–3。

**決定性**：遊戲狀態仍然在 fixed-point，不受影響。GPU 畫面在不同 GPU 上會有細微差異，所以 golden 測試改成：

- 用 `poly` 的 software rasterizer 以低解析度產生參考畫面，或
- 對 GPU 畫面用容許誤差比對（不用 hash）。

## 時程總覽

| Phase | 內容                | 粗估             |
| ----- | ------------------- | ---------------- |
| 0     | Spike 與決策關卡    | 已完成           |
| 1     | VirtualGpu          | 3–4 週           |
| 2     | 幾何、鏡頭、3D 碰撞 | 2–3 週           |
| 3     | 素材流程            | 3–4 週           |
| 4     | 類比輸入（core）    | 已完成（0.14.0） |
| 5     | VirtualSpu          | 2 週             |
| 6     | 範例遊戲            | 3–4 週           |
| 7     | 128-bit profile     | 4–6 週           |

32-bit profile 可用（Phase 1–3、5、6）：約 13–17 週。加上 Phase 7：約 17–23 週。Phase 5 跟 2、3 沒有依賴，可以平行做。

## 涉及改動

分三類：**改 core 的公開 API**（影響現有遊戲，風險最高）、**登記新 package**（機械式，但漏一個檢查就會壞），以及**全新檔案**。

### A. core 的公開 API（只有 Phase 4 會動到；已在 0.14.0 完成，下表保留作紀錄）

| 檔案                               | 改動                                                                                                                                         | 相容性                                                    |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `packages/core/src/FrameInput.ts`  | `FrameInput` 加可選欄位 `axes?: number[]`（-128..127 的整數）；`validateFrameInput` 檢查它                                                   | 可選欄位，舊資料不變                                      |
| `packages/core/src/CompactLog.ts`  | 現在的快速路徑只認「只有 `held`」的 frame（每幀 5 bytes）。有 `axes` 的 frame 會掉到慢路徑，每幀都存一個物件。要加一種 `HeldAxes` 的緊湊格式 | 內部格式，不影響 tape                                     |
| `packages/core/src/TapeFile.ts`    | v2 frame `{ h, e?, c? }` 加 `a?`；`[count, held]` 的連續壓縮也要考慮 axes 不變的情況。可能要升到 version 4                                   | 舊 tape（v1、v2、v3）必須照讀，現有 golden 與 hash 不能變 |
| `packages/core/src/InputMapper.ts` | `sampleFrame()` 要能帶入 axes（新增 `setAxis(index, value)` 或類似 API）                                                                     | 新增方法                                                  |
| `packages/core/src/GameHarness.ts` | `checkInput` 透過 `validateFrameInput` 自動涵蓋，預期不用改，要加測試確認                                                                    | —                                                         |

core 其他部分不動。3D 數學放在 `poly`，不放 core，因為只有 `poly` 用得到（core 的規則是不依賴任何東西、維持小巧）。

### B. web（Phase 4、5）

| 檔案                                | 改動                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------- |
| `packages/web/src/DomInput.ts`      | 已在 0.14.0 完成：`bindInput` 的 `axes`、`deadZone`，`STANDARD_AXES`、`quantizeAxis`        |
| `packages/web/src/ChipAudioSink.ts` | 0.14.0 已支援取樣樂器、echo 與 channel 靜音，不用另開 sink；需要時再加 ConvolverNode reverb |
| `packages/web/src/CanvasOutput.ts`  | 預期不用改（透過 `RasterOutput`）。640×448 interlace 時要確認縮放                           |

### C. 登記新 package（每個新 package 都要做一次）

| 檔案                                      | 改動                                                                                                                                                                                                   |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `package.json`                            | `workspaces` 加 `packages/poly`（之後 `packages/poly-gl`、`games/<3d 範例>`）；`test` script 加範例遊戲的測試；加 `build:<遊戲>`                                                                       |
| `tsconfig.json`                           | `references` 加新 package 與遊戲                                                                                                                                                                       |
| `eslint.config.mjs`                       | core 的 `no-restricted-imports` 加 `@rosie-engine/poly`、`poly-gl`；`DETERMINISM_RULES` 的 `files` 加 `packages/poly/src/**` 與新遊戲的 sim 目錄；host 端模組（例如素材預覽用的 canvas）列進 `ignores` |
| `tests/synthetic/clean-source.test.mjs`   | `allowed` 加 `poly: [core, core/retro]`、`poly-gl: [core, poly]`；`entries` 加兩者。**注意**：這是第一次有引擎 package 依賴另一個非 core 的 package，README 的規則表和這個測試的註解都要改             |
| `scripts/api-report.mjs`                  | `ENTRIES` 加 `poly`、`poly-gl`；所有新模組先列進 `EXPERIMENTAL`                                                                                                                                        |
| `api/poly.api.md`、`api/poly-gl.api.md`   | 由 `npm run api` 產生                                                                                                                                                                                  |
| `tests/synthetic/entry-points.test.mjs`   | 加新 package 的 entry 檢查                                                                                                                                                                             |
| `tests/golden/capture.mjs`、`hashes.json` | 加 poly 的合成畫面 golden                                                                                                                                                                              |
| `bench/run.mjs`                           | 加 rasterizer 的 benchmark（Phase 0 就要）                                                                                                                                                             |
| `README.md`                               | package 列表、Layout、規則表                                                                                                                                                                           |
| `CHANGELOG.md`                            | 每個 phase 的 Added / Changed；Phase 4 寫遷移說明                                                                                                                                                      |
| `docs/UPGRADE-*.md`                       | 只有 Phase 4 需要（FrameInput 與 tape 版本）                                                                                                                                                           |

覆蓋率門檻（95% lines、90% branches）也會套用到新 package，software rasterizer 的邊界情況要寫足測試。

### D. 全新檔案

```
packages/poly/
  package.json  tsconfig.json  LICENSE
  src/
    index.ts
    PolyConsole.ts        RasterOutput + SnapshottableOutput
    VirtualGpu.ts         VRAM、primitive 指令、混色、dithering
    VramSnapshot.ts       dirty-region snapshot
    SoftwareRaster.ts     affine 三角形、gouraud、整數頂點
    OrderingTable.ts
    FixedMat.ts           4.12 矩陣與向量、rotTransPers
    Lighting.ts           light/color matrix、depth cue
    Camera3d.ts
    Collision3d.ts        AABB、球體、膠囊、三角網格、空間分區
    RigidModel.ts         分件模型與動畫
    VirtualSpu.ts         command model、24 voice
    PolyController.ts     類比 + 數位按鍵
packages/poly-gl/         Phase 7
tools/poly-assets/        glTF、貼圖、VRAM 打包、預算報告（build-time，Node）
games/<3d 範例>/          Phase 6
tests/synthetic/poly-*.test.mjs
```

### 不會改的東西

- `packages/nes`、`packages/snes`：完全不動。
- `games/lumen-spire`、`games/saltwind-saga`：原始碼、tape、golden 不變。Phase 4 之後必須跑一次它們的測試確認 hash 相同。
- `StateHash`、`SnapshotVersion`、`FixedFrameClock`、`DeterministicMath`：直接用。

## 主要風險

| 風險                            | 影響                                              | 應對                                                       |
| ------------------------------- | ------------------------------------------------- | ---------------------------------------------------------- |
| TypeScript software raster 太慢 | 32-bit profile 要改用 GPU，失去精準和 golden hash | Phase 0 先量；不行就用 WebGL 搭 shader 模擬 affine 和 snap |
| 3D 碰撞與鏡頭的工作量被低估     | Phase 2、6 延期                                   | Phase 6 的遊戲範圍刻意縮小，只做一種地形碰撞               |
| VRAM snapshot 太大              | 存檔與 rewind 變慢                                | Phase 1 就做 dirty-region                                  |
| 「Sprite」引擎做 3D，定位不清   | package 與文件混亂                                | 決定是放在這個 repo 還是開新 repo（見下）                  |
| 修改 core 的 `FrameInput`       | 影響現有 NES/SNES 遊戲                            | 欄位設為可選，tape 升版、舊 tape 照讀，現有 golden 不能變  |

## 待決事項

1. **放在哪裡**：放在 rosie-engine（ROSIE 的 S 是 Sprite），還是另開一個 repo 共用 `@rosie-engine/core`？
2. **名稱**：`poly` / `poly-gl` 只是工作名稱。
3. **PS2 profile 的優先度**：Phase 6 之後才做，還是跳過範例遊戲先做？
4. **效能目標裝置**：Phase 0 的「中階筆電」具體是哪一台，要不要包括手機？
5. **near-plane clipping 的預設**：重現硬體問題、subdivision，還是剔除？
