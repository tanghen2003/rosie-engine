# 計劃：讓 `packages/nes` 更接近 NES

狀態（2026-12-13）：F1–F5 完成（分支 `nes-fidelity-f1` 到 `f5`，順序 F1、F2、F3、F5、F4）；F5 的播放端用三台主機共用的 `PcmSource`（`NesApuPcm implements PcmSource`，分支 `nes-fidelity-f5c`）；F5c 完成：Firefly Night 的合成音色開關（`PcmStreamSink`）和 `demo-media --wav`。待決定照建議處理：palette 的 line write 不畫黑線；CHR bank 先做任意等大的 bank。F4 的做法：`VirtualPpu.chr` 保持為「目前 map 進來的 8 KiB 視窗」，換 bank 時複製那一塊，所以 renderer 的 hot loop 完全不用改。Bundle（分支 `nes-fidelity-size`）：overflow 改成呼叫 `nesSpriteOverflow(ppu)` 才算，line writes 要 PPU 選項 `lineWrites: NES_LINE_WRITES`，沒用到的遊戲不打包這些程式；`build:game` 97.4 → 94.5 kB（main 92.8）。

相關計劃：`PLAN-limits.md`（可選的硬體限制，預設等於硬體）、`PLAN-nes-limits-demo.md`（Firefly Night，讓人看到限制）、`PLAN-render2d.md`（render2d 的 NES 翻譯要和 `PpuRenderer` 像素相同）。SNES 和 poly 各有一份同類的計劃。

## 背景：現在做到哪裡

ROSIE 模擬的是主機的「規則和限制」，不是 CPU。`packages/nes` 的現況：

| 部分        | 做到的                                                                                                                                                                             | 沒做的                                                                                                      | 粗估     |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------- |
| 畫面（PPU） | 14-bit 位址空間、mirroring、palette 在 0x3F10 的鏡像、16×16 attribute、每行 8 個 sprite（照 OAM 順序）、OAM Y+1、8×16 sprite、sprite-0 hit、scroll split；`PpuRenderer` 是像素參考 | sprite overflow 旗標（和它的硬體 bug）、color emphasis、greyscale、畫面中途改 register（只有 scroll split） | 85%      |
| 時序        | `NesFrameClock` 的幀數、`NES_NTSC_CPU_CYCLES_PER_FRAME`、core 的 `CycleBudget`（估計的變慢）                                                                                       | CPU、cycle、mapper / bank                                                                                   | 無       |
| 聲音（APU） | `VirtualApu`：一首音樂（幀位置）、一個效果音（`SoundArbiter`）、效果音佔用的 channel mask；`AudioSync` 把它送給 `AudioSink`；web 端 `ChipAudioSink` 是 Web Audio 的近似音色        | pulse / triangle / noise / DPCM 的波形合成                                                                  | 指令模型 |

`PpuRenderer.ts` 開頭寫明：「Not modelled: overflow flag, emphasis/greyscale, mid-scanline changes.」README 的 NES 段落也有同一句。

## 目標與非目標

目標：

- 補上上表「沒做的」裡面，**不需要 CPU 模擬也能做對**的部分：overflow 旗標、emphasis / greyscale、每行開頭的 register 變更、CHR bank 切換、APU 波形合成。
- 每一項都維持 ROSIE 的保證：決定性、snapshot 可存可還原、replay 一樣、可以在 Node 用 hash 測試。
- 每一項都可以寫成「這條硬體規則，ROSIE 這樣做，這個測試鎖住」，讓 README 的「有模擬／沒模擬」表可以往前推。

非目標（詳見〈不做的事〉）：

- 6502 CPU 模擬、cycle 精確的 PPU（逐 dot 的 fetch）、PRG bank。
- 任意 pixel 位置的「畫面中途」變更（mid-scanline），只做到每行開頭。
- 換掉現有的指令式音效模型。`VirtualApu`、`AudioSync`、`ChipAudioSink` 照舊；合成器是另一種播放端。

## 原則

1. **預設不變。** 不用新功能的遊戲，`NesConsole` 的 snapshot（和它的 JSON、hash）、golden tape、render2d 的像素測試一個 byte 都不變。做法照 `width` / `oamXHigh` 的先例：新欄位是選填的，只有不是預設值時才寫進 snapshot；舊 snapshot 讀進來等於預設。
2. **`PpuRenderer` 仍是參考。** 新的畫面規則先做在 `PpuRenderer`，render2d 的 `drawNesTo` 跟著做到像素相同（`render2d-nes` 隨機狀態測試加上新欄位）。`stageToNes` 不會設定新欄位，所以 STRICT 保證不受影響。
3. **硬體行為是預設，簡化要明說。** 例如 overflow 旗標預設照硬體的 bug；做不到的地方（mid-scanline）寫在模組開頭的 comment 和 README。
4. **只讀的結果不進 snapshot。** 像 `sprite0Hit`，overflow 旗標是 render 的結果，不是狀態。
5. **聲音的合成在播放端。** 遊戲狀態仍然只有 `VirtualApu` 的指令狀態；合成器是「指令狀態 → PCM」的純函式，sim 不讀它，所以遊戲 hash 不受影響。

## 分期

| 期  | 內容                                                             | 粗估   | 依賴           |
| --- | ---------------------------------------------------------------- | ------ | -------------- |
| F1  | Sprite overflow 旗標，含硬體 bug                                 | 1–2 天 | —              |
| F2  | Greyscale 和 color emphasis（整幀）                              | 2–3 天 | —              |
| F3  | 每行開頭的 register 變更（`lineWrites`），mid-scanline 不做      | 4–5 天 | F2             |
| F4  | CHR bank 切換（卡匣設定），可以每行切                            | 1 週   | F3（每行切換） |
| F5  | 可選的 APU 波形合成（pulse、triangle、noise、DPCM）和 PCM 播放端 | 3 週   | —              |

F1–F3 合計約 2 週，畫面從約 85% 到約 95%（剩下的是 cycle 層級的行為）。F5 和畫面無關，可以在 F1 之後平行做。全部約 6–7 週。

### F1：Sprite overflow 旗標（1–2 天）

**硬體行為。** 每條線評估 sprite 時，找滿 8 個之後，硬體應該只檢查之後每個 sprite 的 Y，但它的實作有 bug：沒找到時同時把 sprite 編號 n 和 byte 位置 m 加一（m 在 0..3 循環），所以接下來讀的「Y」其實是 tile、屬性或 X。結果是旗標有時該亮不亮（false negative），有時不該亮卻亮（false positive）。旗標每幀只會從 0 變 1，到下一幀開始前清掉；畫面關掉（背景和 sprite 都關）時不做評估。

**決定：照硬體的 bug 做，並且同時提供「正確」的版本。** 理由：

- 這是純粹由 OAM 決定的計算，沒有時序，可以做到和硬體一模一樣，成本很小。
- 「預設等於硬體」是整個 engine 的原則；移植或參考真實遊戲的人需要的是有 bug 的那個。
- 想要乾淨訊號（「這一幀有沒有掉 sprite」）的遊戲用正確版本；`droppedSprites` 已經有數量，正確版本只是補上第一條線。

**改什麼。**

- 新模組 `NesSpriteEval.ts`：
  ```ts
  type SpriteOverflowModel = 'hardware' | 'ideal';
  // 第一條旗標變 1 的畫面線，或 null。純函式，只讀 OAM、control、mask。
  function nesSpriteOverflow(
    ppu: VirtualPpu,
    model: SpriteOverflowModel = 'hardware',
  ): number | null;
  ```
  演算法（hardware）：對每條線，先照 OAM 順序找 8 個在範圍內的 sprite；之後 `m = 0`，每次讀 `oam[n * 4 + m]` 當 Y，在範圍內就設旗標，不在就 `n++`、`m = (m + 1) & 3`。
- ~~`PpuRenderer.spriteOverflow`、`NesConsole.spriteOverflow`~~：改成遊戲在 render 之後自己呼叫 `nesSpriteOverflow(ppu)`（結果一樣，只看 PPU 狀態），renderer 不算，沒讀旗標的遊戲就不打包這段。
- 判斷用的永遠是硬體的 8 個，不管 `spriteLimit`：放寬了每行數量，旗標仍然回報「真機上這裡會溢出」，符合 `PLAN-limits.md` 原則 4（硬體檢查）。
- 大畫面（ROSIE 的擴充）：m = 0 時用 9-bit Y（`oamYHigh`），讀到其他 byte 時只用 8 bits。寫在 comment 裡。
- 更新 `PpuRenderer.ts` 開頭和 README 的「Not modelled」。

**預設不變。** 只讀的新屬性，不進 snapshot，不改像素。

**測試**（`hardware-features.test.mjs` 加一段）：

- 9 個 sprite 在同一條線、第 9 個的 Y 正確：兩種 model 都回報那條線。
- 手工排出的 false negative：第 9 個 sprite 在範圍內，但 bug 讀到的 byte 不在範圍 → hardware 為 null，ideal 有值。
- false positive：只有 8 個在範圍內，但之後某個 sprite 的 tile byte 剛好落在範圍 → hardware 有值，ideal 為 null。
- 8×16 模式、畫面全關（null）、只關背景（仍評估）。
- `PpuRenderer` 和 `drawNesTo` 給的值相同（隨機 OAM 200 組）。

### F2：Greyscale 和 color emphasis（2–3 天）

**硬體行為。** `$2001`（PPUMASK）的 bit 0 是 greyscale：輸出的顏色索引做 `& 0x30`，只剩灰階那一欄。bit 5–7 是 emphasis（NTSC：紅、綠、藍；PAL 的紅綠對調）：有設的 bit 讓其他顏色變暗，影響整個畫面，包括背景色。

**改什麼。**

- `PpuMask` 加兩個選填欄位：
  ```ts
  type PpuMask = {
    showBackground: boolean;
    showSprites: boolean;
    backgroundLeft: boolean;
    spritesLeft: boolean;
    greyscale?: boolean; // 預設 false
    emphasis?: number; // 0..7，bit 0 紅、bit 1 綠、bit 2 藍（NTSC 的順序），預設 0
  };
  ```
- `PpuRenderer`：greyscale 在查 `lut` 之前做 `& 0x30`；`lut` 每幀算一次（F3 之後是 mask 變了才重算，只有 32 項）。`indices` 輸出 greyscale 之後的 6-bit 索引；emphasis 不放進 `indices`（另外一個 3-bit 值，寫在 comment 裡）。
- 系統調色盤：`NesConsole` 現在要 64 色，改成接受 64 或 512 色。
  - 512 色：照很多量測過的 `.pal` 檔的排法（8 組 emphasis × 64），完全照表。
  - 64 色：用整數公式推出其他 7 組：沒被強調的 channel 乘上 `EMPHASIS_ATTENUATION`（例如 `v * 209 >> 8`，約 0.816）。這是近似值，寫明。
  - 推出來的 512 色表在建構時算一次，不在 render 迴圈裡算。
- render2d（`NesStageDraw`）：palette 快取的 key 加上 emphasis 和 greyscale；整幀的設定只是換一組顏色。
- `PaletteSetup` 加一個 `withEmphasis(system64)` 幫手，回傳 512 色。

**預設不變。** `VirtualPpu.snapshot()` 的 `mask` 只寫原本四個欄位，`greyscale` / `emphasis` 只有不是預設值時才寫。`restore` 時舊 snapshot 沒有這兩個欄位，要明確設回 false / 0（現在的 `Object.assign` 不會清掉，要改）。

**測試：**

- 每個 emphasis 值（0..7）乘上 64 色，用一張 512 色的合成調色盤檢查查表正確；64 色推導的公式有固定的數值測試。
- greyscale：索引 0x16 → 0x10、0x2A → 0x20，背景色也受影響；`indices` 和 RGBA 一致。
- 新測試：預設 `NesConsole` 的 snapshot JSON 和一個固定的 fnv32 相同（鎖住原則 1，之後每一期都靠它）。
- `render2d-nes` 隨機狀態測試加上隨機的 greyscale / emphasis，像素相同。
- 所有 golden tape 不變。

### F3：每行開頭的 register 變更（4–5 天）

**問題。** 真機可以在畫面中途寫 PPU register。現在只有 scroll split（`setScrollSplits`）一種，而且是「從某條線開始」。`PpuRenderer` 寫明 mid-scanline 不做。

**決定：只做「從某條線的開頭開始」，不做線中間的任意 pixel。** 理由：

- 真實遊戲的 split 幾乎都是在 HBlank 寫（sprite-0 等待、mapper 的 scanline IRQ），效果從下一條線開始。這和「從某條線開頭」是同一件事，不需要 cycle。
- 硬體上，X scroll 的寫入本來就要到下一條線的 dot 257 才生效；背景 tile 有兩個 tile 的 fetch 延遲。要在線中間做對，需要逐 dot 的 fetch 模型，等於 cycle 模擬，不符合 ROSIE 的定位。
- 線中間的寫入在真機上大多是「效果剛好」或「為了穩定而避開」，很少是遊戲設計的一部分。
- SNES 已經有同樣形狀的 `setHdma`（每條線的 register 寫入，純資料，在 snapshot 裡），NES 照抄形狀，兩台主機的用法一致。

**改什麼。** 新模組 `PpuLineWrites.ts`（`VirtualPpu.ts` 已經 394 行，不再塞進去）：

```ts
type PpuLineWrite =
  | { line: number; target: 'mask'; mask: Partial<PpuMask> }          // 含 greyscale、emphasis
  | { line: number; target: 'control'; backgroundTable?: 0 | 1; spriteTable?: 0 | 1 }
  | { line: number; target: 'palette'; index: number; value: number }   // 見〈待決定〉
  | { line: number; target: 'chrBank'; slot: number; bank: number };    // F4 才有
ppu.setLineWrites(writes: readonly PpuLineWrite[]): void;  // line 1..height-1，不遞減；要 PPU 選項 lineWrites: NES_LINE_WRITES
ppu.lineWrites: readonly PpuLineWrite[];
ppu.stateAt(line)  // 那條線生效的 mask / control / palette，給兩個 renderer 共用
```

- Scroll 不放進來：`setScrollSplits` 保留，是 scroll 唯一的入口，避免兩個來源打架。
- `spriteHeight` 不能每行改（硬體上中途改 8×16 會讓評估和 fetch 不一致，實際上沒有遊戲這樣用）。
- 寫入在那條線**整條**生效，對背景和 sprite 都一樣。（硬體上 sprite 的 pattern 是在前一條線的 HBlank fetch 的，差一條線；這個差異寫在 comment 裡，`lineWrites` 的語意是「畫面上從這條線開始看到的狀態」。）
- `PpuRenderer`：每條線開頭套用到這條線為止的寫入；mask / palette 變了才重算 `lut`。迴圈結構不變（per line），不是 per pixel。
- render2d：`drawNesTo` 已經會把 scroll 分成 band，或對每行效果用一張 tilemap；mask 和 palette 的變化用 render2d 已有的 `paletteLines`；pattern table 的變化當成新的 band。不能用 band 表達的組合，要有逐行的後備路徑，像素一樣。

**預設不變。** snapshot 的 `lineWrites` 只在非空時寫入（`scrollSplits` 是一直寫空陣列，新欄位不學它）。

**測試：**

- 每種 target 的語意：第 100 行開 greyscale，0..99 行不變、100 行之後變；control 換 pattern table；palette 從某行換色。
- 驗證：行號遞減、超出範圍、`chrBank` 沒有 F4 設定時都丟 `RangeError`。
- snapshot / restore 往返相同；舊 snapshot 沒有欄位 = 沒有寫入。
- `render2d-nes` 隨機狀態加上 0–6 個隨機 line writes，像素相同。
- Firefly Night 或一個合成場景：狀態列 split 下方切換 pattern table（真實遊戲常見用法）。

### F4：CHR bank 切換（1 週）

**和 `PLAN-limits.md` 的關係。** N6（CHR tile 數）在那份計劃裡列為「高成本」，建議的便宜做法就是模仿 mapper 的 bank 切換。這一期就是那個做法。不過它不算「放寬」：

- 預設（不設定）= 沒有 mapper 的卡匣：8 KiB pattern 記憶體，和現在一樣。
- 開啟 bank 等於「選了一塊卡匣板子」。真實的板子就是這樣做的，所以這是**照硬體**的選項，不是超出硬體。
- 板子本身的限制（CHR 總量、bank 大小、只能在線與線之間切）才是 limits 意義上的「限制」：用真實板子的值做上限；超出的值算放寬，交給〈硬體檢查〉回報。

PRG bank 不適用：ROSIE 沒有 CPU，遊戲程式是 JS，沒有「程式 ROM」可以切。

**改什麼。**

```ts
new NesConsole(palette, 'vertical', {
  chr: { rom: Uint8Array, bankSize: 1024 | 2048 | 4096 | 8192 },  // rom 長度是 bankSize 的倍數，最大 256 KiB
});
ppu.setChrBank(slot, bank);   // slot 0..(8192 / bankSize - 1)
ppu.chrBanks: Uint16Array;    // 每個 slot 目前的 bank
```

- Renderer 不改 hot loop 的形狀：每條線算一個 8 項的 `bankBase`（每 1 KiB 一項），取 tile 資料時 `base = bankBase[addr >> 10] + (addr & 1023)`，每個 tile row 一次，不是每個 pixel。沒有 bank 時 `bankBase` 是恆等，像素和現在一樣。
- `write()` 到 0x0000–0x1FFF：有 CHR ROM 時丟錯（ROM 是唯讀的），沒有時照舊。
- 每行切換用 F3 的 `{ target: 'chrBank' }`，對應 MMC3 的 scanline IRQ 換 bank（大型頭像、狀態列用另一組字型）。
- **Snapshot 不存 ROM 本身。** ROM 是內容（content），不是狀態；snapshot 只存 `chrBanks` 和 ROM 的 fnv32，restore 時 hash 不同就丟錯。這樣 rewind 緩衝區不會因為 128 KiB 的 ROM 而變大。
- `PpuDebugViews` 的 pattern table 檢視顯示目前 map 進來的 bank。
- `PLAN-limits.md` 的 N6 改成「見 `PLAN-nes-fidelity.md` F4」。

**預設不變。** 沒有 `chr` 選項就沒有 `chrBanks` 欄位，snapshot 照舊。

**測試：**

- 合成 ROM（每個 bank 填不同的 tile），每種 bank 大小切換後 `read()` 和畫面正確。
- 每行切換：上半一組 tile、下半另一組。
- snapshot 不含 ROM；ROM hash 不同時 restore 丟錯；舊 snapshot 照讀。
- `render2d-nes` 隨機狀態加上 bank 設定。
- `build:game` 的大小（約 92.5 KB）只能增加 1–2 KB 以內。

### F5：可選的 APU 波形合成（3 週）

**定位。** 不換掉指令模型。遊戲照舊呼叫 `apu.playMusic`、`playSfx`；`VirtualApu` 的狀態和 snapshot 一個欄位都不加。新增的是一個播放端：把「指令狀態」變成 PCM，用 2A03 的規則合成。現有的 `ChipAudioSink`（Web Audio 近似音色）保留，遊戲自己選。

**資料格式（內容）。** 音樂和效果音是「每幀的 register 寫入」：真實的 NES 音樂 driver 也是每個 NMI（每幀）寫一次 register，所以幀的精度就是硬體的精度。

```ts
type ApuRegisterWrite = {
  frame: number;
  channel: AudioChannel | 'status' | 'frameCounter';
  reg: 0 | 1 | 2 | 3;
  value: number;
};
type NesApuScore = { frames: number; loop?: number; writes: readonly ApuRegisterWrite[] };
type NesApuBank = {
  songs: Record<string, NesApuScore>;
  sfx: Record<string, NesApuScore>; // 只寫它 mask 裡的 channel
  dmcSamples?: Record<string, Uint8Array>; // 1-bit delta 資料
};
```

用 channel 名稱和 register 編號，不用位址常數（`packages/` 裡不寫 ROM 風格的位址）。另外提供 `scoreFromNotes()`：把手寫的音符（音高、長度、音量、duty）轉成 register 寫入，音高到 timer period 用整數查表。

**合成器（`@rosie-engine/nes/apu`，新的 entry point）。** 拆成幾個小模組，每個都在 500 行以內：

- `ApuPulse`：timer、8 步 duty 序列、envelope、sweep（含 period < 8 或目標 > 0x7FF 時靜音、pulse 1 的 one's complement 差異）、length counter。
- `ApuTriangle`：32 步序列、linear counter、length counter。
- `ApuNoise`：15-bit LFSR（mode 0 用 bit 1、mode 1 用 bit 6）、period 表、envelope。
- `ApuDmc`：sample 讀取、7-bit delta counter、rate 表、loop；不做 DMA 偷 cycle 和 IRQ。
- `ApuFrameCounter`：4 步 / 5 步模式的 quarter / half frame 時脈。
- `ApuMixer`：硬體的非線性混音，用整數查表（`pulse_table` 31 項、`tnd_table` 203 項，預先算好當常數）；可選的 90 Hz / 440 Hz 高通和 14 kHz 低通，用定點係數的一階 IIR。
- `NesApuSynth`：
  ```ts
  const synth = new NesApuSynth(bank, { sampleRate: 48000, region: 'ntsc' });
  synth.frame(state: AudioCommandState): Int16Array  // 這一幀的 sample
  synth.renderMusic(track, fromFrame, frames, mutedMask): Int16Array
  synth.renderSfx(id, fromFrame, frames): Int16Array
  ```
  `frame()` 吃的正是 `AudioSync` 用的 `AudioCommandState`（`VirtualApu` 已經符合）。音樂換曲、位置跳動（restore、seek）時，合成器從最近的 keyframe（每 256 幀存一份 channel 狀態）重跑到目標位置，所以 rewind 之後聲音也一樣。

**決定性。** 全部用整數：timer 以 CPU cycle 計，每 sample 的 cycle 數用分數累加（NTSC 1789773 Hz / 48000），每幀的 sample 數也用整數累加，不會漂移。不用 `Math.sin` 那類函式；模組放在 `DETERMINISM_RULES` 的 lint 範圍內。同一個 score、同一段幀，在任何機器上 PCM 一模一樣。

**效果音和 mask。** `VirtualApu.mutedChannels` 的語意不變：效果音佔用的 channel，音樂那邊靜音，效果音的 score 在那幾個 channel 上播。這正是真實 NES 音效 driver 的做法，所以「同時只有一個效果音」的限制（`PLAN-limits.md` N11）照舊成立。

**播放端（web）。** `packages/web` 只依賴 core，所以：

- web 新增 `PcmAudioSink implements AudioSink`，吃一個結構型的 `PcmSource` 介面（`renderMusic`、`renderSfx`，就是上面兩個方法），用 `AudioWorklet`（沒有時退回 `AudioBufferSourceNode` 分段排程）播放。web 不 import nes。
- 照舊由 `AudioSync` 驅動：秒數換回幀數只在播放端，不影響遊戲狀態。
- 離線用途（測試、`scripts/demo-media.mjs` 產生有聲音的示範）直接呼叫 `synth.frame()`，逐幀精確。

**預設不變。** 不 import `@rosie-engine/nes/apu` 的遊戲完全沒變，bundle 也沒變（新的 entry point，照 CLAUDE.md 加到 `package.json` `exports`、`clean-source` 的 `entries`、`api-report.mjs` 的 `ENTRIES` 和 `EXPERIMENTAL`）。

**測試**（新的 `tests/synthetic/nes-apu-synth.test.mjs`，資料全部合成）：

- 每個 channel：pulse 的頻率 = CPU / (16 × (t + 1))，數 sample 的週期；duty 序列；sweep 靜音條件；triangle 的 32 步；noise 兩種 mode 的 LFSR 前 64 個值；DMC 的 delta 上下限（0 和 127 卡住）；length counter 表；envelope 的 loop / constant。
- frame counter：4 步和 5 步模式的時脈位置。
- 混音表：幾個已知輸入的整數輸出。
- **seek 等價**：從 0 播到 N 的尾段 = 從 N−k seek 再播 k 幀，byte 相同（含跨 keyframe）。
- `mutedChannels`：效果音期間，音樂那幾個 channel 是 0。
- 每幀 sample 數的總和：60 幀之後誤差為 0。
- 幾個合成 score 的 PCM fnv32 鎖住（音訊的 golden；跨 Node 版本一樣，因為只有整數）。
- web：`PcmAudioSink` 用假的 AudioContext 測排程，和 `ChipAudioSink` 的測試一樣。

**分三塊做：**

實作時的調整：

- DMC 的資料改成照硬體的 `dmcMemory`（最多 16 KiB 的 sample 記憶體），register 2、3 選起點和長度，不另外用名稱對照表。
- 時間鎖在 video frame 上：每幀固定 `samplesPerFrame` 個 sample（預設 800，名義 60 fps 時是 48000 Hz），每個 sample 是那一段 CPU cycle 的平均輸出。這樣每個位置的 sample 數固定，seek 和逐幀播放一定對得上。
- 高通、低通濾波不放在合成器裡：輸出是晶片的原始值（0..32767），由播放端去掉直流（Web Audio 的 BiquadFilter），合成器保持純函式。
- 音樂和效果音各用一顆晶片，混音後相加；非線性混音只在各自的晶片內，是近似。
- 播放端改用三台主機共用的 PCM 介面（core 的 `PcmSource`、web 的 `PcmStreamSink`），不另做 `PcmAudioSink`。nes 這邊是 `NesApuPcm`：把 `NesApuSynth` 包成串流（播放游標、整數的 DC blocker），muted channel 的變化從下一幀生效。

- F5a（1.5 週）：五個 channel、frame counter、mixer、`NesApuSynth.frame()`、測試。
- F5b（1 週）：`scoreFromNotes`、keyframe seek、web 的 `PcmAudioSink`。
- F5c（2–3 天）：Firefly Night 加一個「合成音色」開關（遊戲 tape 不變，因為聲音不在 sim 裡）、README 加一段、`demo-media` 可以輸出一段 WAV。

## 優先順序和理由

1. **F1 overflow。** 最小、只讀、零風險；直接把 README「沒模擬」的一項劃掉，而且「照 bug 做」是一個很好說明 ROSIE 定位的例子。
2. **F2 emphasis / greyscale。** 小，而且它建立「新 mask 欄位不進預設 snapshot」的做法和那個鎖住預設 snapshot 的測試，F3、F4 都靠它。
3. **F3 line writes。** 把「畫面中途變更」這一整類收斂成一個和 SNES `setHdma` 一樣的形狀，回答了 mid-scanline 的問題；F4 的每行切 bank 也要它。
4. **F5 APU 合成。** 最大，但最「聽得到」，對作品集最有感；和畫面完全分開，F1 之後就可以平行開始（檔案不重疊）。排在 F3 後面只是因為一次專心做一件。
5. **F4 CHR bank。** 對現有遊戲沒有立即需求（沒有遊戲用滿 512 個 tile）；`PLAN-limits.md` 也說 N6 等真的需要再做。等有遊戲要大型頭像或大量字型時再做，或在 F3 之後當成 F3 的示範。

## 不做的事

- **6502 CPU 模擬**，包括 cycle 計數、NMI 時序、`$2002` 讀取的 race、open bus。ROSIE 的遊戲是 JS 的 step function，時間用 `CycleBudget` 估計。
- **PRG bank 和 mapper 的程式面**（PRG 切換、mapper IRQ 計數器本身）。mapper IRQ 的「效果」由 scroll split 和 F3 的 line writes 表達。
- **Mid-scanline**：任意 pixel 位置的 register 寫入、`$2006` 寫 scroll 的副作用、背景 fetch 延遲造成的錯位。
- **PPU 細節**：OAM 衰減和 OAMADDR 造成的 OAM 損壞、`$2007` 讀取緩衝、「畫面關掉時顯示 v 指向的顏色」、開機暖機時間。
- **APU 的時序面**：DMC DMA 偷 cycle、DMC IRQ、frame counter IRQ、寫 register 時的 cycle 抖動（`$4017` 寫入延遲）。
- **擴充音源**（VRC6、MMC5、N163、FDS）：見〈待決定〉。
- **NTSC 類比畫面**（composite 的色彩干擾、dot crawl）：是播放端的後處理，不是 PPU 規則，不在 engine 裡。

## 硬體檢查（和 `PLAN-limits.md` 原則 4 的關係）

那份計劃的「硬體檢查模式」還沒做。這份計劃的每一期都產生可以回報的項目，等檢查模式做了就接上去，不在這裡另外做：

- F1：overflow 旗標本身就是「這一行真機會溢出」的回報。
- F3：palette 的 line write（真機要關畫面才能寫，見〈待決定〉）。
- F4：CHR 總量或 bank 大小超出真實板子。

## 風險

- **預設 snapshot 不小心變了。** 例如 `mask` 用 spread 複製，多了 `greyscale: false` 就讓所有遊戲的 hash 變了。對策：F2 的「預設 snapshot 固定 hash」測試先寫，之後每一期都要過；所有 golden tape 不重錄。
- **render2d 追不上。** 每行的 mask / palette / bank 變化，在 `drawNesTo` 要拆 band 或走逐行路徑，可能變慢。對策：先求像素相同，再量測；`StageGl` 的 per-line palette 已經有 `paletteLines`。
- **檔案長度。** `VirtualPpu.ts`（394 行）加上 line writes 和 bank 會超過 500。對策：`PpuLineWrites.ts`、`ChrBanks.ts` 各自成檔，`VirtualPpu` 只持有它們。
- **Emphasis 的顏色是近似的。** 64 色推導的 512 色不是量測值。對策：明寫是近似，接受 512 色的表給要精確的人。
- **合成器在瀏覽器上的效能。** 每秒 1.79M 次 timer 步進太多。對策：timer 不逐 cycle 走，而是算「下一個事件還有幾個 cycle」直接跳；AudioWorklet 分塊合成；先量測。
- **長曲子的 seek 成本。** 從頭重跑可能要幾十毫秒。對策：每 256 幀一個 keyframe（channel 狀態很小）。
- **作者工具不足。** register 層級的 score 很難手寫。對策：F5b 的 `scoreFromNotes`；外部 tracker 的匯入列在〈待決定〉。

## 待決定

- `palette` 的 line write：照真機在那條線畫一條背景色（因為要關畫面才能寫），還是不畫、當成 ROSIE 的放寬並由硬體檢查回報？建議：預設不畫，硬體檢查回報。
- PAL 的 emphasis 紅綠對調：`NesConsole` 現在不知道地區。要不要加 `region: 'ntsc' | 'pal'`，同時給 `NesFrameClock` 和合成器用？
- F5 的 score 要不要支援外部 tracker 格式（例如 FamiTracker 的文字匯出）？那是工具，不是 engine；建議放在 `scripts/` 或另一個套件。
- 擴充音源（VRC6 等）：真的有卡匣用，但和 F4 一樣屬於「選一塊板子」；等 F5 穩定、有遊戲需要再說。
- F4 的 bank 切換是否只允許「真實板子組合」（例如 MMC3 的 2+2+1+1+1+1 KiB），還是任意 `bankSize`？建議：先做任意等大的 bank，真實組合留給硬體檢查。
- overflow 的 `'hardware'` / `'ideal'` 要不要也出現在 `DebugOverlay` 上（Firefly Night 的硬體面板）？
