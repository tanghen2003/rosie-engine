# 計劃：把 poly 補成一台 32-bit 時代的 virtual console

狀態（2026-12-13）：

- F1 完成（分支 `poly/f1-hardware-check`）：`HardwareCheck`、`PolyLimits`、`POLY_LIMITS_STRICT` / `POLY_LIMITS_LOOSE`。四個 demo 在 strict 下的量測（`node scripts/poly-hardware-report.mjs`）：Harbor Night 最多 505 個 primitive、填充 47 萬，沒有違規；Lantern Duel 最多 1,216 個，用了霧的 `mix`；Cinder Tide 填充最多 74 萬（16 幀超過預算；它 320 寬的背景 sprite 會在貼圖裡繞回，跟硬體 8 位元的 u 一樣，不算違規）；Moonlit Gallery 最多 6,001 個（展示用的壓力場景），各種違規都有，正好是它要展示的東西。預算維持每幀 3,000 個三角形當量、56 萬加權填充（待決事項 6 照此定案）。
- F2 完成（分支 `poly/f2-strict`）：`enforce` 模式（primitives、polygonSize、screenRange）、`POLY_LIMITS_HARDWARE`（strict 加上硬體本來的大小和座標行為）、`quadSplit: 'hardware'`。`POLY_LIMITS_STRICT` 維持全部 `check`；enforce 需要 `HardwareCheck` 在那一幀開著，跟 render2d 的 style 一樣。
- F3 完成（分支 `poly/f3-vram`）：`VramLayout`、`packVram`（放在 `VramLayout.ts`，不放 `PolyImport`：它不需要解碼圖片，執行期和 build 時都能用）、`PolyTexture.vram`、硬體檢查的 `vram` 規則。四個 demo 的貼圖都放得進 VRAM。審查後補上：自帶 `vram` 位置的貼圖照它的位置檢查（跨頁、重疊）；`double` 沒寫時，256 行以內雙緩衝、交錯掃描的高解析度單緩衝；檢查的快取以 texel 陣列、色表和位置為 key，不看貼圖物件；`PixelFont` 的字形表算進 VRAM。
- F4 的決策關卡在 F3 之後量過，**及格**：直接路徑 3.5–5.7 ms，指令清單加解碼快取 3.6–5.7 ms，慢 0.3–3.9%（關卡 15%），像素相同，每幀 1,080 個 primitive；64×64 區塊 copy-on-write，每幀換 CLUT 時 snapshot 8 KiB、不到 0.01 ms（關卡 1 ms、64 KiB）。把畫好的 320×240 畫面也存進去會變成 200 KiB、0.09 ms，所以畫面區域預設不進 snapshot，只有保留畫面的遊戲才存。F4 照優先順序在 F5、F6 之後做。
- F5 完成（分支 `poly/f5-2d`）：`polyline`、`quad2d`、`rect` 的 `semi`、`fill`、`TileLayer2d`、`renderer.drawAt`（計劃裡的 `ot2d`，改名讓用途更清楚）。
- F6 完成 command model 和 mixer（分支 `poly/f6-audio`）：`@rosie-engine/poly/audio` 的 `VirtualSpu`、`BlockAdpcm`（五組濾波器）、`envelopeAt`（ADSR 是時間的純函式，不存階段和值，所以 restore 和跳轉不必重建）、`SpuReverb`、`SpuMixer`（內插先做最近樣本和線性，4 點內插留到需要時）、`scripts/poly-adpcm.mjs`。音效記憶體滿了 `load` 直接丟錯（跟硬體一樣放不下），不另做 `soundRam` 報告規則。PCM 路徑（core 的 `PcmSink`、web 的 `PcmAudioSink`）要改 core 和 web，等 API 定案後另外補。
- F4 完成（分支 `poly/f4-console`）：`@rosie-engine/poly/console` 的 `VirtualGpu`、`GpuVram`、`GpuTextures`（解碼快取）、`GpuMask`、`PolyConsole`、`vramPicture`。跟計劃不同的地方：沒有另外記錄 `GpuCommandList`，`begin()` 直接回傳代表 draw area 的 `Framebuffer15`，畫圖還是那些函式，`end()` 時寫回 VRAM；present 本來就不能回頭讀，記錄一份指令再執行看不出差別，還要多複製每個頂點。貼圖和遮罩透過 `Framebuffer15.gpu` 的 hook（直接路徑是 null，像素不變），所以 `PolyRenderer` 不必拆出 `PolyEmit.ts`。mask bit 用「先標記、下一個 primitive 再結算」的方式，不改 span 迴圈；只有用到 mask 時才有成本。Moonlit Gallery 整趟 bot 走 console 路徑，畫面 hash 跟 `expected.json` 一樣。
- F7 完成（分支 `poly/f7-showcase`）：Harbor Night 的硬體面板（strict 報告、每幀 primitive 和加權填充、VRAM 檢視、quad 對角線 / 近平面 / 霧 / dither 開關，只改畫面的 `view`，不進 tape）和音效卡（`VirtualSpu` + `SpuMixer` 經 Web Audio 播放，不靠 core 的 `PcmSink`：demo 的 host 自己排 AudioBuffer）；README 的「poly 模擬了什麼／沒模擬什麼」表；`docs/media/harbor-night-vram.png`。跨瀏覽器：測試曲的 hash 在 Node 和 Chromium（內建瀏覽器）都是 `d620b517`；Firefox、Safari 這台機器上沒辦法自動開，還沒比對，留給人工。
- F8 完成（分支 `poly/f8-divide`）：`RendererOptions.divide: 'exact' | 'table'`、`divideTable`。倒數表不抄硬體資料，用公式在載入時算出 257 項，查表後用牛頓法修正兩次；跟精確值最多差 2 個單位（1.16），比焦距一半還近時飽和在 `DIVIDE_MAX`（略小於 2.0）。預設 `'exact'`，所有畫面不變；Harbor Night 面板多一個開關。
- F6 的 PCM 路徑完成（分支 `poly/f9-pcm`，依賴共用的 `core/pcm-source-pixel-aspect`）：用 core 的 `PcmSource` 和 web `PcmStreamSink`，沒有另加 `PcmSink`。`SpuPcmSource` 拿遊戲的 `VirtualSpu` 做一份播放用的複本（不進 state、不進 snapshot），複本自己數幀。遊戲的 SPU 一有變動（`VirtualSpu.changes`），複本就重取狀態，並把每個 voice 平移到正要混的那一幀：sink 會先算好約六幀，所以這時按下的音符從頭完整播出，按住的聲音繼續，reverb 也不會中斷。seek（AudioSync 每次換音樂、restore、sink 修正漂移）只重新平移 voice，保留 reverb 的殘響。Harbor Night 的音效卡改走 `PcmStreamSink` 和 `AudioSync`。

相關計劃：

- `PLAN-poly-3d.md`：原本的 3D 計劃。Phase 1（VirtualGpu）和 Phase 5（VirtualSpu）一直沒做，這份計劃重新規劃這兩項。
- `PLAN-poly-effects.md`：P1–P7 已完成，當時的結論是「VirtualGpu 不做」。這份計劃重新檢討這個決定（見〈VirtualGpu 要不要做〉）。
- `PLAN-limits.md`：NES / SNES 的可選硬體限制和「硬體檢查」。這份計劃的限制名稱、模式和報告格式跟它一致。
- `spikes/poly-phase0/RESULTS.md`（已移除，見 commit `e532eda`）：效能與決定性的基準。

## 背景：現在做到哪裡

一次保真度檢查的結論：poly 已經抓到 32-bit 時代 3D 的「樣子」，但還不是一台「主機」。

已經有的（畫面特徵）：

- 4.12 整數幾何，角度 4096 一圈（跟當時的幾何協處理器一樣）；頂點投影到整數像素，所以會抖動。
- affine 貼圖（大斜面上貼圖會游動）；ordering table，沒有 depth buffer（排序穿插）。
- 15-bit 畫面，4×4 ordered dither；4bpp / 8bpp CLUT 貼圖和 15-bit 直接色貼圖，texel 0 透明、bit 15 半透明；texture window。
- 四種混色（B/2+F/2、B+F、B−F、B+F/4）；depth cue 霧；環境光加最多 3 盞平行光，每面或每頂點光照。
- 2D：`sprite`、`transformSprite`、`line`、`fb.rect`、`fb.dim`、`PixelFont`、`VectorFont`；`Billboard`、`RenderTarget`、`AnimationClip`、`PolyImport`。

還沒有的（主機本身）：

| 缺口                     | 現況                                                                                                                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| virtual console          | 沒有 1024×512 VRAM、texture page、CLUT 位置、mask bit、draw / display area、GPU 指令。`PolyScreen` 只是一張 `Framebuffer15` |
| render state 的 snapshot | 沒有。presenter 每幀重畫，所以平常不需要；但 `background: null` 保留上一幀、`RenderTarget` 的內容都不在任何 snapshot 裡     |
| 多邊形與填充量的預算     | 只有計數（`faces`、`drawn`、`fb.triangles`、`fb.filled`），沒有上限、也沒有報告                                             |
| 超出硬體的擴充           | 近平面 `'clip'`、霧的 `'mix'`（`texture-fog` 模式）、任意的畫面大小。都沒有標示                                             |
| 2D                       | 沒有 line strip、2D 的 flat / gouraud 四邊形、tile 背景、2D primitive 進 ordering table、VRAM 複製                          |
| 音效                     | 完全沒有。沒有 SPU 風格的 voice、ADPCM 類 sample、ADSR、reverb                                                              |

粗估整體保真度約 50–60%：畫面那一半做得不錯，主機那一半（記憶體、預算、音效）幾乎是零。

## 目標與非目標

**目標**

- 把 poly 補成一台「32-bit 時代的 virtual console」：有 VRAM 和 GPU 指令的 console 輸出可以選用、有預算和硬體檢查、有 SPU 風格的音效，2D 功能跟當時的 GPU 對齊。
- 跟 NES / SNES 一樣：重現的是**規則和限制**，不是模擬 CPU 或 BIOS。
- 所有新東西都是 opt-in：**不設定就等於現在**。四個 demo（Harbor Night、Lantern Duel、Cinder Tide、Moonlit Gallery）的 `expected.json`（state hash 和畫面 hash）、poly 測試的畫面 hash 都不變。
- 維持 ROSIE 的承諾：整數運算、每台機器像素相同、tape replay、snapshot、golden 測試。

**非目標（明確不做）**

- 模擬 MIPS CPU、BIOS、核心函式庫或任何系統呼叫。
- 光碟：光碟格式、檔案系統、CD-XA 串流、CD 音軌、讀取時間。
- MDEC / FMV 解碼和 24-bit 顯示模式（只有影片用得到）。
- 記憶卡格式、多人連線線材、multitap。
- 128-bit profile（`PLAN-poly-3d.md` 的 Phase 7）：不在這份計劃裡。
- 逐週期的 GPU / SPU 時序。預算是「量級」，不是週期精準的模擬（見〈硬體數字從哪裡來〉）。
- 讀寫任何原廠格式（貼圖、模型、音效、序列的原廠檔案格式）。資料格式都是 ROSIE 自己的，只是「類似」當時的做法。
- 對外名稱不使用任何廠商商標，一律稱「32-bit era」。

## 硬體數字從哪裡來

沒有實機可以比對，所以：

- 規則性的事實（VRAM 1024×512×16-bit、texture page 256×256、CLUT 16 / 256 色、四種混色公式、texel ×顏色 /128、4×4 dither、24 個 voice、512 KB 音效記憶體、ADPCM 的區塊格式、quad 拆成兩個三角形的方式）照公開的技術文件做，寫成精確的單元測試。
- 量級性的數字（每幀多邊形數、填充率）只取公開規格的量級，寫成 preset 的預設值，遊戲可以改。文件註明「這是預算，不是實測」。
- 「像不像」最後靠眼睛：每一期在 `docs/media/` 放對照圖，說明預期看到什麼現象（貼圖游動、排序穿插、dither 紋路、半透明疊加）。

## 測試怎麼鎖住行為

沒有硬體當參考，測試鎖住的是「poly 自己的結果」和「兩條路徑一致」：

1. **公式的精確數值**：混色、調變、dither、ADPCM 解碼、ADSR 的每一步都用手算的數字斷言（跟現在 `poly-effects.test.mjs` 的做法一樣）。
2. **兩條路徑像素一致**：直接畫進 `Framebuffer15`（現在的路徑）和「產生 GPU 指令 → VirtualGpu 執行」畫出完全相同的像素。用隨機狀態測試（跟 `render2d-nes` / `render2d-snes` 一樣），這是 poly 版的「keep the old renderers」：直接路徑是參考。
3. **STRICT 保證**：一幀在 `POLY_LIMITS_STRICT` 下沒有任何報告，就一定能轉成 GPU 指令、放得進 VRAM，畫出來的像素跟直接路徑相同（對應 `stage-to-nes.test.mjs`）。
4. **畫面 hash**：每一期至少一個合成場景的 hash；demo 的 `expected.json` 只在刻意改變時重錄。
5. **snapshot 往返**：跑到一半 snapshot、restore，之後的畫面 hash 和音效 PCM hash 都跟沒中斷的那次相同。
6. **音效 hash**：整數 mixer 每幀輸出固定的樣本數，對樣本做 hash chain，跟畫面 hash 一樣進 golden。
7. **跨引擎**：Node 和 Chromium 比對 hash；Phase 0 欠的 Firefox、Safari 比對在 F7 補上。

## VirtualGpu 要不要做

`PLAN-poly-effects.md` 決定「先不做，等有遊戲真的需要 VRAM 的行為」。現在重新檢討。

**做的好處**

- 「主機」才完整：VRAM 預算、texture page、CLUT 位置是當時開發的核心限制，也是 NES / SNES console 都有的層次（`VirtualPpu`、`VirtualSnesPpu`）。
- 可以 snapshot：GPU 暫存器和 VRAM 進 console 的 snapshot，`background: null` 的拖影、render target、CLUT 動畫在 rewind / rollback 後都正確。
- 當時的技巧可以做：CLUT 換色動畫（水、火、警示燈）、mask bit（一次性的遮罩）、VRAM 複製（畫面轉場、分割）、display area 切換（雙緩衝、30 fps）、framebuffer 回授（殘影）。
- 硬體檢查有一份確定的「指令清單」可以算：每幀多少個 primitive、哪一種、填了多少像素。
- 對作品集有說服力：VRAM 檢視器（像 `PpuDebugViews` 那樣把 1024×512 畫出來）很直觀。

**做的壞處**

- 工作量最大（3–4 週），而且有一條新的熱路徑要維持效能。
- 1 MB 的 VRAM snapshot 太重，一定要做 copy-on-write 的區塊。
- 4bpp 貼圖在 VRAM 裡是 4 個 texel 一個 halfword，直接在 VRAM 上查表會讓 span 迴圈變慢，需要「解碼後的快取」並在寫入時失效。
- API 變兩層：three.js 式的 `Scene` 很好用，GPU 指令比較低階。

**建議：做，但分兩步，而且是 opt-in 的第二條路徑。**

1. 先做 `VramLayout`（F3）：只是配置表和預算，沒有像素記憶體。它能回答「放不放得下」，成本低，`Framebuffer15` 路徑不用改。
2. 再做 `VirtualGpu` + `PolyConsole`（F4），放在新的 entry point `@rosie-engine/poly/console`，不用的遊戲不會打包進去。`PolyRenderer` 加一個「輸出成 GPU 指令」的目標，直接畫進 `Framebuffer15` 的路徑保留為預設和參考。
3. F4 開始前有一個決策關卡：F3 做完後，量測「解碼快取」版的 span 迴圈（目標：比直接路徑慢不超過 15%）和 copy-on-write snapshot（目標：典型一幀 < 1 ms、< 64 KB）。不及格就停在 F3，console 只做配置和報告。

## 分期

| 期  | 內容                                                           | 粗估   | 依賴   | 優先 |
| --- | -------------------------------------------------------------- | ------ | ------ | ---- |
| F1  | 硬體檢查報告（只報告，不改行為）                               | 3–4 天 | —      | 1    |
| F2  | 可選的硬體行為和 `POLY_LIMITS_STRICT`                          | 4–5 天 | F1     | 2    |
| F3  | `VramLayout`：VRAM 配置、texture page、CLUT 位置、預算         | 1 週   | F1     | 3    |
| F4  | `VirtualGpu` + `PolyConsole`：VRAM、GPU 指令、snapshot         | 3–4 週 | F2、F3 | 6    |
| F5  | 2D 補齊：line strip、2D 四邊形、tile 背景、2D 進 OT            | 1 週   | F1     | 4    |
| F6  | SPU 風格音效：voice、ADPCM 類 sample、ADSR、reverb、整數 mixer | 2–3 週 | —      | 5    |
| F7  | 展示：硬體面板、VRAM 檢視、跨瀏覽器 hash、README 表            | 1 週   | F1–F6  | 7    |
| F8  | （可選）幾何協處理器的細節：除法近似、座標飽和                 | 3–4 天 | F2     | 8    |

合計約 10–12 週。F5、F6 跟主線（F1 → F2 → F3 → F4）沒有依賴，可以平行做。

### 優先順序的理由

1. **F1 硬體檢查**最先：不改任何像素，成本最低，一做完就能看到四個 demo 離硬體多遠，之後每一期都在它上面加規則。`PLAN-limits.md` 也是同樣的順序（原則 4）。
2. **F2 strict 行為**：小、只依賴 F1，做完 poly 就有跟 NES / SNES 同等的「正統模式」。
3. **F3 VRAM 配置**：補上最大的主機限制（VRAM 預算）而不碰熱迴圈，也是 F4 的決策關卡。
4. **F5 2D**：便宜、demo 用得到（HUD、地圖、選單），排在 F4 前面是因為它不需要 VRAM 就有價值。
5. **F6 音效**：整個子系統從零開始，保真度提升最多；但規模大、要動 web 端，跟畫面無關，所以排在畫面的便宜項目之後，可以另一個人平行做。
6. **F4 VirtualGpu**：最貴、風險最高，要等 F2、F3 證明需要什麼、量過效能再做。
7. **F7 展示**：把成果包裝起來；要等功能齊。
8. **F8**：只差在少數像素，沒有實機比對，收益最低。

### F1：硬體檢查報告（3–4 天）

**改什麼**

- 新模組 `PolyLimits.ts`：限制的型別、preset、`PolyViolation`。
- 新模組 `HardwareCheck.ts`：收集一幀的計數，`end()` 時跟限制比對，產生報告。
- `Framebuffer15` 加一個可選的 `meter`（預設 `null`）。`triangle`、`sprite`、`line`、`rect`、`dim`、`VectorFont.draw` 在有 meter 時記錄 primitive 種類和填充量。**按每個 primitive 或每段 span 記，不按像素記**；沒有 meter 時只多一個 `if`。
- `PolyRenderer` 在用到擴充時記錄（`clip` 裁切、`texture-fog`、超過 1023×511 的面、超出 ±1024 的螢幕座標）。

**API 形狀**

```ts
type LimitMode = 'check' | 'enforce'; // 跟 render2d 的 RuleMode 同名同義
type PolyLimits = {
  resolution?: { mode: 'check'; sizes: readonly [number, number][] };
  primitives?: { mode: LimitMode; limit: number }; // 每幀，以「三角形當量」計
  fill?: { mode: 'check'; limit: number; weights?: FillWeights }; // 每幀像素，按模式加權
  polygonSize?: { mode: LimitMode; width: number; height: number }; // 1023×511
  screenRange?: { mode: LimitMode; min: number; max: number }; // -1024..1023
  textureSize?: { mode: 'check'; max: number }; // 256，且 uv 在 0..255
  vram?: { mode: 'check'; bytes: number }; // F3 之後才有內容
  extensions?: { mode: 'check' }; // near clip、fog mix、任意畫面大小
};
type PolyViolation = {
  rule: keyof PolyLimits;
  count: number;
  message: string;
  x?: number;
  y?: number;
};

const check = new HardwareCheck(POLY_LIMITS_STRICT);
check.begin(screen.fb);
renderer.render(scene, camera, screen.fb);
sprite(screen.fb, hud, 8, 8);
const report: PolyViolation[] = check.end(); // 一條規則一筆，跟 StyleChecker 一樣
```

- 報告的形狀跟 render2d 的 `StyleViolation` 相同（`rule`、`count`、`message`、`x`、`y`），讓 debug overlay 可以共用。poly 不能 import render2d，所以先各自定義，〈待決事項〉討論要不要搬到 core。
- 「三角形當量」：一個三角形 1、一個 quad 2（硬體拆成兩個）、一個 sprite 或 rect 1、一條線 1。加權填充：不透明 1、半透明 2（要讀回背景）、有貼圖再加權。預設權重寫在 preset，可以改。

**預設不變**：沒有 `meter` 就不記錄；F1 只報告，不改任何像素。demo 和測試的 hash 不動。

**測試**（`tests/synthetic/poly-limits.test.mjs`）：每條規則一個剛好在上限、一個超過的場景，斷言 `count` 和 `message`；有 meter 和沒有 meter 的畫面 hash 相同；四個 demo 各跑幾幀，把報告印在測試輸出（不斷言，當作基準）。

**效能**：bench 裡比較有、沒有 meter，Harbor Night 一幀的差距要在 3% 以內。

### F2：可選的硬體行為和 strict 預設（4–5 天）

F1 的 `enforce` 模式，以及幾個會改變像素、所以只能 opt-in 的硬體行為。

| 項目                | 硬體                                          | 現在                  | opt-in 之後                                       |
| ------------------- | --------------------------------------------- | --------------------- | ------------------------------------------------- |
| 太大的多邊形        | 寬超過 1023 或高超過 511 的不畫               | 照畫                  | `polygonSize: { mode: 'enforce' }` 丟掉，計入報告 |
| 螢幕座標範圍        | 幾何協處理器把座標飽和在 -1024..1023          | 不限                  | `screenRange: { mode: 'enforce' }` 夾到範圍內     |
| quad 的對角線       | 四個頂點 v0..v3 拆成 (v0,v1,v2) 和 (v1,v2,v3) | fan：(0,1,2)、(0,2,3) | `RendererOptions.quadSplit: 'hardware'`           |
| 每幀 primitive 上限 | 超過會掉幀（遊戲變慢）                        | 不限                  | `primitives: { mode: 'enforce' }` 從最近的開始丟  |

- quad 的對角線會改變貼圖游動的方向，是很有「味道」的細節。`Geometry` 的面是「沿著邊繞一圈」的順序，所以 `'hardware'` 等於換用另一條對角線 (1,3)。預設維持 `'fan'`，因為改預設會改掉所有 demo 的畫面。
- 每幀上限的 `enforce`：真正的硬體不會丟 primitive，而是這幀畫不完、遊戲變慢。但 `present` 不能影響遊戲狀態，所以 poly 只能「丟掉」或「報告」。要模擬變慢，遊戲在 `step` 用 core 的 `CycleBudget` 和 `estimateWorkload`，以 sim 端的物件數估算；文件寫明這個分工。丟的順序：ordering table 最後畫的（最近的）先丟，跟「畫不完」的樣子最像。
- `POLY_LIMITS_STRICT`：所有規則，形狀和數量用硬體值，`extensions` 開啟。`POLY_LIMITS_LOOSE`：只報告預算，不報告擴充。沒有 preset 就是現在的行為。

**現有擴充怎麼處理（都保留，strict 只標示）**

| 擴充                          | 保留？ | strict 下                                                                                                |
| ----------------------------- | ------ | -------------------------------------------------------------------------------------------------------- |
| 近平面 `'clip'`               | 保留   | 報告 `extensions`（「近平面裁切」）。`'subdivide'` 是當時的做法，不報告，但切出來的面計入 primitive 預算 |
| 霧 `'mix'`（`texture-fog`）   | 保留   | 報告 `extensions`。硬體的 depth cue 只能把貼圖調暗；要相同效果得畫第二次（加法疊霧色），之後可以做成選項 |
| 任意畫面大小                  | 保留   | 報告 `resolution`，除非是當時的顯示模式（寬 256 / 320 / 368 / 512 / 640，高 240 / 480）                  |
| `transformSprite`             | 保留   | 不算擴充（硬體用兩個貼圖三角形畫），計為 2 個 primitive                                                  |
| `VectorFont`                  | 保留   | 不算擴充（當時是先畫進貼圖再貼），每個字計為 1 個 sprite                                                 |
| 超過 256 的貼圖、uv 超過 255  | 保留   | 報告 `textureSize`                                                                                       |
| `background: null` 保留上一幀 | 保留   | 直接路徑沒有 snapshot：報告「依賴上一幀的畫面」（rewind 後會錯），用 `PolyConsole` 才不報告              |

**測試**：每種 enforce 行為的像素；`quadSplit: 'hardware'` 在棋盤貼圖上的游動方向跟 fan 相反（數像素）；strict 下四個 demo 的報告是固定的清單（之後只能變少）。

### F3：VRAM 配置（1 週）

**改什麼**

- 新模組 `VramLayout.ts`：一張 1024×512（以 16-bit 為單位）的配置表，沒有像素記憶體。
  - 放 framebuffer（一或兩塊 display area）、貼圖、CLUT。
  - texture page 的規則：page 是 64×256 個單位的格子（x 是 64 的倍數，y 是 0 或 256）；一張貼圖不能跨 page；4bpp 每個單位 4 個 texel、8bpp 2 個、15-bit 1 個。
  - CLUT：x 是 16 的倍數，16 色佔 16 個單位、256 色佔 256 個單位。
- `PolyTexture` 加可選的 `vram?: { x, y, clutX, clutY }`。沒有的貼圖照舊。
- `PolyImport` 加一個 build 時的打包器：把一組貼圖和 CLUT 塞進 VRAM，放不下就丟出錯誤（跟真的開發一樣），輸出配置和用量報告。
- F1 的 `vram` 規則有內容了：這幀用到的貼圖加上 framebuffer 放不放得下、有沒有跨 page。

**API 形狀**

```ts
const vram = new VramLayout();
vram.framebuffers(320, 240, { double: true }); // 佔 (0,0) 和 (0,240)
const crate = vram.place(crateTexture); // 回傳帶 vram 位置的同一張貼圖
vram.report(); // { used, free, pages: [...], problems: [...] }
vram.picture(); // 1024×512 的 RGBA，顯示每一塊放了什麼（debug 用）
```

**預設不變**：直接路徑不看 `vram` 欄位，像素和 hash 不變。

**測試**（`poly-vram.test.mjs`）：page 邊界、CLUT 對齊、放不下的錯誤訊息、打包結果固定（同樣的輸入同樣的位置）、`picture()` 的 hash。

### F4：VirtualGpu 和 PolyConsole（3–4 週，有決策關卡）

**改什麼**

- 新的 entry point `@rosie-engine/poly/console`（`package.json` 的 `exports`、`clean-source.test.mjs` 的 `entries`、`api-report.mjs` 的 `ENTRIES`）。
- `VirtualGpu`：`Uint16Array(1024 * 512)` 的 VRAM 和 GPU 暫存器：
  - draw area（裁切矩形）、draw offset、display area（顯示哪一塊）、目前的 texture page 和半透明模式、texture window、dither 開關、mask 設定（畫的時候設 mask bit、畫之前檢查 mask bit）。
  - 指令（ROSIE 自己的格式，不是原廠的位元格式）：`polygon`（3 或 4 頂點，flat / gouraud / 貼圖 / 貼圖調色，可半透明）、`rect`（sprite，任意大小或 1×1、8×8、16×16）、`line` / `polyline`、`fill`（不受裁切和 mask 影響，跟硬體一樣）、`copy`（VRAM 到 VRAM）、`upload`（寫入 VRAM）、暫存器設定。
- `GpuCommandList`：一幀的指令陣列；`PolyRenderer.render(scene, camera, target)` 的 target 可以是 `Framebuffer15` 或 `GpuCommandList`。ordering table 的順序原樣保留。
- `PolyConsole implements RasterOutput, SnapshottableOutput`：持有 `VirtualGpu`（之後加 F6 的 `VirtualSpu`）。`render()` 把 display area 轉成 RGBA。
- span 迴圈共用：VRAM 裡的貼圖透過「解碼快取」變成現在的 `PolyTexture` 形狀（每 texel 一個 byte 或 halfword），寫入那塊 VRAM 時快取失效。熱迴圈不改。mask bit 用另一組 span 函式，在每個三角形決定一次，不在像素迴圈裡判斷。
- Snapshot：VRAM 分成 128 塊 64×64，copy-on-write，snapshot 只複製改過的塊、其餘共用。`SnapshotVersion` 從 1 開始；暫存器和放寬的限制（照 `PLAN-limits.md` 原則 2，只有非預設值才寫）一起存。
- debug：`vramPicture(gpu)`，把 1024×512 VRAM 畫成 RGBA（4bpp / 8bpp 區塊用灰階顯示索引）。

**API 形狀**

```ts
import { PolyConsole } from '@rosie-engine/poly/console';
const console = new PolyConsole({ width: 320, height: 240, double: true });
console.gpu.upload(vram.place(crateTexture)); // 遊戲開始時一次
// present：
const list = console.begin(); // 切換 draw / display area、清掉指令
renderer.render(scene, camera, list);
list.sprite(hud, 8, 8);
list.setClut(waterClut, frame % 8); // CLUT 換色動畫
console.end(); // 執行指令、記錄 meter
```

**預設不變**：不 import `poly/console` 的遊戲完全不受影響，bundle 也不變大。`PolyScreen` 和直接路徑照舊。

**決策關卡**（F4 開始的第一週）：解碼快取的 span 迴圈比直接路徑慢不超過 15%；典型一幀的 snapshot < 1 ms、< 64 KB。不及格就停，把 F3 加上 snapshot 不到的部分寫進文件。

**測試**（`poly-gpu.test.mjs`、`poly-console.test.mjs`）：

- 隨機場景（隨機 primitive、模式、混色、貼圖色深）走兩條路徑，像素完全相同。
- STRICT 保證（見〈測試怎麼鎖住行為〉第 3 點）。
- mask bit、`fill` 不受裁切、`copy` 重疊區域、display area 切換、CLUT 寫入後下一個 primitive 看到新顏色。
- snapshot 往返；舊版本 snapshot 讀不進來時的錯誤訊息。
- 一個 demo（建議 Moonlit Gallery）加一個 console 版的 build，跑同一條 tape，畫面 hash 跟直接路徑相同。

**檔案長度**：`PolyRenderer.ts` 現在 345 行，加 target 之後把「投影與歸檔」拆到 `PolyEmit.ts`。`VirtualGpu` 依指令種類拆檔（`GpuDraw.ts`、`GpuVram.ts`、`GpuSnapshot.ts`），每個檔 500 行以內。

### F5：2D 補齊（1 週）

當時的 GPU 沒有 tile 背景硬體，2D 都是 sprite、rect、line 畫出來的。所以 poly 的 2D 補齊是「幫忙產生這些 primitive」，每一個都計入 F1 的預算。

| 功能               | 當時的做法                               | 現在                    | 補上                                                                       |
| ------------------ | ---------------------------------------- | ----------------------- | -------------------------------------------------------------------------- |
| 線條               | 單色 / gouraud 線、polyline              | `line`                  | `polyline(fb, points, colors?, semi?)`：line strip，頂點共用不重畫         |
| 2D 多邊形          | flat / gouraud / 貼圖三角形和四邊形      | 只有 `triangle`（低階） | `quad2d(fb, corners, mode, tex?, semi?)`，四角各自顏色或 uv                |
| 矩形               | fill（不受裁切）、單色 rect、半透明 rect | `fb.rect`、`fb.dim`     | `rect` 加 `semi`；`fill` 照硬體不受裁切                                    |
| tile 背景          | 每個 tile 一個 8×8 或 16×16 sprite       | 沒有                    | `TileLayer2d`：tile 圖集、地圖、捲動；只畫看得到的 tile，每個 tile 計 1 個 |
| sprite 大小        | 任意，或固定 1×1、8×8、16×16             | 任意                    | 不改；strict 下超過 256 報告                                               |
| 2D 跟 3D 交錯      | 2D primitive 也進 ordering table         | 只能畫在 3D 前或後      | `renderer.ot2d(z, draw)`：在 render 時把 2D 繪圖插進 OT 的某個深度         |
| 畫面轉場、分割捲動 | VRAM 複製                                | 沒有                    | 只在 `PolyConsole`（F4 的 `copy`）                                         |

**預設不變**：都是新函式；`sprite`、`line` 不改。

**測試**（`poly-2d.test.mjs`）：polyline 的接點不重複畫（半透明時看得出來）；`quad2d` 跟兩個 `triangle` 像素相同；`TileLayer2d` 捲動到半格時的邊界、只畫看得到的 tile 數；`ot2d` 插在正確的深度之間；一個合成的 2D 畫面 hash。

### F6：SPU 風格音效（2–3 週）

**改什麼**

新的 entry point `@rosie-engine/poly/audio`，三層，每一層都可以單獨用：

1. **`VirtualSpu`（command model，進遊戲狀態）**
   - 24 個 voice，每個 voice：sample、音高（4.12，4096 = 原始取樣率）、左右音量、ADSR 狀態、reverb 開關、key on / key off。
   - 以「幀」計時，跟 `VirtualApu`、`VirtualSnesAudio` 一樣；voice 不夠時的搶占用 core 的 `SoundArbiter` 規則（優先度，相同優先度取代最舊的）。
   - 512 KB 音效記憶體的預算：sample 和 reverb 工作區都算在裡面，超過由 F1 的報告列出（`soundRam` 規則）。
   - `snapshot()` / `restore()`，資料是純 JSON。
2. **sample 格式和工具**
   - ROSIE 自己的「區塊 ADPCM」：每 16 bytes 一塊，2 bytes 標頭（位移量、預測濾波器編號、loop 旗標），28 個 4-bit 樣本；四組整數預測濾波器。跟當時的做法同類，但格式和名稱是 ROSIE 的。
   - build 時的 encoder（`scripts/` 或 `PolyImport`，跟 PNG 一樣不進執行期）：WAV → 區塊 ADPCM，選每塊誤差最小的濾波器。decoder 在執行期，純整數。
3. **`SpuMixer`（整數 mixer，可選）**
   - 44,100 Hz，60 fps 時每幀剛好 735 個樣本（50 fps 時 882），所以每幀的輸出長度固定。
   - 每個 voice：區塊解碼、音高步進（用 4 點整數內插或最近樣本，選項）、ADSR 包絡（線性 / 指數的整數步進）、音量。
   - reverb：ROSIE 自己設計的整數 reverb（幾組 comb + allpass，延遲線放在音效記憶體的工作區裡、計入 512 KB）。不照抄硬體的 reverb 程式。
   - 輸出 `Int16Array`（交錯的左右聲道）。

**決定性**

- 遊戲狀態只有 `VirtualSpu` 的 command state。mixer 的輸出只由 state 決定，跟畫面一樣不回頭影響遊戲。
- mixer 是整數運算，每台機器輸出相同；測試對每幀的樣本做 hash chain。
- rewind / restore：mixer 從 voice 的狀態（sample 位置、ADSR 階段和值、reverb 延遲線）重建。reverb 延遲線很大，所以 mixer 自己的 snapshot 放在 `PolyConsole`，不進遊戲 state；restore 後 reverb 的尾巴可以先清空，文件寫明（只影響約一秒的殘響）。

**跟 `AudioSink` / `AudioSync` 怎麼接**

- 相容路徑（不改 core）：`VirtualSpu` 也提供 `AudioCommandState`（一首音樂 + 一個效果音 + `mutedChannels`），所以現有的 `AudioSync` → `ChipAudioSink` 可以直接播，只是聽不到 24 voice 的混音。適合只想要 command model 的遊戲。
- PCM 路徑（新）：mixer 每幀產生 735 個樣本，host 用 AudioWorklet 的環形緩衝播放。需要一個新的介面 `PcmSink { push(samples: Int16Array): void; reset(): void }`。poly 和 web 都只能 import core，所以這個介面要放在 core 的 `Output.ts`（新增，不改現有型別）；`web` 加 `PcmAudioSink`。這是 core 和 web 的公開 API 變動：CHANGELOG、`npm run api`。見〈待決事項〉。

**預設不變**：沒有任何 demo 用到音效，四個 demo 不受影響；`AudioSync`、`AudioSink` 不改。

**測試**（`poly-spu.test.mjs`）：ADPCM 每個濾波器的解碼數值；encoder → decoder 的誤差上限（合成正弦波）；ADSR 每個階段的值；音高 4096 / 8192 時的樣本位置；voice 搶占；512 KB 預算的報告；mixer 600 幀的 hash chain；snapshot 往返後 hash 相同。

### F7：展示和文件（1 週）

- 選一個 demo（建議 Harbor Night）加一塊可收起的「硬體面板」，跟 Firefly Night 一樣：每幀的 primitive 數和填充量、strict 報告、VRAM 檢視、逐項開關（quad 對角線、近平面模式、霧模式、dither）。
- 加一段音效（F6 的 PCM 路徑），證明整條路在瀏覽器上通。
- README 的 poly 表格加「有模擬／沒模擬」，跟 Firefly Night 的 NES 表同格式；`docs/media/` 加對照圖（`npm run media`）。
- 跨瀏覽器：在 Firefox、Safari 打開 demo，比對畫面 hash 和音效 hash，結果寫回 `RESULTS.md`。

### F8（可選）：幾何協處理器的細節（3–4 天）

- `RendererOptions.divide: 'exact' | 'table'`：`'table'` 用公開記載的倒數表近似透視除法（結果會差一兩個像素），以及距離太近時除法結果的飽和。
- 只有 opt-in，預設 `'exact'`。沒有實機可比，只能照文件寫精確的數值測試。收益是少數像素，所以排最後；做不做等 F7 之後決定。

## 每一期都要做的事

- 新的 API 加進 `scripts/api-report.mjs` 的 `EXPERIMENTAL`，跑 `npm run api`，寫 CHANGELOG「Unreleased」，更新 README 的 poly 表格；新的 entry point 照 CLAUDE.md 登記三個地方。
- 測試放在 `tests/synthetic/poly-*.test.mjs`，只用合成資料，每一期至少一個畫面（或音效）hash。
- 四個 demo 的 `replay.test.mjs` 每一期都要跑，`expected.json` 不能變（除非那一期刻意改了某個 demo，並在 commit 寫原因）。
- coverage 維持 lines 95%、branches 90%。
- 檔案和函式長度照 CLAUDE.md；熱迴圈只能按列或按段拆。
- bench：Harbor Night 一幀和 800 個貼圖箱子的壓力場景，每一期比較前後。
- 改到 console 的 import 時，看 demo 的 bundle 大小有沒有因為沒用到的東西變大。

## 涉及改動

| 範圍                                          | 改動                                                                                                                                                                              |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/poly/src`                           | 新檔：`PolyLimits.ts`、`HardwareCheck.ts`（F1）、`VramLayout.ts`（F3）、`TileLayer2d.ts`（F5）、`PolyEmit.ts`（F4 拆檔）；修改 raster、Draw2d、renderer、Framebuffer15（`meter`） |
| `packages/poly/src/console/`                  | `VirtualGpu`、`GpuCommandList`、`GpuDraw`、`GpuVram`、`GpuSnapshot`、`PolyConsole`、`vramPicture`（F4）                                                                           |
| `packages/poly/src/audio/`                    | `VirtualSpu`、`BlockAdpcm`、`SpuMixer`、`SpuReverb`（F6）                                                                                                                         |
| `packages/poly/package.json`                  | `exports` 加 `./console`、`./audio`                                                                                                                                               |
| `packages/core/src/Output.ts`                 | 新增 `PcmSink`（F6，待決）                                                                                                                                                        |
| `packages/web/src`                            | `PcmAudioSink`（AudioWorklet）（F6）                                                                                                                                              |
| `scripts/`                                    | VRAM 打包器（F3）、ADPCM encoder（F6）、`api-report.mjs` 的 `ENTRIES` 和 `EXPERIMENTAL`                                                                                           |
| `tests/synthetic`                             | `poly-limits`、`poly-vram`、`poly-gpu`、`poly-console`、`poly-2d`、`poly-spu`；`clean-source` 的 `entries`                                                                        |
| `demos/harbor-night`、`demos/moonlit-gallery` | 硬體面板（F7）、console 版 build（F4）                                                                                                                                            |
| `api/`、README、CHANGELOG、`docs/media`       | 每一期更新                                                                                                                                                                        |

不會改的：nes、snes、render2d，四個 NES / SNES / render2d 遊戲和它們的 golden tape，poly 直接路徑的預設行為。

## 風險

| 風險                                | 影響                   | 對策                                                              |
| ----------------------------------- | ---------------------- | ----------------------------------------------------------------- |
| meter 和 mask 讓熱迴圈變慢          | demo 掉幀              | 按 primitive / span 記錄；mask 用另一組 span 函式；bench 每期比較 |
| 兩條路徑（直接、GPU 指令）慢慢走樣  | 像素不再相同，參考失效 | 隨機狀態的等價測試是必跑的；span 迴圈只有一份                     |
| VRAM snapshot 太大太慢              | rewind、rollback 變慢  | 64×64 區塊 copy-on-write；F4 的決策關卡量過才做                   |
| 預算數字沒有實機可證                | 「strict」被質疑       | 文件寫明是公開規格的量級、可以調；報告列出數字讓人自己判斷        |
| 音效的 PCM 路徑在瀏覽器上延遲或爆音 | 體驗差                 | 環形緩衝留 2–3 幀；相容路徑（`AudioSync`）一直保留                |
| 變成模擬器                          | 範圍失控               | 非目標寫死；指令格式是 ROSIE 自己的，不做位元相容                 |
| `PcmSink` 改到 core                 | core 的 API 變大       | 只新增，不改現有型別；或先放在 poly，web 用結構型別（待決事項 2） |
| quad 對角線、strict 行為改變畫面    | 有人以為是 bug         | 全部 opt-in；文件附前後對照圖                                     |

## 待決事項

1. **限制的命名**：`limits`（跟 `PLAN-limits.md` 一樣）、`profile` 還是 `hardware`？建議 `limits`，三台主機同一套，`check` / `enforce` 跟 render2d 的 `RuleMode` 同義。
2. **`PcmSink` 放在哪裡**：(a) core 的 `Output.ts`（乾淨，但改 core 的 API）；(b) poly 裡定義，web 不 import、靠結構型別對上。建議 (a)，因為之後 SNES 的取樣音效也可能用到。
3. **違規報告的型別要不要搬到 core**：render2d 的 `StyleViolation` 和 poly 的 `PolyViolation` 形狀相同。搬到 core 可以共用 overlay，但 core 要多一個型別。建議等 NES / SNES 的硬體檢查（`PLAN-limits.md`）也做了再一起搬。
4. **VirtualGpu 做完之後，新遊戲預設用哪條路徑**：建議繼續預設直接路徑（簡單、快），需要 VRAM 行為的遊戲才用 `PolyConsole`。
5. **`quadSplit` 的預設**：維持 `'fan'`（不動 demo），還是在下一個大版本改成 `'hardware'` 並重錄四個 demo？建議維持，strict preset 才開。
6. **strict preset 的預算值**：每幀多少個三角形當量、多少填充量（30 fps 和 60 fps 各一組？）。F1 量過四個 demo 之後再定。
7. **mixer 的取樣率**：44,100 Hz（每幀 735 個樣本，跟硬體一樣），還是 22,050 Hz 省一半運算？建議 44,100，效能不夠再加選項。
