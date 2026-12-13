# 計劃：可選的硬體限制（limit profile）

狀態（2026-12-11）：只有盤點，還沒動程式碼。

相關計劃：`PLAN-render2d.md`。那份是「一般用途的 2D renderer 加可選的風格規則」，這份是 NES / SNES PPU 的「正統模式」。兩份的限制名稱和檢查報告格式要一致。

## 想法

NES 和 SNES 的硬體限制改成一項一項可以選的開關：

- 不設定就照硬體，現有的遊戲、tape 和 golden 測試完全不變。
- 每一項可以單獨放寬，例如「NES，畫面三倍大，其他照舊」。
- 常用的組合做成 preset，例如 `NES_STRICT`、`NES_WIDE`、`NES_RELAXED`。
- 放寬過的設定會寫進 snapshot，所以 replay 一定用同一組限制，決定性不受影響。

這個做法現在已經有先例：

- 畫面大小：預設是硬體值，`width` / `height` 可以放大，只有和預設不同時才寫進 snapshot。
- 每行 sprite 上限：`spriteLimit` 可以是 `true`（硬體）、`false`（不限）或一個數字，而且已經在 console 的 snapshot 裡。

## 原則

1. **預設等於硬體。** 不設定任何 limit 的遊戲，snapshot 和 hash 要跟現在一模一樣。
2. **放寬的值才寫進 snapshot**，而且是選填欄位，舊 snapshot 照樣讀得進來（跟 `width`、`oamXHigh` 的做法一樣）。
3. **有連動的限制自動跟著走，不另外開關。** 例如畫面變寬，捲動平面和 sprite X 的位數就自動跟著變寬，遊戲不用自己算。
4. **「硬體檢查」模式**：遊戲照放寬後的限制在跑，同時記下哪裡超出了真正的硬體，例如「第 112 行有 11 個 sprite」「用了 600 個 CHR tile」。這份紀錄顯示在 debug overlay，不影響遊戲狀態。
5. **格式本身不放寬。** 2bpp tile、BGR555 這類東西是「看起來像 NES/SNES」的來源，放寬就等於換成另一台主機了，不列為開關。

## 欄位說明

- **現狀**：`可選` 表示已經有開關；`寫死` 表示目前是常數。
- **成本**：
  - 低：改常數、驗證和測試。
  - 中：要改記憶體大小或 renderer 的迴圈，snapshot 要多一個選填欄位。
  - 高：會動到 tile、tilemap 或 OAM 的資料格式，連帶影響 API 和工具。
- **Snapshot**：放寬之後 snapshot 要怎麼變。

## NES 清單

| #   | 限制                      | 硬體值                                  | 程式位置                                                                                      | 現狀                                     | 成本                                                                                                                                      | Snapshot                           |
| --- | ------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| N1  | 畫面大小                  | 256×240                                 | `VirtualPpu` `PPU_MAX_WIDTH/HEIGHT`                                                           | 可選，最大 640×360                       | 低到中（見〈畫面放大的連動〉）                                                                                                            | 已有 `width` / `height`            |
| N2  | 每行 sprite 數            | 8                                       | `PpuRenderer` `spriteLimit`                                                                   | 可選，1..64 或不限                       | —                                                                                                                                         | 已在 `NesConsole` snapshot         |
| N3  | Sprite 總數（OAM）        | 64                                      | `VirtualPpu.oam`（256 bytes）、`oamXHigh/oamYHigh`、renderer 迴圈、`SpriteList` `OAM_SPRITES` | 寫死                                     | 中                                                                                                                                        | `oam` 變長，加選填的 `spriteCount` |
| N4  | Sprite 座標位數           | X、Y 各 8 bits                          | `VirtualPpu` `oamXHigh` / `oamYHigh`                                                          | 跟 N1 自動連動                           | —                                                                                                                                         | 已有                               |
| N5  | 捲動平面                  | 512×480（4 個 nametable）               | `VirtualPpu` `SCROLL_PLANE_*`、`TileLayer`                                                    | 跟 N1 自動連動，寬度超過 432 用 1024×480 | 高度超過 360 要再加一級：中                                                                                                               | `vram` 變長                        |
| N6  | CHR tile 數               | 2 個 pattern table，各 256 個 tile      | `VirtualPpu.chr`（8 KiB）、`control.backgroundTable/spriteTable`                              | 寫死                                     | 高：nametable 一格只有 1 byte，最多指到 256 個 tile。較便宜的做法是模仿 mapper 的 bank 切換：已做，見 `PLAN-nes-fidelity.md` F4（`chr: new ChrBanks({ rom, bankSize })`、`chrBank` line write） | `chr` 變長，加 bank 選擇           |
| N7  | 調色盤數量                | 背景 4 組、sprite 4 組，每組 3 色加透明 | `NesPaletteRam`（32 entries）、attribute 2 bits                                               | 寫死                                     | 高：attribute 和 sprite 屬性都只有 2 bits 放調色盤編號                                                                                    | `palette` 變長，attribute 格式改變 |
| N8  | 調色盤顆粒度（attribute） | 16×16 pixel（2×2 tile）一組調色盤       | `TileLayer` attribute table                                                                   | 寫死                                     | 中：可以仿 MMC5 的做法，每個 tile 另存一組調色盤                                                                                          | 加一個選填陣列                     |
| N9  | Sprite 大小               | 全部 8×8 或全部 8×16                    | `control.spriteHeight`                                                                        | 寫死（硬體行為）                         | 中：改成每個 sprite 自選，要多一個屬性位                                                                                                  | `oam` 格式改變                     |
| N10 | 系統調色盤                | 64 色                                   | `PaletteSetup`、`NesPaletteRam`（`& 63`）                                                     | 色值由呼叫端提供；索引上限寫死 63        | 中：放寬到 256 色要改索引寬度                                                                                                             | `palette` 值的範圍變大             |
| N11 | 音效                      | 5 個 channel，同時只有 1 個效果音       | `VirtualApu` `NES_AUDIO_CHANNELS`、`SoundArbiter`                                             | 寫死                                     | 中：允許多個效果音同時播放                                                                                                                | APU snapshot 加欄位                |
| N12 | VRAM 每幀上傳量           | 受 vblank 時間限制                      | `NesVramQueue` `limit`、`NesChrRam`（每幀一塊）                                               | 不模擬時間；queue 上限可選，預設不限     | 低：加一個以 byte 計的預算                                                                                                                | 不影響（只限制寫入）               |

不列為開關的：2bpp tile 格式、nametable 32×30 的排法、palette RAM 的鏡像規則、左 8 pixel clipping（本來就是硬體開關）、mirroring、60/50 Hz 幀率。

## SNES 清單

| #   | 限制               | 硬體值                                       | 程式位置                                                            | 現狀                                       | 成本                                           | Snapshot                    |
| --- | ------------------ | -------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------- | --------------------------- |
| S1  | 畫面大小           | 256×224                                      | `VirtualSnesPpu` `SNES_MAX_WIDTH/HEIGHT`                            | 可選，最大 640×360                         | 低到中（見〈畫面放大的連動〉）                 | 已有 `width` / `height`     |
| S2  | 每行 sprite 數     | 32 個、34 個 8 pixel 片段                    | `SnesRenderer` `spriteLimit`                                        | 可選，1..128 或不限                        | —                                              | 已在 `SnesConsole` snapshot |
| S3  | Sprite 總數（OAM） | 128                                          | `VirtualSnesPpu.oam`（544 bytes 的硬體格式）                        | 寫死                                       | 中：多出來的 sprite 另外存，不改原本 544 bytes | 加選填陣列                  |
| S4  | Sprite 座標位數    | X 9 bits、Y 8 bits                           | `oamXHigh` / `oamYHigh`                                             | 跟 S1 自動連動（最多 X 11 bits、Y 9 bits） | 更大的畫面要再加位數：低                       | 已有                        |
| S5  | Sprite 尺寸        | 同時只能用一組大小（6 組可選）               | `OBJ_SIZES`                                                         | 寫死（硬體行為）                           | 中：改成每個 sprite 自選                       | OAM 加欄位                  |
| S6  | VRAM               | 64 KiB（32,768 words）                       | `VRAM_WORDS`、tilemap 的 tile 編號 10 bits（`SnesTiles` 上限 1023） | 寫死                                       | 高：位址和 tile 編號都要加寬                   | `vram` 變長                 |
| S7  | CGRAM / 調色盤     | 256 色；4bpp 背景 8 組×16 色                 | `cgram`、tilemap 調色盤 3 bits                                      | 寫死                                       | 高：tilemap 格式改變                           | `cgram` 變長                |
| S8  | Tilemap 大小       | 最大 64×64 entries                           | `mapSize`（ROSIE 已多一級：128×64）                                 | 部分已放寬                                 | 中：再加更大的 `mapSize`                       | 已有 `mapSize` 欄位         |
| S9  | Mode 7 平面        | 128×128 tile（1024×1024 pixel）、256 個 tile | `SnesMode7` `MODE7_MAP_SIZE`                                        | 寫死                                       | 中到高：Mode 7 的 VRAM 是交錯排法，要另外存    | 加選填欄位                  |
| S10 | Window 數量        | 2                                            | `WindowRegs.spans`                                                  | 寫死（硬體行為）                           | 低到中，但很少需要                             | `window` 變長               |
| S11 | 音效               | 8 個 voice，同時只有 1 個效果音              | `VirtualSnesAudio` `SNES_VOICES`                                    | 寫死                                       | 中：允許多個效果音同時播放                     | audio snapshot 加欄位       |

不列為開關的：BGR555 色深、tile 的 planar 格式、各 BG mode 的層數和優先順序、color math 的規則、60/50 Hz 幀率。

另外，BG mode 2、4、5、6、offset-per-tile、hi-res、interlace 目前根本沒有做。這些是「還沒實作的功能」，不算限制，不放在這份計劃裡。

HDMA 沒有限制 channel 數（硬體是 8 個），本來就比硬體寬鬆。硬體檢查模式可以把它納入。

## 畫面放大的連動

「NES 畫面三倍大」可以有兩個意思：

- **內容一樣，顯示放大三倍**：這只是 web 端整數倍放大，不用改 engine。
- **看到的範圍大三倍，tile 還是 8×8**（例如 768×720）：要一起放寬下面幾項：
  - N1 畫面大小：上限要拉高到 768×720。
  - N5 捲動平面：要比畫面大，才有地方預先寫入新進畫面的 tile。768 寬需要 1024 以上的平面，720 高需要 960 以上。
  - N4 sprite 座標：X 和 Y 都要多一個 bit 以上。
  - N3 和 N2 sprite 數量：畫面大了九倍，64 個 sprite 會顯得空，每行 8 個也容易閃爍。
  - N6 CHR tile 數：畫面大了九倍，不同的 tile 也需要更多。

效能也要考慮：renderer 在 CPU 上逐 pixel 算，768×720 大約是 640×360 的 2.4 倍工作量。進一步之前應該先量測。

## 建議的第一批

依「效益高、成本低、不動格式」排序：

1. **硬體檢查模式**（原則 4）：不改任何行為，先讓人看得到超出硬體的地方。之後每放寬一項，檢查模式就多一項可以報告。
2. **`limits` 物件和 preset**：把現有的 `width`、`height`、`spriteLimit` 收進同一個物件，舊的選項保留為別名。
3. **N1 / S1 畫面大小上限調高**：連同 N5、N4、S4 的自動連動，NES 先到 768×720，SNES 先到 1024×512，再量測效能。
4. **N3 / S3 sprite 總數。**
5. **N11 / S11 多個效果音同時播放。**

N6、N7、S6、S7 這幾項會動到 tile 或 tilemap 的格式，等前面幾項做完、確定真的需要，再另外設計。

## 待決定

- 對外的命名：`limits`、`profile` 還是 `hardware`？
- preset 要哪幾個，各自放寬哪些項目？
- 硬體檢查的結果要不要也能在測試裡斷言，例如「這個遊戲在 strict 模式下不能有任何超出」？
- 這些放寬是不是也該適用在 3D 計劃的 profile 上，讓三台主機用同一套命名？
