# 計劃：讓 `packages/snes` 更接近 SNES

狀態（2026-12-13）：P0–P5、A1–A4 全部完成（分支 `snes/p0-split`、`snes/p1-direct-extbg-mode`、`snes/a1-dsp-voices`、`snes/a2-dsp-echo`、`snes/a3-dsp-sequencer`、`snes/a4-dsp-tools`、`snes/p2-sprite-limits`、`snes/p3-offset-per-tile`、`snes/p4-hires`、`snes/p5-interlace`）。P2 的硬體丟棄順序：清單從後往前分配片段、同一個 sprite 內由左到右；X = −256 的 sprite 算在 range 內（佔 32 個名額之一但不畫），強制空白以外的每一行都做 sprite 評估（OBJ 關掉或亮度 0 的行也做），和硬體一樣。P3 的 render2d 只做第一步（逐行平面）；原生 `columnScroll` 是 render2d 的新功能，沒做。P4：hi-res（以及一般寬度 PPU 上任何一行用到 mode 5、6，不論直接設或經 HDMA）的 render2d 走「整張畫面一張全彩圖」（比逐行平面更簡單，pixel 一定相同）；偶數（sub）半 pixel 照 bsnes 的 `Screen::below()` 做 color math（sub 色和 main 色或固定色混合，透明的 sub 用 CGRAM 0），已知差異：bsnes 在這裡用的是前一個 pixel 留下的部分設定，這裡用本 pixel 的；水平 scroll 以 256 單位計（hi-res 時乘二）。core 的 `PcmSource`、`RasterOutput.pixelAspect` 和 web 的 `PcmStreamSink` 在共用的 `core/pcm-source-pixel-aspect`；`STYLE_SNES_HIRES` 和 `SnesDspSource implements PcmSource` 在分支 `snes/hires-style-pcm`。P5：interlace 的 render2d 同樣走整張畫面；mode 5/6 的 BG 第 2y + 場 行，垂直 scroll 不加倍。A3 的瀏覽器播放端是 web 的 `PcmStreamSink`。

相關計劃：

- `PLAN-limits.md`：可選的硬體限制和「硬體檢查模式」。那份把 BG mode 2/4/5/6、offset-per-tile、hi-res、interlace 列為「還沒實作的功能」，交給這份。這份 P2 的 sprite 旗標就是檢查模式在 SNES 上的第一批資料。
- `PLAN-render2d.md`：render2d 的翻譯（`drawSnesTo`）和風格規則。這份每一期都要說明 render2d 怎麼跟上。
- `PLAN-poly-3d.md` Phase 5：PS1 風格的 SPU。這份 A 線（DSP 音效）的 sample 播放和 host 端 sink 可以跟它共用。

## 背景

ROSIE 重現的是主機的**規則和限制**，不是 CPU 模擬。`packages/snes` 目前有：

- 記憶體：64 KiB VRAM、256 色 BGR555 CGRAM、128 個 sprite 的 OAM（544 bytes 的硬體格式）。
- 畫面：BG mode 0/1/3/7 和各自的優先順序表、2/4/8bpp tile、main / sub screen、color math、master brightness、mosaic、兩個 window 和組合邏輯、color window。
- HDMA：以「每行資料」表示（scroll、fixed color、brightness、Mode 7 矩陣、CGRAM、window、main / sub screen）。
- Mode 7 的輔助函式（`SnesMode7.ts`）、每行 32 個 sprite / 34 個 8 pixel 片段的限制。
- 音效：`VirtualSnesAudio` 是 command model（一首音樂、一個效果音佔用幾個 voice），沒有 SPC700 / DSP。host 端的 `ChipAudioSink` 能播取樣樂器、加 echo，但只是近似。

`VirtualSnesPpu.ts` 開頭明寫沒做的：hi-res mode 5/6、offset-per-tile（mode 2/4/6）、interlace、direct color、EXTBG、sprite range / time-over 旗標（只有計數）。另外讀程式碼時發現一項：**HDMA 不能換 BG mode**，所以「上半 Mode 7 地面、下半 mode 1 狀態列」這種很常見的畫面目前做不出來（`depthTable` 一幀只算一次）。

粗估：畫面約七成，音效約兩成（有 command model，沒有 DSP 的聲音特徵）。

## 目標與非目標

目標：

- 補齊 PPU 的畫面功能：direct color、EXTBG、HDMA 換 mode、sprite range / time-over 旗標、offset-per-tile（mode 2、4、6）、hi-res（mode 5、6 和 pseudo hi-res）、interlace。
- 一條可選的 DSP 風格音效路徑：BRR sample、ADSR / GAIN、pitch、noise、pitch modulation、echo 和 8 tap FIR，全部整數運算、可以在 Node 用 PCM hash 測試。
- 每一項都**預設關閉**：不用新功能的遊戲，snapshot、hash、tape 和 golden 測試完全不變。
- render2d 跟上每個新 mode：`drawSnesTo` 和 `SnesRenderer` 逐 pixel 相同。
- 檔案長度維持在 `CLAUDE.md` 的上限內：先拆 `SnesRenderer.ts`，再加功能。

非目標（明確不做）：

- **65816 CPU 模擬**、指令時序、ROM 載入、記憶體映射。遊戲照舊是 TypeScript 的 step function。
- **SPC700 模擬**和 `.spc` 檔播放。DSP 由資料驅動（每 tick 的 register 寫入），不跑 SPC700 程式。
- **DMA / HDMA 時序**：沒有 cycle、沒有掃描線中途的寫入、沒有「vblank 內只能傳多少」的時間模型（傳輸量預算屬於 `PLAN-limits.md` N12 那一類）。
- `$21xx` register 層級的 API。ROSIE 的 PPU 一直是「欄位和型別陣列」，這份不改這個方向。
- 加強晶片（Super FX、SA-1、DSP-1……）、open bus、硬體 bug 的完整重現（例如 Mode 7 在特定 scroll 值的邊界錯誤），除非公開文件寫得很清楚而且很便宜。
- 用實機逐 pixel 比對。這裡沒有實機或模擬器可以當 oracle；行為照公開文件（fullsnes、anomie 的文件），測試鎖住的是我們的讀法。

## 共通原則：怎麼保持預設不變

前面的功能（window、寬畫面）已經用同一套做法，這份照做：

1. **新的 register 欄位有硬體的預設值**（全部是「關」），而且只有和預設不同時才寫進 snapshot（像 `window`、`width`、`oamXHigh`）。舊 snapshot 照樣讀得進來，`SNES_CONSOLE_SNAPSHOT_VERSION` 不升版。
2. **會改變輸出大小的功能是建構時的選項**（像 `width`、`height`）：`new SnesConsole({ hires: true })`。`RasterOutput` 的大小在 console 的一生中固定。
3. **會改變現有 pixel 的修正**（例如 time-over 的丟棄順序）一律是新選項，不改 `spriteLimit: true` 現在的意思。
4. **新的 HDMA target** 只是聯集型別多一種，舊資料不受影響。
5. **型別放寬**：`BgMode` 從 `0 | 1 | 3 | 7` 變成 `0 | 1 | 2 | 3 | 4 | 5 | 6 | 7`。這是 API 變更：遊戲裡寫 `Record<BgMode, …>` 的地方會編譯不過，要寫進 CHANGELOG。三個遊戲都檢查過再合併。
6. **每一期結束都跑** `npm run check`（含 golden tapes），saltwind-saga 的 `golden.test.mjs` 和 `golden-render2d.test.mjs` 不能有任何變化；`build:saltwind` 維持在 163 KB 附近（新功能不在 hot path 上加大東西；DSP 走自己的 entry point）。
7. 每一期都要 `npm run api`、CHANGELOG「Unreleased」、更新 `VirtualSnesPpu.ts` 的 header 註解、README 的表格和 `docs/PLAN-render2d.md`。新的模組名加進 `scripts/api-report.mjs` 的 `EXPERIMENTAL`。

## 分期

| 期  | 內容                                                        | 粗估   | 依賴   |
| --- | ----------------------------------------------------------- | ------ | ------ |
| P0  | 拆檔：`SnesRenderer`、`VirtualSnesPpu`、`SnesStage`         | 2 天   | —      |
| P1  | direct color、EXTBG、HDMA 換 mode                           | 3–4 天 | P0     |
| P2  | sprite range / time-over 旗標、OAM 優先權輪替、硬體丟棄順序 | 2–3 天 | P0     |
| P3  | offset-per-tile：mode 2，再 mode 4                          | 4–5 天 | P0、P1 |
| P4  | hi-res：mode 5、6（含 offset-per-tile）、pseudo hi-res      | 1.5 週 | P3     |
| P5  | interlace（BG 和 OBJ）                                      | 3–4 天 | P4     |
| A1  | DSP：BRR、voice、pitch、高斯內插、ADSR / GAIN               | 1.5 週 | —      |
| A2  | DSP：noise、pitch modulation、echo 和 FIR                   | 1 週   | A1     |
| A3  | 序列資料、`AudioSink` 接法、seek 和 checkpoint              | 1 週   | A2     |
| A4  | 工具：WAV → BRR、ARAM 預算報告                              | 3 天   | A1     |

畫面線（P0–P5）約 4.5 週；音效線（A1–A4）約 4 週。兩條線沒有依賴，可以平行。

### 優先順序和理由

1. **P0 拆檔**：每一期都要改 `SnesRenderer.ts`（651 行）和 `VirtualSnesPpu.ts`（576 行），不先拆一定撞 800 行上限。拆完 pixel 和 golden 測試完全不變，風險最低、可以獨立合併。
2. **P1**：三項都小，不改輸出大小，而且「HDMA 換 mode」是一個常見畫面（Mode 7 賽道 + 狀態列）現在做不出來的缺口，對用這個 engine 做 SNES 風格遊戲的人效益最大。direct color 和 EXTBG 讓 8bpp / Mode 7 的部分完整。
3. **P2**：很便宜，馬上能餵 `PLAN-limits.md` 的硬體檢查模式（「第 112 行 range over」），也修正一個看得見的差異（time-over 丟掉的是哪些片段）。
4. **P3 offset-per-tile**：實際遊戲用得到的功能（逐欄捲動、波浪、方塊拼圖類的欄位位移），需要新的 render2d 處理方式，所以放在 P1、P2 之後，等拆檔和共用的逐行函式穩定。
5. **P4 hi-res**：主要用途是 RPG 選單和細字。要動 `RasterOutput`（可選的 pixel 比例）、web host 和 render2d 的風格 preset，牽動最多套件，所以放後面。mode 6 需要 P3。
6. **P5 interlace**：遊戲很少用，價值最低，但做完 P4 之後成本不高，放最後。
7. **A 線**：作品集的效益很大（「聽起來像 SNES」），但量也大，而且完全獨立。建議 P1 完成後開始，和 P3–P5 平行。

完成 P1–P3 後畫面大約到八成五；P4、P5 做完約九成五（扣掉時序類的東西）。

---

### P0：拆檔（2 天）

純搬移，不改行為。拆的原則照 `CLAUDE.md`：依責任拆，hot loop 依「每行」拆，不依「每 pixel」拆。

`SnesRenderer.ts`（651 行）拆成：

| 新檔                | 內容                                                                              | 約     |
| ------------------- | --------------------------------------------------------------------------------- | ------ |
| `SnesRenderer.ts`   | `SnesRenderer` 類別：逐行的主迴圈、`compose`、輸出（`emit`、`put`）               | 260 行 |
| `SnesSpriteLine.ts` | `snesLineLimits`、`SnesSpriteLine`、`snesSpriteLine`（P2 在這裡加旗標）           | 140 行 |
| `SnesLineRegs.ts`   | `LineRegs`、`lineRegs`、`applyHdma`（改成函式）、`depthTable`、`LAYER_BPP`        | 110 行 |
| `SnesBgLine.ts`     | `drawBgLine` / `drawMode7Line`：一行背景寫進 index / prio buffer（P3、P4 加在這） | 140 行 |
| `SnesColorMath.ts`  | `windowLine`、`emitMath` 的逐行部分                                               | 130 行 |

- 逐行函式改成接收 buffer 的獨立函式（現在 `snesSpriteLine` 已經是這樣），`SnesStage` 之後可以直接共用（P3、P4 需要）。
- 公開 API 不變：`SnesRenderer.ts` 繼續 re-export `snesSpriteLine`、`snesDepthTable`、`SNES_LAYER_BPP` 等名字，`api/snes.api.md` 不應該有差異（有差異就是拆錯了）。新檔只從 `index.ts` 間接到達，`clean-source.test.mjs` 的「每個檔案都從 entry point 到得了」要過。

`VirtualSnesPpu.ts`（576 行，P1–P5 會再加約 150 行）拆成：

- `SnesRegisters.ts`：register 的型別和預設值（`BgLayer`、`ObjRegs`、`ColorMath`、`Mode7Regs`、`WindowRegs`、`HdmaWrite`、`newWindowRegs`、`mapEntries`）。
- `SnesOam.ts`：OAM 的打包和解讀（`hideAll`、`setSprites` 的打包、`spriteX` / `spriteY` 的位元運算）。
- `VirtualSnesPpu.ts` 只留類別、檢查、snapshot / restore，約 300 行。

`SnesStage.ts`（486 行）拆成：

- `SnesStageRows.ts`：`rows()`（HDMA 變成每行的值）。
- `SnesStageTiles.ts`：`bgTiles` / `bgMap` 的解碼和快取。
- `SnesStagePlanes.ts`：「逐行算好的平面」（見下面 render2d 的共通做法），先把 sprite 的部分搬進來。

驗收：

- `npm run check` 全過，`api/*.api.md` 沒有差異，所有 golden 不變。
- 每個 snes 原始檔都在 500 行以內。
- `SnesRenderer` 的效能不退步：`optimization.test.mjs` 的量測和拆檔前相比在誤差內。

### render2d 的共通做法：「逐行平面」

`SnesStage` 對 sprite 已經不是翻成 Stage 的 image 命令，而是用 `snesSpriteLine` 逐行算出 CGRAM index，填進畫面大小的 `IndexedImage`，每個優先權一張。這份的新 mode 有幾個在 render2d 沒有對應的命令（逐欄捲動、hi-res 的半 pixel、interlace 的場）。統一的做法是：

- **能翻成 Stage 命令的就翻**（direct color 的 palette、EXTBG 的兩個 affine tilemap、HDMA 換 mode 的分段 clip）。
- **翻不了的就用逐行平面**：P0 拆出來的 `SnesBgLine` 函式逐行算出 index 和 priority，填進兩張 `IndexedImage`（priority 0 / 1 各一張），照 depth 放到對應的 Stage layer。這樣 pixel 一定和 `SnesRenderer` 相同，因為是同一個函式算的。
- 代價是失去 Stage 的 tilemap 快取，這幾個 mode 每幀要逐行重算。只有用到這些 mode 的遊戲付這個成本。

之後如果 render2d 要原生支援某個效果（例如 P3 的 `columnScroll`），再把那個 mode 從逐行平面換成命令；random-state 測試保證換了之後 pixel 不變。

---

### P1：direct color、EXTBG、HDMA 換 mode（3–4 天）

#### Direct color

- 硬體：CGWSEL bit 0。8bpp 的 BG（mode 3、4 的 BG1，mode 7）不查 CGRAM，pixel 值 `bbgggrrr` 加上 tilemap entry 的 3 個 palette bit 直接組成 BGR555（r = rrr·4 + p0·2，g = ggg·4 + p1·2，b = bb·8 + p2·4；Mode 7 沒有 palette bit）。pixel 值 0 依舊透明。
- API：`ppu.directColor = false`。snapshot 只在 `true` 時寫 `directColor: true`。
- renderer：不把 line buffer 從 `Uint8Array` 改成 16 位元（那會動到預設路徑）。改成 8bpp 的那層多一個 palette-bit buffer，`compose` 記住來源層（已經有 `mainSource`），`emitMath` 在來源是 direct color 層時才換算顏色。關閉時多一個分支判斷，hot loop 不變。
- render2d：Mode 7 的 direct color 是固定的 256 色 `Palette`（照公式算）。mode 3/4 有 8 組 palette bit，Stage 的 `Palette` 最多 256 色，所以照 palette bit 把 tilemap 拆成最多 8 個命令，每個命令用自己的 256 色 palette、只畫自己那組的格子。太複雜的話先走逐行平面。
- 風格：不影響 `STYLE_SNES*`（顏色仍然是 BGR555）。

#### EXTBG

- 硬體：SETINI bit 6。Mode 7 的 BG2 用和 BG1 同一張 Mode 7 平面，pixel bit 7 是優先權、低 7 bits 是顏色。優先順序表多一種：`OBJ3 OBJ2 BG2H OBJ1 BG1 BG2L OBJ0`。BG2 的 mosaic 用 BG2 自己的旗標。
- API：`ppu.extBg = false`，snapshot 同樣只在開啟時寫。`depthTable(mode, bg3Priority, extBg)`。
- renderer：`drawMode7Line` 已經算出每個 pixel 的平面座標，EXTBG 時同一趟寫 BG2 的 buffer（`& 0x7f` 和 `>> 7`），不多走一次。
- render2d：BG2 是另一個 affine tilemap，tile 解碼時依 bit 7 分成 H / L 兩組 tileset（顏色 `& 0x7f`），放到兩個 depth。
- 用途：Mode 7 地面上的陰影、立體感的分層。

#### HDMA 換 mode

- 硬體上 BGMODE 可以用 HDMA 每行換，這是「上面 Mode 7、下面狀態列」的標準做法。
- API：`HdmaWrite` 加 `{ line, target: 'mode', mode: BgMode, bg3Priority?: boolean }`，另外 `{ line, target: 'bgRegs', bg, tilemap?, chars? }` 讓狀態列換 tilemap / tile 位址（狀態列通常用自己的 tilemap）。
- renderer：`LineRegs` 加 `mode`、`bg3Priority`、每層的 `tilemap` / `chars`；depth 表和 bpp 表按 mode 快取（最多 8 + 8 張），換行時查表，不重算。
- render2d：mode 不同的行段變成各自的 clip（`perScreens` 已經用 clip 處理 main / sub 的變化），每段用自己的 depth 和 tilemap 命令。
- 驗收：一個「上 112 行 Mode 7、下 112 行 mode 1」的合成畫面，renderer 和 `drawSnesTo` 相同，而且每段各自等於「整幀用那個 mode」的畫面。

測試（新的 `tests/synthetic/snes-modes.test.mjs`）：

- direct color：每個 palette bit 和顏色 bit 對應到確切的 BGR555；pixel 0 透明；Mode 7 無 palette bit；color math 照常作用在換算後的顏色。
- EXTBG：bit 7 決定前後，和 sprite 四個優先權交錯的順序照表；關閉時 BG2 在 mode 7 不出現。
- HDMA 換 mode：如上；舊的 HDMA 資料行為不變。
- snapshot：預設的 snapshot JSON 和改之前逐字相同（存一份 fixture 比對）；開啟後 round trip。
- `render2d-snes.test.mjs` 的 random-state 測試把三項加進亂數狀態。

### P2：sprite range / time-over 旗標（2–3 天）

硬體（STAT77）：

- **range over**：某一行在 OAM 裡找到超過 32 個 sprite。
- **time over**：選出的 32 個 sprite 超過 34 個 8 pixel 片段。
- 硬體的評估從「第一個 sprite」開始（OAMADD 的 priority rotation 開啟時是 OAMADD / 2，否則是 0），往後找 32 個。片段是**從清單最後一個往前載入**的，所以 time over 時丟掉的是**清單前面**（OAM 序號小、畫在最前面）那些 sprite 的片段。ROSIE 現在丟的是後面的。
- 公開文件提到的細節（例如 X = −256 的 sprite 會被算進 range）實作前再核對，有把握才做。

API：

- 旗標是 renderer 的輸出，不是遊戲狀態（遊戲的 sim 本來就讀不到 renderer）：
  ```ts
  renderer.spriteFlags; // { rangeOver: boolean; timeOver: boolean; lines: Uint8Array }
  // lines[y]：bit 0 = 這行 range over，bit 1 = time over
  ```
  `droppedSprites` 保留，意思不變。`SnesStageDraw` 有相同的欄位。
- 優先權輪替：`ppu.obj.firstSprite = 0`（0..127），snapshot 只在非 0 時寫。這會改變 pixel（誰在前面），所以預設 0 等於現狀。
- 硬體的丟棄順序：`SnesConsole.spriteDropOrder: 'rosie' | 'hardware'`，預設 `'rosie'`（現狀）。`'hardware'` 寫進 console snapshot（只在非預設時）。`spriteLimit: false` 時兩者相同。
- debug overlay：`SnesDebugViews` 加一個「每行 sprite 數 / 片段數」的視圖，超出的行標紅，給 `PLAN-limits.md` 的硬體檢查模式用。

測試：

- 33 個 sprite 在同一行：`rangeOver`，`lines[y] & 1`；32 個不會。
- 35 個片段：`timeOver`；`'hardware'` 時丟的是清單前面的片段（畫出來看得到後面的 sprite 露出），`'rosie'` 時和現在一樣。
- `firstSprite = 5`：sprite 5 在最前面，序號 0–4 排到最後。
- 預設設定下所有既有 snes 測試和 golden 不變。

### P3：offset-per-tile（mode 2，再 mode 4）（4–5 天）

硬體（細節照 fullsnes，實作前逐條核對）：

- **mode 2**：BG1、BG2 都是 4bpp，優先順序和 mode 3 相同。BG3 不顯示，它的 tilemap 是「位移表」：BG3 的 scroll 決定讀表的哪一塊；畫面上第 n 欄（n ≥ 1，最左邊那欄不套用）從表的第一列讀水平位移、第二列讀垂直位移。entry 的 bit 13 / 14 表示這個位移套用到 BG1 / BG2；水平位移取代 scroll 的粗略部分（細部的 3 bits 保留原本 scroll 的），垂直位移取代整個垂直 scroll。
- **mode 4**：BG1 8bpp、BG2 2bpp，只有一列位移，bit 15 選這筆是水平還是垂直。mode 4 的 8bpp 層也吃 P1 的 direct color。
- **mode 6**：在 P4 做（hi-res + offset-per-tile）。

API：

- `ppu.mode = 2` 或 `4`；位移表就是 `ppu.bg[2]` 的 tilemap 和 scroll，跟硬體一樣，不另外開欄位。
- 輔助函式（新檔 `SnesOffsetPerTile.ts`）：
  ```ts
  // 一欄的位移，回傳要寫進 BG3 tilemap 的 word
  optEntry({ x?: number; y?: number; bg1?: boolean; bg2?: boolean }): number;
  // 把每欄的位移寫進表：columns[n] 對應畫面第 n 欄（mode 2 寫兩列，mode 4 一列）
  writeOffsetColumns(ppu, columns: readonly { x?: number; y?: number }[], o: { bg1?: boolean; bg2?: boolean }): void;
  ```
- `LAYER_BPP` 和 `depthTable` 加 mode 2、4。

renderer：`SnesBgLine` 加 `drawOptLine`：先讀這行要用的位移列（每行讀一次，存進 32 + 1 欄的小陣列），再一欄一欄（每 8 pixel 一段）畫。依「每段」拆，不依「每 pixel」。寬畫面（最多 640 寬）就是最多 81 欄，位移表一樣可以放得下（BG3 的 map 至少 64 欄寬）。

render2d：

- 第一步走「逐行平面」：pixel 一定相同，不用改 render2d。
- 第二步（選做，另外評估）：render2d 的 tilemap 加原生的 `columnScroll`（每 8 pixel 一欄、每列一組值）。這是 render2d 的新功能，所以：
  - `StyleEffect` 多一個值，`STYLE_NES` / `STYLE_NES_STRICT` 不允許它（或 check 時報告），**STRICT 保證**照舊成立：有用到它的畫面不會被當成可以 `stageToNes`。
  - `StageGl` 也要支援，或明確 fallback 到 `SoftwareRenderer`。
  - 預設不設定時 StageFrame 不變，render2d 的 golden 不變。

測試：

- 手算的小畫面：單欄位移、只套用 BG1、只套用 BG2、最左欄不套用、細部 scroll 保留、垂直位移取代整個 scroll、BG3 scroll 改變讀表位置、mode 4 的 bit 15。
- 一個慢的、逐 pixel 的參考實作寫在測試裡（照文件直接翻譯），和 renderer 對 random 狀態逐 pixel 比對。
- `render2d-snes` random-state 加 mode 2、4。
- 和 HDMA 一起：每行的 BG1 scroll 變化仍然只影響細部位移。

### P4：hi-res mode 5、6 和 pseudo hi-res（1.5 週）

硬體：

- **mode 5**：BG1 4bpp、BG2 2bpp；**mode 6**：只有 BG1 4bpp，加上 offset-per-tile（BG3 是位移表）。
- 畫面 512 pixel 寬。tile 在 hi-res 下永遠是 16 pixel 寬（8×8 設定時是 16×8，用 tile n 和 n + 1）。
- 每個 256 單位的 pixel 分成兩個半 pixel：偶數欄來自 sub screen，奇數欄來自 main screen。
- **pseudo hi-res**（SETINI bit 3）：任何 mode 都可以把 main / sub 交錯輸出成 512 寬。遊戲用它做「透明」效果（在電視上兩欄會糊在一起）。
- sprite、window、mosaic 的座標仍然是 256 單位。color math 在 hi-res 的細節（半 pixel 各自的運算元）照公開文件，列在風險。

`RasterOutput` 怎麼放 512 寬（這是最大的設計問題）：

- 做法：`new SnesConsole({ hires: true })`。frame 的寬度變成 `2 × width`（256 → 512；寬畫面 640 → 1280，剛好是 Stage 的上限 1280）。`RasterOutput.width` 就是 512，host 照常畫。
- hi-res console 裡用一般 mode（0–4、7）的行，每個 pixel 畫兩次。所以遊戲可以平常用 mode 1、開選單時用 HDMA（P1 的 `'mode'` target）把下半換成 mode 5 寫細字。測試：hi-res console 裡的 mode 1 畫面 = 一般 console 的畫面每欄複製一次。
- **pixel 比例**：512×224 的 pixel 不是正方形。在 core 的 `RasterOutput` 加一個**可選**欄位 `pixelAspect?: number`（寬 / 高，hi-res 是 0.5）。web 的 `CanvasOutput` / `fitCanvas` 有這個欄位就把 CSS 寬度乘上它。沒有這個欄位的 output 行為不變。這是 core 的 API 變更：要寫 CHANGELOG、跑 `npm run api`；只是新增可選欄位，不影響任何既有 output。
- 不採用的做法：維持 256 寬、把兩個半 pixel 平均。這看起來像電視，但細字會糊掉，hi-res 就沒意義了；而且平均是新的顏色，不再是 BGR555 的確切值。要「電視效果」可以在 host 端做，不影響狀態。
- `hires` 寫進 PPU snapshot（只在開啟時），restore 時和建構選項不符就丟錯，跟 `width` 一樣。

renderer：

- 輸出迴圈改成「每個 256 單位 pixel 輸出 1 或 2 個 pixel」，`emitMath` 拆成一般和 hi-res 兩個逐行函式（不在一般路徑的每個 pixel 加判斷）。
- mode 5/6 的 BG 逐行函式直接以 512 解析度取 tile（16 pixel 寬的 tile）。main 和 sub 的 compose 各自做 512 寬，然後交錯。
- line buffer 的大小從 `SNES_MAX_WIDTH`（640）變成 1280，只有 hi-res console 配置大的。

render2d：

- Stage 的大小是 frame 的大小（512×224）。一般 mode 的命令用 `stage.view` 的 X 放大兩倍（或在翻譯時把座標乘二）；需要驗證 tilemap 的 X 縮放是不是 render2d 已經支援，不支援就整個 hi-res 走逐行平面。
- mode 5/6 和 pseudo hi-res 走逐行平面（main、sub 交錯是 Stage 的 composite 做不到的）。
- 風格：新增 `STYLE_SNES_HIRES` = `STYLE_SNES` 的解析度改成 512×224 / 512×239（P5 後加 512×448 / 512×478），`colorsPerTile` 16（hi-res 最多 4bpp），`backgroundLayers` 2。`STYLE_SNES` / `STYLE_SNES_STRICT` 不改。

測試（新的 `tests/synthetic/snes-hires.test.mjs`）：

- mode 5：16 pixel 寬的 tile、main / sub 的奇偶欄、sprite 在 256 單位（一個 8 pixel sprite 佔 16 個輸出 pixel）、window 邊界在 256 單位。
- mode 6：offset-per-tile 套用在 hi-res 的欄（欄寬是 16 個輸出 pixel）。
- pseudo hi-res：mode 1 + sub screen 交錯。
- 一般 mode 在 hi-res console = 每欄複製；HDMA 從 mode 1 換到 mode 5。
- 寬畫面 640 + hi-res = 1280 寬。
- `pixelAspect`：`CanvasOutput` 的 CSS 寬度；沒有這個欄位時 web 測試不變。
- `render2d-snes` random-state：hi-res console 的 mode 1、5、6。

### P5：interlace（3–4 天）

硬體：

- SETINI bit 0（screen interlace）：每幀交替奇偶場，畫面變成 448 行（overscan 時 478）。在 mode 5/6，BG 每個場讀不同的行，垂直解析度真的變成兩倍；其他 mode 只是同一張畫面在兩個場各畫一次。
- SETINI bit 1（OBJ interlace）：sprite 每個場只畫一半的行，看起來高度減半。

做法：

- `new SnesConsole({ interlace: true })`：frame 高度變成 `2 × height`（224 → 448，最高 360 → 720，剛好是 Stage 的上限）。
- 每次 render 畫**兩個場合在一起**（weave）：輸出的第 2y + f 行是場 f 的第 y 行。結果是固定的一張圖，不依賴幀數奇偶，也不會在測試裡閃爍。
- `ppu.bgInterlace` / `ppu.objInterlace`（預設 `false`）是 register，可以開關；`interlace` 建構選項只決定輸出高度。一般 mode 在 interlace console 裡每行畫兩次（和 hi-res 每欄畫兩次對稱）。
- HDMA 的 `line` 仍然是場的行號（0..223），和硬體一樣。
- 不做「每幀只畫一個場」的閃爍模式（見待決定）。

render2d：mode 5/6 + interlace 走逐行平面；一般 mode 的命令把 Y 放大兩倍。`STYLE_SNES_HIRES` 加 512×448 / 512×478。

測試：mode 5 interlace 的 BG 奇偶行讀到不同的 tile 行；OBJ interlace 的 sprite 高度減半；一般 mode 在 interlace console = 每行複製；hi-res + interlace = 512×448。

---

### A 線：DSP 風格的音效（約 4 週，可和畫面線平行）

#### 方向

- **不模擬 SPC700**。遊戲（或工具）提供的是「每 tick 的 DSP register 寫入」或更高一層的音符序列；DSP 本身照公開文件用整數算。
- **遊戲狀態的真相仍然是 command model**：`VirtualSnesAudio` 的「哪首音樂、播到第幾幀、哪個效果音、佔用哪些 voice」。這部分已經在 snapshot 裡、已經是決定性的。
- **DSP 是 (歌曲資料, 幀位置) 的純函數**：同樣的輸入，在任何機器上算出逐位元相同的 PCM。所以它不需要進 console 的 snapshot：rewind、rollback、restore 之後，`AudioSync` 會用新的位置重新 `startMusic`，sink 從 checkpoint 算到那個位置。
- 預設不變：`ChipAudioSink` 照舊是預設；`VirtualSnesAudio` 的 API 和 snapshot 不改。DSP 是另一個 entry point `@rosie-engine/snes/dsp`，不用的遊戲不會打包它（`build:saltwind` 不變）。

#### A1：BRR、voice、pitch、ADSR / GAIN（1.5 週）

- `SnesDsp` 類別：8 個 voice、64 KiB ARAM（`Uint8Array`）、128 個 register 的欄位版本（跟 PPU 一樣用欄位和型別陣列，不用位址）。輸出 32 kHz、16 位元立體聲。
- **BRR**：9 byte 一塊（header：shift 4 bits、filter 2 bits、loop、end），16 個 sample，四種預測 filter，全部是整數加減和位移，照文件的截斷和飽和方式。sample directory（DIR）、loop 位址、end / loop 旗標（ENDX）。
- **pitch**：14 bits，0x1000 = 原速；4 tap 高斯內插，用 512 項的係數表。表是硬體常數：用一個離線腳本算出來，以 `src/content` 式的資料檔提交（sim 規則禁止在執行時用 `Math.exp`）。表的來源和授權見風險。
- **envelope**：ADSR（attack 4 bits、decay 3、sustain level 3、sustain rate 5）和 GAIN（直接值、線性增減、彎曲增加、指數衰減），11 位元的 envelope，32 種速率的計數週期表。
- key on / key off、voice 音量（左右、有號）、主音量。
- **每幀 sample 數**：32000 / 60.0988 ≈ 532.46，用整數累加器決定每幀 532 或 533 個，第 n 幀的數量只由 n 決定（`floor((n + 1)·K) − floor(n·K)` 的整數版本），所以從任何位置開始算都對得上。
- 測試（`tests/synthetic/snes-dsp.test.mjs`）：四種 filter 各一個手算的 BRR 塊；loop 和 end；pitch 0x1000 / 0x2000 / 0x0800 的 sample 步進；高斯表的每組四項加總；ADSR 每段的長度（以 sample 計）；GAIN 每種模式；10 秒輸出的 FNV hash 固定。

#### A2：noise、pitch modulation、echo 和 FIR（1 週）

- noise：15 位元 LFSR，32 種速率，取代 voice 的 sample。
- pitch modulation：voice n 的音高被 voice n − 1 的輸出調變。
- echo：延遲 EDL × 16 ms（每格 2 KiB ARAM，最多 240 ms、30 KiB），回授 EFB，8 tap FIR（有號 8 位元係數），每個 voice 的 EON，echo 音量。echo buffer **真的寫在 ARAM 裡**，所以 sample 和 echo 搶同一塊 64 KiB，這是 SNES 的限制，A4 的預算報告會檢查。FLG 的 echo 寫入關閉、mute、reset。
- 測試：單一脈衝經過 echo 的響應（延遲位置、FIR 係數套用、回授衰減）；FIR 飽和；echo buffer 蓋到 sample 時的行為和文件一致；noise 的週期。

#### A3：序列資料和 `AudioSink` 接法（1 週）

- **序列格式**（`SnesSong`，純資料，可以放在遊戲的 `src/content`）：tick 速率、樂器（BRR sample + ADSR + 預設音量）、每個 voice 的音符事件（音高、長度、音量、pan、echo 開關）、loop 點。`SnesSequencer` 把它翻成每 tick 的 DSP 寫入。這不是 SPC700 的 driver，只是資料格式。
- **效果音**：同樣的格式，播在 `SnesSfxRequest.voices` 指定的 voice 上；`mutedChannels` 讓音樂的那些 voice 靜音，和現在的語意一樣。
- **接 `AudioSync`**：`AudioSink` 介面不改。`startMusic(track, offsetSeconds)` 的秒數是 `position / fps` 算出來的，sink 換回幀位置（四捨五入就是確切值），再換成 sample 位置。
- **seek**：從頭算到位置太慢（3 分鐘 × 32 kHz）。sink 每隔幾秒存一份 DSP 狀態（ARAM + register + voice 狀態，約 70 KB）當 checkpoint，只在 host 記憶體，不進遊戲狀態。
- **host 端**：`packages/web` 只能依賴 core，所以 web 加一個通用的 `PcmStreamSink`，吃一個結構型別的 `PcmSource`（`seekMusic`、`startSfx`、`render(left, right, count)`），用 Web Audio 分段排程播放。`@rosie-engine/snes/dsp` 提供 `SnesDspSource` 實作這個形狀。web 不 import snes，分層規則不變。
- 測試：從 checkpoint seek 的輸出 = 從頭算到同一位置的輸出（逐 sample）；`mutedChannels` 讓指定 voice 歸零；兩次執行、Node 和瀏覽器（可以時）的 PCM hash 相同；`AudioSync` 在 restore 之後讓 sink 從正確位置重播。

#### A4：工具（3 天）

- `encodeBrr(pcm: Int16Array, o?: { loopStart?: number }): Uint8Array`：整數的 BRR 編碼器，每塊試四種 filter 和 shift 取誤差最小的，結果是決定性的（同輸入同輸出）。
- WAV → BRR 的命令（和 `rosie-pack` 同一類的 build 工具），可以降取樣。
- ARAM 預算報告：sample + directory + echo buffer 是否放得進 64 KiB，超過時列出各自佔多少。這是 `PLAN-limits.md` 硬體檢查模式在音效上的對應。
- 測試：編碼再解碼的誤差在預期內；loop 點對齊 16 sample；預算報告的數字。

#### A 線不做的

- `.spc` 檔播放（需要 SPC700）。
- DSP 的狀態放進 console snapshot、做到 sample 精準的 rollback。決定性已經由「純函數 + command model」保證，放進 snapshot 只會讓每幀 snapshot 多 70 KB。
- 和 PS1 的 SPU 共用 DSP 核心。兩者的 ADPCM 格式和 envelope 不同；可以共用的只有 host 端的 `PcmStreamSink`。

---

## render2d 和風格規則對照

| 項目               | `SnesStage` 的翻譯                                    | 需要 render2d 新功能？                | 風格 preset                     |
| ------------------ | ----------------------------------------------------- | ------------------------------------- | ------------------------------- |
| direct color       | Mode 7：固定 palette；mode 3/4：依 palette bit 拆命令 | 否                                    | 不變                            |
| EXTBG              | 第二個 affine tilemap，H / L 兩組 tileset             | 否                                    | 不變                            |
| HDMA 換 mode       | 依行段 clip，每段自己的 depth 和 tilemap              | 否                                    | 不變                            |
| sprite 旗標        | `SnesStageDraw.spriteFlags`                           | 否                                    | `spritesPerLine` 本來就有       |
| offset-per-tile    | 先走逐行平面                                          | 選做：`columnScroll`（STRICT 不允許） | 不變                            |
| hi-res 5/6、pseudo | 逐行平面；一般 mode 的命令 X 放大兩倍                 | 可能（tilemap 的 X 縮放，P4 先確認）  | 新增 `STYLE_SNES_HIRES`         |
| interlace          | 逐行平面；一般 mode 的命令 Y 放大兩倍                 | 可能（同上）                          | `STYLE_SNES_HIRES` 加 448 / 478 |

每一期都要把新狀態加進 `render2d-snes.test.mjs` 的 random-state 測試，並確認 `stage-to-nes.test.mjs`（STRICT 保證）不受影響。

## 測試和驗收的共通條件

- 新的 synthetic 測試只用合成資料（`tests/synthetic` 的規則）。
- 「預設不變」的測試：一份改之前存下的預設 PPU / console snapshot JSON fixture，每一期都要逐字相同；預設 render 的 FNV hash 也存一份。
- golden tapes（四個遊戲）在每一期都不重錄。如果某一期需要重錄，表示預設行為被改到了，要回頭修。
- coverage 維持 lines 95、branches 90、functions 90。
- 每個新檔有 header 註解；函式 60 行以內（上限 100），檔案 500 行以內（上限 800）。

## 風險

- **文件和實機的差異**：hi-res 的 color math、offset-per-tile 的欄位對齊、time-over 的丟棄順序、BRR 的截斷和高斯表，都只能照公開文件。沒有 oracle，測試只能鎖住我們的讀法。對策：每個有疑問的細節在程式註解寫出依據，在這份計劃的待決定裡列出來；有把握的才做成預設的硬體行為，沒把握的做成選項。
- **高斯表等硬體常數**：512 項的係數是從實機量出來的數字。要確認以資料形式放進 repo 沒有授權問題；否則用離線腳本以數學式產生近似表（標記為「近似」），或提供線性內插作為替代。
- **hi-res 對 host 和 render2d 的牽動**：`pixelAspect` 是 core 的公開 API，web host 的縮放、`DebugOverlay`、`scripts/demo-media.mjs` 都要跟著看。對策：P4 開始前先做一個小 spike，確認 render2d 能不能 X 縮放 tilemap、web 的 CSS 縮放是否乾淨。
- **效能**：hi-res + 寬畫面是 1280×224 的逐 pixel 工作量，約為 256×224 的五倍；逐行平面在 render2d 每幀重算。對策：每期量測 `optimization.test.mjs`，hi-res 的 line buffer 只在 hi-res console 配置。
- **型別放寬（`BgMode`）**會讓用 `Record<BgMode, …>` 的遊戲編譯失敗。對策：P1 / P3 合併前跑三個遊戲的 build，CHANGELOG 寫明。
- **DSP 在瀏覽器的即時性**：整數 DSP 每秒 32000 × 8 voice，JS 應該跑得動，但 Web Audio 的排程在主執行緒上可能卡頓。對策：A3 先用分段 `AudioBufferSourceNode`，有問題再換 AudioWorklet（需要另一個模組檔，bundle 設定要改）。
- **範圍膨脹**：每一期都有「順便做更準」的誘惑（例如 Mode 7 的邊界 bug、DMA 時序）。對策：只做這份列出的項目，其他記進待決定。

## 待決定

- `pixelAspect` 放在 core 的 `RasterOutput`，還是只放在 `SnesConsole`、由 web host 用 duck typing 讀？前者比較乾淨，但是 core 的 API 變更。
- `hires` / `interlace` 一定要是建構選項，還是允許執行中切換（輸出大小會變）？建議建構選項，因為 `RasterOutput` 的大小一直是固定的。
- interlace 要不要提供「每幀只畫一個場」的模式（看起來會閃，比較像實機）？建議不要，或只當 host 端效果。
- offset-per-tile 在 render2d 要不要做原生的 `columnScroll`，還是一直走逐行平面？取決於有沒有遊戲真的要在 render2d 用它。
- time-over 的硬體丟棄順序要不要在某個 preset（例如未來的 `limits: 'strict'`）裡變成預設？
- DSP 的序列格式要自訂，還是採用某種現成 tracker 格式的子集（例如只讀 note / instrument / volume 欄）？後者有工具可用，但要確認格式的授權和複雜度。
- A 線要不要先在 saltwind-saga 試用（新的 host 選項，不改 golden）？建議 A3 完成後做一個小 demo，再決定是否換掉 `ChipAudioSink`。
