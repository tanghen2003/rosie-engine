# 計劃：在 NES 硬體限制下玩的小遊戲

狀態（2026-12-12）：P0–P5 完成，P5 的上線頁面（GitHub Pages 或 itch.io）未做。README 有遊戲表、黎明動畫和「有模擬／沒模擬」的限制表；`docs/media/firefly-night-*.png` 由 `npm run media` 產生。分支 `nes-limits-demo`。 之後加了：改成 vertical mirroring（plane 30 行），夜晚結束時鏡頭上搬到早晨天空，邊緣出現錯行；面板可模擬電視 overscan。 再加了：four-screen 開關（plane 60 行，同一段搬鏡不會錯）、「look up」開關（隨時上搬）、搬鏡變慢（上 1 px、下 2 px 每幀）、高樹和雲讓捲動看得出來。 又加了：horizontal mirroring 選項（plane 32x60，左右捲動時右邊緣錯，左邊 8 px 被遮罩藏住）。

相關計劃：`PLAN-limits.md`（把限制做成可放寬的開關）。那份是「怎麼放寬」，這份是「讓人在玩的時候看到限制」。這個遊戲只用現有的 engine 功能，盡量不改 engine。

## 目的

做一個**可以玩的**原創小遊戲，在 README 和線上展示一件事：在 ROSIE 上做的 NES 遊戲，會像真機一樣閃爍、掉 sprite、變慢，而且這些都可以開關、量測、replay。

- 先是遊戲，後是展示。打開頁面就能玩，有分數、有輸贏；限制在玩的過程中自然出現，不用先讀說明。
- 旁邊有一塊「硬體面板」，可以收起來。打開後能看到數字，也能逐項關掉限制來對照。
- 現在沒有地方展示這件事：lumen-spire 把 `spriteLimit` 關掉了（`present/console.ts`），只有 saltwind-saga（SNES）開著。
- 定位照舊：「在真實硬體限制下做新的復古遊戲」，不說「100% 還原」。
- 畫面、角色、玩法全部原創，不參考任何現有遊戲。

## 遊戲：螢火蟲之夜（暫名）

單一畫面加輕微橫向捲動的動作小遊戲，一局 2 到 3 分鐘。

**玩法：**

- 玩家是提著玻璃罐的小孩（16×16，4 個 sprite），左右走、跳。
- 螢火蟲從草叢飛出來，碰到就收進罐子。每隻 8×8 或 16×8（1 到 2 個 sprite），沿幾條高度飛行，會群聚。
- 罐子越滿越亮，照亮的範圍越大（用調色盤切換做）。
- 干擾：飛蛾會撞掉罐子裡的螢火蟲，被撞到就跑出一群。
- 一夜分三段（黃昏、深夜、黎明前），每段螢火蟲越來越多。最後一段是「螢火蟲大爆發」，畫面上同時有幾十隻。
- 分數 = 收集的數量；時間到結算，保留最高分。

**為什麼這樣設計：** 越玩越擠，限制會自然出現，而且剛好落在最熱鬧的時候：

| 遊戲時刻                     | 自然出現的限制                            |
| ---------------------------- | ----------------------------------------- |
| 螢火蟲群聚在同一高度         | L1 每線 8 個：有些看不到                  |
| 大爆發                       | L2 閃爍、L3 OAM 用完、L4 變慢             |
| 被飛蛾撞，一群螢火蟲同時飛出 | L4 瞬間掉幀（真機上常見的「爆炸時變慢」） |
| 畫面捲動、分數列不動         | L5 scroll split                           |
| 收集音效連發                 | L7 效果音互相取代                         |

變慢在真機上其實會讓遊戲變簡單，這裡也一樣，面板會標出來，玩家可以自己比較「開著 slowdown」和「關掉」的難度。

## 要展示的限制

硬體面板上每一項都有一個開關，切換「照硬體」（預設）和「不限制」，旁邊即時顯示數字。

| #   | 限制                  | 硬體行為                                        | 用到的 engine 功能                                              | 面板上看到                                         |
| --- | --------------------- | ----------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------- |
| L1  | 每條線 8 個 sprite    | 第 9 個以後不畫                                 | `NesConsole.spriteLimit`、`spritesPerLine`、`SPRITE_LINE_LIMIT` | 畫面旁的長條圖：每條線的 sprite 數，超過 8 標紅    |
| L2  | OAM 輪轉（閃爍）      | 遊戲每幀換 OAM 順序，讓被丟掉的 sprite 輪流出現 | `buildOam` 的 `reverse`，或遊戲自己的輪轉起點                   | 關掉：固定那幾個消失；打開：全部輪流閃             |
| L3  | OAM 總數 64           | 第 65 個以後放不進去                            | `SpriteList`（`dropped`）、`buildOam` 的 `capacity`             | 這一幀用了幾個、丟掉幾個                           |
| L4  | CPU 過載 slowdown     | 主迴圈跑不完就掉一幀，遊戲變慢                  | `CycleBudget`、`estimateWorkload`                               | 每幀 cycles 長條（門檻 29780）、lag 幀數、邏輯 fps |
| L5  | 分數列和 scroll split | 畫面捲動時，分數列靠 split 固定                 | `VirtualPpu` scroll splits、`sprite0Hit`                        | 關掉 split：分數列跟著捲走                         |
| L6  | 調色盤和 attribute    | 每 16×16 一組調色盤，每組 3 色加透明            | `TileLayer` attribute、render2d `STYLE_NES_STRICT` 的報告       | 疊一層 16×16 格線                                  |
| L7  | 效果音搶 channel      | 同時只有一個效果音，會蓋掉音樂的一個 channel    | `SoundArbiter`、`VirtualApu`                                    | channel 狀態：接受、拒絕、取代                     |

L1 到 L4 是第一版的重點。L5 到 L7 放後面的階段。

不做：sprite overflow flag、同一條線中間的變化（mid-scanline）、emphasis / greyscale。`PpuRenderer` 本來就沒有模擬，原因見 `PpuRenderer.ts` 開頭。

## 決定性

和其他遊戲一樣用 `GameHarness` 跑：

- 面板開關的切換是 input（`FrameInput` 的 host 命令），會寫進 tape。replay 時同一幀切換，結果一樣。
- 會影響遊戲邏輯的只有 L4（lag 幀不跑邏輯），所以 lag 的狀態放在 sim 的 state 裡。L1、L2、L3、L5、L6 只影響畫面，放在 present。
- `CycleBudget` 是 class，欄位是 private，不能直接放進 snapshot，見〈待決定〉第 1 點。
- 隨機只用 core 的 seeded 產生器；`DETERMINISM_RULES` 照常檢查。
- 面板上有 Verify 按鈕：把這一局的 tape 從頭 replay，比對每一幀的 hash。
- golden tape：一條 bot 玩完整局的 tape，和其他遊戲一樣放在 `test/golden/`。

## 檔案結構

既然是遊戲，就放在 `games/` 下，和其他三個遊戲一樣（資料夾名稱見〈待決定〉第 3 點，下面先用 `firefly-night`）：

```
games/firefly-night/
  index.html, build.mjs, tsconfig.json
  src/content/   美術（文字畫）、調色盤、關卡節奏、成本表（純資料，不 import）
  src/sim/       state、step：玩家、螢火蟲、飛蛾、計分、工作量估算、lag
  src/present/   console 設定、OAM 組裝（L1–L3）、split（L5）、音效
  src/host/      頁面、輸入、硬體面板、長條圖、Verify
  test/          規則、決定性、L1–L4、golden
```

ESLint 的分層規則照其他遊戲加一份。每個檔案目標 500 行以內，每個函式 60 行以內。

另外要加：`package.json` 的 `build:firefly` / `golden:firefly`、`tests/run.mjs --games` 的清單、README 的遊戲表、`scripts/demo-media.mjs` 的 bot 錄影。

## 階段

每一階段結束都是能玩的版本。

### P0：能玩的核心

- 資料夾、tsconfig、build、ESLint 分層規則。
- 玩家、螢火蟲、收集、計分、計時、結算畫面。限制照硬體（`spriteLimit = true`），但還沒有面板。
- 測試：規則測試；同一條 tape replay 兩次 hash 一樣。

完成標準：`npm run build:firefly` 產生一個能從頭玩到結算的 HTML；`npm run check:fast` 通過。

### P1：熱鬧起來，加上 sprite 限制面板（L1、L2、L3）

- 三段夜晚、大爆發、飛蛾。
- OAM 輪轉閃爍。
- 硬體面板：三個開關、每線 sprite 長條圖、OAM 用量。
- 測試：群聚在同一高度時，開限制只畫 8 個；開輪轉時，連續兩幀被丟掉的 sprite 不同。

### P2：slowdown（L4）

- 成本表放在 `src/content`，調到大爆發和「被撞飛出一群」時明顯變慢，平常不會。這是這個遊戲自己的設定，不代表任何真實遊戲的成本。
- 面板：每幀 cycles 長條和門檻線、累計 lag 幀、最近一秒的邏輯 fps、slowdown 開關。
- 測試：大爆發時出現 lag 幀而且 replay 一樣；關掉時一個 lag 幀都沒有。

### P3：分數列和捲動（L5）、音效（L7）

- 場地比畫面寬一點，跟著玩家捲動；分數列用 split 固定。
- 音樂和效果音，`SoundArbiter` 決定誰能播；面板顯示結果。

### P4：調色盤（L6）和打磨

- 罐子亮度的調色盤效果、attribute 格線疊層。
- 標題畫面、最高分、難度調整。
- golden tape 和 bot。

### P5：上線

- README：遊戲表、一張動畫、一段說明「哪些限制有模擬、哪些沒有」。
- `docs/media/` 更新；GitHub Pages 或 itch.io 的頁面。

## 不會改的東西

- lumen-spire 的 `spriteLimit = false` 不動：改了會改變它的畫面和 golden tape。
- `PpuRenderer` / `SnesRenderer` 不動。
- engine 只在〈待決定〉第 1 點選了加 API 時才改，而且照 CLAUDE.md 的 API 流程（`npm run api`、CHANGELOG）。

## 待決定

1. **`CycleBudget` 的 snapshot**：
   - (a) 在 core 加一個純資料的 state（例如 `budget.state()` 和 `CycleBudget.from(state)`）。小的 API 改動，其他遊戲以後也能用。**建議這個**。
   - (b) 遊戲自己用幾個數字欄位寫一份 lag 邏輯，不改 engine，但等於沒有展示 engine 的 `CycleBudget`。
2. **L2 的輪轉方式**：`buildOam` 的奇偶反轉（簡單，兩幀一循環），或每幀換起點（閃得比較平均）？建議面板上兩種都能選。
3. **遊戲名稱和資料夾**：暫名「螢火蟲之夜」/ `firefly-night`。
4. **要不要也做 SNES 版**（每線 32 個 sprite、34 個片段）？建議等 NES 版上線之後再決定。
