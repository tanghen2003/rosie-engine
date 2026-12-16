# 計劃：`quad`，以四邊形和背景平面為主的 32-bit virtual console

狀態（2026-12-16）：

- Q0 完成：未確認的規格查過手冊，見〈硬體規格〉。變形四邊形的步進手冊沒有寫，用我們自己的規則。
- Q1 完成，**兩項關卡都過**（分支 `quad/q1-raster`）：`SpriteBuffer`、`quad`。1,000 個四邊形 2.0 ms（關卡 5 ms）；對照圖 `docs/media/quad-compare.png` 一眼看得出差別。
- Q3 完成（分支 `quad/q3-planes`）：`PlaneUnit` 和捲動、旋轉、視窗、混色模組，示範圖 `docs/media/quad-planes.png`。4 個捲動平面加 1 個旋轉平面 2.3 ms（目標 3 ms）。還沒做的部分列在〈Q3〉。
- Q2 完成：`QuadProcessor`、`QuadVram`、色表貼圖、完整的色彩運算、直線和外框；`PlaneUnit` 支援每個 sprite 各自的優先度和混色。跟計劃不同的地方列在〈Q2〉。
- Q4 完成：`poly` 拆出 `PolyProjector`，`quad` 有 `QuadRenderer`、`QuadMesh`、`QuadSprite`、`bakeTextures` 和 `floorPlane`。示範圖 `docs/media/quad-scene.png`。跟計劃不同的地方列在〈Q4〉。
- Q5 完成：`QuadConsole`、snapshot（`ArrayBook`、`PlaneState`）和限制檢查 `quadViolations`。一般情況的 snapshot 0.25 ms、新增 14 KB（目標 1 ms、64 KB）。跟計劃不同的地方列在〈Q5〉。
- Q6 完成：demo Saffron Run（`demos/saffron-run`），待決事項 3 選了新的小 demo。bot 跑完 2,520 幀，畫面 hash 在 Node、Chromium、Firefox、WebKit 相同，每幀都沒有違反硬體限制。
- Q7 完成（分支 `quad/q7-sound`）：音源 `@rosie-engine/quad/audio`，Saffron Run 有音樂和音效。32 個 slot 全忙時混音一幀約 1–2 ms。
- 名稱定為 `quad`（待決事項 1）。

## 背景

`poly` 的 GPU、VRAM 和音源照 PS1 的規則設計：三角形、UV、一塊共用的 VRAM、沒有背景硬體。Sega Saturn 同年代，做法卻不同：

- 一顆晶片（VDP1）把整張貼圖拉到四個角，畫進自己的 framebuffer；
- 另一顆晶片（VDP2）每個像素即時合成多層捲動和旋轉的背景平面，再跟 VDP1 的畫面依優先度疊起來。

所以它不能當成 `poly` 的一組選項：把兩套 VRAM 規則和限制檢查放進同一個套件，兩邊都會變難讀。這份計劃另開一個套件。

## 目標與非目標

**目標**

- 重現這類主機的**規則和限制**：正向貼圖的四邊形、加法 gouraud、mesh、背景平面、旋轉地板、優先度和色彩運算。
- 維持 ROSIE 的承諾：整數運算、每台機器像素相同、tape replay、snapshot、golden 測試。
- 現有的東西全部不變：`poly` 和它的 demo 的畫面 hash、四個遊戲的 golden tape。

**非目標**

- 模擬 CPU、BIOS、光碟、匯流排或逐週期時序；讀寫任何原廠格式。
- WebGL 後端。先只做軟體繪圖，跟 `poly` 一樣。
- hi-res（640 / 704 寬）和交錯掃描。之後有需要再談。
- 音源的 DSP 程式（見〈Q7〉）。

## 命名

`PLAN-poly-3d.md` 和 `PLAN-poly-fidelity.md` 已經定下規則：對外名稱不用廠商商標。所以套件不叫 `saturn`，工作名稱是 `@rosie-engine/quad`。晶片也用中性名稱：

| 本文的硬體名稱 | 程式裡的名稱    | 內容                                   |
| -------------- | --------------- | -------------------------------------- |
| VDP1           | `QuadProcessor` | 指令清單、貼圖記憶體、兩塊 framebuffer |
| VDP2           | `PlaneUnit`     | 背景平面、視窗、優先度、色彩運算       |
| 音源           | `QuadSound`     | 32 個 slot、音效記憶體、樂曲           |
| 整台主機       | `QuadConsole`   | 兩者加 snapshot，是給 host 的輸出      |

README 和 CHANGELOG 一律寫「32-bit era」。

## 硬體規格：確認到哪裡

「手冊」是 Sega 的 VDP1 / VDP2 User's Manual 的線上版（見〈參考資料〉）。

| 項目               | 內容                                                                                                                                                                                                                             | 依據     |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| VDP1 記憶體        | 512 KB VRAM，放指令、貼圖、色表、gouraud 表；framebuffer 兩塊，每塊 256 KB                                                                                                                                                       | 手冊     |
| 貼圖大小           | 寬是 8 的倍數，8–504；高 1–255                                                                                                                                                                                                   | 手冊     |
| 四邊形             | 四個頂點 A–D；頂點重合就是三角形                                                                                                                                                                                                 | 手冊     |
| gouraud            | 每頂點一個 5-bit RGB，**加上**（值 − `10H`）再夾到 `00H`–`1FH`；只對 RGB 貼圖保證有效                                                                                                                                            | 手冊     |
| VDP1 色彩運算      | 取代、陰影、半亮度、半透明、gouraud，以及 gouraud 加半亮度或半透明；半透明只在底下像素的 MSB 是 1 時混色，否則取代                                                                                                               | 手冊     |
| mesh               | 只畫 x + y 是偶數的像素                                                                                                                                                                                                          | 手冊     |
| 半透明的成本       | 陰影和半透明約慢 6 倍                                                                                                                                                                                                            | 手冊     |
| 背景平面           | NBG0–3 和 RBG0、RBG1；一個旋轉平面可以和一般平面並存，兩個旋轉平面時沒有一般平面                                                                                                                                                 | 手冊     |
| 平面功能           | 逐行捲動和直行捲動只有 NBG0、NBG1；NBG2、NBG3 只有 16 / 256 色、不能縮放                                                                                                                                                         | 手冊     |
| VDP2 記憶體        | 512 KB VRAM、4 KB color RAM（1,024 或 2,048 色，或 1,024 個 24-bit 色）                                                                                                                                                          | 手冊     |
| 優先度             | 每個平面 3 bit，0 表示不顯示；sprite 從 8 個暫存器選一個                                                                                                                                                                         | 手冊     |
| 視窗               | W0、W1（矩形或逐行）和 sprite 視窗；可選內外、AND / OR                                                                                                                                                                           | 手冊     |
| 旋轉               | 兩組參數 A、B；係數表每行或每點讀一次，可取代 kx、ky 或 Xp；矩陣是整數 12 bit 加小數 10 bit                                                                                                                                      | 手冊     |
| 畫面大小           | 寬 320 / 352，高 224 / 240 / 256                                                                                                                                                                                                 | 手冊     |
| 色彩運算比例       | 5 bit，從 31:1 到 0:32 共 32 級；或直接相加，夾在 `FFH`                                                                                                                                                                          | 手冊     |
| 補洞的重複像素     | 變形四邊形會重複畫像素來補洞，半透明因此出錯                                                                                                                                                                                     | 二手資料 |
| 貼圖一行行畫的步進 | 邊和行各自怎麼取整、補洞像素畫在哪一側：相關章節都沒寫                                                                                                                                                                           | 未確認   |
| VRAM 存取週期      | 每週期 8 次存取，分 4 個 bank；1 倍縮放時 16 色平面要 1 次 pattern 加 1 次字元，256 色 2 次字元，2,048 和 32,768 色 4 次；縮小到 1/2 時都乘 2，到 1/4 時乘 4；直行捲動表 1 次。旋轉平面的地圖和字元各獨占 bank，每行的係數表不用 | 手冊     |
| sprite type        | 16 種，把 16 或 8 bit 分給陰影、優先度、比例和顏色；RGB 像素一律用第 0 個優先度和比例暫存器                                                                                                                                      | 手冊     |
| 同優先度的順序     | sprite、RBG0、NBG0、NBG1、NBG2、NBG3，由前到後                                                                                                                                                                                   | 手冊     |

「未確認」的項目由我們定一個規則、寫進程式註解，並用測試鎖住；文件不宣稱它跟硬體相同。mosaic 的頁面讀不到，Q3 做到時再查。

`quad` 的步進規則：A–D 和 B–C 兩條邊用同樣的步數前進，步數取較長那條邊的長軸；每一步畫一行 texel。斜向前進時多畫一個像素，永遠在行進方向的同一側。如果改成「永遠先走長軸」，斜率跨過 45° 時補的像素會換邊，留下破洞；第一版就是這樣，被隨機測試抓到。

## 效能

原型在 Apple M1 Pro、Node 20 上量，320×224，取中位數。程式是簡化版，沒有最佳化，也不含 3D 幾何運算。

| 工作                                              | 每幀   |
| ------------------------------------------------- | ------ |
| 1,000 個約 24×24 的四邊形，`poly` 的兩個三角形    | 3.3 ms |
| 同樣的四邊形，正向貼圖                            | 6.9 ms |
| 同上，全部半透明                                  | 7.8 ms |
| 4 個捲動平面加 sprite 層，逐像素比優先度、轉 RGBA | 2.0 ms |
| 再加 1 個旋轉平面                                 | 2.3 ms |

- 正向貼圖約是三角形的 2.1 倍。寫入次數是覆蓋像素的 1.18 倍，18% 的像素被畫兩次以上；這就是半透明瑕疵的來源。
- 這是原型的數字。Q1 的正式版（`bench/quad.mjs`，同一台機器）快很多：

| 1,000 個四邊形              | 每幀    |
| --------------------------- | ------- |
| 取代                        | 2.0 ms  |
| 16 色的色表貼圖             | 3.6 ms  |
| 半透明                      | 2.5 ms  |
| mesh                        | 6.0 ms  |
| gouraud                     | 6.2 ms  |
| `poly`，貼圖                | 3.3 ms  |
| `poly`，貼圖加光照和 dither | 11.6 ms |

- 有光照的 3D 用 gouraud，加上平面約 8 ms，桌機放得進 16.7 ms。慢 6 倍的手機約 50 ms，放不進，所以**手機不列為目標**。
- Q3 的正式版（`bench/quad-planes.mjs`，320×224，含 sprite 層，同一台機器）：4 個捲動平面 1.8 ms；4 個捲動加 1 個旋轉 2.5 ms；同樣的平面全部混色 4.5 ms；2 個旋轉平面 1.8 ms（含 Q2 的 sprite 分層）。測試圖是雜訊，透明像素零散，接近最差情況。
- mesh 和被裁切的四邊形走逐像素檢查的通用路徑。之後若成為瓶頸，再給它們專用的迴圈。

## 架構

### 分層

```text
core → render2d → nes / snes
core → poly → quad
```

`quad` 可以 import `core` 和 `poly`，`poly` 不認識 `quad`。考慮過的做法：

| 做法                             | 優點                 | 缺點                                           |
| -------------------------------- | -------------------- | ---------------------------------------------- |
| **`quad` import `poly`（建議）** | 不複製幾何；改動最小 | 主機套件第一次依賴另一個主機套件               |
| 幾何搬進 `core`                  | 分層最乾淨           | `core` 變大，`poly` 的公開 import 路徑全部要改 |
| 複製一份                         | 完全獨立             | 約 800 行要維護兩份，很快走樣                  |

### 跟 `poly` 共用什麼

| `poly` 的部分                                                             | 能不能用                                                     |
| ------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `PolyMath`、`Geometry`、`Object3D`、`Scene`、`Animation`、`OrderingTable` | 直接用                                                       |
| `PolyLighting`                                                            | 直接用：它的中性值 128 右移 3 位剛好是 16，也就是 `10H`      |
| `PolyRenderer`                                                            | 要先拆：投影、剔除、打光和「切成三角形」現在寫在同一個 class |
| `PolyRaster`、`PolySpans`、`VramLayout`、`PolyLimits`、`console`          | 不用，規則不同                                               |

`PolyRenderer` 拆成兩塊：`PolyProjector` 走訪場景、產生投影好的面；`PolyRenderer` 把面切成三角形來畫。`quad` 用同一個 `PolyProjector`，把面當四邊形畫。這次拆分不能改變 `poly` 的任何畫面 hash。

### 沒有 UV 的後果

這是跟 `poly` 最大的差別，也會影響美術流程：

- 每個面用**一整張**貼圖，不能從 atlas 取一塊。現有模型的 UV 要在 build 時切成每面一張小貼圖，寬度補到 8 的倍數。
- 貼圖不能在一個面裡重複；大地板要用旋轉平面，或切成很多面。
- 三角形是兩個頂點重合的四邊形，貼圖會在那個角縮成一點。
- 近平面只支援 `'drop'`。`'clip'` 切出來的形狀不再對應整張貼圖；`'subdivide'` 需要事先切好四分之一的貼圖，先不做。

### 資料流

```text
present：
  quad.begin()
  planes.scroll(0, ...)、planes.rotation(...)      ← 背景
  renderer.render(scene, camera, quad.sprites)     ← 3D，變成四邊形指令
  quad.sprites.sprite(...)                         ← 2D
  quad.end()
render()：逐行合成 sprite framebuffer 和各平面 → RGBA
```

3D 一定先畫進 sprite framebuffer，再整層參加優先度比較。一個平面不會插進兩個 3D 面之間，除非那些面的優先度不同；這是硬體的限制，不是 bug。

## 分期

規模用新增的原始碼行數粗估，不含測試。

| 期  | 內容                                    | 規模        | 依賴       |
| --- | --------------------------------------- | ----------- | ---------- |
| Q0  | 補完未確認的規格                        | 只有文件    | —          |
| Q1  | 正向貼圖四邊形，**決策關卡**            | 約 300 行   | Q0         |
| Q2  | `QuadProcessor`：指令、記憶體、色彩運算 | 約 700 行   | Q1         |
| Q3  | `PlaneUnit`：捲動、旋轉、視窗、合成     | 約 1,000 行 | Q1 過關    |
| Q4  | 3D：拆 `PolyProjector`、`QuadRenderer`  | 約 400 行   | Q2         |
| Q5  | `QuadConsole`：snapshot、限制檢查       | 約 600 行   | Q2、Q3     |
| Q6  | demo、README、媒體                      | 約 800 行   | Q4、Q5     |
| Q7  | （選做）音源                            | 約 1,000 行 | 有遊戲需要 |

Q2 和 Q3 可以平行做。

### Q0：補完規格

讀手冊還沒讀的章節：VRAM 存取週期、係數表、sprite type、視窗、色彩運算比例、mosaic、color offset、陰影。把上面的表更新成有依據的值，並列出補不到的項目和我們選的規則。

### Q1：正向貼圖四邊形（決策關卡）

- 在自己的分支上開 `packages/quad`（過關才合併），第一個模組 `QuadRaster.ts`：
  - 沿 A–D 和 B–C 兩條邊同步前進，每一步畫一行 texel；
  - 斜向前進時補一個像素，所以不留洞、會重複寫；
  - 取代、半透明、mesh、加法 gouraud 四種先做。
- 一張對照圖：同一個變形棋盤格，`poly` 的兩個三角形和正向貼圖並排。

**關卡**，兩項都要過才繼續：

1. 1,000 個四邊形的同一個場景，最佳化後不超過 5 ms（原型 6.9 ms）。
2. 對照圖一眼看得出差別。看不出來，就沒有理由多一個套件。

不過關就停，改在 `poly` 加 mesh 和一個旋轉地板。

**測試**（`quad-raster.test.mjs`）：軸對齊的四邊形等於原圖；隨機凸四邊形沒有洞；頂點重合；重複寫入的像素在半透明下的精確值；gouraud 在 `00H`、`10H`、`1FH` 的值；隨機場景的畫面 hash。

### Q2：`QuadProcessor`

- `QuadVram`：512 KB 的配置。貼圖寬度是 8 的倍數；指令、色表和 gouraud 表也佔空間，放不下就丟錯。
- 指令：一般 / 縮放 / 變形 sprite、單色四邊形、折線、直線、使用者裁切、座標原點。格式是 ROSIE 自己的物件，不做位元相容，也不做 jump / call。
- 貼圖色深 16、64、128、256 色和 RGB；texel 0 透明。
- 完整的色彩運算表。gouraud 用在色表貼圖上時報告，因為硬體不保證結果。
- 兩塊 framebuffer 和切換。framebuffer 可以存 RGB，或 color RAM 編號加優先度。

跟上面不同的地方：

- 指令呼叫時就畫進背後那張 framebuffer，不另外記一份清單：`end()` 之前沒有東西看得到畫面，記了也看不出差別。每幀指令數仍有上限（預設 1,024，每個佔 40 bytes 記憶體），超過就丟錯。
- `QuadVram` 只管配置和檢查，不存 texel；貼圖從遊戲的陣列讀。色表貼圖在畫每一行時才轉成像素值，所以色表動畫不會有快取過期的問題。
- framebuffer 的色表像素固定用一種排法：11 bit 顏色、2 bit 混色選擇、2 bit 優先度選擇。硬體有 16 種 sprite type 可選；這一種保留全部 2,048 色，並且能跟 RGB 像素混用。
- RGB 像素永遠用第 0 個優先度和混色，跟硬體一樣。要讓 sprite 站在半透明平面前面、又有別的 sprite 在後面，其中一個就得用色表像素。
- 混色選擇可以是 `null`（不混色）。硬體是用優先度條件決定要不要混，這裡簡化了。
- 沒做：end code、高速縮小（HSS）、設定 MSB（VDP2 陰影和 sprite 視窗用）。
- gouraud 用在色表像素時，像素照原樣畫。硬體不保證結果，所以報告放到 Q5 的 `QuadLimits`。

**測試**（`quad-processor.test.mjs`）：每種色彩運算的手算值、裁切內外、配置錯誤、指令順序。

### Q3：`PlaneUnit`

- `PlaneScroll`：四個捲動平面，8×8 cell 和 2×2 cell 的字元，整數捲動；NBG0、NBG1 的縮放、逐行和直行捲動。
- `PlaneRotation`：一或兩個旋轉平面，參數 A / B，每行係數表。附一個 `perspectivePlane(...)`，算出地板的參數，用途跟 SNES 的 `mode7Perspective` 一樣。每點係數表先不做。
- `PlaneWindow`：W0、W1（矩形或逐行）和 AND / OR。sprite 視窗等 Q0 確認 sprite type 再做。
- `PlaneCompose`：每行比優先度，再做色彩運算（比例或相加）、color offset、line color 和 back screen。
- 硬體不允許的組合（例如兩個旋轉平面加捲動平面）直接丟錯，因為硬體沒有對應的畫面。

熱迴圈按行拆，不按像素拆。沒開的平面不花時間。

跟上面不同的地方：

- 合成在 `PlaneUnit` 和 `PlaneMix`，沒有 `PlaneCompose`。一個平面整幀只有一個優先度，所以每幀排序一次，每行由後往前疊，不必逐像素比優先度。
- sprite 各自的優先度由 Q2 的色表像素提供，見〈Q2〉。
- 座標都是整數。旋轉平面的位置用 1/1024 像素，捲動平面的捲動是整數像素。

還沒做，等有需要再加：RGB 貼圖的 cell、24-bit color RAM、每點係數表、依視窗或係數切換參數 A / B、sprite 視窗、每個字元或每個點各自的優先度和混色、三層混色、陰影、mosaic。VRAM 存取週期的限制放到 Q5 的 `QuadLimits`。

**測試**（`quad-planes.test.mjs`）：每種平面的捲動繞回；旋轉 0 度、縮放 1 倍時等於捲動平面；優先度 0 不顯示；同優先度的順序；視窗邏輯；逐行效果；效能場景（4 個捲動平面加 1 個旋轉平面）不超過 3 ms。

### Q4：3D

1. 先在 `poly` 把 `PolyProjector` 拆出來，單獨一個 commit，所有 `poly` 測試和 demo 的 hash 不變。
2. `QuadRenderer`：每個面一個四邊形指令，依平均深度進 `OrderingTable`。
3. 光照轉成 gouraud：`(c >> 3) - 16`。
4. 霧：加法 gouraud 可以把面往黑或往白推，做不出混到任意顏色。先支援變暗，其他顏色用平面的色彩運算做。
5. `scripts/quad-textures.mjs`：build 時把帶 UV 的模型轉成每面一張貼圖，報告用掉多少 VRAM。

跟上面不同的地方：

- `PolyProjector` 是 `PolyRenderer` 和 `QuadRenderer` 共同的 abstract base class，所以 `PolyRenderer` 的公開 API 不變。拆分前後用 1,500 個隨機場景比對過，像素和計數完全相同。
- 第 3 點的 `(c >> 3) - 16` 就是 `quad` 的 gouraud 值 `c >> 3`（16 是中性）。單色的面用灰色 16 加 gouraud，結果剛好是 `poly` 算出的顏色。
- 霧只能變暗，而且最多減 16：亮的 texel 在最濃的霧裡仍看得到。`mode: 'mix'` 會丟錯。單色的面沒有這個限制，可以混到霧的顏色。
- 引用 color RAM 的貼圖（bank）不打光也沒有霧，因為硬體對色表像素做 gouraud 的結果沒有保證。
- 多了 `floorPlane(camera, ...)`：用旋轉平面的矩陣和逐行係數表，算出跟 3D 同一個鏡頭的地板，有俯角也可以。
- 多了 `QuadSprite`（永遠面向鏡頭的貼圖）和 `drawAt`（把 2D 指令排進深度順序），用途跟 `poly` 的 `Billboard`、`drawAt` 一樣。
- 角的座標超過 2,048 像素的面不畫：逐行畫這麼大的四邊形太慢。光柵器也會跳過整行都在畫面外的部分，並對整行都在畫面內的部分用快速迴圈。
- 切貼圖的邏輯放在套件裡（`bakeTextures`），`scripts/quad-textures.mjs` 只負責讀 OBJ 和 PNG、寫出模組。

效能（`bench/quad-scene.mjs`，M1 Pro）：12 個球共 1,920 個面，畫出 837 個打光的貼圖面，`quad` 2.9 ms，`poly` 2.3 ms。

**測試**（`quad-renderer.test.mjs`）：排序、剔除、光照轉換的值、一個合成場景的 hash。

### Q5：`QuadConsole` 和限制檢查

- `QuadConsole implements RasterOutput, SnapshottableOutput`。
- Snapshot：兩塊 VRAM、color RAM、暫存器。VRAM 用 copy-on-write 區塊，做法跟 `poly` 的 `GpuVram` 一樣；畫好的 framebuffer 預設不存。目標：典型一幀低於 1 ms、64 KB。
- `QuadLimits`：報告的形狀跟 `PolyViolation` 相同。規則有：每幀指令數、加權填充（半透明算 6 倍）、貼圖大小、VRAM、gouraud 用在色表貼圖、平面組合。預設只報告。
- 每幀預算是公開規格的量級，不是實測，文件要寫明。

跟上面不同的地方：

- 貼圖、色表、地圖和 cell 是遊戲自己的陣列，不在一塊真的 VRAM 裡，所以不用 `GpuVram` 的 dirty 標記。`ArrayBook` 每次 snapshot 比對內容，沒變的 1 KB 區塊直接共用；遊戲直接改陣列（換色動畫、改地圖）也不必通知。
- harness 還原時會複製 snapshot，存檔會轉 JSON，所以不能靠物件參照認陣列。陣列用「第一次看到時的內容」命名，同一個遊戲在新的 session 會得到相同的名字。還原時內容寫回原本的陣列，因此會被改寫的陣列只能屬於一台主機。
- 陣列要建立一次、重複使用。每幀重建的陣列，每幀都是新的名字。
- sprite 畫面預設不存，還原後是空的，直到下一幀畫好；要馬上顯示就開 `keepPictures`。
- `begin()` 和 `end()` 之間不能 snapshot，會丟錯。
- 限制檢查是一個函式，只讀畫完的那一幀，不用像 `HardwareCheck` 那樣先掛 meter。填充量數的是走過的像素，包含透明、重複和裁掉一部分的行。
- 貼圖大小、sprite 記憶體和指令上限違反時本來就會丟錯，所以沒有對應的規則。
- 多了手冊查到的規則：頂點座標 −1024 到 1023、平面記憶體、平面的存取次數、縮小的限制、旋轉平面不能共用資料。存取次數只檢查「怎麼擺都不夠」，通過不代表隨便擺都行。
- `QuadRenderer` 允許頂點到 2,048，比硬體寬；超過硬體範圍時由 `coordinates` 規則報告。

效能（`bench/quad-snapshot.mjs`，M1 Pro）：

| 情況                      | 第一次          | 之後每次       | 還原   |
| ------------------------- | --------------- | -------------- | ------ |
| 一般（64 張貼圖、2 平面） | 7 ms、430 KB    | 0.25 ms、14 KB | 1.4 ms |
| 兩塊記憶體全滿            | 13 ms、1,883 KB | 0.95 ms、39 KB | 6.3 ms |

**測試**（`quad-console.test.mjs`）：snapshot 往返後的畫面 hash；每條規則剛好在上限和超過各一個場景。

### Q6：demo 和文件

一個小 demo，用最少的內容展示 `poly` 做不到的東西：旋轉平面做的無限地板、多層捲動的天空、四邊形角色、mesh 陰影，以及半透明四邊形的重複像素。附一個可收起的面板，逐層開關平面、顯示限制報告。

- 規則、bot、tape 和 `expected.json` 照其他 demo 的做法。
- README 加套件說明和「有模擬／沒模擬」表；`docs/media/` 加 Q1 的對照圖。
- Node、Chromium、Firefox、WebKit 的畫面 hash 相同。

做出來的樣子：

- 駕沙橇在日落前跑完沙漠商道兩圈，依序通過拱門換取時間和順風。沙漠是 4,096 單位見方、四邊相接的世界，整張（含商道）就是一個旋轉平面的地圖。
- 三種透明各有用處：船帆是半透明四邊形，只跟其他四邊形混色；影子和揚塵是 mesh；沙塵捲用色碼，跟平面混色。
- HUD 是捲動平面 3，每幀直接改寫地圖；地平線的熱浪是逐行捲動；天色變暗用 color offset。
- 面板可以開關每一層，也可以切換船帆的畫法；只改畫面，不進 tape。
- 瀏覽器驗證接在 `tests/browsers`，跟遊戲的 golden tape 一起跑。
- 效能（加聲音前）：Chromium 約 59 fps，Node 一幀約 5.5 ms。

### Q7（選做）：音源

32 個 slot，每個可以放 PCM 或當 FM 的 operator，512 KB 音效記憶體。放在獨立入口 `@rosie-engine/quad/audio`，不用聲音的遊戲不會打包到。

| 項目       | 做法                                                                                   | 依據         |
| ---------- | -------------------------------------------------------------------------------------- | ------------ |
| 取樣       | 8 / 16-bit，44.1 kHz，兩點線性內插；normal、reverse、alternate 三種 loop               | 手冊         |
| 音高       | 八度加 10-bit 小數（`slotStep` 對過手冊的音名表）；patch 內的倍率比硬體細              | 手冊、自己的 |
| FM         | 兩個輸入取平均；深度 5–15，滿刻度時移動 2^depth 個取樣；自己調變自己用前兩個取樣的平均 | 手冊、自己的 |
| 包絡       | attack、decay、decay level（3 dB 一級）、fade、release，以 dB 計算；直接給時間         | 自己的       |
| 音量、聲像 | 總音量 0.375 dB 一級，送出量 6 dB 一級，聲像 3 dB 一級                                 | 手冊         |
| LFO        | 32 種速度、8 級深度；只做三角波                                                        | 手冊         |
| 殘響       | 沿用 `poly/audio` 的 `SpuReverb`，佔用音效記憶體；不模擬 DSP 程式                      | 自己的       |

- 手冊的包絡速率表只有圖，查不到數字，所以包絡不用硬體的 rate 值。
- 狀態是純資料，聲音由「按下後過了多久」直接算出，所以 snapshot、倒帶和重播都不用存混音器。例外是回授 FM 的前兩個取樣和殘響的延遲線：倒帶後從空的開始。
- slot 不夠時，低優先度、最舊的音先讓出；放不下就不發聲。
- `SoundPcmSource` 逐幀保存狀態，晚幾幀再混音，所以音符不受瀏覽器的播放區塊影響，都落在自己的那一幀。
- 樂曲格式用 `poly/audio` 的 `SpuSong`，`readSeq` 讀進來的曲子也能播。
- 測試（`quad-audio.test.mjs`）：FM 對照公式、vibrato 對照逐點累加、loop、包絡、優先度、樂曲、snapshot、串流逐取樣相同，以及整體聲音的 hash。

## 每一期都要做的事

- 新套件要登記：根目錄 `package.json` 的 workspaces、`tsconfig.json`、`eslint.config.mjs`、`clean-source.test.mjs` 的 `allowed` 和 `entries`、`api-report.mjs` 的 `ENTRIES`。
- 新模組加進 `EXPERIMENTAL`，跑 `npm run api`，寫 CHANGELOG「Unreleased」。
- 測試只用合成資料。commit 前跑一次 `npm run check`。
- 函式 100 行、檔案 800 行的上限不放寬。
- 不 import `quad` 的遊戲，bundle 大小不變。

## 風險

| 風險                       | 影響                   | 對策                                 |
| -------------------------- | ---------------------- | ------------------------------------ |
| 正向貼圖太慢               | demo 掉幀              | Q1 關卡；軸對齊的 sprite 走快速路徑  |
| 步進細節跟硬體不同         | 「像不像」被質疑       | 標明未確認；測試鎖住自己的規則       |
| 拆 `PolyRenderer` 改到畫面 | `poly` demo 的 hash 變 | 獨立 commit，只搬程式，先跑全部 hash |
| 沒有 UV，模型難做          | demo 做不出來          | Q4 的轉換工具；demo 用簡單的方塊模型 |
| 範圍膨脹成模擬器           | 做不完                 | 非目標寫死；指令格式是 ROSIE 自己的  |
| 套件太多，專案失焦         | 難維護                 | Q1 不過關就不開套件                  |

## 待決事項

1. **名稱**：已定，用 `quad`。
2. **分層**：已定，`quad` 依賴 `poly`，理由見〈分層〉。
3. **demo 的形式**：新的小 demo，還是在 Era Rift 加第四種畫面？建議新的小 demo。Era Rift 的內容不是為旋轉平面設計的。
4. **音源**：已做，見〈Q7〉。

第 3 項已決定：新的小 demo（Saffron Run）。

## 參考資料

- [VDP1 User's Manual](https://www.infochunk.com/saturn/segahtml_en/hard/vdp1/index.htm)
- [VDP2 User's Manual](https://www.infochunk.com/saturn/segahtml_en/hard/vdp2/index.htm)
- [Overview Manual：VDP2](https://www.infochunk.com/saturn/segahtml_en/hard/intr/hon/p03_40.htm)（色彩運算比例）
- [Sega Saturn Architecture，Rodrigo Copetti](https://classic.copetti.org/writings/consoles/sega-saturn/)（二手資料：補洞像素、半透明瑕疵）
- [Yamaha YMF292](https://en.wikipedia.org/wiki/Yamaha_YMF292)（二手資料：音源）
